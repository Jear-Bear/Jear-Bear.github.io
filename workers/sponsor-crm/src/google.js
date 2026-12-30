// google.js — checks a Google ID token ("Sign in with Google"): players' accounts (plus.js) and the
// Sponsor desk (owner.js). Signed by Google, for this site's client ID, not expired, and an email
// Google has verified. Returns its claims, or throws. Who may do what is up to the caller.

import { HttpError } from './data.js';
import { fromB64url } from './auth.js';

const NO = 'Google sign-in didn’t check out';
let keys = null;
async function googleKey(env, kid) {
  if (!keys || !keys.keys.some((k) => k.kid === kid) || keys.at < Date.now() - 3600000) {
    const res = await fetch(env.GOOGLE_CERTS_URL || 'https://www.googleapis.com/oauth2/v3/certs', { cf: { cacheTtl: 3600 } });   // override: local tests only
    if (!res.ok) throw new HttpError(502, 'Couldn’t reach Google');
    keys = { ...(await res.json()), at: Date.now() };
  }
  const jwk = keys.keys.find((k) => k.kid === kid);
  if (!jwk) throw new HttpError(401, NO);
  return crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
}

export async function googleClaims(env, credential) {
  if (!env.GOOGLE_CLIENT_ID) throw new HttpError(503, 'Google sign-in isn’t set up');
  const parts = String(credential || '').split('.');
  if (parts.length !== 3) throw new HttpError(400, 'Bad Google sign-in');
  let head, claims, sig;
  try {
    [head, claims] = parts.slice(0, 2).map((p) => JSON.parse(new TextDecoder().decode(fromB64url(p))));
    sig = fromB64url(parts[2]);
  } catch { throw new HttpError(400, 'Bad Google sign-in'); }
  if (!head || !claims || head.alg !== 'RS256') throw new HttpError(400, 'Bad Google sign-in');
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', await googleKey(env, head.kid), sig, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok || !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) || claims.aud !== env.GOOGLE_CLIENT_ID
    || !(claims.exp > Date.now() / 1000) || !claims.sub || !claims.email || claims.email_verified !== true) throw new HttpError(401, NO);
  return claims;
}
