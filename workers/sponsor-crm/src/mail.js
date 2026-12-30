// mail.js: Gmail inside the desk. Reads the business inbox when a page asks, and sends one plain-text
// email when Jared presses Send. Nothing is sent any other way, and no email text is kept here.
//
//   GET  /api/mail                    who's waiting: the last six weeks of the inbox, newest first
//   GET  /api/mail/thread/:id         one conversation, as text
//   POST /api/mail/send               { key, thread | deal_id, to, subject, text }: one email, once per key
//   POST /api/mail/done               { thread, message, undo? }: this one needs no answer
//   POST /api/mail/connect            → { url }: Google's own page, where he allows reading and sending
//   POST /api/mail/disconnect         forgets the key, and tells Google
//   GET  /mail/callback               Google comes back here
//
// Off until GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET are set (docs/studio-inbox.md). Google's key for the
// mailbox is kept encrypted with a key made from CRM_SESSION_KEY, and only the owner's address may connect.

import { HttpError, getSetting } from './data.js';
import { b64url, fromB64url } from './auth.js';
import { sign, open, hash } from './owner.js';
import { logEmail } from './claude.js';
import { isUuid, normalizeDomain } from '../../../scripts/manage/schema.js';

const SCOPES = 'openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const QUERY = 'in:inbox newer_than:45d -category:promotions -category:social -category:forums';
const MAX_THREADS = 25;                 // each one is a request, and a free Worker gets 50
const MAX_TEXT = 12000;
const enc = new TextEncoder(), dec = new TextDecoder();
const nowIso = () => new Date().toISOString();
const seconds = () => Math.floor(Date.now() / 1000);
const id = (v) => (/^[\w-]{1,64}$/.test(String(v || '')) ? String(v) : null);

export const mailReady = (env) => Boolean(env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.DESK_OWNER_EMAIL);
const redirect = (env) => `${env.PUBLIC_ORIGIN}/mail/callback`;

// --- Connecting ----------------------------------------------------------------------------------------
async function box(env) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`desk:mail:${env.CRM_SESSION_KEY}`));
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
async function keep(env, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await box(env), enc.encode(value));
  return { iv: b64url(iv), ct: b64url(ct) };
}
async function unkeep(env, saved) {
  try { return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(saved.iv) }, await box(env), fromB64url(saved.ct))); } catch { return null; }
}
const save = (db, value) => db.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('mail_link', ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(JSON.stringify(value), nowIso()).run();
const linkOf = (db) => getSetting(db, 'mail_link', null);

const secretFor = async (env, state) => (await sign(env, 'mail-pkce', state)).split('.').pop();
export async function connect(env) {
  if (!mailReady(env)) throw new HttpError(503, 'Gmail isn’t set up on the server yet');
  const state = await sign(env, 'mail', `${seconds() + 600}.${b64url(crypto.getRandomValues(new Uint8Array(18)))}`);
  const q = new URLSearchParams({
    client_id: env.GMAIL_CLIENT_ID, redirect_uri: redirect(env), response_type: 'code', scope: SCOPES, state, access_type: 'offline', prompt: 'consent',
    include_granted_scopes: 'false', login_hint: env.DESK_OWNER_EMAIL, code_challenge: await hash(await secretFor(env, state)), code_challenge_method: 'S256',
  });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` };
}

async function token(env, params) {
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: env.GMAIL_CLIENT_ID, client_secret: env.GMAIL_CLIENT_SECRET, ...params }) });
  const out = await res.json().catch(() => ({}));
  return res.ok ? out : { error: out.error || `status ${res.status}` };
}

// The page he lands on after Google. It says what happened in one word and goes back to the desk
export async function callback(env, url) {
  const back = (word) => new Response(null, { status: 302, headers: { Location: `${env.DESK_SITE}/desk/#/studio?at=mail&gmail=${word}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  if (!mailReady(env)) return back('off');
  const state = url.searchParams.get('state'); const good = await open(env, 'mail', state);
  if (!good || !(Number(good.split('.')[0]) > seconds())) return back('late');
  const code = url.searchParams.get('code');
  if (!code) return back('no');
  const t = await token(env, { grant_type: 'authorization_code', code, redirect_uri: redirect(env), code_verifier: await secretFor(env, state) });
  if (t.error || !t.refresh_token) return back('no');
  const scopes = String(t.scope || '').split(' ');
  if (!SCOPES.split(' ').slice(2).every((s) => scopes.includes(s))) return back('part');
  const me = await fetch(`${GMAIL}/profile`, { headers: { Authorization: `Bearer ${t.access_token}` } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!me || String(me.emailAddress).toLowerCase() !== String(env.DESK_OWNER_EMAIL).toLowerCase()) {
    await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: t.refresh_token }) }).catch(() => {});
    return back('other');
  }
  await save(env.DB, { address: me.emailAddress, since: nowIso(), key: await keep(env, t.refresh_token) });
  return back('yes');
}

export async function disconnect(env) {
  const l = await linkOf(env.DB); const key = l && l.key && (await unkeep(env, l.key));
  await env.DB.prepare("DELETE FROM settings WHERE key = 'mail_link'").run();
  if (key) await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: key }) }).catch(() => {});
  return { connected: false };
}

const live = new Map();                 // access tokens last an hour; this Worker may keep one for less
async function access(env) {
  const l = await linkOf(env.DB);
  if (!l) throw new HttpError(409, 'Gmail isn’t connected');
  const had = live.get(l.key.ct);
  if (had && had.until > Date.now()) return had.token;
  const refresh = await unkeep(env, l.key);
  const t = refresh ? await token(env, { grant_type: 'refresh_token', refresh_token: refresh }) : { error: 'invalid_grant' };
  if (t.error === 'invalid_grant') { await env.DB.prepare("DELETE FROM settings WHERE key = 'mail_link'").run(); throw new HttpError(409, 'Google ended the connection. Connect Gmail again.'); }
  if (t.error) throw new HttpError(502, 'Couldn’t reach Google');
  live.clear(); live.set(l.key.ct, { token: t.access_token, until: Date.now() + Math.max(60, (t.expires_in || 3600) - 300) * 1000 });
  return t.access_token;
}
async function gmail(env, path, init = {}) {
  const res = await fetch(`${GMAIL}/${path}`, { ...init, headers: { Authorization: `Bearer ${await access(env)}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (res.status === 404) throw new HttpError(404, 'That email is gone');
  if (res.status === 429) throw new HttpError(429, 'Gmail is busy. Try again in a minute.');
  if (!res.ok) throw new HttpError(502, `Gmail said no (${res.status})`);
  return res.json();
}

// --- Reading -------------------------------------------------------------------------------------------
const head = (m, name) => ((m.payload && m.payload.headers) || []).find((h) => h.name.toLowerCase() === name)?.value || '';
export function address(s) {
  const text = String(s || '').trim(); const at = /<([^<>\s]+@[^<>\s]+)>\s*$/.exec(text);
  const email = (at ? at[1] : /[^\s<>,;"]+@[^\s<>,;"]+/.exec(text)?.[0] || '').toLowerCase();
  return { email, name: (at ? text.slice(0, at.index) : '').trim().replace(/^"|"$/g, '') || email };
}
// Splits a To or Cc line; a comma inside a quoted name doesn't count
export const addresses = (s) => (String(s || '').match(/(?:"[^"]*"|[^,"])+/g) || []).map(address).filter((a) => a.email);
const bulk = (m) => Boolean(head(m, 'list-unsubscribe') || head(m, 'list-id') || /^(bulk|list|junk)$/i.test(head(m, 'precedence')) || /(^|[.\-_+])(no-?reply|do-?not-?reply|notifications?|mailer-daemon|postmaster)([.\-_+@]|$)/i.test(address(head(m, 'from')).email));

const decode = (data) => { try { return dec.decode(fromB64url(data)); } catch { return ''; } };
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…', bull: '•', yen: '¥', euro: '€', pound: '£' };
export function plain(html) {
  return String(html || '').replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s*\n\s*/g, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<li\b[^>]*>/gi, '\n• ').replace(/<\/(p|div|tr|h[1-6]|li|table|blockquote)\s*>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, c) => { if (c[0] !== '#') return NAMED[c.toLowerCase()] ?? m; const n = /^#x/i.test(c) ? parseInt(c.slice(2), 16) : Number(c.slice(1)); try { return String.fromCodePoint(n); } catch { return ''; } })
    .replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
// What they wrote this time, without the older mail quoted under it
export function own(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const cut = lines.findIndex((l, i) => i > 0 && (/^\s*-{2,}\s*(original message|forwarded message)/i.test(l) || (/^\s*On .{6,200}$/.test(l) && (/wrote:\s*$/.test(l) || /wrote:\s*$/.test(lines[i + 1] || ''))) || (/^\s*From: .+@/.test(l) && /^\s*(Sent|Date|To|Subject): /.test(lines[i + 1] || ''))));
  const kept = (cut > 0 ? lines.slice(0, cut) : lines).filter((l) => !/^\s*>/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return kept || String(text || '').trim();
}
function parts(payload) {
  let text = '', html = ''; const files = [];
  const walk = (p) => {
    if (!p) return;
    if (p.filename) files.push(String(p.filename).slice(0, 120));
    else if (p.mimeType === 'text/plain' && p.body && p.body.data) text += decode(p.body.data);
    else if (p.mimeType === 'text/html' && p.body && p.body.data) html += decode(p.body.data);
    (p.parts || []).forEach(walk);
  };
  walk(payload);
  return { text: text.trim() ? text : plain(html), files };
}

async function known(db) {
  const [domains, contacts, deals] = (await db.batch([
    db.prepare('SELECT domain, company_id FROM company_domains'), db.prepare('SELECT email, company_id FROM contacts WHERE archived = 0 AND email IS NOT NULL'),
    db.prepare("SELECT id, company_id, stage, updated_at FROM deals WHERE archived = 0 ORDER BY CASE WHEN stage IN ('Paid', 'Lost', 'No reply') THEN 1 ELSE 0 END, updated_at DESC"),
  ])).map((r) => r.results);
  const byDomain = new Map(domains.map((d) => [d.domain, d.company_id])), byEmail = new Map(contacts.map((c) => [c.email.toLowerCase(), c.company_id]));
  return { company: (email) => byEmail.get(email) || byDomain.get(normalizeDomain(email)) || null, deal: (company) => (company && deals.find((d) => d.company_id === company)?.id) || null };
}

const mineIs = (env) => { const me = String(env.DESK_OWNER_EMAIL).toLowerCase(); return (m) => (m.labelIds || []).includes('SENT') || address(head(m, 'from')).email === me; };
function summary(env, t, who, done) {
  const mine = mineIs(env); const list = (t.messages || []).filter((m) => !(m.labelIds || []).some((l) => l === 'DRAFT' || l === 'TRASH' || l === 'SPAM'));
  if (!list.length) return null;
  const last = list[list.length - 1]; const theirs = [...list].reverse().find((m) => !mine(m));
  const other = theirs ? address(head(theirs, 'from')) : addresses(head(last, 'to'))[0] || { email: '', name: '' };
  const company = who.company(other.email);
  const turn = mine(last) ? 'them' : done.get(t.id) === last.id ? 'done' : !company && bulk(last) ? 'info' : 'you';
  return {
    id: t.id, last: last.id, subject: head(last, 'subject').slice(0, 300) || '(no subject)', from: other, company_id: company, deal_id: who.deal(company), turn,
    at: new Date(Number(last.internalDate) || Date.now()).toISOString(), snippet: plain(last.snippet).slice(0, 200), count: list.length, unread: list.some((m) => (m.labelIds || []).includes('UNREAD')),
  };
}

export async function listMail(env) {
  const db = env.DB; const l = await linkOf(db);
  if (!l) return { ready: mailReady(env), connected: false, threads: [] };
  const found = (await gmail(env, `threads?${new URLSearchParams({ q: QUERY, maxResults: String(MAX_THREADS) })}`)).threads || [];
  const fields = 'format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=List-Unsubscribe&metadataHeaders=List-Id&metadataHeaders=Precedence';
  const [who, doneRows, ...threads] = await Promise.all([known(db), db.prepare('SELECT thread_id, message_id FROM mail_done').all(), ...found.map((t) => gmail(env, `threads/${t.id}?${fields}`).catch(() => null))]);
  const done = new Map(doneRows.results.map((r) => [r.thread_id, r.message_id]));
  return { ready: true, connected: true, address: l.address, threads: threads.filter(Boolean).map((t) => summary(env, t, who, done)).filter(Boolean).sort((a, b) => b.at.localeCompare(a.at)) };
}

// One conversation and where an answer goes: back to the address their last email came from
export async function readThread(env, raw) {
  const tid = id(raw); if (!tid) throw new HttpError(400, 'Bad ID');
  const t = await gmail(env, `threads/${tid}?format=full`); const db = env.DB;
  const [who, d] = await Promise.all([known(db), db.prepare('SELECT message_id FROM mail_done WHERE thread_id = ?').bind(tid).first()]);
  const sum = summary(env, t, who, new Map(d ? [[tid, d.message_id]] : []));
  if (!sum) throw new HttpError(404, 'That email is gone');
  const mine = mineIs(env); const list = t.messages.filter((m) => !(m.labelIds || []).some((x) => x === 'DRAFT' || x === 'TRASH' || x === 'SPAM'));
  const last = list[list.length - 1]; const theirs = [...list].reverse().find((m) => !mine(m));
  const to = theirs ? address(head(theirs, 'from')) : addresses(head(last, 'to'))[0];
  const asked = theirs && addresses(head(theirs, 'reply-to'))[0]; const cc = theirs ? [...addresses(head(theirs, 'to')), ...addresses(head(theirs, 'cc'))] : [];
  const me = String(env.DESK_OWNER_EMAIL).toLowerCase();
  return {
    ...sum,
    messages: list.map((m) => { const p = parts(m.payload); const text = own(p.text); return { id: m.id, mine: mine(m), from: address(head(m, 'from')), at: new Date(Number(m.internalDate) || 0).toISOString(), text: text.slice(0, MAX_TEXT), cut: text.length > MAX_TEXT, files: p.files }; }),
    reply: {
      to: to ? to.email : '', subject: `Re: ${sum.subject.replace(/^(\s*re:\s*)+/i, '')}`,
      also: [...new Set(cc.map((a) => a.email).filter((e) => e !== me && to && e !== to.email))],     // copied on theirs; an answer goes to the sender alone
      asks: asked && to && asked.email !== to.email ? asked.email : null,                              // they want answers somewhere else: said, never followed
      refs: [head(last, 'references'), head(last, 'message-id')].filter(Boolean).join(' ').slice(-1500), parent: head(last, 'message-id'),
    },
  };
}

export async function markDone(env, body) {
  const thread = id(body && body.thread), message = id(body && body.message);
  if (!thread || !message) throw new HttpError(400, 'Which email?');
  if (body.undo) await env.DB.prepare('DELETE FROM mail_done WHERE thread_id = ?').bind(thread).run();
  else await env.DB.prepare('INSERT INTO mail_done (thread_id, message_id, at) VALUES (?, ?, ?) ON CONFLICT (thread_id) DO UPDATE SET message_id = excluded.message_id, at = excluded.at').bind(thread, message, nowIso()).run();
  return { thread, done: !body.undo };
}

// --- Sending -------------------------------------------------------------------------------------------
const line = (s) => String(s || '').replace(/[\r\n\0]+/g, ' ').trim();
const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 8000) s += String.fromCharCode(...bytes.subarray(i, i + 8000)); return btoa(s); };
// A header with anything but plain letters goes as encoded words, each short enough for the standard
function word(s) {
  const text = line(s); if (/^[\x20-\x7e]*$/.test(text)) return text;
  const out = []; let now = '';
  for (const ch of text) { if (enc.encode(now + ch).length > 39) { out.push(now); now = ''; } now += ch; }
  if (now) out.push(now);
  return out.map((x) => `=?UTF-8?B?${base64(enc.encode(x))}?=`).join('\r\n ');
}
export function mime({ to, subject, text, parent, refs }) {
  const body = base64(enc.encode(String(text).replace(/\r?\n/g, '\r\n'))).replace(/.{76}/g, '$&\r\n');
  return [`To: ${line(to)}`, `Subject: ${word(subject)}`, ...(parent ? [`In-Reply-To: ${line(parent)}`, `References: ${line(refs || parent)}`] : []), 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', body].join('\r\n');
}

// Checks what the page asked for against what the desk and Gmail know, then sends. `post` is Gmail, or the
// pretend one on staging. The key is written down first: a second press, or a retry, finds it and stops
export async function sendMail(env, body, { read = readThread, post = null } = {}) {
  const db = env.DB; const key = /^[\w-]{16,64}$/.test(String((body && body.key) || '')) ? body.key : null;
  const text = String((body && body.text) || '').replace(/\0/g, '').trim(); const to = String((body && body.to) || '').trim().toLowerCase();
  if (!key) throw new HttpError(400, 'Press Send again');
  if (!text) throw new HttpError(400, 'The email is empty');
  if (text.length > 20000) throw new HttpError(400, 'That’s too long for one email');
  if (/\[[^\]\n]{2,}\]|\{\{/.test(text)) throw new HttpError(400, 'There’s still a blank to fill in');
  let thread = null, deal = null, company = null, subject = line(body.subject).slice(0, 300);
  if (body.thread) {
    thread = await read(env, body.thread);
    if (!to || to !== thread.reply.to) throw new HttpError(409, 'The address changed. Open the email again.');
    if (thread.last !== body.last) throw new HttpError(409, 'A new email came in. Read it before you answer.');
    subject = thread.reply.subject; company = thread.company_id; deal = thread.deal_id;
  } else {
    if (!isUuid(body.deal_id)) throw new HttpError(400, 'Which deal is it for?');
    const d = await db.prepare('SELECT id, company_id FROM deals WHERE id = ? AND archived = 0').bind(body.deal_id).first();
    if (!d) throw new HttpError(404, 'That deal is gone');
    if (!(await db.prepare('SELECT 1 FROM contacts WHERE company_id = ? AND archived = 0 AND lower(email) = ?').bind(d.company_id, to).first())) throw new HttpError(400, 'Add that address to the company’s contacts first');
    if (!subject) throw new HttpError(400, 'Add a subject');
    deal = d.id; company = d.company_id;
  }
  const first = await db.prepare("INSERT OR IGNORE INTO mail_sent (key, status, thread_id, answers, company_id, deal_id, at) VALUES (?, 'sending', ?, ?, ?, ?, ?)")
    .bind(key, thread && thread.id, thread && thread.turn === 'you' ? thread.last : null, company, deal, nowIso()).run();
  if (!first.meta.changes) {
    const had = await db.prepare('SELECT status FROM mail_sent WHERE key = ?').bind(key).first();
    if (had.status === 'sent') return { sent: true, already: true };
    throw new HttpError(409, 'This may have gone out already. Check Sent in Gmail before you try again.');
  }
  const raw = mime({ to, subject, text, parent: thread && thread.reply.parent, refs: thread && thread.reply.refs });
  let sent;
  try {
    sent = post ? await post({ to, subject, text, thread }) : await deliver(env, { raw: b64url(enc.encode(raw)), ...(thread ? { threadId: thread.id } : {}) });
  } catch (err) {
    // Refused outright: nothing went out, so the same press can be tried again. Anything else is left open
    if (err.refused) await db.prepare('DELETE FROM mail_sent WHERE key = ?').bind(key).run();
    else await db.prepare("UPDATE mail_sent SET status = 'unsure' WHERE key = ?").bind(key).run();
    throw err instanceof HttpError ? err : new HttpError(502, 'Gmail didn’t answer, so this may have gone out. Check Sent in Gmail.');
  }
  await db.prepare("UPDATE mail_sent SET status = 'sent', message_id = ?, thread_id = COALESCE(thread_id, ?) WHERE key = ?").bind(sent.id, sent.threadId || null, key).run();
  if (company) await logEmail(db, { message_id: sent.id, thread_id: sent.threadId, company_id: company, deal_id: deal, direction: 'out', date: nowIso(), from: env.DESK_OWNER_EMAIL, to, subject, snippet: text.replace(/\s+/g, ' ').slice(0, 200) }).catch(() => {});
  return { sent: true, id: sent.id, thread: sent.threadId || null };
}
async function deliver(env, body) {
  const auth = await access(env);       // before the send, so a lapsed connection never leaves it in doubt
  const res = await fetch(`${GMAIL}/messages/send`, { method: 'POST', headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (res.ok) return res.json();
  if (res.status < 500) throw Object.assign(new HttpError(502, `Gmail didn’t take it (${res.status}). Nothing was sent.`), { refused: true });
  throw new Error('unsure');
}
