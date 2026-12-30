// The Sponsor desk's sign-in (src/owner.js) and Claude's connector page (src/authorize.js): one Google
// account gets in, everyone else doesn't, and the password ends when that account has signed in once.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { world } from './helpers.mjs';

const { default: app } = await import('../src/index.js');
const { handleAuthorize } = await import('../src/authorize.js');
const { issue } = await import('../src/plus.js');

const SITE = 'https://www.jareddesu.com', CLIENT = 'desk-test.apps.googleusercontent.com';
const OWNER = { email: 'Jared@jareddesu.com', email_verified: true, hd: 'jareddesu.com', sub: '1001' };
const PASSWORD = 'x'.repeat(20);
const RSA = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const google = await crypto.subtle.generateKey(RSA, true, ['sign', 'verify']);
const stranger = await crypto.subtle.generateKey(RSA, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', google.publicKey)), kid: 'k1', alg: 'RS256' };
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');

async function idToken(claims, { key = google.privateKey, head = { alg: 'RS256', kid: 'k1' } } = {}) {
  const t = Math.floor(Date.now() / 1000);
  const body = `${b64(head)}.${b64({ iss: 'https://accounts.google.com', aud: CLIENT, iat: t, exp: t + 3600, ...claims })}`;
  return `${body}.${Buffer.from(await crypto.subtle.sign(RSA.name, key, Buffer.from(body))).toString('base64url')}`;
}

function start(extra = {}) {
  const w = world();
  Object.assign(w.env, { GOOGLE_CLIENT_ID: CLIENT, DESK_OWNER_EMAIL: 'jared@jareddesu.com', ALLOWED_ORIGINS: SITE, ...extra });
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).includes('/oauth2/v3/certs') ? Response.json({ keys: [jwk] }) : inner(url, init));
  w.api = async (method, path, { body, token, ip = '10.0.0.1', origin = SITE } = {}) => {
    const r = await app.fetch(new Request(`https://worker.test/api/${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { ...(origin ? { Origin: origin } : {}), 'CF-Connecting-IP': ip, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    }), w.env, { waitUntil() {} });
    return { ...(await r.json()), status: r.status };
  };
  w.start = () => w.api('GET', 'login');
  // A whole sign-in: the page's state, Google's token with its nonce, and back
  w.google = async (claims = {}, { state, tokenOpts, connect, opts } = {}) => {
    const s = state || await w.start();
    const credential = await idToken({ ...OWNER, nonce: s.nonce, ...claims }, tokenOpts);
    return { credential, s, ...(await w.api('POST', 'login/google', { ...opts, body: { credential, state: s.state, ...(connect === undefined ? {} : { connect }) } })) };
  };
  w.owner = () => JSON.parse(w.env.DB.raw.prepare("SELECT value FROM settings WHERE key = 'desk_owner'").get()?.value || 'null');
  return w;
}

test('the owner’s Google account opens the desk, with everything in it', async () => {
  const w = start(), r = await w.google();
  assert.equal(r.status, 200);
  assert.equal(r.email, 'jared@jareddesu.com');
  for (const path of ['state', 'review', 'insights', 'export', 'plus', 'drafts', 'bot']) assert.equal((await w.api('GET', path, { token: r.token })).status, 200, path);
  assert.equal(w.owner().sub, '1001');
});

test('nobody else gets in, and trying doesn’t claim the desk', async () => {
  const w = start();
  const others = {
    'another account': { email: 'someone@gmail.com', hd: undefined, sub: '2' },
    'his personal account': { email: 'jared@gmail.com', hd: undefined, sub: '3' },
    'someone else in his Workspace': { email: 'editor@jareddesu.com', sub: '4' },
    'a look-alike address': { email: 'jared@jareddesu.com.evil.com', hd: 'jareddesu.com.evil.com', sub: '5' },
    'his address, but not on his Workspace': { hd: undefined, sub: '6' },
    'his address on another Workspace': { hd: 'evil.com', sub: '7' },
  };
  for (const [who, claims] of Object.entries(others)) {
    const r = await w.google(claims, { opts: { ip: `10.1.0.${claims.sub}` } });
    assert.equal(r.status, 403, who);
    assert.equal(r.token, undefined, who);
  }
  for (const v of [false, 'true', undefined]) assert.equal((await w.google({ email_verified: v })).status, 401, `email_verified: ${v}`);
  assert.equal(w.owner(), null);
});

test('a token has to be Google’s own, for this site, and still good', async () => {
  const w = start(), t = Math.floor(Date.now() / 1000);
  const bad = {
    'signed by someone else': [{}, { key: stranger.privateKey }],
    'for another app': [{ aud: 'other.apps.googleusercontent.com' }],
    'from another issuer': [{ iss: 'https://accounts.evil.com' }],
    'expired': [{ exp: t - 5 }],
    'no expiry': [{ exp: undefined }],
    'no signature method': [{}, { head: { alg: 'none', kid: 'k1' } }],
    'another method': [{}, { head: { alg: 'HS256', kid: 'k1' } }],
    'an unknown key': [{}, { head: { alg: 'RS256', kid: 'nope' } }],
  };
  for (const [why, [claims, tokenOpts]] of Object.entries(bad)) {
    const r = await w.google(claims, { tokenOpts });
    assert.ok([400, 401].includes(r.status), `${why}: ${r.status}`);
  }
  for (const body of [null, {}, { credential: 'a.b.c' }, { credential: 5, state: {} }]) assert.ok([400, 401].includes((await w.api('POST', 'login/google', { body })).status));
  assert.equal(w.owner(), null);
});

test('a sign-in works once, and only for the page that started it', async () => {
  const w = start(), first = await w.google();
  assert.equal(first.status, 200);
  assert.equal((await w.api('POST', 'login/google', { body: { credential: first.credential, state: first.s.state } })).status, 401, 'used again');

  // A token from the players' sign-in has no nonce of ours; one from another desk sign-in has the wrong one
  assert.equal((await w.google({ nonce: undefined })).status, 401);
  const a = await w.start(), b = await w.start();
  assert.equal((await w.google({ nonce: a.nonce }, { state: b })).status, 401);
  // The nonce alone isn't enough, and a made-up or changed state isn't ours
  const credential = await idToken({ ...OWNER, nonce: a.nonce });
  for (const state of [undefined, a.nonce, `${a.state}x`, a.state.replace(/^\d+/, (n) => String(Number(n) + 9999))]) {
    assert.equal((await w.api('POST', 'login/google', { body: { credential, state } })).status, 401);
  }
  // Ten minutes
  const real = Date.now;
  try { Date.now = () => real() + 11 * 60 * 1000; assert.equal((await w.api('POST', 'login/google', { body: { credential, state: a.state } })).status, 401); } finally { Date.now = real; }
});

test('after the first time, it’s Google’s ID for the account that counts', async () => {
  const w = start();
  await w.google();
  assert.equal((await w.google({ sub: '9999' })).status, 403, 'the same address on a new account');
  assert.equal((await w.google({ email: 'new@jareddesu.com' })).status, 403, 'the same account with another address');
  assert.equal((await w.google()).status, 200);
  assert.equal(w.owner().sub, '1001');
});

test('the password works until the first Google sign-in, then it and its sessions end', async () => {
  const w = start();
  assert.equal((await w.start()).password, true);
  const old = await w.api('POST', 'login', { body: { password: PASSWORD } });
  assert.equal(old.status, 200);
  assert.equal((await w.api('GET', 'state', { token: old.token })).status, 200);
  await w.google({ email: 'someone@gmail.com', hd: undefined });
  assert.equal((await w.api('GET', 'state', { token: old.token })).status, 200, 'someone else trying Google changes nothing');

  const r = await w.google();
  assert.equal((await w.api('GET', 'state', { token: r.token })).status, 200);
  assert.equal((await w.api('GET', 'state', { token: old.token })).status, 401);
  assert.equal((await w.api('POST', 'login', { body: { password: PASSWORD } })).status, 403);
  assert.equal((await w.start()).password, false);
});

test('the desk runs with no password set at all', async () => {
  const w = start({ SPONSOR_MANAGEMENT_PASSWORD: undefined });
  assert.equal((await w.start()).password, false);
  for (const password of ['', undefined, 'undefined', PASSWORD]) assert.equal((await w.api('POST', 'login', { body: { password } })).status, 403);
  assert.equal((await w.google()).status, 200);
});

test('sessions end after 12 hours and with “Sign out on every device”; a player’s session is never one', async () => {
  const w = start(), r = await w.google();
  const real = Date.now;
  try { Date.now = () => real() + 12 * 3600 * 1000 + 1000; assert.equal((await w.api('GET', 'state', { token: r.token })).status, 401); } finally { Date.now = real; }
  assert.equal((await w.api('POST', 'logout-all', { token: r.token })).status, 200);
  assert.equal((await w.api('GET', 'state', { token: r.token })).status, 401);

  // A player with the owner's own address, signed in by emailed code: still a player
  w.env.DB.raw.prepare('INSERT INTO plus_users (id, email, created_at) VALUES (?, ?, ?)').run('00000000-0000-4000-8000-00000000abcd', 'jared@jareddesu.com', '2026-01-01');
  const player = await issue(w.env, w.env.DB.raw.prepare('SELECT * FROM plus_users').get());
  for (const path of ['state', 'export', 'bot', 'plus']) assert.equal((await w.api('GET', path, { token: player })).status, 401, path);
  // And nothing signed for another purpose passes as a session
  const s = await w.start();
  for (const token of [s.state, r.credential, `${r.token}x`, '', 'a.b']) assert.equal((await w.api('GET', 'state', { token })).status, 401);
});

test('other sites can’t start or finish a sign-in, and tries are limited', async () => {
  const w = start();
  assert.equal((await w.api('GET', 'login', { origin: 'https://evil.com' })).status, 403);
  assert.equal((await w.api('POST', 'login/google', { origin: 'https://evil.com', body: {} })).status, 403);
  let last;
  for (let i = 0; i < 31; i++) last = await w.api('POST', 'login/google', { body: {}, ip: '10.9.9.9' });
  assert.equal(last.status, 429);
  assert.equal((await w.google()).status, 200, 'someone else’s tries don’t lock the owner out');
});

// --- Claude's connector page ---------------------------------------------------------------------
function connector(w, redirectUri = 'https://claude.ai/api/mcp/auth_callback') {
  const done = (w.done ||= []);          // every connection made in this world
  w.env.OAUTH_PROVIDER = {
    parseAuthRequest: async () => ({ clientId: 'c1', redirectUri, state: 'st', scope: ['crm'], codeChallenge: 'x'.repeat(43) }),
    lookupClient: async () => ({ clientId: 'c1', clientName: 'Claude <b>' }),
    completeAuthorization: async (o) => { done.push(o); return { redirectTo: `${redirectUri}?code=abc` }; },
  };
  const jar = {};
  const visit = async (path, form) => {
    const r = await handleAuthorize(new Request(`https://worker.test${path}`, {
      method: form ? 'POST' : 'GET', body: form ? new URLSearchParams(form) : undefined,
      headers: { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), 'CF-Connecting-IP': '10.0.0.1' },
    }), w.env);
    for (const c of r.headers.getSetCookie()) { const [, k, v] = /^([^=]+)=([^;]*)/.exec(c); if (/Max-Age=0/.test(c)) delete jar[k]; else jar[k] = v; }
    const html = await r.text();
    const field = (n) => new RegExp(`name="${n}" value="([^"]*)"`).exec(html)?.[1];
    return { status: r.status, html, to: r.headers.get('Location'), csrf: field('csrf'), req: field('req'), grant: field('grant'), rid: /#connect=([\w-]+)/.exec(html)?.[1], csp: r.headers.get('Content-Security-Policy') };
  };
  return { visit, jar, done };
}
const approve = async (w, rid) => (await w.google({}, { connect: rid })).grant;

test('connecting Claude: Google, then Connect, and the connection is the owner’s as before', async () => {
  const w = start(), c = connector(w);
  const one = await c.visit('/authorize?x=1');
  assert.equal(one.status, 200);
  assert.match(one.html, /Continue with Google/);
  assert.ok(one.html.includes('https://www.jareddesu.com/desk/sign-in/#connect='));
  assert.ok(!one.html.includes('Claude <b>'), 'names are escaped');
  assert.match(one.csp, /default-src 'none'.*frame-ancestors 'none'/);
  const grant = await approve(w, one.rid);
  const two = await c.visit(`/authorize/google?grant=${encodeURIComponent(grant)}`);
  assert.equal(two.status, 200);
  assert.match(two.html, /jared@jareddesu\.com/);
  assert.equal(c.done.length, 0, 'nothing is connected before the press');
  const three = await c.visit('/authorize', { csrf: two.csrf, req: two.req, grant: two.grant, decision: 'allow' });
  assert.equal(three.status, 302);
  assert.equal(three.to, 'https://claude.ai/api/mcp/auth_callback?code=abc');
  assert.deepEqual([c.done[0].userId, c.done[0].props, c.done[0].scope], ['owner', { userId: 'owner' }, ['crm']]);
});

test('an approval is only for the request it was given for, and works once', async () => {
  const w = start(), c = connector(w), other = connector(w);
  const mine = await c.visit('/authorize'), theirs = await other.visit('/authorize');
  const grant = await approve(w, mine.rid);
  assert.equal((await other.visit(`/authorize/google?grant=${grant}`)).status, 403, 'another browser’s request');
  assert.equal((await other.visit('/authorize', { csrf: theirs.csrf, req: theirs.req, grant, decision: 'allow' })).status, 403);
  assert.equal((await connector(w).visit(`/authorize/google?grant=${grant}`)).status, 400, 'no cookies');
  for (const g of ['', 'x', `${grant}x`, grant.replace(/^\d+/, '9999999999')]) assert.equal((await c.visit(`/authorize/google?grant=${g}`)).status, 403);
  const form = { csrf: mine.csrf, req: mine.req, grant, decision: 'allow' }, cookies = { ...c.jar };
  assert.equal((await c.visit('/authorize', { ...form, req: theirs.req })).status, 400, 'another request’s form');
  assert.equal((await c.visit('/authorize', form)).status, 302);
  Object.assign(c.jar, cookies);
  assert.equal((await c.visit('/authorize', form)).status, 403, 'used again');
  assert.equal(w.done.length, 1);
});

test('no one else’s Google account can approve it, and Cancel cancels', async () => {
  const w = start(), c = connector(w), one = await c.visit('/authorize');
  assert.equal((await w.google({ email: 'someone@gmail.com', hd: undefined }, { connect: one.rid })).status, 403);
  assert.equal((await w.google({}, { connect: 'nope' })).status, 400);
  const no = await c.visit('/authorize', { csrf: one.csrf, req: one.req, decision: 'deny' });
  assert.match(no.to, /error=access_denied/);
  assert.equal(c.done.length, 0);
  // Only Claude can be connected
  assert.equal((await connector(w, 'https://evil.com/cb').visit('/authorize')).status, 403);
});

test('the connector page takes the password only until the owner’s Google account is known', async () => {
  const w = start(), c = connector(w);
  let one = await c.visit('/authorize');
  assert.match(one.html, /type="password"/);
  assert.equal((await c.visit('/authorize', { csrf: one.csrf, req: one.req, password: 'wrong', decision: 'allow' })).status, 401);
  one = await c.visit('/authorize');
  assert.equal((await c.visit('/authorize', { csrf: one.csrf, req: one.req, password: PASSWORD, decision: 'allow' })).status, 302);
  await w.google();
  one = await c.visit('/authorize');
  assert.doesNotMatch(one.html, /type="password"/);
  assert.equal((await c.visit('/authorize', { csrf: one.csrf, req: one.req, password: PASSWORD, decision: 'allow' })).status, 403);
  assert.equal(c.done.length, 1);
});

test('the desktop app: a pass works once, only with the secret that started it', async () => {
  const w = start(), verifier = 'v'.repeat(43), app = createHash('sha256').update(verifier).digest('base64url');
  const sign = async (extra = {}) => { const s = await w.start(); const credential = await idToken({ ...OWNER, nonce: s.nonce, ...extra }); return w.api('POST', 'login/google', { body: { credential, state: s.state, app } }); };
  const r = await sign();
  assert.equal(r.status, 200); assert.ok(r.pass); assert.equal(r.token, undefined);             // the browser never gets the session
  assert.equal((await w.api('POST', 'login/app', { body: { pass: r.pass, verifier: 'x'.repeat(43) } })).status, 401);
  assert.equal((await w.api('POST', 'login/app', { body: { pass: r.pass } })).status, 401);
  assert.equal((await w.api('GET', 'state', { token: r.pass })).status, 401);
  const got = await w.api('POST', 'login/app', { body: { pass: r.pass, verifier } });
  assert.equal(got.status, 200);
  assert.ok(got.expiresAt > Date.now() + 29 * 86400000);
  assert.equal((await w.api('GET', 'state', { token: got.token })).status, 200);
  assert.equal((await w.api('POST', 'login/app', { body: { pass: r.pass, verifier } })).status, 401);
  await w.api('POST', 'logout-all', { token: got.token });
  assert.equal((await w.api('GET', 'state', { token: got.token })).status, 401);
  assert.equal((await sign({ email: 'someone@gmail.com', hd: undefined, sub: '2' })).status, 403);
  const c = await w.google({}, { connect: app });                                               // Claude's grant is no pass, and the other way round
  assert.equal((await w.api('POST', 'login/app', { body: { pass: c.grant, verifier } })).status, 401);
});
