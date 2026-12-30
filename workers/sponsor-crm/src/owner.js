// owner.js — who may open the Sponsor desk: one Google account, DESK_OWNER_EMAIL (wrangler.toml).
//
//   GET  /api/login                                  → { google: client ID, nonce, state, password }
//   POST /api/login/google  { credential, state }    → { token, expiresAt, email }
//                           { …, connect }           → { grant }  for Claude's connector page (authorize.js)
//                           { …, app }               → { pass }   for the desktop app (desktop/)
//   POST /api/login/app     { pass, verifier }       → { token, expiresAt, email }
//
// Google doesn't allow its sign-in inside an app's own window, so the app opens the normal browser and
// gets a pass back through its own link (jareddesu-studio://). The pass is good for five minutes, once,
// and only together with the secret the app made for this sign-in: `app` is that secret's hash.
//
// The Google client is the one players sign in with, so a valid Google token isn't enough:
//   - It has to come from a sign-in this page started. `state` is signed here and good for 10 minutes;
//     only its hash (the nonce) goes to Google, and comes back inside the token. A player's token has
//     no such nonce, and a stolen one is no use without the state. Each works once.
//   - It has to be exactly the owner's account: that email, verified, in that Google Workspace (hd).
//   - The first time, Google's fixed ID for the account is kept (settings: desk_owner). From then on
//     both have to match, so an address that changes hands doesn't open the desk.
// Players' own sessions (plus.js) are a different kind of token and never reach /api.
//
// The password works only until that first Google sign-in. After it, the password and every session it
// made stop working (auth.js, verifyToken). To start over: delete the desk_owner row in D1.

import { HttpError, getSetting } from './data.js';
import { googleClaims } from './google.js';
import { issueToken, passwordSet, b64url, fromB64url } from './auth.js';
import { bump, hmacHex } from './public.js';

const STATE_S = 10 * 60;
const GRANT_S = 5 * 60;
const APP_SESSION_S = 30 * 24 * 3600;     // the app keeps its session encrypted by the computer; "sign out on every device" ends it
const enc = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);
const random = () => b64url(crypto.getRandomValues(new Uint8Array(24)));
const hash = async (s) => b64url(await crypto.subtle.digest('SHA-256', enc.encode(s)));

// Signed text, checked in constant time. `kind` keeps one kind from passing as another
async function key(env, kind) {
  return crypto.subtle.importKey('raw', enc.encode(`desk:${kind}:${env.CRM_SESSION_KEY}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function sign(env, kind, data) { return `${data}.${b64url(await crypto.subtle.sign('HMAC', await key(env, kind), enc.encode(data)))}`; }
async function open(env, kind, signed) {
  const s = String(signed || ''), at = s.lastIndexOf('.');
  if (at < 1 || s.length > 1000) return null;
  try { return (await crypto.subtle.verify('HMAC', await key(env, kind), fromB64url(s.slice(at + 1)), enc.encode(s.slice(0, at)))) ? s.slice(0, at) : null; } catch { return null; }
}

export const ownerOf = (db) => getSetting(db, 'desk_owner', null);
// The password is a way in only until the owner's Google account is known
export const passwordOpen = (env, owner) => passwordSet(env) && !owner;

export async function startLogin(env) {
  const state = await sign(env, 'state', `${now() + STATE_S}.${random()}`);
  return {
    google: (env.DESK_OWNER_EMAIL && env.GOOGLE_CLIENT_ID) || null, nonce: await hash(state), state,
    password: passwordOpen(env, await ownerOf(env.DB)),
  };
}

async function hit(request, env) {
  const t = now(), ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (!(await bump(env.DB, `desk-g:${await hmacHex(env, `${ip}:${Math.floor(t / 3600)}`)}`, 30, 3600, t))) throw new HttpError(429, 'Too many tries. Try again in an hour.');
}

// The owner, from Google's answer; anyone else is turned away
async function checkOwner(request, env, body) {
  const want = String(env.DESK_OWNER_EMAIL || '').toLowerCase();
  if (!want) throw new HttpError(503, 'Google sign-in isn’t set up');
  await hit(request, env);
  const state = await open(env, 'state', body.state);
  if (!state || !(Number(state.split('.')[0]) > now())) throw new HttpError(401, 'That took too long. Try again.');
  const claims = await googleClaims(env, body.credential);
  const nonce = await hash(String(body.state));
  if (claims.nonce !== nonce) throw new HttpError(401, 'That sign-in wasn’t for the desk. Try again.');
  if (!(await bump(env.DB, `desk-n:${nonce}`, 1, STATE_S, now()))) throw new HttpError(401, 'That sign-in was used already. Try again.');

  const email = String(claims.email).toLowerCase(), sub = String(claims.sub);
  const no = () => new HttpError(403, `${email} can’t open this desk.`);
  if (email !== want || String(claims.hd || '').toLowerCase() !== want.split('@')[1]) throw no();
  // Kept once: if two first sign-ins race, the first one wins and the other has to match it
  await env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('desk_owner', ?, ?) ON CONFLICT (key) DO NOTHING")
    .bind(JSON.stringify({ sub, email, since: new Date().toISOString() }), new Date().toISOString()).run();
  const owner = await ownerOf(env.DB);
  if (!owner || owner.sub !== sub) throw no();
  return owner;
}

export async function loginOwner(request, env, body) {
  const owner = await checkOwner(request, env, body);
  if (body.connect !== undefined) {
    if (!/^[\w-]{43}$/.test(String(body.connect))) throw new HttpError(400, 'Start again from Claude');
    return { grant: await sign(env, 'grant', `${now() + GRANT_S}.${random()}.${body.connect}.${b64url(enc.encode(owner.sub))}`) };
  }
  if (body.app !== undefined) {
    if (!/^[\w-]{43}$/.test(String(body.app))) throw new HttpError(400, 'Start again from the app');
    return { pass: await sign(env, 'pass', `${now() + GRANT_S}.${random()}.${body.app}.${b64url(enc.encode(owner.sub))}`) };
  }
  return { ...(await issueToken(env, await getSetting(env.DB, 'session_epoch', 1), owner.sub)), email: owner.email };
}

export async function loginApp(request, env, body) {
  await hit(request, env);
  const [exp, id, app, sub] = String((await open(env, 'pass', body.pass)) || '').split('.');
  const again = () => new HttpError(401, 'That sign-in didn’t reach the app in time. Try again.');
  if (!sub || !(Number(exp) > now()) || !/^[\w-]{43}$/.test(String(body.verifier || '')) || (await hash(String(body.verifier))) !== app) throw again();
  const owner = await ownerOf(env.DB);
  if (!owner || b64url(enc.encode(owner.sub)) !== sub) throw again();
  if (!(await bump(env.DB, `desk-a:${id}`, 1, GRANT_S, now()))) throw again();
  return { ...(await issueToken(env, await getSetting(env.DB, 'session_epoch', 1), owner.sub, Date.now(), APP_SESSION_S)), email: owner.email };
}

// Claude's connector page: which request this is, for the trip to /desk/sign-in/ and back. It's a hash
// of what that browser holds in its cookies, so an approval can't be moved to another request
export const requestId = (signedRequest, csrf) => hash(`connect:${signedRequest}:${csrf}`);
// The owner who approved this request, or null. use: true spends it (each works once)
export async function openGrant(env, grant, rid, { use = false } = {}) {
  const [exp, id, forRid, sub] = String((await open(env, 'grant', grant)) || '').split('.');
  if (!sub || forRid !== rid || !(Number(exp) > now())) return null;
  const owner = await ownerOf(env.DB);
  if (!owner || b64url(enc.encode(owner.sub)) !== sub) return null;
  if (use && !(await bump(env.DB, `desk-c:${id}`, 1, GRANT_S, now()))) return null;
  return owner;
}
