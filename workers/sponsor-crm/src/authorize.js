// authorize.js — the page Claude sends you to when you add the connector.
// It shows who is asking, and only the desk's owner can say yes (owner.js):
//
//   1. GET /authorize: what's asking. "Continue with Google" goes to the desk's
//      sign-in page (Google's button only works on the site's own address).
//   2. /desk/sign-in/ checks the Google account with this Worker and comes back
//      to GET /authorize/google?grant=… with a signed, short-lived approval.
//   3. "Connect" there finishes it. Nothing is connected before that press.
//
// Protections: only Claude's callback addresses (and localhost for testing)
// can be approved; a CSRF cookie plus a signed copy of the parsed request
// stop tampering; the approval works once, for the request this browser holds
// in its cookies and no other; the page has a strict CSP, can't be framed, and
// escapes every value it shows. Until the owner's first Google sign-in the old
// password still works here too, with the app's lockout.
//
// Connections already made don't come through here: they keep refreshing.

import { AuthorizationError } from '@cloudflare/workers-oauth-provider';
import { passwordMatches, lockState, recordFailure, recordSuccess, b64url, fromB64url } from './auth.js';
import { ownerOf, passwordOpen, requestId, openGrant } from './owner.js';

const enc = new TextEncoder();
const CSRF_COOKIE = '__Host-crm_csrf';
const REQ_COOKIE = '__Host-crm_req';      // the signed request, for the trip to Google and back
const COOKIE = 'HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=';
const signIn = (env) => `${env.DESK_SITE || 'https://www.jareddesu.com'}/desk/sign-in/`;
const ALLOWED_REDIRECT_HOSTS = ['claude.ai', 'claude.com'];

export function redirectAllowed(uri) {
  try {
    const u = new URL(uri);
    if (u.protocol === 'https:' && ALLOWED_REDIRECT_HOSTS.includes(u.hostname)) return true;
    return u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname);
  } catch { return false; }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function hmac(env, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(`authorize:${env.CRM_SESSION_KEY}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  return { key, sig: b64url(await crypto.subtle.sign('HMAC', key, enc.encode(data))) };
}

function page(body, { status = 200, nonce, headers = [] } = {}) {
  return new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Connect Claude · Sponsor desk</title>
<meta name="color-scheme" content="light dark"><style nonce="${nonce}">
:root{color-scheme:light dark;--paper:#f4efe4;--field:#f9f6ef;--ink:#1f1c18;--soft:#4b453d;--muted:#6b6358;--rule:#d8cfbe;--line:#b8ac97;--mark:#95483f;--bad:#a3322a}
@media (prefers-color-scheme:dark){:root{--paper:#171512;--field:#211e1a;--ink:#ece5d8;--soft:#c8bfb0;--muted:#9a9184;--rule:#37322b;--line:#51493e;--mark:#d99a8f;--bad:#ea8f83}}
body{margin:0;min-height:100vh;box-sizing:border-box;display:grid;place-items:center;background:var(--paper);color:var(--ink);font:15px/1.6 'Hiragino Sans','Yu Gothic',system-ui,sans-serif;padding:24px}
main{width:min(380px,100%)}h1{font:600 1.5rem/1.3 'Hiragino Mincho ProN','Yu Mincho',serif;margin:0 0 12px}
p{color:var(--soft);margin:0 0 12px}.mark{letter-spacing:.3em;color:var(--mark);font-size:13px}
dl{margin:0 0 16px;font-size:13px;border-top:1px solid var(--rule)}dl div{display:flex;gap:10px;padding:6px 0;border-bottom:1px solid var(--rule)}dt{color:var(--muted);width:6.5rem;flex:none}dd{margin:0;word-break:break-all}
label{display:block;font-size:13px;color:var(--soft);margin-bottom:4px}input[type=password]{width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:10px 12px;border:1px solid var(--line);background:var(--field);color:var(--ink)}
.row{display:flex;gap:8px;margin-top:14px}button,.btn{font:500 14px system-ui,sans-serif;padding:10px 16px;border:1px solid var(--ink);background:var(--ink);color:var(--paper);cursor:pointer;text-decoration:none}
button.ghost{background:transparent;color:var(--ink);border-color:var(--line)}.err{color:var(--bad);font-size:13px;min-height:1.2em}
details{margin-top:22px;font-size:13px}summary{cursor:pointer;color:var(--muted)}details form{margin-top:12px}
</style></head><body><main>${body}</main></body></html>`, {
    status,
    headers: [
      ['Content-Type', 'text/html; charset=utf-8'],
      ['Content-Security-Policy', `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self' https://claude.ai https://claude.com http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'`],
      ['X-Frame-Options', 'DENY'],
      ['Referrer-Policy', 'no-referrer'],
      ['Cache-Control', 'no-store'],
      ...headers,
    ],
  });
}

function errorPage(message, status = 400) {
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(12)));
  return page(`<p class="mark">営業</p><h1>Can’t connect</h1><p>${esc(message)}</p>`, { status, nonce });
}

function about({ oauthReq, client }) {
  const host = (() => { try { return new URL(oauthReq.redirectUri).host; } catch { return '?'; } })();
  return `<p class="mark">営業</p><h1>Connect ${esc(client.clientName || 'an app')} to Sponsor desk?</h1>
<p>It will be able to read your sponsor CRM and file proposals, suggestions and notes for you to review. It can’t delete anything or change deals directly.</p>
<dl><div><dt>App</dt><dd>${esc(client.clientName || client.clientId)}</dd></div><div><dt>Returns to</dt><dd>${esc(host)}</dd></div>`;
}
const hidden = (csrf, signed) => `<input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="req" value="${esc(signed)}">`;
const CANCEL = '<button class="ghost" type="submit" name="decision" value="deny" formnovalidate>Cancel</button>';

// Step 1. google: where "Continue with Google" goes; password: whether the old way in is still open
function form({ oauthReq, client, csrf, signed, google, password, error = '' }) {
  return `${about({ oauthReq, client })}</dl>
<form method="post" action="/authorize">${hidden(csrf, signed)}
<div class="row"><a class="btn" href="${esc(google)}">Continue with Google</a>${CANCEL}</div></form>
${password ? `<details${error ? ' open' : ''}><summary>Use the password instead</summary><form method="post" action="/authorize">${hidden(csrf, signed)}
<label for="pw">Sponsor desk password</label><input id="pw" name="password" type="password" autocomplete="current-password" required>
<p class="err" role="alert">${esc(error)}</p><button type="submit" name="decision" value="allow">Connect</button></form></details>` : ''}`;
}

// Step 3: the owner is known; Connect is the yes
function confirmForm({ oauthReq, client, csrf, signed, grant, owner }) {
  return `${about({ oauthReq, client })}<div><dt>Signed in as</dt><dd>${esc(owner.email)}</dd></div></dl>
<form method="post" action="/authorize">${hidden(csrf, signed)}<input type="hidden" name="grant" value="${esc(grant)}">
<div class="row"><button type="submit" name="decision" value="allow">Connect</button>${CANCEL}</div></form>`;
}

function cookieOf(request, name) {
  const c = (request.headers.get('Cookie') || '').split(';').map((x) => x.trim()).find((x) => x.startsWith(`${name}=`));
  return c ? c.slice(name.length + 1) : null;
}

function errorRedirect(oauthReq, code, description) {
  const u = new URL(oauthReq.redirectUri);
  u.searchParams.set('error', code);
  u.searchParams.set('error_description', description);
  if (oauthReq.state) u.searchParams.set('state', oauthReq.state);
  if (oauthReq.issuer) u.searchParams.set('iss', oauthReq.issuer);
  return Response.redirect(u.href, 302);
}

// The first page, with a fresh CSRF value each time it's shown
async function ask(env, { oauthReq, client, payload, nonce, status = 200, error = '' }) {
  const csrf = b64url(crypto.getRandomValues(new Uint8Array(24)));
  const signed = `${payload}.${(await hmac(env, `${payload}.${csrf}`)).sig}`;
  if (signed.length > 3800) return errorPage('That authorization request is too long.');      // it has to fit in a cookie
  const google = `${signIn(env)}#connect=${await requestId(signed, csrf)}`;
  return page(form({ oauthReq, client, csrf, signed, google, password: passwordOpen(env, await ownerOf(env.DB)), error }), {
    status, nonce, headers: [['Set-Cookie', `${CSRF_COOKIE}=${csrf}; ${COOKIE}900`], ['Set-Cookie', `${REQ_COOKIE}=${signed}; ${COOKIE}900`]],
  });
}

// The request that was signed on the first page, or null if it was changed
async function openRequest(env, signed, csrf) {
  const [payload, sig, extra] = String(signed || '').split('.');
  if (!csrf || !payload || !sig || extra !== undefined) return null;
  try {
    const { key } = await hmac(env, '');
    if (!(await crypto.subtle.verify('HMAC', key, fromB64url(sig), enc.encode(`${payload}.${csrf}`)))) return null;
    const oauthReq = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    return redirectAllowed(oauthReq.redirectUri) ? { oauthReq, payload } : null;
  } catch { return null; }
}

// Back from Google
async function backFromGoogle(request, env, nonce) {
  const csrf = cookieOf(request, CSRF_COOKIE), signed = cookieOf(request, REQ_COOKIE);
  const grant = new URL(request.url).searchParams.get('grant');
  const req = await openRequest(env, signed, csrf);
  if (!req) return errorPage('This took too long, or it was started in another browser. Start again from Claude.');
  const owner = await openGrant(env, grant, await requestId(signed, csrf));
  if (!owner) return errorPage('That sign-in was for something else, or took too long. Start again from Claude.', 403);
  const client = await env.OAUTH_PROVIDER.lookupClient(req.oauthReq.clientId);
  if (!client) return errorPage('Unknown app.');
  return page(confirmForm({ oauthReq: req.oauthReq, client, csrf, signed, grant, owner }), { nonce });
}

export async function handleAuthorize(request, env) {
  const oauth = env.OAUTH_PROVIDER;
  if (!oauth) return errorPage('The connector isn’t set up.', 503);
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(12)));
  if (new URL(request.url).pathname === '/authorize/google') {
    return request.method === 'GET' ? backFromGoogle(request, env, nonce) : errorPage('Method not allowed', 405);
  }

  if (request.method === 'GET') {
    let oauthReq;
    try {
      oauthReq = await oauth.parseAuthRequest(request);
    } catch (err) {
      if (err instanceof AuthorizationError && err.redirectUri && redirectAllowed(err.redirectUri)) {
        return errorRedirect({ redirectUri: err.redirectUri, state: err.state, issuer: err.issuer }, err.code, err.description);
      }
      return errorPage(err instanceof AuthorizationError ? err.description : 'That authorization request isn’t valid.');
    }
    if (!redirectAllowed(oauthReq.redirectUri)) return errorPage('Only Claude can connect to Sponsor desk.', 403);
    const client = await oauth.lookupClient(oauthReq.clientId);
    if (!client) return errorPage('Unknown app.');
    return ask(env, { oauthReq, client, payload: b64url(enc.encode(JSON.stringify(oauthReq))), nonce });
  }

  if (request.method !== 'POST') return errorPage('Method not allowed', 405);
  const data = await request.formData();
  const csrf = String(data.get('csrf') || ''), signed = String(data.get('req') || '');
  if (!csrf || csrf !== cookieOf(request, CSRF_COOKIE)) return errorPage('This form expired. Start again from Claude.');
  const req = await openRequest(env, signed, csrf);
  if (!req) return errorPage('This form was changed. Start again from Claude.');
  const { oauthReq, payload } = req;
  if (data.get('decision') !== 'allow') return errorRedirect(oauthReq, 'access_denied', 'The request was cancelled');

  const client = await oauth.lookupClient(oauthReq.clientId);
  if (!client) return errorPage('Unknown app.');
  if (data.get('grant')) {
    if (!(await openGrant(env, String(data.get('grant')), await requestId(signed, csrf), { use: true }))) return errorPage('That sign-in was used already, or took too long. Start again from Claude.', 403);
  } else {
    const again = (error, status = 401) => ask(env, { oauthReq, client, payload, nonce, status, error });
    if (!passwordOpen(env, await ownerOf(env.DB))) return again('', 403);
    const ip = request.headers.get('CF-Connecting-IP') || 'local';
    const nowS = Math.floor(Date.now() / 1000);
    const lock = await lockState(env.DB, ip, nowS);
    if (lock.locked) return again(`Too many attempts. Try again in ${Math.ceil(lock.retryAfter / 60)} min.`);
    if (!(await passwordMatches(env, String(data.get('password') || '')))) {
      await recordFailure(env.DB, ip, nowS);
      return again('Wrong password.');
    }
    await recordSuccess(env.DB, ip);
  }

  const { redirectTo } = await oauth.completeAuthorization({
    request: oauthReq,
    userId: 'owner',
    metadata: { label: client.clientName || 'Claude', connectedAt: new Date().toISOString() },
    scope: ['crm'],
    props: { userId: 'owner' },
  });
  return new Response(null, {
    status: 302,
    headers: [['Location', redirectTo], ['Cache-Control', 'no-store'], ['Set-Cookie', `${CSRF_COOKIE}=; ${COOKIE}0`], ['Set-Cookie', `${REQ_COOKIE}=; ${COOKIE}0`]],
  });
}
