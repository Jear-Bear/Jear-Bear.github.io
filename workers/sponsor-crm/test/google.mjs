// The desk's server with a pretend Google and a pretend Claude (inbox.test.mjs, offline.test.mjs)
import { world } from './helpers.mjs';

const { default: app } = await import('../src/index.js');
const { issueToken } = await import('../src/auth.js');
export const SITE = 'https://www.jareddesu.com', ME = 'jared@jareddesu.com';
export const b64 = (s) => Buffer.from(s).toString('base64url');
export const headers = (o) => Object.entries(o).map(([name, value]) => ({ name, value }));
export const msg = (id, from, text, more = {}) => ({ id, internalDate: String(Date.parse(more.at || '2026-12-28T15:00:00Z')), labelIds: more.labels || ['INBOX'], snippet: text.slice(0, 80), payload: { mimeType: 'text/plain', headers: headers({ From: from, To: ME, Subject: 'Spring video', 'Message-ID': `<${id}@brand.example>`, ...more.headers }), body: { data: b64(text) } } });

export async function start({ connected = true } = {}) {
  const w = world(); Object.assign(w.env, { ALLOWED_ORIGINS: SITE, DESK_OWNER_EMAIL: ME, DESK_SITE: SITE, PUBLIC_ORIGIN: 'https://worker.test', GMAIL_CLIENT_ID: 'client', GMAIL_CLIENT_SECRET: 'secret' });
  const g = { calls: [], threads: {}, send: () => Response.json({ id: 'sent-1', threadId: 'thread-nami' }), profile: ME, scope: 'openid https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send', refresh: null };
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url); if (!u.hostname.endsWith('googleapis.com')) return inner(url, init);
    g.calls.push({ to: `${init.method || 'GET'} ${u.hostname}${u.pathname}`, q: u.searchParams, body: init.body });
    if (u.hostname === 'oauth2.googleapis.com') { if (u.pathname === '/revoke') return new Response('{}'); const p = new URLSearchParams(init.body); return p.get('grant_type') === 'refresh_token' && g.refresh ? g.refresh() : Response.json({ access_token: `at-${g.calls.length}`, refresh_token: 'rt-secret', expires_in: 3600, scope: g.scope }); }
    const path = u.pathname.replace('/gmail/v1/users/me/', '');
    if (path === 'profile') return Response.json({ emailAddress: g.profile });
    if (path === 'messages/send') return g.send(JSON.parse(init.body));
    if (path === 'threads') return Response.json({ threads: Object.keys(g.threads).map((id) => ({ id })) });
    const t = g.threads[path.split('/')[1]]; return t ? Response.json({ id: path.split('/')[1], messages: t }) : new Response('', { status: 404 });
  };
  w.env.DB.raw.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('desk_owner', ?, '')").run(JSON.stringify({ sub: '1', email: ME }));
  const { token } = await issueToken(w.env, 1, '1'); const later = [];
  w.raw = (method, path, body, signedIn = true) => app.fetch(new Request(`https://worker.test/api/${path}`, { method, body: body && JSON.stringify(body), headers: { Origin: SITE, ...(signedIn ? { Authorization: `Bearer ${token}` } : {}) } }), w.env, { waitUntil: (p) => later.push(p) });
  w.api = async (...a) => { const r = await w.raw(...a); return { status: r.status, body: await r.json() }; };
  w.lines = async (path, body) => { const r = await w.raw('POST', path, body); const out = (await r.text()).trim().split('\n').map((l) => JSON.parse(l)); await Promise.all(later); return { status: r.status, out, text: out.map((o) => o.t || '').join('') }; };
  w.back = async (url) => app.fetch(new Request(url), w.env, { waitUntil() {} });
  w.link = async () => { const { url } = (await w.api('POST', 'mail/connect', {})).body; const r = await w.back(`https://worker.test/mail/callback?code=abc&state=${encodeURIComponent(new URL(url).searchParams.get('state'))}`); return { url: new URL(url), went: r.headers.get('Location') }; };
  w.co = (await w.api('POST', 'companies', { name: 'Nami Travel', category: 'Japan travel', fit: 'High', domains: ['namitravel.example'] })).body.id;
  await w.api('POST', 'contacts', { company_id: w.co, name: 'Dai', email: 'dai@namitravel.example' });
  await w.api('POST', 'rate-card', { package: 'Integration', standard: 600, floor: 450, sort: 0 });
  w.deal = (await w.api('POST', 'deals', { company_id: w.co, stage: 'Negotiating', source: 'Inbound', package: 'Integration', quoted: 500, pitched_on: '2026-12-10' })).body.id;
  g.threads['thread-nami'] = [msg('m-1', `Jared <${ME}>`, 'Hello', { labels: ['SENT'], at: '2026-12-27T10:00:00Z' }), msg('m-2', '"Dai, Nami" <dai@namitravel.example>', 'Could we do $500?\n\nOn Sun, Dec 27, 2026 at 10:00 Jared <jared@jareddesu.com> wrote:\n> Hello')];
  g.threads['thread-news'] = [msg('n-1', 'Shop <no-reply@shop.example>', 'Sale', { headers: { 'List-Unsubscribe': '<mailto:x@shop.example>' } })];
  if (connected) await w.link();
  return Object.assign(w, { g });
}
export const letter = (more = {}) => ({ key: 'press-0000000000000001', thread: 'thread-nami', last: 'm-2', to: 'dai@namitravel.example', subject: 'x', text: 'Hi Dai,\n\n$600 it is.\n\nJared', ...more });
export const sends = (g) => g.calls.filter((c) => c.to.endsWith('/messages/send'));

export const claude = (w, { stop = 'end_turn', text = 'Hi Dai,\n\n$600.\n\nJared', reply = null } = {}) => {
  const asked = []; w.env.CLAUDE_CLIENT = { beta: { messages: { create: async (p) => {
    asked.push(p); if (!p.stream) return reply || { model: p.model, stop_reason: stop, usage: { input_tokens: 1000, output_tokens: 500 }, content: [{ type: 'text', text }] };
    return (async function* go() { yield { type: 'message_start', message: { model: p.model, usage: { input_tokens: 1000, output_tokens: 1 } } }; for (const t of text.match(/.{1,6}/gs)) yield { type: 'content_block_delta', delta: { type: 'text_delta', text: t } }; yield { type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 500 } }; }());
  } } } }; return asked;
};
