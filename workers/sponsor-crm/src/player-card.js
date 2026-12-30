// player-card.js — one template for a player: their jareddesu.com banner, with parts laid over it.
//
//   parts:  face · name · level · rank · bar · points · note · time · medal
//   sizes:  'wide' (1200 × 400, the banner's own shape) and 'row' (1064 × 128, a line of a list)
//
// Any card picks the parts it wants (PARTS below), so /mystats, /leaderboard and a day's results
// are the same drawing. Nothing here knows about Discord or the database.
//
// Every part checks the picture right behind it. Its text is light or dark, whichever reads at
// the worst spot under it; where the picture changes from light to dark along the way, the text
// changes with it at that spot; and where neither is enough, only that part gets a soft shade.
// The result is measured again on the finished background, so no part can end up under 4.5 to 1
// (3 to 1 for very large numbers). test/player-card.test.mjs checks that on hard banners.
//
// The drawing itself is resvg's: engine = { Resvg, fontBuffers, webp(bytes) → { width, height, data } }.

import { pattern, PATTERNS } from '../../../scripts/app/patterns.js';

export const INK = '#1f1c18', PAPER = '#f9f6ef';
const TONES = { light: '#ffffff', dark: INK };
const GOTHIC = 'Zen Kaku Gothic New', MINCHO = 'Shippori Mincho';
const GOLD = '#e3b341', RED = '#95483f', MEDALS = [['#e3b341', '#6b4a05'], ['#c9ced6', '#3d434c'], ['#d59a6c', '#5a2f12']];
const FACES = ['#3f7f8c', '#b0584d', '#8a6a14', '#7a68b3', '#45818e', '#5b7a35', '#4c6cb3', '#a3563b'];
// ground, line: the site's page colors, for someone with no banner
const GROUNDS = [['#7f3d36', '#c98f88'], ['#3f5a96', '#93a7d4'], ['#41672a', '#94b67c'], ['#6a4d8c', '#b39fcb'], ['#2f6b74', '#8bbac1'], ['#8a6224', '#cfae7a']];

// --- color --------------------------------------------------------------------------------------
const LIN = Float64Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lumOf = (r, g, b) => 0.2126 * LIN[r] + 0.7152 * LIN[g] + 0.0722 * LIN[b];
export const lum = (hex) => lumOf(...rgb(hex));
export const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const TONE_LUM = { light: lum(TONES.light), dark: lum(TONES.dark) };
const hash = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const n0 = (v) => Math.round(v * 100) / 100;

// The lightest and darkest spot in every column of a box: enough to know the worst contrast anywhere
function columns(px, W, H, { x, y, w, h }) {
  const x0 = Math.max(0, Math.floor(x)), x1 = Math.min(W, Math.ceil(x + w)), y0 = Math.max(0, Math.floor(y)), y1 = Math.min(H, Math.ceil(y + h)), lo = [], hi = [];
  for (let i = x0; i < x1; i++) {
    let a = 1, b = 0;
    for (let j = y0; j < y1; j++) { const k = (j * W + i) * 4, l = lumOf(px[k], px[k + 1], px[k + 2]); if (l < a) a = l; if (l > b) b = l; }
    lo.push(a); hi.push(b);
  }
  return { x0, lo, hi };
}
const worst = (tone, c, from = 0, to = c.lo.length) => {
  let w = 21;
  for (let i = from; i < to; i++) w = Math.min(w, tone === 'light' ? contrast(TONE_LUM.light, c.hi[i]) : contrast(TONE_LUM.dark, c.lo[i]));
  return w;
};
// One tone for all of it, or two with the change at one spot, or null
function toneFor(c, need) {
  const n = c.lo.length, light = worst('light', c), dark = worst('dark', c);
  if (Math.max(light, dark) >= need) return { runs: [{ tone: light >= dark ? 'light' : 'dark', from: 0, to: n }], got: Math.max(light, dark) };
  // How far each tone reads from the left, and from where it reads to the end
  for (const [a, b] of [['light', 'dark'], ['dark', 'light']]) {
    let i = 0, j = n;
    while (i < n && worst(a, c, i, i + 1) >= need) i++;
    while (j > 0 && worst(b, c, j - 1, j) >= need) j--;
    if (i >= j && j > n * 0.12 && i < n * 0.88) { const at = Math.round((i + j) / 2); return { runs: [{ tone: a, from: 0, to: at }, { tone: b, from: at, to: n }], got: Math.min(worst(a, c, 0, at), worst(b, c, at, n)) }; }
  }
  return null;
}

// --- pictures -------------------------------------------------------------------------------------
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
// Opaque RGBA → PNG
async function png(data, w, h) {
  const row = w * 3 + 1, raw = new Uint8Array(row * h);
  // Each byte as its difference from the one to its left, which packs photos to about half
  for (let y = 0; y < h; y++) {
    raw[y * row] = 1;
    for (let x = 0, i = y * w * 4, o = y * row + 1; x < w; x++, i += 4, o += 3) for (let c = 0; c < 3; c++) raw[o + c] = data[i + c] - (x ? data[i + c - 4] : 0);
  }
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])];
  const chunk = (type, body) => { const t = new Uint8Array(4 + body.length); t.set([...type].map((c) => c.charCodeAt(0))); t.set(body, 4); let c = 0xffffffff; for (const v of t) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); parts.push(Uint8Array.from(u32(body.length)), t, Uint8Array.from(u32((c ^ 0xffffffff) >>> 0))); };
  chunk('IHDR', Uint8Array.from([...u32(w), ...u32(h), 8, 2, 0, 0, 0])); chunk('IDAT', z); chunk('IEND', new Uint8Array(0));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
// The middle of a picture, filling w × h: each spot is the average of what lands on it
function cover(src, w, h) {
  const k = Math.min(src.width / w, src.height / h), ox = (src.width - w * k) / 2, oy = (src.height - h * k) / 2, out = new Uint8ClampedArray(w * h * 4), steps = Math.max(1, Math.min(4, Math.round(k)));
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < steps; j++) for (let i = 0; i < steps; i++) {
      const fx = Math.max(0, ox + (x + (i + 0.5) / steps) * k - 0.5), fy = Math.max(0, oy + (y + (j + 0.5) / steps) * k - 0.5), x0 = Math.min(src.width - 1, fx | 0), y0 = Math.min(src.height - 1, fy | 0), x1 = Math.min(src.width - 1, x0 + 1), y1 = Math.min(src.height - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
      const at = (px, py, m) => { const q = (py * src.width + px) * 4, a = src.data[q + 3] / 255, z = 255 * (1 - a); r += (src.data[q] * a + z) * m; g += (src.data[q + 1] * a + z) * m; b += (src.data[q + 2] * a + z) * m; };
      at(x0, y0, (1 - tx) * (1 - ty)); at(x1, y0, tx * (1 - ty)); at(x0, y1, (1 - tx) * ty); at(x1, y1, tx * ty);
    }
    const n = steps * steps; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
  }
  return out;
}
// resvg's pixels (see-through ones already multiplied by how solid they are) over an opaque picture
function lay(under, W, over, w, h, X = 0, Y = 0) {
  for (let y = 0; y < h; y++) for (let x = 0, i = y * w * 4, o = ((y + Y) * W + X) * 4; x < w; x++, i += 4, o += 4) {
    const a = over[i + 3];
    if (a === 255) { under[o] = over[i]; under[o + 1] = over[i + 1]; under[o + 2] = over[i + 2]; }
    else if (a) { const k = 1 - a / 255; under[o] = over[i] + under[o] * k; under[o + 1] = over[i + 1] + under[o + 1] * k; under[o + 2] = over[i + 2] + under[o + 2] * k; }
  }
}
// A soft-edged shade over a box: full strength on all of it, fading out over the next `soft` pixels
function veil(px, W, H, s, soft = 44) {
  const c = s.tone === 'light' ? [13, 11, 9] : [255, 255, 255], ease = (d) => { const t = Math.max(0, 1 - Math.max(0, d) / soft); return t * t * (3 - 2 * t); };
  const { x, y, w, h } = s.box, x0 = Math.max(0, Math.floor(x - soft)), x1 = Math.min(W, Math.ceil(x + w + soft)), y0 = Math.max(0, Math.floor(y - soft)), y1 = Math.min(H, Math.ceil(y + h + soft));
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
    const dx = Math.max(x - i, i + 1 - x - w, 0), dy = Math.max(y - j, j + 1 - y - h, 0), a = s.a * ease(Math.hypot(dx, dy)), o = (j * W + i) * 4;
    if (a > 0) for (let k = 0; k < 3; k++) px[o + k] += (c[k] - px[o + k]) * a;
  }
}
// Depth: darker at the left, fading to nothing at the right. It darkens towards a deep shade of the
// picture's own color, not black, so a pale banner doesn't turn grey, and a little noise keeps it free
// of bands. more: stronger over the words on the left ({ a, to }: how much, and up to where)
function deepen(px, W, H, strength, more) {
  const mean = [0, 0, 0], n = px.length / 64;
  for (let i = 0; i < px.length; i += 64) for (let k = 0; k < 3; k++) mean[k] += px[i + k] / n;
  const grey = (mean[0] + mean[1] + mean[2]) / 3, deep = mean.map((m) => Math.max(0, m + (m - grey) * 2)), top = Math.max(1, ...deep), to = deep.map((d, k) => (d / top) * 46 + [6, 0, -8][k]);
  const pale = grey > 215 ? 0.8 : 1, fade = more ? Math.max(300, (W - more.to) * 0.85) : 1;
  let seed = 7;
  for (let x = 0; x < W; x++) {
    const t = 1 - x / (W - 1), u = more ? Math.min(1, Math.max(0, (x - more.to) / fade)) : 1, a = Math.max(strength * pale * t ** 1.35, more ? more.a * (1 - u * u * (3 - 2 * u)) : 0);
    if (a <= 0) continue;
    for (let y = 0; y < H; y++) { const o = (y * W + x) * 4; seed = (seed * 16807) % 2147483647; const d = (seed / 2147483647 - 0.5) * 1.6; for (let k = 0; k < 3; k++) px[o + k] += (to[k] - px[o + k]) * a + d; }
  }
  return px;
}
// Softens a busy picture on the left, under the words, back to sharp by the right: petals or leaves
// stay what they are and stop competing with a name. Three quick passes come close to a real blur
function calm(px, W, H, to, r = 9) {
  let a = Float32Array.from(px), b = new Float32Array(px.length);
  const run = (from, into, n, m, dn, dm) => { for (let j = 0; j < m; j++) for (let k = 0; k < 3; k++) { let sum = 0; const at = (i) => from[Math.max(0, Math.min(n - 1, i)) * dn + j * dm + k]; for (let i = -r; i <= r; i++) sum += at(i); for (let i = 0; i < n; i++) { into[i * dn + j * dm + k] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); } } };
  for (let i = 0; i < 2; i++) { run(a, b, W, H, 4, W * 4); run(b, a, H, W, W * 4, 4); }
  const fade = Math.max(200, (W - to) * 0.7);
  for (let x = 0; x < W; x++) { const u = Math.min(1, Math.max(0, (x - to) / fade)), t = 0.85 * (1 - u * u * (3 - 2 * u)); if (t) for (let y = 0; y < H; y++) { const o = (y * W + x) * 4; for (let k = 0; k < 3; k++) px[o + k] += (a[o + k] - px[o + k]) * t; } }
  return px;
}
// How restless the picture is behind a box, 0 to about 0.4: the average change over a few pixels
function busy(px, W, H, { x, y, w, h }) {
  const x0 = Math.max(0, Math.floor(x)), x1 = Math.min(W - 8, Math.ceil(x + w)), y0 = Math.max(0, Math.floor(y)), y1 = Math.min(H, Math.ceil(y + h));
  let n = 0, sum = 0;
  for (let j = y0; j < y1; j += 3) for (let i = x0; i < x1; i += 3) { const o = (j * W + i) * 4; sum += Math.abs(px[o] - px[o + 32]) + Math.abs(px[o + 1] - px[o + 33]) + Math.abs(px[o + 2] - px[o + 34]); n++; }
  return n ? sum / n / 765 : 0;
}
const kindOf = (b) => (b[0] === 0xff && b[1] === 0xd8 ? 'jpeg' : b[0] === 0x89 ? 'png' : b[0] === 0x47 ? 'gif' : b[0] === 0x52 && b[8] === 0x57 ? 'webp' : null);

// How big a PNG, JPEG or GIF is, from its header
function sizeOf(b, kind) {
  const n = (i) => (b[i] << 8) | b[i + 1];
  if (kind === 'png') return [n(18), n(22)];
  if (kind === 'gif') return [b[6] | (b[7] << 8), b[8] | (b[9] << 8)];
  for (let i = 2; i < b.length - 9;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [n(i + 7), n(i + 5)]; i += 2 + (m === 0xff || (m >= 0xd0 && m <= 0xd9) ? 0 : n(i + 2)); }
  return [0, 0];
}

const BUSY = 0.06;        // petals and city lights are over this, the site's own patterns under it

// How dark the left edge gets (deepen)
export const DEPTH = { light: 0.42, strong: 0.7 };

export function artist({ Resvg, fontBuffers, webp, depth = DEPTH.light }) {
  const font = { fontBuffers, defaultFontFamily: GOTHIC };
  const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
  const paint = (w, h, body) => new Resvg(svg(w, h, body), { font }).render();
  const texts = new Map();
  // Where text's ink really is, relative to its starting point
  function ink(s, { size, weight = 700, family = GOTHIC }) {
    const key = [s, size, weight, family].join('|');
    if (!texts.has(key)) {
      const b = new Resvg(svg(4000, 600, `<text x="100" y="300" font-family="${family}" font-weight="${weight}" font-size="${size}">${esc(s)}</text>`), { font }).getBBox();
      texts.set(key, b ? { x: b.x - 100, y: b.y - 300, w: b.width, h: b.height } : { x: 0, y: 0, w: 0, h: 0 });
    }
    return texts.get(key);
  }
  function clip(s, style, room) {
    let a = [...String(s).replace(/\s+/g, ' ').trim()];
    if (ink(a.join(''), style).w <= room) return a.join('');
    while (a.length > 1 && ink(`${a.join('')}…`, style).w > room) a = a.slice(0, -1);
    return `${a.join('')}…`;
  }
  // Any picture file → { width, height, data }, or null
  async function open(bytes) {
    const kind = bytes && kindOf(bytes);
    if (!kind || (kind === 'webp' && !webp)) return null;
    try {
      if (kind === 'webp') return await webp(bytes);
      const [w, h] = sizeOf(bytes, kind), r = w && paint(w, h, `<rect width="${w}" height="${h}" fill="#fff"/><image width="${w}" height="${h}" href="data:image/${kind};base64,${b64(bytes)}"/>`);
      return r ? { width: w, height: h, data: r.pixels } : null;
    } catch { return null; }
  }
  // A player's background, w × h: their banner, or a pattern that's always the same for them
  async function ground(p, w, h) {
    const pic = p.banner && typeof p.banner !== 'string' ? await open(p.banner) : null;
    if (pic) return cover(pic, w, h);
    const seed = Math.imul(hash(p.id || p.name) ^ 0x9e3779b9, 0x85ebca6b) >>> 0, own = typeof p.banner === 'string' && p.banner.startsWith('p:') ? p.banner.slice(2) : null;
    const id = own || PATTERNS[(seed >>> 8) % PATTERNS.length][0], [bg, ln] = p.colors || GROUNDS[(seed >>> 17) % GROUNDS.length], k = w >= 1100 ? 2.4 : 1.8;
    const t = decodeURIComponent(pattern(id, ln, bg).slice('url("data:image/svg+xml,'.length, -2));
    const [, tw, th] = /width="([\d.]+)" height="([\d.]+)"/.exec(t), box = /viewBox="([^"]+)"/.exec(t)[1], inner = t.replace(/^<svg[^>]*>|<\/svg>$/g, '');
    return new Uint8ClampedArray(paint(w, h, `<defs><pattern id="t" width="${tw * k}" height="${th * k}" patternUnits="userSpaceOnUse" viewBox="${box}">${inner}</pattern></defs><rect width="${w}" height="${h}" fill="${bg}"/><rect width="${w}" height="${h}" fill="url(#t)" opacity="0.32"/>`).pixels);
  }

  // --- parts ---------------------------------------------------------------------------------------
  // words(): one piece of text. at 'end' it grows leftwards from x. big: 3 to 1 is enough
  const words = (s, x, y, { size, weight = 700, family = GOTHIC, at = 'start', big = false }) => {
    const b = ink(s, { size, weight, family }), left = at === 'end' ? x - b.w - b.x : x;
    return { text: s, x: left, y, size, weight, family, need: big ? 3 : 4.5, box: { x: left + b.x - 5, y: y + b.y - 5, w: b.w + 10, h: b.h + 10 }, start: left + b.x };
  };
  // Several words on one line, the last ending at x: [text, style] left to right. They keep one look
  const line = (list, x, y, gap = 12) => {
    const all = [];
    for (const [s, st] of [...list].reverse()) { const p = words(s, x, y, { ...st, at: 'end' }); all.unshift(p); x = p.start - (st.gap || gap); }
    const x0 = Math.min(...all.map((p) => p.box.x)), y0 = Math.min(...all.map((p) => p.box.y));
    return { all, text: all.map((p) => p.text).join(' '), start: all[0].start, need: Math.max(...all.map((p) => p.need)), box: { x: x0, y: y0, w: Math.max(...all.map((p) => p.box.x + p.box.w)) - x0, h: Math.max(...all.map((p) => p.box.y + p.box.h)) - y0 } };
  };
  const face = async (p, cx, cy, r) => {
    const pic = p.face ? await open(p.face) : null;
    const ring = `<circle cx="${cx}" cy="${cy}" r="${r + Math.max(4, r * 0.06)}" fill="${PAPER}"/>`;
    if (pic) return { svg: ring, pic: { px: cover(pic, 2 * r, 2 * r), x: cx - r, y: cy - r, d: 2 * r } };
    const c = [...String(p.name).trim()][0] || '?', b = ink(c, { size: r, weight: 700 });
    return `${ring}<circle cx="${cx}" cy="${cy}" r="${r}" fill="${FACES[hash(p.name) % FACES.length]}"/><text x="${n0(cx - b.x - b.w / 2)}" y="${n0(cy - b.y - b.h / 2)}" font-family="${GOTHIC}" font-weight="700" font-size="${r}" fill="#fff">${esc(c)}</text>`;
  };
  // Carries its own dark disc, so it reads on anything
  const medal = (rank, cx, cy, r) => {
    const [c, d] = MEDALS[rank - 1], s = r / 30, b = ink(String(rank), { size: 21 * s });
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${INK}"/><circle cx="${cx}" cy="${cy}" r="${r - 1.5}" fill="none" stroke="${c}" stroke-width="2.5"/><g transform="translate(${cx} ${cy}) scale(${s})" fill="${c}"><path d="M-11 -16h22v11a11 11 0 0 1 -22 0z"/><path d="M-11 -13h-6v3a7 7 0 0 0 7 7M11 -13h6v3a7 7 0 0 1 -7 7" fill="none" stroke="${c}" stroke-width="2.6"/><path d="M-2 5h4v6h-4zM-9 11h18v4h-18z"/></g><text x="${n0(cx - b.x - b.w / 2)}" y="${n0(cy - 6.5 * s - b.y - b.h / 2)}" font-family="${GOTHIC}" font-weight="700" font-size="${21 * s}" fill="${d}">${rank}</text>`;
  };
  // The progress bar brings its own ground, and an edge that's light with dark around it: one of the
  // two stands out from any color there is, by 4 to 1 or more. It follows the words' tone
  const bar = (x, y, w, h, pct) => (tone) => {
    const light = tone !== 'dark', r = h / 2, inner = h - 14, len = pct > 0 ? Math.max(inner, (w - 14) * Math.min(1, pct)) : 0;
    return `<rect x="${x - 2}" y="${y - 2}" width="${w + 4}" height="${h + 4}" rx="${r + 2}" fill="${light ? INK : '#fff'}"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${light ? '#fff' : INK}"/><rect x="${x + 3}" y="${y + 3}" width="${w - 6}" height="${h - 6}" rx="${r - 3}" fill="${light ? INK : PAPER}"/>${len ? `<rect x="${x + 7}" y="${y + 7}" width="${n0(len)}" height="${inner}" rx="${inner / 2}" fill="${light ? GOLD : RED}"/>` : ''}`;
  };

  // --- laying it over the picture --------------------------------------------------------------------
  // solids: drawn first, on their own ground (face, medal). pieces: words and bars that need to read
  async function over(p, w, h, solids, pieces) {
    const picture = await ground(p, w, h), left = pieces.filter((q) => q.box.x < w * 0.4), right = pieces.filter((q) => !left.includes(q));
    const to = Math.max(0, ...left.map((q) => q.box.x + q.box.w)) + 14;
    if (left.some((q) => busy(picture, w, h, q.box) > BUSY * 0.75)) calm(picture, w, h, to);
    const see = (px, q, tone) => { const c = columns(px, w, h, q.box), got = tone && worst(tone, c); return { q, c, tone: tone ? (got >= q.need ? { runs: [{ tone, from: 0, to: c.lo.length }], got } : null) : toneFor(c, q.need) }; };
    // Words over petals, leaves or lights can pass on contrast and still be tiring to read
    const fine = (px, d) => d.tone && (d.tone.runs.length > 1 || busy(px, w, h, d.q.box) <= BUSY);
    // On the left the depth itself gets stronger until light words read, so there's never a patch on it
    let base = deepen(picture.slice(), w, h, depth), more = null, l = left.map((q) => see(base, q));
    if (l.length && !l.every((d) => fine(base, d))) {
      for (let a = Math.max(0.36, depth); a < 0.97; a += 0.05) {
        more = { a, to }; base = deepen(picture.slice(), w, h, depth, more); l = left.map((q) => see(base, q, 'light'));
        if (l.every((d) => d.tone && busy(base, w, h, d.q.box) <= BUSY * 1.4)) break;
      }
    }
    // On the right the picture stays clear. If words there don't read, one soft shade from the edge in
    let px = base, r = right.map((q) => see(base, q)), veiled = 0;
    if (r.length && !r.every((d) => fine(base, d))) {
      const x = Math.min(...right.map((q) => q.box.x)), y = Math.min(...right.map((q) => q.box.y)), y1 = Math.max(...right.map((q) => q.box.y + q.box.h)), box = h < 200 ? { x, y: -99, w: w + 99, h: h + 198 } : { x, y: -99, w: w + 99, h: y1 + 99 };
      const clear = r, short = (t) => clear.reduce((n, d) => n + Math.log(d.q.need / Math.min(d.q.need, worst(t, d.c))), 0) + (l.some((d) => d.tone && d.tone.runs[0].tone !== t) ? 0.25 * clear.length : 0);
      // The tone that needs less help first. If that shade would spoil a long name's end on the left, the other one
      for (const side of short('dark') < short('light') ? ['dark', 'light'] : ['light', 'dark']) {
        for (let a = 0.2; a < 0.97; a += 0.05) {
          px = base.slice(); veil(px, w, h, { box, tone: side, a }, h < 200 ? 170 : 200); veiled = a; r = right.map((q) => see(px, q, side));
          if (r.every((d) => d.tone && busy(px, w, h, d.q.box) <= BUSY * 1.4)) break;
        }
        l = l.map((d) => ({ ...d, now: see(px, d.q, d.tone && d.tone.runs.length === 1 ? d.tone.runs[0].tone : null) }));
        if (r.every((d) => d.tone) && l.every((d) => d.now.tone)) break;
      }
      l = l.map((d) => d.now);
    }
    const done = pieces.map((q) => [...l, ...r].find((d) => d.q === q));
    const most = done.reduce((n, d) => n + (d.tone && d.tone.runs[0].tone === 'dark' ? 1 : -1), 0) > 0 ? 'dark' : 'light';
    const letters = (q, fill, clipId) => `<text x="${n0(q.x)}" y="${n0(q.y)}" font-family="${q.family}" font-weight="${q.weight}" font-size="${q.size}" fill="${fill}"${clipId ? ` clip-path="url(#${clipId})"` : ''}>${esc(q.text)}</text>`;
    const words2 = done.map(({ q, c, tone }, i) => (q.all || [q]).map((one, m) => {
      const t = tone || { runs: [{ tone: 'light', from: 0, to: 0 }] };
      if (t.runs.length === 1) return letters(one, TONES[t.runs[0].tone]);
      return t.runs.map((r, k) => `<clipPath id="c${i}-${m}-${k}"><rect x="${k ? c.x0 + r.from : 0}" y="0" width="${k ? w : c.x0 + r.to}" height="${h}"/></clipPath>${letters(one, TONES[r.tone], `c${i}-${m}-${k}`)}`).join('');
    }).join('')).join('');
    const drawn = solids.map((s) => (typeof s === 'function' ? s(most) : s));
    const pics = drawn.filter((s) => s.pic).map((s) => s.pic);
    // The faces go between two layers, so that a trophy can sit on one
    if (pics.length) lay(px, w, paint(w, h, drawn.filter((s) => s.pic).map((s) => s.svg).join('')).pixels, w, h);
    for (const f of pics) for (let y = 0; y < f.d; y++) for (let x = 0; x < f.d; x++) {
      const a = Math.max(0, Math.min(1, f.d / 2 + 0.5 - Math.hypot(x + 0.5 - f.d / 2, y + 0.5 - f.d / 2))), o = ((y + f.y) * w + x + f.x) * 4, i = (y * f.d + x) * 4;
      if (a) for (let k = 0; k < 3; k++) px[o + k] += (f.px[i + k] - px[o + k]) * a;
    }
    lay(px, w, paint(w, h, drawn.filter((s) => !s.pic).join('') + words2).pixels, w, h);
    return { w, h, px, checks: done.map(({ q, tone }) => ({ what: q.text, need: q.need, got: tone ? Math.round(tone.got * 10) / 10 : 0, runs: tone ? tone.runs.length : 0, shade: left.includes(q) ? (more ? more.a : 0) : veiled })) };
  }

  // --- the two sizes ---------------------------------------------------------------------------------------
  const num = new Intl.NumberFormat('en');
  // p: { id, name, face, banner, colors, level, rank, points, into, need, note }
  async function wide(p) {
    const w = 1200, h = 400, x = 372, end = 1140, pieces = [], solids = [await face(p, 196, 200, 128)];
    if (p.rank && p.rank <= 3) solids.push(medal(p.rank, 292, 292, 42));
    if (p.level) pieces.push(line([['Level', { size: 42, weight: 700 }], [String(p.level), { size: 92, big: true }], ...(p.rank ? [['Rank', { size: 42, gap: 44 }], [String(p.rank), { size: 92, big: true }]] : [])], end, 124, 16));
    const pts = p.need ? line([[`${num.format(p.into)} / ${num.format(p.need)}`, { size: 40, weight: 700 }]], end, 240) : line([[`${num.format(p.points)} points`, { size: 40 }]], end, 240);
    const room = pts.start - x - 32;
    pieces.push(words(clip(p.name, { size: 58 }, room), x, 240, { size: 58 }), pts);
    if (p.need) solids.push(bar(x, 270, end - x, 44, p.into / p.need));
    if (p.note) pieces.push(words(clip(p.note, { size: 36, weight: 700 }, end - x), x, 362, { size: 36, weight: 700 }));
    return over(p, w, h, solids, pieces);
  }
  // p: { …, rank, note, value, unit }: a line of a leaderboard, or of a day's results
  async function row(p) {
    const w = 1064, h = 128, end = p.rank <= 3 && p.medal !== false ? 944 : 1032, pieces = [], solids = [await face(p, 72, 64, 46)];
    if (end === 944) solids.push(medal(p.rank, 1000, 64, 40));
    const right = line([[p.value, { size: 52 }], ...(p.unit ? [[p.unit, { size: 32 }]] : [])], end, 82, 14), room = right.start - 146 - 28;
    pieces.push(words(clip(p.name, { size: 42 }, room), 146, p.note ? 60 : 79, { size: 42 }), right);
    if (p.note) pieces.push(words(clip(p.note, { size: 32 }, room), 146, 104, { size: 32 }));
    return over(p, w, h, solids, pieces);
  }

  const say = (s, x, y, size, fill, { family = GOTHIC, weight = 700, at = 'start' } = {}) => { const b = at === 'end' ? ink(s, { size, weight, family }) : null; return `<text x="${b ? n0(x - b.w - b.x) : x}" y="${y}" font-family="${family}" font-weight="${weight}" font-size="${size}" fill="${fill}">${esc(s)}</text>`; };
  const C = { blue: '#4c6cb3', muted: '#6b6358', soft: '#4b453d', line: '#d8cfbe', paper: '#f4efe4' };
  // Parts at places on a sheet, with rounded corners, then anything else over it all
  function sheet(w, h, fill, body, parts) {
    const px = new Uint8ClampedArray(paint(w, h, `<rect width="${w}" height="${h}" fill="${fill}"/>${body}`).pixels);
    for (const { part, x, y, r = 14 } of parts) for (let j = 0; j < part.h; j++) for (let i = 0; i < part.w; i++) {
      const dx = Math.max(r - i - 0.5, i + 0.5 - part.w + r, 0), dy = Math.max(r - j - 0.5, j + 0.5 - part.h + r, 0), a = dx && dy ? Math.max(0, Math.min(1, r + 0.5 - Math.hypot(dx, dy))) : 1, o = ((y + j) * w + x + i) * 4, s = (j * part.w + i) * 4;
      if (a === 1) { px[o] = part.px[s]; px[o + 1] = part.px[s + 1]; px[o + 2] = part.px[s + 2]; } else if (a) for (let k = 0; k < 3; k++) px[o + k] += (part.px[s + k] - px[o + k]) * a;
    }
    return png(px, w, h);
  }

  return {
    wide, row, sheet, ink, say, paint,
    // /mystats. facts: up to four [label, value] under the banner
    async stats(p, facts = []) {
      const top = await wide(p), H = 400 + (facts.length ? 170 : 0);
      // As wide as what's in them, with the rest of the line shared out between
      const cols = facts.map(([label, value]) => { const l = clip(label, { size: 32 }, 300), v = clip(value, { size: 46 }, 300); return { l, v, w: Math.max(ink(l, { size: 32 }).w, ink(v, { size: 46 }).w) }; });
      const gap = Math.min(96, (1080 - cols.reduce((n, c) => n + c.w, 0)) / Math.max(1, cols.length - 1));
      let x = 60;
      const under = cols.map((c, i) => { const at = x; x += c.w + gap; return `${i ? `<rect x="${n0(at - gap / 2)}" y="438" width="2" height="94" fill="${C.line}"/>` : ''}${say(c.l, n0(at), 468, 32, C.muted)}${say(c.v, n0(at), 524, 46, INK)}`; }).join('');
      return { png: await sheet(1200, H, C.paper, under, [{ part: top, x: 0, y: 0, r: 0 }]), checks: top.checks };
    },
    // /leaderboard, and a day's results: rows of players on the site's paper
    async board({ title, day, right = [], rows, more = 0 }) {
      const parts = [], top = 224, gap = 14, H = top + rows.length * (128 + gap) - gap + (more ? 84 : 48);
      for (const p of rows) parts.push(await row(p));
      const ranks = rows.map((p, i) => { const n = String(p.rank), b = ink(n, { size: 54, family: MINCHO }); return say(n, n0(56 - b.x - b.w / 2), top + i * (128 + gap) + 82, 54, p.rank <= 3 ? ['#8a6410', '#666b75', '#94562c'][p.rank - 1] : C.muted, { family: MINCHO }); }).join('');
      const head = say(day, 40, 76, 42, C.blue) + say(title, 38, 172, 88, INK, { family: MINCHO }) + right.map((s, i) => say(s, 1160, i ? 158 : 106, i ? 36 : 42, i ? RED : INK, { at: 'end' })).join('');
      return { png: await sheet(1200, H, C.paper, head + ranks + (more ? say(`+${more} more`, 96, H - 32, 36, C.muted) : ''), parts.map((part, i) => ({ part, x: 96, y: top + i * (128 + gap) }))), checks: parts.map((x) => x.checks) };
    },
  };
}
