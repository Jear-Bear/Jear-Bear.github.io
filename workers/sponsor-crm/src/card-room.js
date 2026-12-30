// card-room.js — draws the picture cards (player-card.js) and puts them on Discord replies.
//
// It's a Durable Object for one reason: drawing takes most of a second of computing, a Worker on
// Cloudflare's free plan gets 10 ms a request, and a Durable Object gets 30 seconds. There is one,
// named "cards", so cards are drawn one after another.
//
// A drawn card is kept under everything that's on it (names, numbers, which pictures), so the same
// card is never drawn twice, and a new result, a new banner or someone leaving makes a new one.
//
// The free plan's daily allowance is shared with the bot's online status (workers/discord-status),
// which leaves about 1,900 GB-s. A card takes about one at most, so after 600 in a day (UTC) the
// replies are text until the next, and the bot never goes offline because of cards.
//
//   POST { card, reply: { app, token }, components } → { ok }     only index.js's Worker can reach it

import { Resvg, initWasm } from '@resvg/resvg-wasm';
import resvgWasm from '@resvg/resvg-wasm/index_bg.wasm';
import decodeWebp, { init as initWebp } from '@jsquash/webp/decode.js';
import webpWasm from '@jsquash/webp/codec/dec/webp_dec.wasm';
import gothic from '../assets/zen-kaku-gothic-new-700.ttf';
import mincho from '../assets/shippori-mincho-700.ttf';
import { artist } from './player-card.js';
import { editReply } from './discord-pictures.js';

const VERSION = 1;                 // raise when the drawing changes, so kept cards are drawn again
const KEEP = 14 * 86400000;
const BIGGEST = 1900000;           // a row holds 2 MB; a bigger card is just drawn again
const A_DAY = 600;
const known = new Set();           // characters the bundled fonts have

let ready = null;
const setup = () => ready || (ready = (async () => {
  globalThis.ImageData ||= class { constructor(data, width, height) { this.data = data; this.width = width; this.height = height; } };
  // The WebP reader looks for a browser's location while it starts
  const shim = !globalThis.location;
  if (shim) Object.defineProperty(globalThis, 'location', { value: { href: 'https://cards.invalid/' }, configurable: true });
  try { await Promise.all([initWasm(resvgWasm), initWebp(webpWasm)]); } finally { if (shim) delete globalThis.location; }
  for (const [from, to] of charsOf(gothic)) for (let c = from; c <= to; c++) known.add(c);
})().catch((err) => { ready = null; throw err; }));

// The ranges of characters a font has, from its own table (cmap, format 4)
export function charsOf(buf) {
  const v = new DataView(buf), out = [];
  for (let i = 0; i < v.getUint16(4); i++) {
    const at = 12 + i * 16;
    if (v.getUint32(at) !== 0x636d6170) continue;
    const cmap = v.getUint32(at + 8);
    for (let j = 0; j < v.getUint16(cmap + 2); j++) {
      const sub = cmap + v.getUint32(cmap + 4 + j * 8 + 4);
      if (v.getUint16(sub) !== 4) continue;
      const n = v.getUint16(sub + 6) / 2;
      for (let k = 0; k < n; k++) { const end = v.getUint16(sub + 14 + k * 2), start = v.getUint16(sub + 16 + n * 2 + k * 2); if (start !== 0xffff) out.push([start, end]); }
      return out;
    }
  }
  return out;
}

const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export class CardRoom {
  constructor(state, env) {
    this.env = env;
    this.sql = state.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS cards (key TEXT PRIMARY KEY, png BLOB NOT NULL, at INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS days (day TEXT PRIMARY KEY, n INTEGER NOT NULL)');
  }

  async fetch(request) {
    const { card, reply, components } = await request.json();
    const day = new Date().toISOString().slice(0, 10);
    this.sql.exec('INSERT INTO days (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1', day);
    if ([...this.sql.exec('SELECT n FROM days WHERE day = ?', day)][0].n > A_DAY) return Response.json({ ok: false });
    this.sql.exec('DELETE FROM days WHERE day < ?', day);
    const png = await this.card(card);
    const ok = await editReply(reply, { content: card.text || '', embeds: [], components, attachments: [{ id: 0, filename: 'card.png', description: card.alt }] }, png);
    return Response.json({ ok });
  }

  async card(card) {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([VERSION, card])));
    const key = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join(''), now = Date.now();
    const kept = [...this.sql.exec('SELECT png FROM cards WHERE key = ?', key)][0];
    if (kept) return new Uint8Array(kept.png);
    const png = await this.draw(card);
    this.sql.exec('DELETE FROM cards WHERE at < ?', now - KEEP);
    if (png.length < BIGGEST) this.sql.exec('INSERT OR REPLACE INTO cards (key, png, at) VALUES (?, ?, ?)', key, png.buffer.slice(png.byteOffset, png.byteOffset + png.length), now);
    return png;
  }

  async draw(card) {
    await setup();
    const list = card.kind === 'stats' ? [card.player] : card.rows;
    const extra = await this.glyphs(list.map((p) => p.name).join(''));
    const art = artist({ Resvg, fontBuffers: [new Uint8Array(gothic), new Uint8Array(mincho), ...extra], webp: (b) => decodeWebp(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) });
    const players = await Promise.all(list.map(async (p) => {
      const [face, banner] = await Promise.all([this.picture(p.face), typeof p.banner === 'string' ? p.banner : this.picture(p.banner)]);
      return { ...p, name: p.name.replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, '').trim() || '?', face, banner };
    }));
    return (card.kind === 'stats' ? await art.stats(players[0], card.facts) : await art.board({ ...card, rows: players })).png;
  }

  // A picture from someone's profile, or their Discord one. null: a pattern, or their initial
  async picture(ref) {
    try {
      if (ref && ref.url) { const res = await fetch(ref.url); return res.ok ? new Uint8Array(await res.arrayBuffer()) : null; }
      if (!ref || !ref.media) return null;
      const db = this.env.DB, m = await db.prepare('SELECT type, still FROM profile_media WHERE id = ?').bind(ref.media).first();
      if (!m) return null;
      if (m.type === 'image/gif' && m.still) return bytes(m.still);                             // a GIF's still
      const { results } = await db.prepare('SELECT data FROM profile_media_parts WHERE id = ? ORDER BY n').bind(ref.media).all();
      return results.length ? bytes(results.map((r) => r.data).join('')) : null;
    } catch { return null; }
  }

  // Characters in a name that the bundled font doesn't have (kanji), from Google Fonts, only those
  async glyphs(s) {
    const missing = [...new Set(s)].filter((c) => !known.has(c.codePointAt(0)) && !/\p{Extended_Pictographic}|\s/u.test(c)).slice(0, 200).join('');
    if (!missing) return [];
    try {
      const css = await (await fetch(`https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@700&text=${encodeURIComponent(missing)}`, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text();
      const url = (css.match(/url\((https:[^)]+)\) format\('(?:truetype|opentype)'\)/) || [])[1];
      return url ? [new Uint8Array(await (await fetch(url)).arrayBuffer())] : [];
    } catch { return []; }
  }
}
