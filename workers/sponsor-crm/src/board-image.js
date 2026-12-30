// board-image.js — draws the /leaderboard and /mystats picture cards (board-cards.js) in the Worker.
// The daily posts' pictures are drawn outside it, in scripts/pictures/.
//
// Drawn with satori (layout to SVG, with the yoga layout engine) and resvg (SVG to PNG), both
// as WebAssembly the Worker imports at build time (Workers can't compile WebAssembly at runtime).
// satori stays on 0.12: newer versions bundle a text shaper that compiles WebAssembly at runtime. Text uses a bundled Noto Sans JP subset (Latin, kana, punctuation;
// SIL Open Font License, assets/OFL.txt); any other character in a name (kanji) is fetched
// from Google Fonts for just those characters. If any of it fails, the post goes out as text.

import satori, { init as initSatori } from 'satori/wasm';
import initYoga from 'yoga-wasm-web';
import yogaWasm from 'yoga-wasm-web/dist/yoga.wasm';
import { Resvg, initWasm as initResvg } from '@resvg/resvg-wasm';
import resvgWasm from '@resvg/resvg-wasm/index_bg.wasm';
import regular from '../assets/noto-sans-jp-400.ttf';
import bold from '../assets/noto-sans-jp-700.ttf';

const MAX_AVATARS = 40;      // each avatar is a subrequest (the free plan allows 50 per run)
const CIRCLES = ['#e07a5f', '#3d85c6', '#6aa84f', '#c27ba0', '#e69138', '#8e7cc3', '#45818e', '#cc4125', '#76a5af', '#bf9000'];

let ready = null;
// The layout engine's loader (Emscripten) may take the Worker for a browser worker and read
// self.location.href while it starts. Workers have no location, so it gets a stand-in for
// the length of a render, removed again afterwards.
async function withLocation(fn) {
  const shim = typeof self !== 'undefined' && !self.location;
  if (shim) Object.defineProperty(self, 'location', { value: { href: 'https://sponsor-crm.invalid/' }, configurable: true });
  try { return await fn(); } finally { if (shim) delete self.location; }
}
const setup = () => ready || (ready = Promise.all([initYoga(yogaWasm).then((yoga) => initSatori(yoga)), initResvg(resvgWasm)]).catch((err) => { ready = null; throw err; }));

// satori's element tree, without JSX
export const el = (type, style, ...children) => ({ type, props: { style: { display: 'flex', ...style }, children: children.flat().filter((c) => c != null && c !== false) } });
export const txt = (s, style) => ({ type: 'div', props: { style: { display: 'flex', ...style }, children: String(s) } });

export const circleColor = (name) => { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) >>> 0; return CIRCLES[h % CIRCLES.length]; };
const initial = (name) => [...String(name).trim()][0] || '?';
export const clip = (s, n) => { const a = [...String(s)]; return a.length > n ? `${a.slice(0, n - 1).join('')}…` : a.join(''); };

export function face(t, avatars, size = 44) {
  const src = t.avatarUrl && avatars.get(t.avatarUrl);
  if (src) return { type: 'img', props: { src, width: size, height: size, style: { borderRadius: size / 2 } } };
  return el('div', { width: size, height: size, borderRadius: size / 2, flexShrink: 0, background: circleColor(t.name), alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: size / 2, fontWeight: 700 }, txt(initial(t.name), {}));
}

// Fonts for characters the bundled subset doesn't have (kanji in a name), from Google Fonts,
// only those characters. Emoji are left out (no glyph).
async function extraFont(lang, segment, cache) {
  if (lang === 'emoji' || !segment.trim()) return [];
  const key = segment;
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    try {
      const css = await (await fetch(`https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@700&text=${encodeURIComponent(segment)}`, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text();
      const url = (css.match(/url\((https:[^)]+)\) format\('(?:truetype|opentype)'\)/) || [])[1];
      if (!url) return [];
      // Its own family name: under the bundled font's name satori would keep using the bundled glyphs
      return [{ name: `Noto Sans JP extra ${cache.size}`, data: await (await fetch(url)).arrayBuffer(), weight: 700, style: 'normal' }];
    } catch { return []; }
  })();
  cache.set(key, p);
  return p;
}

async function loadAvatars(all) {
  const urls = [...new Set(all.filter(Boolean))].slice(0, MAX_AVATARS);
  const out = new Map();
  await Promise.all(urls.map(async (u) => {
    try {
      const res = await fetch(u);
      if (!res.ok) return;
      const bytes = new Uint8Array(await res.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      out.set(u, `data:${res.headers.get('Content-Type') || 'image/png'};base64,${btoa(bin)}`);
    } catch { /* initial circle instead */ }
  }));
  return out;
}

// make(avatars) → satori's tree, drawn `width` wide → PNG bytes
export const render = (make, width, avatarUrls = []) => withLocation(() => paint(make, width, avatarUrls));
async function paint(make, width, avatarUrls) {
  await setup();
  const avatars = await loadAvatars(avatarUrls);
  const fontCache = new Map();
  const svg = await satori(make(avatars), {
    width,
    fonts: [
      { name: 'Noto Sans JP', data: regular, weight: 400, style: 'normal' },
      { name: 'Noto Sans JP', data: bold, weight: 700, style: 'normal' },
    ],
    loadAdditionalAsset: (lang, segment) => extraFont(lang, segment, fontCache),
  });
  return new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng();
}
