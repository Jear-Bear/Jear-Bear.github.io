// draw.mjs — draws a picture from a tree of boxes and text: satori lays it out as SVG, resvg makes
// the PNG. Runs in Node, in a GitHub workflow; the site's fonts are fetched once and checked.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import satori from 'satori';
import opentype from '@shuding/opentype.js';           // satori's own
import { Resvg, initWasm } from '@resvg/resvg-wasm';

const FONTS = 'https://raw.githubusercontent.com/google/fonts/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/';      // SIL Open Font License
const FILES = [
  ['Mincho', 700, 'shipporimincho/ShipporiMincho-Bold.ttf', '63bc4eddc74793f671c3ab827c5175e773ffbe569d0bf50ee65375ea9e3bc286'],
  ['Gothic', 500, 'zenkakugothicnew/ZenKakuGothicNew-Medium.ttf', '651a3f7280b7f36262601ee76d8388a8dc4372dcc67aff025a608939a562b525'],
  ['Gothic', 700, 'zenkakugothicnew/ZenKakuGothicNew-Bold.ttf', '0081cedabc4921982fcd061f845a005664ac7fb642af2dd34b4007bc63ccd235'],
];
const DIR = process.env.PICTURE_FONTS || path.join(os.homedir(), '.cache', 'discord-pictures');

async function font([name, weight, file, sha]) {
  const at = path.join(DIR, path.basename(file)), good = (b) => crypto.createHash('sha256').update(b).digest('hex') === sha;
  let data = fs.existsSync(at) ? fs.readFileSync(at) : null;
  if (!data || !good(data)) {
    const res = await fetch(FONTS + file);
    if (!res.ok) throw new Error(`Couldn’t get the font ${file} (${res.status})`);
    data = Buffer.from(await res.arrayBuffer());
    if (!good(data)) throw new Error(`The font ${file} isn’t the one expected`);
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(at, data);
  }
  return { name, weight, style: 'normal', data };
}

// A letter the site's fonts don't have (Korean, a rare kanji): just that text, from Google Fonts
// What can't be found is left out of names (clip), so nobody shows up as a blank
const extra = new Map();
export const undrawable = new Set();
const SCRIPTS = [[/\p{Script=Hangul}/u, 'Noto Sans KR'], [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, 'Noto Sans JP'], [/\p{Script=Han}/u, 'Noto Sans SC'], [/\p{Script=Thai}/u, 'Noto Sans Thai'], [/\p{Script=Arabic}/u, 'Noto Sans Arabic'], [/\p{Script=Hebrew}/u, 'Noto Sans Hebrew'], [/\p{Script=Devanagari}/u, 'Noto Sans Devanagari']];
async function missing(code, text) {
  if (code === 'emoji' || !text.trim()) return [];
  const family = (SCRIPTS.find(([has]) => has.test(text)) || [0, 'Noto Sans'])[1];
  const key = `${family}|${text}`;
  if (!extra.has(key)) {
    const name = `extra ${extra.size}`;                 // each its own, or satori mixes them up
    extra.set(key, (async () => {
      let data = null;
      try {
        const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@700&text=${encodeURIComponent(text)}`, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text();
        const url = (css.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\) format\('(?:truetype|opentype)'\)/) || [])[1];
        if (url) data = await (await fetch(url)).arrayBuffer();
        const has = data && opentype.parse(data);
        for (const ch of text) if (ch.trim() && !(has && has.charToGlyphIndex(ch))) undrawable.add(ch);
      } catch { data = null; for (const ch of text) undrawable.add(ch); }
      return data ? [{ name, data, weight: 700, style: 'normal' }] : [];
    })());
  }
  return extra.get(key);
}

let ready;
const setup = () => (ready ||= (async () => {
  await initWasm(fs.readFileSync(new URL('../../node_modules/@resvg/resvg-wasm/index_bg.wasm', import.meta.url)));
  return Promise.all(FILES.map(font));
})());

export async function draw(tree, width, height) {
  const fonts = await setup();
  const svg = await satori(tree, { width, ...(height ? { height } : {}), fonts, loadAdditionalAsset: missing });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng());
}

// --- pieces, in the site's colors ----------------------------------------------------------------------
export const C = { paper: '#f4efe4', light: '#f9f6ef', cell: '#fdfbf6', line: '#ebe4d6', rule: '#d8cfbe', ink: '#1f1c18', soft: '#4b453d', muted: '#6b6358', blue: '#4c6cb3', red: '#95483f', gold: '#946b10' };
export const box = (style, ...kids) => ({ type: 'div', props: { style: { display: 'flex', ...style }, children: kids.flat(9).filter(Boolean) } });
export const mincho = (s, fontSize, color, more) => ({ type: 'div', props: { style: { display: 'flex', fontFamily: 'Mincho', fontWeight: 700, fontSize, color, ...more }, children: String(s) } });
export const gothic = (s, fontSize, color, more) => ({ type: 'div', props: { style: { display: 'flex', fontFamily: 'Gothic', fontWeight: 700, fontSize, color, ...more }, children: String(s) } });
export const picture = (src, size, style) => ({ type: 'img', props: { src, width: size, height: size, style } });
// Faint squared paper behind everything
export const squared = (width, height, step = 70) => [
  ...Array.from({ length: Math.ceil(width / step) }, (_, i) => box({ position: 'absolute', left: i * step + 34, top: 0, width: 2, height, background: C.line })),
  ...Array.from({ length: Math.ceil(height / step) }, (_, i) => box({ position: 'absolute', top: i * step + 34, left: 0, height: 2, width, background: C.line })),
];
// How wide text is, in ems, near enough: Japanese and Chinese and Korean are square, the rest about half
const wide = (ch) => (/[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7ff\uf900-\ufaff\uff01-\uff60\u{20000}-\u{3ffff}]/u.test(ch) ? 1 : /[MW@%mw]/.test(ch) ? 0.92 : /[A-Z]/.test(ch) ? 0.72 : /[iljtfr.,'’ |!]/.test(ch) ? 0.36 : 0.6);
export const ems = (s) => [...s].reduce((n, ch) => n + wide(ch), 0);
// The biggest size up to `max` that keeps it on one line
export const fit = (s, width, max) => Math.min(max, Math.floor(width / ems(s)));
// The same over two lines, for text that would be too small on one
export const fit2 = (s, width, max, small) => { const one = fit(s, width, max); return one >= small ? one : Math.min(max, Math.floor(width / (ems(s) / 2 + 1))); };
// Cut with … to fit, and without emoji, which the fonts don't have
export function clip(s, width, size) {
  const clean = String(s).replace(/[\p{Extended_Pictographic}\u{1f1e6}-\u{1f1ff}\u{1f3fb}-\u{1f3ff}\ufe0f\u200d\u20e3]/gu, '').replace(/./gsu, (ch) => (undrawable.has(ch) ? '' : ch)).replace(/\s+/g, ' ').trim() || '?';
  if (ems(clean) * size <= width) return clean;
  let out = '';
  for (const ch of clean) { if (ems(`${out}${ch}…`) * size > width) break; out += ch; }
  return `${out.trim()}…`;
}
