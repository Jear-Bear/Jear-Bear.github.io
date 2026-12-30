// The card itself (src/player-card.js), really drawn: every word has to be readable on the hardest
// banners there are. Needs the packages (npm ci), so it's skipped without them.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';

const at = (p) => new URL(`../${p}`, import.meta.url);
const here = fs.existsSync(at('node_modules/@resvg/resvg-wasm/index_bg.wasm'));
const { artist, contrast, lum, INK } = await import('../src/player-card.js');
let art = null;
if (here) {
  const { Resvg, initWasm } = await import('@resvg/resvg-wasm');
  await initWasm(fs.readFileSync(at('node_modules/@resvg/resvg-wasm/index_bg.wasm')));
  art = artist({ Resvg, fontBuffers: ['zen-kaku-gothic-new-700', 'shippori-mincho-700'].map((f) => fs.readFileSync(at(`assets/${f}.ttf`))) });
}

const W = 750, H = 250;
const crc = (b) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return ~c >>> 0; };
function banner(color) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.set(color(x, y), y * (W * 3 + 1) + 1 + x * 3);
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(W); head.writeUInt32BE(H, 4); head.set([8, 2, 0, 0, 0], 8);
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const dots = Array.from({ length: 160 }, () => [rnd() * W, rnd() * H, 5 + rnd() * 22, [rnd() * 255, rnd() * 255, rnd() * 255]]);
const HARD = {
  white: () => [255, 255, 255], black: () => [0, 0, 0], 'mid grey': () => [119, 119, 119],
  'half and half': (x) => (x < W * 0.42 ? [250, 248, 240] : [18, 18, 22]), 'dark then light': (x) => (x < W * 0.6 ? [18, 18, 22] : [250, 248, 240]),
  'light over dark': (x, y) => (y < H / 2 ? [255, 255, 255] : [0, 0, 0]),
  'bright stripes': (x, y) => [[255, 60, 90], [255, 225, 40], [40, 200, 255], [255, 255, 255]][((x + y) / 23 | 0) % 4],
  checks: (x, y) => (((x / 9 | 0) + (y / 9 | 0)) % 2 ? [255, 255, 255] : [0, 0, 0]),
  noise: () => [rnd() * 255, rnd() * 255, rnd() * 255],
  'a busy photo': (x, y) => { const d = dots.find(([a, b, r]) => (a - x) ** 2 + (b - y) ** 2 < r * r); return d ? d[3] : [y, 60, 120]; },
};

test('every word reads on every banner: 4.5 to 1 at the worst spot under it', { skip: !here }, async () => {
  let checked = 0;
  for (const [name, color] of [...Object.entries(HARD), ...['seigaiha', 'asanoha', 'shippo', 'ichimatsu', 'yagasuri', 'kikko'].map((p) => [`p:${p}`]), ['none']]) {
    const pic = color ? banner(color) : name === 'none' ? null : name;
    for (const who of ['さ', 'kotoba_ken', 'a_really_long_name_that_goes_on_and_on']) for (const rank of [1, 12]) {
      const p = { id: `${who}${rank}`, name: who, level: 14, rank, into: 185, need: 375, note: '190 points to level 15', value: '2,000', unit: 'points', banner: pic };
      for (const c of [...(await art.wide(p)).checks, ...(await art.row(p)).checks]) { checked++; assert.ok(c.got >= c.need && c.need >= 3, `${name}: “${c.what}” ${c.got}`); }
    }
  }
  assert.ok(checked > 500);
});

test('the words’ color changes with the banner, also partway through', { skip: !here }, async () => {
  const p = { id: 'a', name: 'さくら_kotoba', rank: 5, value: '66', unit: 'points', note: 'Level 2' };
  const row = async (color) => { const r = await art.row({ ...p, banner: banner(color) }); return r; };
  // Where the change falls between two letters, they switch there
  const runs = []; for (let at = 0.16; at < 0.3; at += 0.006) runs.push((await row((x) => (x < W * at ? [255, 255, 255] : [18, 18, 22]))).checks[0].runs);
  assert.ok(runs.includes(2), runs.join());
  const right = async (color) => { const r = await row(color), out = []; for (let x = 900; x < 1030; x++) for (let y = 40; y < 90; y++) { const o = (y * r.w + x) * 4; out.push(r.px[o] + r.px[o + 1] + r.px[o + 2]); } return [Math.min(...out), Math.max(...out)]; };
  const [darkest] = await right(HARD.white), [, lightest] = await right(HARD.black);
  assert.ok(darkest < 120 && lightest > 740);
});

test('depth: darker on the left, clear on the right, and white doesn’t go grey', { skip: !here }, async () => {
  const at2 = (r, x) => { const o = (6 * r.w + x) * 4; return [r.px[o], r.px[o + 1], r.px[o + 2]]; };
  const r = await art.row({ id: 'a', name: 'x', rank: 5, value: '1', unit: 'point', banner: banner(HARD.white) });
  const [left, mid, end] = [4, 500, 1060].map((x) => at2(r, x).reduce((a, b) => a + b) / 3);
  assert.ok(left < mid && mid < end && end > 250 && left > 150, [left, mid, end].join());
});

test('the whole pictures: ten players, one, and someone’s own card', { skip: !here }, async () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ id: `u${i}`, name: `<b>&"${i}`, rank: i + 1, note: 'Level 3', value: '10', unit: 'points' }));
  const size = (png) => { const b = Buffer.from(png); assert.equal(b.toString('latin1', 1, 4), 'PNG'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  assert.deepEqual(size((await art.board({ title: '今月の順位', day: 'December', right: ['10 players'], rows, more: 2 })).png), [1200, 1714]);
  assert.deepEqual(size((await art.board({ title: '今日の順位', day: 'Today', rows: rows.slice(0, 1) })).png), [1200, 400]);
  assert.deepEqual(size((await art.stats({ ...rows[0], level: 1, rank: null, into: 0, need: 50 }, [['This week', '0 points']])).png), [1200, 570]);
});

test('contrast is measured the standard way', () => {
  assert.equal(Math.round(contrast(lum('#ffffff'), lum('#000000'))), 21);
  assert.ok(Math.abs(contrast(lum('#ffffff'), lum('#767676')) - 4.54) < 0.01);
  assert.ok(contrast(lum('#ffffff'), lum(INK)) > 16);
});
