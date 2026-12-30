// sealed.js — puzzles that are public in the repo but not readable there yet. The crossword
// task publishes weeks ahead, so days further off than READY are encrypted with this Worker's
// public key (RSA-OAEP-256 wrapping an AES-256-GCM key). The private key lives only in D1.
// Once a day is close enough, this opens it for anyone; a daily job (crossword-release.yml)
// saves the opened file in the repo, so the page normally never has to ask here. Past days and
// bonus puzzles from when they were sold are sealed the same way until that job has opened them.
//
//   GET /public/crossword-key        the public key (made on first use)
//   GET /public/crossword/day?date=  a day's puzzles, opened, unless it's too far ahead
//   GET /public/crossword/bonus?id=  a bonus puzzle, opened
//   GET /api/crossword-bonus         signed in: the bonus puzzles, each one opened to check that it reads

import { HttpError } from './data.js';

// How many days ahead puzzles can be read: the page's offline download takes the next 8 days
export const READY = 8;
// Today where the day starts first (UTC+14)
const earliest = () => new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const DEFAULT_SITE = 'https://www.jareddesu.com';
const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyRow(db) {
  return db.prepare('SELECT kid, public_jwk, private_jwk FROM crossword_keys ORDER BY created_at LIMIT 1').first();
}

export async function publicKey(db) {
  let row = await keyRow(db);
  if (!row) {
    const pair = await crypto.subtle.generateKey(
      { name: 'RSA-OAEP', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
    const pub = await crypto.subtle.exportKey('jwk', pair.publicKey);
    const priv = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const kid = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
    // Two first requests at once: only one key wins, both read it back
    await db.prepare('INSERT OR IGNORE INTO crossword_keys (kid, public_jwk, private_jwk, created_at) VALUES (?, ?, ?, ?)')
      .bind(kid, JSON.stringify(pub), JSON.stringify(priv), new Date().toISOString()).run();
    row = await keyRow(db);
  }
  const jwk = JSON.parse(row.public_jwk);
  return { kid: row.kid, alg: 'RSA-OAEP-256+A256GCM', jwk: { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RSA-OAEP-256' } };
}

export const openSealed = async (db, box) => JSON.parse(await openText(db, box));
async function openText(db, box) {
  const row = await keyRow(db);
  if (!row || box.kid !== row.kid) throw new Error('Sealed with a different key');
  const priv = await crypto.subtle.importKey('jwk', JSON.parse(row.private_jwk), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']);
  const raw = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, priv, b64d(box.ek));
  const aes = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(box.iv) }, aes, b64d(box.ct));
  return new TextDecoder().decode(plain);
}

// The file as text: it goes straight out again, so there's no need to read it into objects
async function fromSite(env, path, missing) {
  const res = await fetch(`${env.CROSSWORD_SITE || DEFAULT_SITE}/data/crossword/${path}`, { cf: { cacheTtl: 300 } });
  if (!res.ok) throw new HttpError(404, missing);
  const body = await res.text(), sealed = body.slice(0, 200).includes('"kid"') || body.slice(0, 200).includes('"sealed"') ? JSON.parse(body) : null;
  return sealed && sealed.ct ? openText(env.DB, sealed) : body;
}
export async function openDay(env, date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new HttpError(400, 'Bad date');
  if (date > addDays(earliest(), READY)) throw new HttpError(404, 'Not out yet');
  return fromSite(env, `puzzles/${date}.json`, 'No puzzles for that day');
}
export async function openBonus(env, id) {
  if (!/^bonus-\d{3,}$/.test(id || '')) throw new HttpError(400, 'Bad puzzle ID');
  return fromSite(env, `bonus/${id}.json`, 'No such puzzle');
}

// The bonus puzzles as published on the site, each one opened to prove it's readable
export async function bonusBacklog(db, site = DEFAULT_SITE) {
  const SITE = site;
  const res = await fetch(`${SITE}/data/crossword/bonus/index.json`, { cf: { cacheTtl: 300 } });
  if (res.status === 404) return { count: 0, items: [] };
  if (!res.ok) throw new Error(`Couldn’t read the bonus index (${res.status})`);
  const index = await res.json();
  const items = [];
  for (const it of index.bonus || []) {
    let ok = false;
    try {
      const box = await (await fetch(`${SITE}/data/crossword/bonus/${it.id}.json`, { cf: { cacheTtl: 300 } })).json();
      const p = box.ct ? await openSealed(db, box) : box;
      ok = Boolean(p && p.grid && p.clues);
    } catch { ok = false; }
    items.push({ ...it, readable: ok });
  }
  return { count: items.length, readable: items.filter((i) => i.readable).length, items };
}
