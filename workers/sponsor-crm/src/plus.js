// plus.js — accounts on the site: signing in, and what an account has.
//
// An account is an email. People sign in either way (both optional, same account):
//   - Sign in with Google: the page gets an ID token from Google and sends it
//     here; it's checked against Google's keys (GOOGLE_CLIENT_ID).
//   - Email link: a one-time link sent with Resend (RESEND_API_KEY), good for
//     20 minutes.
// Signing in returns a session token the page keeps (the site and this Worker
// are on different domains, so it's sent as a header, not a cookie).
//
// Everything on the site is free, with or without an account. Supporting it is optional
// (stripe.js): someone who has supported once sees no ads, for good, and while they support
// monthly they also get the extra profile looks (profile-site.js). The names here still say
// "plus" from when some of it was paid; renaming the routes and tables would only break
// pages people have open.
//
//   GET  /public/plus/info                           what's set up (support open, Google, email links, smallest amount)
//   POST /public/plus/login/google  { credential }   → { token, user }
//   POST /public/plus/login/email   { email }        → { ok } (sends the link)
//   POST /public/plus/login/verify  { token }        → { token, user }  (from the link)
//                                   { email, code }  the same with the six-digit code from the email: links
//                                                    open in Safari, never in an app on the Home Screen
//   POST /public/plus/delete        { confirm: true }  delete this account and everything saved for it
//   POST /public/plus/me            {}               → { user }
//   POST /public/plus/logout        {}               signs this account out everywhere
//   GET  /api/plus                                   every account, for the Sponsor desk's Users tab (signed in)
//   POST /api/plus                  { email, note }  make an email a supporter, free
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
import { googleClaims } from './google.js';

const SESSION_DAYS = 90;
const LOGIN_MINUTES = 20;
const EMAIL = /^[^\s@<>"]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
const ACTIVE = new Set(['active', 'trialing', 'past_due']);    // past_due: Stripe is still retrying the card
const SITE = 'https://www.jareddesu.com';

// Supporting every month right now: a live subscription (an old Crossword+ one counts), or given in the desk
export const isMonthly = (u) => Boolean(u) && !u.revoked && (Boolean(u.granted) || ACTIVE.has(u.status));
// Has supported at least once, or is doing it now: sees no ads
export const isSupporter = (u) => isMonthly(u) || (Boolean(u) && !u.revoked && Boolean(u.supporter_since));
// Links back to the page (email sign-in, Stripe): local testing and the staging site get their own
export const STAGING = 'https://staging.jareddesu.com';
export const siteFor = (origin) => (origin && (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) || origin === STAGING) ? origin : SITE);

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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

// --- the funnel (Sponsor desk → Users) ---------------------------------------------------------
// One counter per step per day; never fails what it's counting.
// offer: saw the ask to support; plan: pressed Continue with an amount (signed in or not), so the
// desk can show how many give up between that and the payment form (signing in).
export const FUNNEL = ['visit', 'solve', 'account', 'offer', 'plan', 'checkout', 'paid'];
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

// The account for an email (made on first sign-in)
async function userFor(db, email, extra = {}) {
  email = email.toLowerCase();
  let u = await db.prepare('SELECT * FROM plus_users WHERE email = ?').bind(email).first();
  if (!u) {
    u = { id: crypto.randomUUID(), email, name: extra.name || null, google_sub: extra.google_sub || null, session_ver: 1 };
    await db.prepare('INSERT INTO plus_users (id, email, name, google_sub, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(u.id, email, u.name, u.google_sub, new Date().toISOString()).run();
    await funnel(db, 'account');
    return u;
  }
  if ((extra.google_sub && !u.google_sub) || (extra.name && !u.name)) {
    await db.prepare('UPDATE plus_users SET google_sub = COALESCE(google_sub, ?), name = COALESCE(name, ?) WHERE id = ?').bind(extra.google_sub || null, extra.name || null, u.id).run();
    u = { ...u, google_sub: u.google_sub || extra.google_sub, name: u.name || extra.name };
  }
  return u;
}

// member is what pages from before call a supporter; they're only cached for a few minutes
export function publicUser(env, u) {
  const supporter = isSupporter(u), live = ACTIVE.has(u.status);
  return {
    email: u.email, name: u.name || null, google: Boolean(u.google_sub),
    supporter, member: supporter, since: u.supporter_since || null, monthly: isMonthly(u), granted: Boolean(u.granted) && !u.revoked,
    // Their monthly support, while there is one: cents, the next payment (or the last day), and whether it's stopping
    paying: live && !u.revoked, amount: live ? u.sub_amount || null : null, renews: live ? u.period_end || null : null, ends: live && Boolean(u.sub_ends), status: u.status || null,
    old: live && u.sub_kind !== 'support',           // a Crossword+ subscription from when it was sold
    billing: Boolean(u.stripe_customer),             // Stripe has receipts to show them
  };
}

// --- Google ----------------------------------------------------------------------------------------
export async function loginGoogle(request, env) {
  if (!env.GOOGLE_CLIENT_ID) throw new HttpError(503, 'Google sign-in isn’t set up');
  await limit(request, env, 'plus-g', 30);
  const body = await readBody(request);
  const claims = await googleClaims(env, body.credential);
  // The same Google account keeps its account even if its email changes
  let u = await env.DB.prepare('SELECT * FROM plus_users WHERE google_sub = ?').bind(String(claims.sub)).first();
  if (!u) u = await userFor(env.DB, claims.email, { google_sub: String(claims.sub), name: claims.given_name || null });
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

// The one thank-you email: the first time someone supports, or when the desk makes them a
// supporter. Claimed in the database first, so two webhooks arriving together can't both send it.
export async function sendThanks(env, db, userId, kind = 'once') {
  if (!env.RESEND_API_KEY) return false;
  const u = await db.prepare('UPDATE plus_users SET thanked_at = ? WHERE id = ? AND thanked_at IS NULL RETURNING email, name').bind(new Date().toISOString(), userId).first();
  if (!u) return false;
  const site = `${SITE}/account/`;
  const first = String(u.name || '').trim().split(/\s+/)[0];
  const hi = first ? `Hi ${first},` : 'Hi there,';
  const support = supportEmail(env);
  const what = {
    once: 'Thank you so much for supporting the site! Ads are off for you from now on, on every device where you’re signed in.',
    month: 'Thank you so much for supporting the site every month! Ads are off for you, and the extra looks for your profile are open. You can stop anytime from your account page.',
    granted: 'I’ve made you a supporter of the site! Sign in with this email and ads are off for you, and the extra looks for your profile are open.',
  }[kind];
  const last = `This is the only email you’ll get from me about it, apart from Stripe’s receipts. If you need help with anything, feel free to reach out to ${support}.`;
  const text = `${hi}\n\n${what}\n${site}\n\n${last}\n\nBest,\nJared`;
  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.6;color:#1f1c18;max-width:520px">
<p>${esc(hi)}</p>
<p>${esc(what)} <a href="${site}">Open your account</a></p>
<p>${esc(last).replace(esc(support), `<a href="mailto:${support}">${esc(support)}</a>`)}</p>
<p>Best,<br>Jared</p></div>`;
  const ok = await sendEmail(env, { to: u.email, subject: kind === 'granted' ? 'You’re a supporter of jareddesu.com' : 'Thank you for supporting jareddesu.com', text, html });
  if (!ok) await db.prepare('UPDATE plus_users SET thanked_at = NULL WHERE id = ?').bind(userId).run();   // try again on the next event
  return ok;
}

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
  if (body.page === 'support') return accountEmail(env, email, `${siteFor(origin)}/support/?login=${token}`, now);
  if (body.page === 'account' || body.page === 'link') return accountEmail(env, email, `${siteFor(origin)}/account/?login=${token}${body.page === 'link' ? '&next=link' : ''}`, now);
  const link = `${siteFor(origin)}/tools/${wordle ? 'wordle' : 'crossword'}/?login=${token}`;
  const ja = body.lang === 'ja';
  const sent = await sendEmail(env, {
    to: email,
    subject: ja ? 'jareddesu.comのログインリンク' : 'Your jareddesu.com sign-in link',
    text: ja
      ? `下のリンクを開くとログインできます（${LOGIN_MINUTES}分間有効）。\n\n${link}\n\n心当たりがなければ、このメールは無視してください。`
      : `Open this link to sign in (it works for ${LOGIN_MINUTES} minutes):\n\n${link}\n\nIf you didn’t ask for this, you can ignore this email.`,
    html: `<p>${ja ? `下のボタンでログインできます（${LOGIN_MINUTES}分間有効）。` : `Sign in with this button (it works for ${LOGIN_MINUTES} minutes):`}</p>
<p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#1f1c18;color:#fff;text-decoration:none;border-radius:4px">${ja ? 'ログイン' : 'Sign in'}</a></p>
<p style="color:#6b6358;font-size:13px">${ja ? '心当たりがなければ、このメールは無視してください。' : 'If you didn’t ask for this, you can ignore this email.'}</p>`,
  });
  if (!sent) throw mailError(env);
  return { ok: true };
}

// The account and support pages' email has a code as well as the link. Only a hash of the code is kept,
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
  const u = await userFor(env.DB, email);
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
  const u = await userFor(env.DB, row.email);
  return { token: await issue(env, u), user: publicUser(env, u) };
}

// --- the signed-in account ---------------------------------------------------------------------
export async function me(request, env) {
  const u = await needUser(request, env);
  return { user: publicUser(env, u) };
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
  if (u.stripe_subscription && ACTIVE.has(u.status)) throw new HttpError(409, 'You support the site every month. Stop that first (Manage, on this page), then delete the account.');
  return deletePlus(env.DB, u.id);
}

// --- Sponsor desk -------------------------------------------------------------------------------
// active_at: the last time an account signed in, saved progress (a page only saves when something
// changed) or finished a daily puzzle this past month (that covers playing inside Discord). There is
// no record of page visits, so someone who only looked around since then doesn't show as active.
export async function listPlus(db) {
  const since = new Date(Date.now() - 32 * 86400000).toISOString().slice(0, 10);     // keeps the read to a month of results
  const seen = await db.prepare(`SELECT user_id, MAX(at) AS at FROM (
      SELECT user_id, updated_at AS at FROM plus_saves
      UNION ALL SELECT user_id, updated_at FROM tool_saves
      UNION ALL SELECT user_id, solved_at FROM game_results WHERE game IN ('crossword', 'wordle') AND day >= ?
    ) GROUP BY user_id`).bind(since).all();
  const saved = new Map(seen.results.map((r) => [r.user_id, r.at]));
  const { results } = await db.prepare('SELECT u.*, p.site_name, p.site_games, p.site_hidden, p.site_id, p.profile_on, p.profile_games, p.pics_held, p.discord_id, p.opt_in, (SELECT COUNT(*) FROM profile_reports x WHERE x.user_id = u.id) AS reports, (SELECT group_concat(DISTINCT reason) FROM profile_reports x WHERE x.user_id = u.id) AS reasons, (SELECT COUNT(*) FROM support_payments s WHERE s.user_id = u.id AND s.refunded = 0) AS once_n, (SELECT SUM(amount) FROM support_payments s WHERE s.user_id = u.id AND s.refunded = 0) AS once_total FROM plus_users u LEFT JOIN board_profiles p ON p.user_id = u.id ORDER BY u.created_at DESC').all();
  return {
    users: results.map((r) => ({
      id: r.id, email: r.email, name: r.name, google: Boolean(r.google_sub), created_at: r.created_at, last_login: r.last_login,
      active_at: [r.last_login, saved.get(r.id)].filter(Boolean).sort().pop() || null,
      discord: Boolean(r.discord_id), discord_board: Boolean(r.opt_in),
      granted: Boolean(r.granted), grant_note: r.grant_note, revoked: Boolean(r.revoked),
      supporter: isSupporter(r), since: r.supporter_since || null,
      // Monthly: old is a Crossword+ subscription from when that was sold (month or year)
      sub: r.stripe_subscription ? { live: ACTIVE.has(r.status), status: r.status, old: r.sub_kind !== 'support', plan: r.plan, amount: r.sub_amount, period_end: r.period_end, ends: Boolean(r.sub_ends) } : null,
      once: { n: r.once_n, total: r.once_total || 0 },
      checkout: Boolean(r.stripe_customer),     // has a Stripe customer: opened the payment form at least once
      board_name: r.site_games ? r.site_name : null, board_hidden: Boolean(r.site_hidden),
      profile: r.profile_games != null ? { id: r.site_id, name: r.site_name, on: Boolean(r.profile_on), held: Boolean(r.pics_held), reports: r.reports, reasons: r.reasons } : null,
    })),
  };
}

// Make an email a supporter, free (testers, friends): works as soon as they sign in with it
export async function grantPlus(env, db, body) {
  const email = text(body && body.email, 254).toLowerCase();
  if (!EMAIL.test(email)) throw new HttpError(400, 'That email doesn’t look right');
  const u = await userFor(db, email);
  await db.prepare('UPDATE plus_users SET granted = 1, revoked = 0, grant_note = ? WHERE id = ?').bind(text(body.note, 120) || null, u.id).run();
  const emailed = await sendThanks(env, db, u.id, 'granted');      // only if they haven't had a thank-you yet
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

// Deleting an account: it, its saved progress (every game), its leaderboard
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
    db.prepare('DELETE FROM support_payments WHERE user_id = ?').bind(id),      // Stripe keeps the real record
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
