// plus.js — Crossword+ accounts, membership and the My deck daily limit.
//
// An account is an email. People sign in either way (both optional, same account):
//   - Sign in with Google: the page gets an ID token from Google and sends it
//     here; it's checked against Google's keys (GOOGLE_CLIENT_ID).
//   - Email link: a one-time link sent with Resend (RESEND_API_KEY), good for
//     20 minutes.
// Signing in returns a session token the page keeps (the site and this Worker
// are on different domains, so it's sent as a header, not a cookie).
//
// Membership is on the account: a Stripe subscription tied to the email
// (stripe.js), free access given in the Sponsor desk, or the free week. Members
// get past days (sealed in the repo, opened here), bonus puzzles, and unlimited
// deck puzzles (everyone gets 1 a day; plussync.js counts it).
//
// The free week: Crossword+ for FREE_WEEK_DAYS (default 7, 0 turns it off) with no
// card, once per account. A new account gets it on its first sign-in; an older one
// starts it from the page (POST /public/plus/week). When it ends, nothing is charged
// and there's nothing to cancel. While it's on, Stripe's card trial is off (stripe.js).
//
//   GET  /public/plus/info                           what's set up (sale open, Google, email links, prices)
//   POST /public/plus/login/google  { credential }   → { token, user }
//   POST /public/plus/login/email   { email }        → { ok } (sends the link)
//   POST /public/plus/login/verify  { token }        → { token, user }  (from the link)
//                                   { email, code }  the same with the six-digit code from the email: links
//                                                    open in Safari, never in an app on the Home Screen
//   POST /public/plus/delete        { confirm: true }  delete this account and everything saved for it
//   POST /public/plus/me            {}               → { user } (membership)
//   POST /public/plus/logout        {}               signs this account out everywhere
//   POST /public/plus/week          {}               → { user } starts the free week (once per account)
//   POST /public/plus/day           { date }         → a past day's puzzles, opened (members)
//   POST /public/plus/bonus         { id }           → a sealed bonus puzzle, opened (members)
//   GET  /api/plus                                   accounts for the Sponsor desk (signed in)
//   POST /api/plus                  { email, note }  free access for an email
//   PATCH /api/plus/:id             { revoked } | { granted } | { boardHidden }  (off the site's leaderboards, profile too)
//                                  | { profile: 'ok' | 'clear' }  (a reported profile, looked at)
//   DELETE /api/plus/:id                             delete an account and everything saved for it
//
// The session token goes in the Authorization header: "Bearer …".

import { HttpError } from './data.js';
import { isUuid } from '../../../scripts/manage/schema.js';
import { hmacHex, bump, text } from './public.js';
import { setHidden, forget } from './board-site.js';
import { reviewProfile } from './profile-site.js';

const SESSION_DAYS = 90;
const LOGIN_MINUTES = 20;
const EMAIL = /^[^\s@<>"]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
const ACTIVE = new Set(['active', 'trialing', 'past_due']);    // past_due: Stripe is still retrying the card
const SITE = 'https://www.jareddesu.com';

export const freeWeekDays = (env) => { const n = Number((env && env.FREE_WEEK_DAYS) ?? 7); return Number.isFinite(n) && n > 0 ? Math.min(30, Math.round(n)) : 0; };
export const inFreeWeek = (u) => Boolean(u && u.free_week_until) && Date.parse(u.free_week_until) > Date.now();
// Can start the free week: never had one, and never a member any other way
export const freeWeekOk = (env, u) => freeWeekDays(env) > 0 && Boolean(u) && !u.free_week_until && !u.stripe_subscription && !u.granted && !u.revoked;
const weekEnd = (days) => new Date(Date.now() + days * 86400000).toISOString();
export const isMember = (u) => Boolean(u) && !u.revoked && (Boolean(u.granted) || ACTIVE.has(u.status) || inFreeWeek(u));
// Links back to the page (email sign-in, Stripe): local testing and the staging site get their own
export const STAGING = 'https://staging.jareddesu.com';
export const siteFor = (origin) => (origin && (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) || origin === STAGING) ? origin : SITE);

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
export async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

async function readBody(request) {
  try { return JSON.parse((await request.text()).slice(0, 8000)) || {}; } catch { return {}; }
}

// Rate limits per (hashed) IP per hour
export async function limit(request, env, name, max) {
  const now = Math.floor(Date.now() / 1000);
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  await env.DB.prepare('DELETE FROM public_hits WHERE expires_at < ?').bind(now).run();
  if (!(await bump(env.DB, `${name}:${await hmacHex(env, `${ip}:${Math.floor(now / 3600)}`)}`, max, 3600, now))) throw new HttpError(429, 'Too many tries. Please try again later.');
}

// --- sessions -----------------------------------------------------------------------------------
async function sign(env, data) { return hmacHex(env, `plus-session:${data}`); }

export async function issue(env, u) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  const data = `${u.id}.${exp}.${u.session_ver || 1}`;
  await env.DB.prepare('UPDATE plus_users SET last_login = ? WHERE id = ?').bind(new Date().toISOString(), u.id).run();
  return `${data}.${await sign(env, data)}`;
}

// The signed-in account, or null
export async function sessionUser(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const tok = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const parts = tok.split('.');
  if (parts.length !== 4 || !isUuid(parts[0])) return null;
  const [id, exp, ver, sig] = parts;
  const want = await sign(env, `${id}.${exp}.${ver}`);
  if (sig.length !== want.length || [...sig].reduce((d, c, i) => d | (c.charCodeAt(0) ^ want.charCodeAt(i)), 0) !== 0) return null;
  if (Number(exp) < Date.now() / 1000) return null;
  const u = await env.DB.prepare('SELECT * FROM plus_users WHERE id = ?').bind(id).first();
  return u && String(u.session_ver) === ver ? u : null;
}

export async function needUser(request, env) {
  const u = await sessionUser(request, env);
  if (!u) throw new HttpError(401, 'Please sign in again');
  return u;
}

// --- the funnel (Sponsor desk → Crossword+ funnel) -------------------------------------------
// One counter per step per day; never fails what it's counting.
// week: a free week started; plan: a plan button pressed (signed in or not), so the desk
// can show how many give up between picking a plan and the payment form (signing in).
export const FUNNEL = ['visit', 'solve', 'offer', 'account', 'week', 'plan', 'checkout', 'trial', 'paid'];
const PAGE_EVENTS = new Set(['visit', 'solve', 'offer', 'plan']);
export async function funnel(db, event) {
  try {
    await db.prepare('INSERT INTO plus_funnel (day, event, n) VALUES (?, ?, 1) ON CONFLICT(day, event) DO UPDATE SET n = n + 1')
      .bind(new Date().toISOString().slice(0, 10), event).run();
  } catch (e) { console.error('funnel', e && e.message); }
}
// POST /public/plus/event { e }: from the page, once per browser per day per step
export async function trackEvent(request, env) {
  const b = await readBody(request);
  if (!PAGE_EVENTS.has(b.e)) throw new HttpError(400, 'Unknown event');
  await limit(request, env, 'plus-event', 30);
  await funnel(env.DB, b.e);
  return { ok: true };
}
// GET /api/plus/funnel?days=30: each step's total over the last N days, and by day
export async function funnelReport(db, days) {
  const n = Math.min(365, Math.max(1, Number(days) || 30));
  const since = new Date(Date.now() - (n - 1) * 86400000).toISOString().slice(0, 10);
  const { results } = await db.prepare('SELECT day, event, n FROM plus_funnel WHERE day >= ? ORDER BY day').bind(since).all();
  const totals = Object.fromEntries(FUNNEL.map((e) => [e, 0]));
  results.forEach((r) => { if (r.event in totals) totals[r.event] += r.n; });
  return { days: n, since, steps: FUNNEL.map((e) => ({ event: e, n: totals[e] })), daily: results };
}

// The account for an email (made on first sign-in). weekDays: a new account's free week
// (from signing in; not for accounts made in the Sponsor desk)
async function userFor(db, email, extra = {}, weekDays = 0) {
  email = email.toLowerCase();
  let u = await db.prepare('SELECT * FROM plus_users WHERE email = ?').bind(email).first();
  if (!u) {
    u = { id: crypto.randomUUID(), email, name: extra.name || null, google_sub: extra.google_sub || null, session_ver: 1, free_week_until: weekDays ? weekEnd(weekDays) : null };
    await db.prepare('INSERT INTO plus_users (id, email, name, google_sub, created_at, free_week_until) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(u.id, email, u.name, u.google_sub, new Date().toISOString(), u.free_week_until).run();
    await funnel(db, 'account');
    if (u.free_week_until) await funnel(db, 'week');
    return u;
  }
  if ((extra.google_sub && !u.google_sub) || (extra.name && !u.name)) {
    await db.prepare('UPDATE plus_users SET google_sub = COALESCE(google_sub, ?), name = COALESCE(name, ?) WHERE id = ?').bind(extra.google_sub || null, extra.name || null, u.id).run();
    u = { ...u, google_sub: u.google_sub || extra.google_sub, name: u.name || extra.name };
  }
  return u;
}

export function publicUser(env, u) {
  const week = inFreeWeek(u);
  return {
    email: u.email, name: u.name || null, google: Boolean(u.google_sub),
    member: isMember(u), granted: Boolean(u.granted) && !u.revoked, paid: Boolean(u.stripe_subscription),
    status: u.status || null, plan: u.plan || null, renews: u.period_end || null,
    trialOk: !freeWeekDays(env) && !u.stripe_subscription,   // Stripe's card trial is still open to them (off while the free week is on)
    // The free week: when it ends (while it's on), when it ended, or whether it can be started
    freeWeek: week ? u.free_week_until : null,
    freeWeekEnded: u.free_week_until && !week ? u.free_week_until : null,
    freeWeekOk: freeWeekOk(env, u),
  };
}

// --- Google ----------------------------------------------------------------------------------------
let googleKeys = null;
async function googleKey(env, kid) {
  if (!googleKeys || !googleKeys.keys.some((k) => k.kid === kid) || googleKeys.at < Date.now() - 3600000) {
    const res = await fetch(env.GOOGLE_CERTS_URL || 'https://www.googleapis.com/oauth2/v3/certs', { cf: { cacheTtl: 3600 } });   // override: local tests only
    if (!res.ok) throw new HttpError(502, 'Couldn’t reach Google');
    googleKeys = { ...(await res.json()), at: Date.now() };
  }
  const jwk = googleKeys.keys.find((k) => k.kid === kid);
  if (!jwk) throw new HttpError(401, 'Google sign-in didn’t check out');
  return crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
}

export async function loginGoogle(request, env) {
  if (!env.GOOGLE_CLIENT_ID) throw new HttpError(503, 'Google sign-in isn’t set up');
  await limit(request, env, 'plus-g', 30);
  const body = await readBody(request);
  const parts = String(body.credential || '').split('.');
  if (parts.length !== 3) throw new HttpError(400, 'Bad Google sign-in');
  let head, claims;
  try { head = JSON.parse(new TextDecoder().decode(fromB64url(parts[0]))); claims = JSON.parse(new TextDecoder().decode(fromB64url(parts[1]))); } catch { throw new HttpError(400, 'Bad Google sign-in'); }
  if (head.alg !== 'RS256') throw new HttpError(400, 'Bad Google sign-in');
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', await googleKey(env, head.kid), fromB64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  const now = Date.now() / 1000;
  if (!ok || !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) || claims.aud !== env.GOOGLE_CLIENT_ID
    || !(claims.exp > now) || !claims.email || claims.email_verified !== true) throw new HttpError(401, 'Google sign-in didn’t check out');
  // The same Google account keeps its account even if its email changes
  let u = await env.DB.prepare('SELECT * FROM plus_users WHERE google_sub = ?').bind(String(claims.sub)).first();
  if (!u) u = await userFor(env.DB, claims.email, { google_sub: String(claims.sub), name: claims.given_name || null }, weekFor(env, body));
  return { token: await issue(env, u), user: publicUser(env, u) };
}

// --- email ------------------------------------------------------------------------------------------
export const supportEmail = (env) => env.SUPPORT_EMAIL || 'support@jareddesu.com';
const fromEmail = (env) => env.LOGIN_EMAIL_FROM || 'Jared’s Crossword <crossword@jareddesu.com>';

export async function sendEmail(env, { to, subject, text: body, html }) {
  const res = await fetch(`${env.RESEND_API_BASE || 'https://api.resend.com'}/emails`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: fromEmail(env), reply_to: supportEmail(env), to: [to], subject, text: body, html }),
  });
  if (!res.ok) {
    const why = await res.text().catch(() => '');
    console.error('Resend', res.status, why);
    lastMailError = res.status === 429 && /quota/i.test(why) ? 'full' : 'failed';
    return false;
  }
  return true;
}
// The email service's plan has a daily limit: say so, and point to the way in that still works
let lastMailError = '';
const mailError = (env) => (lastMailError === 'full'
  ? new HttpError(503, `A lot of people are signing in today, and the emails have run out.${env.GOOGLE_CLIENT_ID ? ' Use Continue with Google with the same address, or try again tomorrow.' : ' Please try again tomorrow.'}`)
  : new HttpError(502, 'Couldn’t send the email. Please try again in a bit.'));

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The one welcome email: for a new paying member (stripe.js), or for free
// access given in the Sponsor desk. Claimed in the database first, so two
// webhooks arriving together can't both send it.
export async function sendWelcome(env, db, userId, kind = 'paid') {
  if (!env.RESEND_API_KEY) return false;
  const u = await db.prepare('UPDATE plus_users SET welcomed_at = ? WHERE id = ? AND welcomed_at IS NULL RETURNING email, name').bind(new Date().toISOString(), userId).first();
  if (!u) return false;
  const site = `${SITE}/tools/crossword/`;
  const first = String(u.name || '').trim().split(/\s+/)[0];
  const hi = first ? `Hi ${first},` : 'Hi there,';
  const support = supportEmail(env);
  const gift = kind === 'granted';
  const trial = kind === 'trial';
  // Short and personal, in Jared's words. Login links are the only other mail they'll get (and Stripe's receipts).
  const paras = [
    gift
      ? 'You’ve been given Crossword+! Sign in on the crossword page with this email (Google or an email link) and every past puzzle, unlimited My deck crosswords and the weekly bonus puzzles are all yours.'
      : trial
        ? 'Your free Crossword+ trial has started! Every past puzzle, unlimited deck crosswords and the weekly bonus puzzles are all unlocked now.'
        : 'Thank you so much for joining Crossword+! Every past puzzle, unlimited deck crosswords and the weekly bonus puzzles are all unlocked now.',
    trial
      ? `I’ll send you one reminder a few days before the trial ends, so there are no surprises. If you need help with anything, feel free to reach out to ${support}.`
      : `This is the only email you’ll get from me, but if you need help with anything, feel free to reach out to ${support}.`,
  ];
  const text = `${hi}\n\n${paras[0]}\n${site}\n\n${paras[1]}\n\nBest,\nJared`;
  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.6;color:#1f1c18;max-width:520px">
<p>${esc(hi)}</p>
<p>${esc(paras[0])} <a href="${site}">Open the crossword</a></p>
<p>${esc(paras[1]).replace(esc(support), `<a href="mailto:${support}">${esc(support)}</a>`)}</p>
<p>Best,<br>Jared</p></div>`;
  const ok = await sendEmail(env, { to: u.email, subject: gift ? 'You’ve got Crossword+' : trial ? 'Your Crossword+ free trial has started' : 'Thank you for joining Crossword+', text, html });
  if (!ok) await db.prepare('UPDATE plus_users SET welcomed_at = NULL WHERE id = ?').bind(userId).run();   // try again on the next event
  return ok;
}

// A free trial ends in 3 days (Stripe's trial_will_end): what happens next and how to cancel.
// Once per account. The card networks expect a reminder like this before a trial turns into a charge.
export async function sendTrialReminder(env, db, customer, { ends, plan, price }) {
  if (!env.RESEND_API_KEY || !customer) return false;
  const u = await db.prepare('UPDATE plus_users SET trial_reminded_at = ? WHERE stripe_customer = ? AND trial_reminded_at IS NULL RETURNING id, email, name').bind(new Date().toISOString(), customer).first();
  if (!u) return false;
  const site = `${SITE}/tools/crossword/`;
  const first = String(u.name || '').trim().split(/\s+/)[0];
  const hi = first ? `Hi ${first},` : 'Hi there,';
  const support = supportEmail(env);
  const day = ends ? new Date(ends).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }) : 'in a few days';
  const paras = [
    `Just a heads-up: your free Crossword+ trial ends on ${day}. After that, your ${plan === 'year' ? 'yearly' : 'monthly'} plan starts at ${price} a ${plan === 'year' ? 'year' : 'month'} and renews until you cancel.`,
    'Enjoying it? There’s nothing you need to do.',
    `Not for you? Cancel before ${day} from “Manage subscription” on the crossword page (the Crossword+ tab) and you won’t be charged.`,
    `Questions? Just reply or write to ${support}.`,
  ];
  const text = `${hi}\n\n${paras[0]}\n\n${paras[1]}\n\n${paras[2]}\n${site}\n\n${paras[3]}\n\nBest,\nJared`;
  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.6;color:#1f1c18;max-width:520px">
<p>${esc(hi)}</p>
<p>${esc(paras[0])}</p>
<p>${esc(paras[1])}</p>
<p>${esc(paras[2])} <a href="${site}">Open the crossword</a></p>
<p>${esc(paras[3]).replace(esc(support), `<a href="mailto:${support}">${esc(support)}</a>`)}</p>
<p>Best,<br>Jared</p></div>`;
  const ok = await sendEmail(env, { to: u.email, subject: `Your Crossword+ free trial ends ${day}`, text, html });
  if (!ok) await db.prepare('UPDATE plus_users SET trial_reminded_at = NULL WHERE id = ?').bind(u.id).run();   // Stripe retries the webhook
  return ok;
}

// A new account made on /account/ (to sync the trainers) doesn't start the Crossword+ free
// week: it can be started on the crossword page whenever they want it
const weekFor = (env, body) => (body.page === 'account' ? 0 : freeWeekDays(env));

// --- email links ------------------------------------------------------------------------------------
export async function loginEmail(request, env, origin) {
  if (!env.RESEND_API_KEY) throw new HttpError(503, 'Email sign-in isn’t set up yet. Please use Google for now.');
  await limit(request, env, 'plus-mail-ip', 6);
  const body = await readBody(request);
  const email = text(body.email, 254).toLowerCase();
  if (!EMAIL.test(email)) throw new HttpError(400, 'That email doesn’t look right');
  const now = Math.floor(Date.now() / 1000);
  if (!(await bump(env.DB, `plus-mail:${await sha256(email)}`, 3, 3600, now))) throw new HttpError(429, 'We just sent you a link. Check your inbox (and spam), or try again in an hour.');
  const token = randomToken();
  await env.DB.prepare('DELETE FROM plus_logins WHERE expires_at < ?').bind(now).run();
  await env.DB.prepare('INSERT INTO plus_logins (token_hash, email, expires_at) VALUES (?, ?, ?)').bind(await sha256(token), email, now + LOGIN_MINUTES * 60).run();
  // Back to the page they signed in from (one account and session for the whole site)
  const wordle = body.page === 'wordle';
  // /link/ (linking Discord) signs in on the account page, which goes straight on to it
  if (body.page === 'account' || body.page === 'link') return accountEmail(env, email, `${siteFor(origin)}/account/?login=${token}${body.page === 'link' ? '&next=link' : ''}`, now);
  const link = `${siteFor(origin)}/tools/${wordle ? 'wordle' : 'crossword'}/?login=${token}`;
  const ja = body.lang === 'ja';
  const sent = await sendEmail(env, {
    to: email,
    subject: wordle ? (ja ? 'かなWordleのログインリンク' : 'Your Kana Wordle sign-in link') : ja ? 'クロスワード＋のログインリンク' : 'Your Crossword+ sign-in link',
    text: ja
      ? `下のリンクを開くとログインできます（${LOGIN_MINUTES}分間有効）。\n\n${link}\n\n心当たりがなければ、このメールは無視してください。`
      : `Open this link to sign in (it works for ${LOGIN_MINUTES} minutes):\n\n${link}\n\nIf you didn’t ask for this, you can ignore this email.`,
    html: `<p>${ja ? `下のボタンでログインできます（${LOGIN_MINUTES}分間有効）。` : `Sign in${wordle ? '' : ' to Crossword+'} with this button (it works for ${LOGIN_MINUTES} minutes):`}</p>
<p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#1f1c18;color:#fff;text-decoration:none;border-radius:4px">${ja ? 'ログイン' : 'Sign in'}</a></p>
<p style="color:#6b6358;font-size:13px">${ja ? '心当たりがなければ、このメールは無視してください。' : 'If you didn’t ask for this, you can ignore this email.'}</p>`,
  });
  if (!sent) throw mailError(env);
  return { ok: true };
}

// The account page's email has a code as well as the link. Only a hash of the code is kept,
// with the email in it, so a code only works for the address it was sent to.
const codeHash = (env, email, code) => hmacHex(env, `plus-code:${email}:${code}`);
const newCode = () => { const n = new Uint32Array(1); do crypto.getRandomValues(n); while (n[0] >= 4294000000); return String(n[0] % 1000000).padStart(6, '0'); };

async function accountEmail(env, email, link, now) {
  const code = newCode();
  await env.DB.prepare('INSERT OR REPLACE INTO plus_logins (token_hash, email, expires_at) VALUES (?, ?, ?)').bind(await codeHash(env, email, code), email, now + LOGIN_MINUTES * 60).run();
  const sent = await sendEmail(env, {
    to: email,
    subject: `${code} is your jareddesu.com sign-in code`,
    text: `Your sign-in code: ${code}\n\nOr open this link to sign in in your browser:\n${link}\n\nBoth work for ${LOGIN_MINUTES} minutes. If you didn’t ask for this, you can ignore this email.`,
    html: `<p>Your sign-in code for jareddesu.com:</p>
<p style="font-size:30px;font-weight:700;letter-spacing:.18em;margin:14px 0">${code}</p>
<p>Or sign in in your browser:</p>
<p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#1f1c18;color:#fff;text-decoration:none">Sign in</a></p>
<p style="color:#6b6358;font-size:13px">Both work for ${LOGIN_MINUTES} minutes. If you didn’t ask for this, you can ignore this email.</p>`,
  });
  if (!sent) throw mailError(env);
  return { ok: true, code: true };
}

async function verifyCode(env, body) {
  const email = text(body.email, 254).toLowerCase();
  const code = text(body.code, 12).replace(/\s/g, '');
  if (!EMAIL.test(email) || !/^\d{6}$/.test(code)) throw new HttpError(400, 'The code is the six digits from the email');
  const now = Math.floor(Date.now() / 1000);
  // Five tries an hour for each address, from anywhere: a million codes can't be guessed that way
  if (!(await bump(env.DB, `plus-code:${await sha256(email)}`, 5, 3600, now))) throw new HttpError(429, 'Too many tries. Use the link in the email, or try again in an hour.');
  const row = await env.DB.prepare('DELETE FROM plus_logins WHERE token_hash = ? RETURNING email, expires_at').bind(await codeHash(env, email, code)).first();
  if (!row || row.expires_at < now) throw new HttpError(400, 'That code isn’t right, or it has expired.');
  await env.DB.prepare('DELETE FROM plus_logins WHERE email = ?').bind(email).run();      // its link, and any older ones
  const u = await userFor(env.DB, email, {}, weekFor(env, body));
  return { token: await issue(env, u), user: publicUser(env, u) };
}

export async function loginVerify(request, env) {
  await limit(request, env, 'plus-verify', 30);
  const body = await readBody(request);
  if (body.code) return verifyCode(env, body);
  const token = text(body.token, 100);
  if (!/^[A-Za-z0-9_-]{30,60}$/.test(token)) throw new HttpError(400, 'That sign-in link isn’t right');
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare('DELETE FROM plus_logins WHERE token_hash = ? RETURNING email, expires_at').bind(await sha256(token)).first();
  if (!row || row.expires_at < now) throw new HttpError(400, 'That sign-in link has expired or was already used. Ask for a new one.');
  const u = await userFor(env.DB, row.email, {}, weekFor(env, body));
  return { token: await issue(env, u), user: publicUser(env, u) };
}

// --- the signed-in account ---------------------------------------------------------------------
export async function me(request, env) {
  const u = await needUser(request, env);
  return { user: publicUser(env, u) };
}

// Start the free week (an account made before it existed, or one that skipped it).
// Once per account; asking again just returns the account as it is.
export async function startWeek(request, env) {
  const u = await needUser(request, env);
  if (!freeWeekOk(env, u)) return { ok: false, user: publicUser(env, u) };
  const r = await env.DB.prepare('UPDATE plus_users SET free_week_until = ? WHERE id = ? AND free_week_until IS NULL AND stripe_subscription IS NULL AND granted = 0 AND revoked = 0 RETURNING *')
    .bind(weekEnd(freeWeekDays(env)), u.id).first();
  if (!r) return { ok: false, user: publicUser(env, u) };       // two taps at once: the first one started it
  await funnel(env.DB, 'week');
  return { ok: true, user: publicUser(env, r) };
}

export async function logout(request, env) {
  const u = await needUser(request, env);
  await env.DB.prepare('UPDATE plus_users SET session_ver = session_ver + 1 WHERE id = ?').bind(u.id).run();
  return { ok: true };
}

// Deleting your own account from /account/. Same rules as the Sponsor desk's (deletePlus):
// not while a subscription is live, or it would keep charging
export async function deleteMe(request, env) {
  const u = await needUser(request, env);
  const body = await readBody(request);
  if (body.confirm !== true) throw new HttpError(400, 'Please confirm');
  if (u.stripe_subscription && ACTIVE.has(u.status)) throw new HttpError(409, 'You have a Crossword+ subscription. Cancel it first (Manage subscription on the crossword page), then delete the account.');
  return deletePlus(env.DB, u.id);
}

// A past day (data/crossword/puzzles/DATE.json, sealed once it's in the past everywhere), opened for a member
export async function dayArchive(request, env, openSealed, site) {
  const u = await needUser(request, env);
  if (!isMember(u)) return { ok: false, error: 'member' };
  const body = await readBody(request);
  const date = text(body.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'Bad date');
  const res = await fetch(`${site}/data/crossword/puzzles/${date}.json`, { cf: { cacheTtl: 300 } });
  if (!res.ok) throw new HttpError(404, 'No puzzles for that day');
  const f = await res.json();
  return { ok: true, day: f.ct ? await openSealed(env.DB, f) : f };
}

// A sealed bonus puzzle (data/crossword/bonus/ID.json), opened for a member
export async function bonusPuzzle(request, env, openSealed, site) {
  const u = await needUser(request, env);
  if (!isMember(u)) return { ok: false, error: 'member' };
  const body = await readBody(request);
  const id = text(body.id, 20);
  if (!/^bonus-\d{3,}$/.test(id)) throw new HttpError(400, 'Bad puzzle ID');
  const res = await fetch(`${site}/data/crossword/bonus/${id}.json`, { cf: { cacheTtl: 300 } });
  if (!res.ok) throw new HttpError(404, 'No such puzzle');
  return { ok: true, puzzle: await openSealed(env.DB, await res.json()) };
}

// --- Sponsor desk -------------------------------------------------------------------------------
export async function listPlus(db) {
  const { results } = await db.prepare('SELECT u.*, p.site_name, p.site_games, p.site_hidden, p.site_id, p.profile_on, p.profile_games, p.pics_held, (SELECT COUNT(*) FROM profile_reports x WHERE x.user_id = u.id) AS reports, (SELECT group_concat(DISTINCT reason) FROM profile_reports x WHERE x.user_id = u.id) AS reasons FROM plus_users u LEFT JOIN board_profiles p ON p.user_id = u.id ORDER BY u.created_at DESC').all();
  return {
    users: results.map((r) => ({
      id: r.id, email: r.email, name: r.name, google: Boolean(r.google_sub), created_at: r.created_at, last_login: r.last_login,
      granted: Boolean(r.granted), grant_note: r.grant_note, revoked: Boolean(r.revoked), paid: Boolean(r.stripe_subscription),
      status: r.status, plan: r.plan, period_end: r.period_end, member: isMember(r),
      checkout: Boolean(r.stripe_customer),     // has a Stripe customer: opened the payment form at least once
      free_week_until: r.free_week_until || null, in_week: inFreeWeek(r),
      board_name: r.site_games ? r.site_name : null, board_hidden: Boolean(r.site_hidden),
      profile: r.profile_games != null ? { id: r.site_id, name: r.site_name, on: Boolean(r.profile_on), held: Boolean(r.pics_held), reports: r.reports, reasons: r.reasons } : null,
    })),
  };
}

// Free access for an email (testers, friends): works as soon as they sign in with it
export async function grantPlus(env, db, body) {
  const email = text(body && body.email, 254).toLowerCase();
  if (!EMAIL.test(email)) throw new HttpError(400, 'That email doesn’t look right');
  const u = await userFor(db, email);
  await db.prepare('UPDATE plus_users SET granted = 1, revoked = 0, grant_note = ? WHERE id = ?').bind(text(body.note, 120) || null, u.id).run();
  // A paying member already got their welcome; anyone else gets the "you've got Crossword+" one
  const emailed = await sendWelcome(env, db, u.id, 'granted');
  return { ok: true, id: u.id, emailed };
}

export async function updatePlus(db, id, body) {
  if (!isUuid(id)) throw new HttpError(400, 'Bad account ID');
  if (body && 'boardHidden' in body) { await setHidden(db, id, body.boardHidden); return { ok: true }; }
  if (body && 'profile' in body) { await reviewProfile(db, id, body.profile); return { ok: true }; }
  const sets = [];
  const vals = [];
  if (body && 'revoked' in body) { sets.push('revoked = ?'); vals.push(body.revoked ? 1 : 0); }
  if (body && 'granted' in body) { sets.push('granted = ?'); vals.push(body.granted ? 1 : 0); }
  if (body && body.signOut) sets.push('session_ver = session_ver + 1');
  if (!sets.length) throw new HttpError(400, 'Nothing to change');
  const r = await db.prepare(`UPDATE plus_users SET ${sets.join(', ')} WHERE id = ? RETURNING id`).bind(...vals, id).first();
  if (!r) throw new HttpError(404, 'No such account');
  return { ok: true };
}

// Deleting an account: it, its saved progress (every game), its free-puzzle count, its leaderboard
// profile and results, and any open sign-in links. Not while it has a live Stripe
// subscription (cancel that in Stripe first, or it would keep charging an account that's gone).
export async function deletePlus(db, id) {
  if (!isUuid(id)) throw new HttpError(400, 'Bad account ID');
  const u = await db.prepare('SELECT id, email, status, stripe_subscription FROM plus_users WHERE id = ?').bind(id).first();
  if (!u) throw new HttpError(404, 'No such account');
  if (u.stripe_subscription && ACTIVE.has(u.status)) throw new HttpError(409, 'This account has a live subscription. Cancel it in Stripe first, then delete the account.');
  await db.batch([
    db.prepare('DELETE FROM plus_saves WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM tool_saves WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM plus_deck_uses WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM game_results WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM board_stats WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM profile_media_parts WHERE id IN (SELECT id FROM profile_media WHERE user_id = ?)').bind(id),
    db.prepare('DELETE FROM profile_media WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM profile_reports WHERE user_id = ? OR reporter = ?').bind(id, id),
    db.prepare('DELETE FROM board_follows WHERE follower = ? OR followed = ?').bind(id, id),
    // Its linked Discord account's Activity results, then the profile (with the Discord data)
    ...['activity_finishes', 'activity_progress', 'activity_launches'].map((t) => db.prepare(`DELETE FROM ${t} WHERE discord_id IN (SELECT discord_id FROM board_profiles WHERE user_id = ? AND discord_id IS NOT NULL)`).bind(id)),
    db.prepare('DELETE FROM board_profiles WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM plus_logins WHERE email = ?').bind(u.email),
    db.prepare('DELETE FROM plus_users WHERE id = ?').bind(id),
  ]);
  await forget(db);
  return { ok: true };
}
