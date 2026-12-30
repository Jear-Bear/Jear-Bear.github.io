// auth.js — signed session tokens for the desk, and the stats Action's key.
//
// The way in is the owner's Google account (owner.js). Sessions are stateless
// HMAC-signed tokens that expire after 12 hours; bumping the stored session
// epoch signs out every device.

const enc = new TextEncoder();
const SESSION_TTL_S = 12 * 60 * 60;

export const MIN_KEY_LENGTH = 32;

// The Worker has what it needs to run (the players' side too, which has nothing to do with the desk's sign-in)
export function configured(env) {
  return Boolean(env.CRM_SESSION_KEY && env.CRM_SESSION_KEY.length >= MIN_KEY_LENGTH);
}

// --- Encoding helpers ------------------------------------------------------------
export function b64url(bytes) {
  let s = '';
  new Uint8Array(bytes).forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromB64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

let cachedKey = null;
let cachedSecret = null;
async function hmacKey(secret) {
  if (cachedKey && cachedSecret === secret) return cachedKey;
  cachedKey = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  cachedSecret = secret;
  return cachedKey;
}

function timingSafeEqual(a, b) {
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  if (x.length !== y.length) return false;
  if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(x, y);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// The stats Action's key for /api/ingest/stats (a separate secret)
export async function ingestKeyMatches(env, input) {
  if (!env.CRM_INGEST_KEY || env.CRM_INGEST_KEY.length < 32 || typeof input !== 'string' || input.length > 1024) return false;
  const key = await hmacKey(env.CRM_SESSION_KEY);
  const [a, b] = await Promise.all([
    crypto.subtle.sign('HMAC', key, enc.encode(`ingest:${input}`)),
    crypto.subtle.sign('HMAC', key, enc.encode(`ingest:${env.CRM_INGEST_KEY}`)),
  ]);
  return timingSafeEqual(a, b);
}

// --- Tokens ------------------------------------------------------------------------
// sub: the Google account that signed in
export async function issueToken(env, epoch, sub, now = Date.now(), ttl = SESSION_TTL_S) {
  const iat = Math.floor(now / 1000);
  const payload = b64url(enc.encode(JSON.stringify({ v: 1, iat, exp: iat + ttl, ep: epoch, sub })));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env.CRM_SESSION_KEY), enc.encode(`session.${payload}`));
  return { token: `${payload}.${b64url(sig)}`, expiresAt: (iat + ttl) * 1000 };
}

// Returns the payload, or null for a bad, expired or revoked token, or one that isn't the owner's
export async function verifyToken(env, token, epoch, owner, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 600) return null;
  const [payload, sig, extra] = token.split('.');
  if (!payload || !sig || extra !== undefined) return null;
  let ok = false;
  try {
    ok = await crypto.subtle.verify('HMAC', await hmacKey(env.CRM_SESSION_KEY), fromB64url(sig), enc.encode(`session.${payload}`));
  } catch { return null; }
  if (!ok) return null;
  let data;
  try { data = JSON.parse(new TextDecoder().decode(fromB64url(payload))); } catch { return null; }
  if (!data || data.v !== 1 || typeof data.exp !== 'number' || data.exp * 1000 <= now) return null;
  if (data.ep !== epoch) return null;
  if (!owner || !data.sub || data.sub !== owner.sub) return null;
  return data;
}
