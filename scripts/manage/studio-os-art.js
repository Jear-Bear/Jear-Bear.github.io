// studio-os-art.js: the pictures of the computer in the studio (studio-os.js), all drawn here in big pixels: the icons,
// the wallpapers, the daruma who lives on it, and the arrow that marks where a main quest goes.

const painter = (x) => (a, b, w, h, c) => { x.fillStyle = c; x.fillRect(a, b, w, h); };
const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const INK = '#2f1d38';

// --- The arrow over what a main quest needs, 17 by 20 ------------------------------------------------
export function arrow(x, a = 0, b = 0) {
  const R = painter(x); R(a + 4, b, 9, 10, INK); for (let i = 0; i < 9; i++) R(a + i, b + 9 + i, 17 - i * 2, 2, INK);
  R(a + 5, b + 1, 7, 9, '#ffc93d'); for (let i = 0; i < 7; i++) R(a + 2 + i, b + 10 + i, 13 - i * 2, 1, '#ffc93d');
  R(a + 5, b + 1, 2, 9, '#fff0a6'); R(a + 3, b + 10, 2, 1, '#fff0a6'); R(a + 4, b + 11, 2, 1, '#fff0a6'); R(a + 11, b + 1, 1, 9, '#e8902c'); for (let i = 0; i < 6; i++) R(a + 13 - i, b + 10 + i, 1, 1, '#e8902c');
}
export function arrowSheet() { const c = sheet(17, 20); arrow(c.getContext('2d')); return c; }

// --- Icons, 24 by 24 -----------------------------------------------------------------------------------
const DRAW = {
  quests(R) { R(5, 3, 15, 18, INK); R(3, 2, 6, 5, INK); R(16, 17, 6, 5, INK); R(6, 4, 13, 16, '#fff1cf'); R(4, 3, 4, 3, '#f0c98a'); R(17, 18, 4, 3, '#f0c98a'); R(6, 17, 11, 3, '#ffe2ae'); R(11, 6, 3, 7, '#e0455a'); R(11, 15, 3, 2, '#e0455a'); },
  mail(R) { R(2, 5, 20, 15, INK); R(3, 6, 18, 13, '#fff6e2'); for (let i = 0; i < 9; i++) { R(3 + i, 6 + Math.floor(i * 0.8), 1, 2, '#f08aa5'); R(20 - i, 6 + Math.floor(i * 0.8), 1, 2, '#f08aa5'); } R(3, 17, 18, 2, '#ffe0c4'); R(10, 11, 4, 4, '#e0455a'); R(11, 12, 1, 1, '#ffb3c0'); },
  phone(R) { R(3, 5, 18, 5, INK); R(2, 6, 5, 6, INK); R(17, 6, 5, 6, INK); R(5, 11, 14, 10, INK); R(4, 6, 16, 3, '#ff7d7d'); R(3, 7, 3, 4, '#ff7d7d'); R(18, 7, 3, 4, '#ff7d7d'); R(4, 6, 16, 1, '#ffb0a8'); R(6, 12, 12, 8, '#e0455a'); R(8, 13, 8, 6, '#fff6e2'); for (let i = 0; i < 4; i++) R(9 + (i % 2) * 4, 14 + Math.floor(i / 2) * 3, 2, 1, INK); },
  week(R) { R(3, 4, 18, 18, INK); R(4, 5, 16, 16, '#fff6e2'); R(4, 5, 16, 5, '#f06d8a'); R(7, 2, 2, 5, INK); R(15, 2, 2, 5, INK); for (let i = 0; i < 9; i++) R(6 + (i % 3) * 5, 12 + Math.floor(i / 3) * 3, 3, 2, i === 4 ? '#e0455a' : '#d8c3dd'); },
  desk(R) { R(5, 2, 15, 16, INK); R(6, 3, 13, 14, '#ffe9c4'); R(3, 5, 15, 16, INK); R(4, 6, 13, 14, '#fff6e2'); [8, 11, 14].forEach((y, i) => R(6, y, i === 2 ? 5 : 9, 1, '#b99ec0')); R(12, 15, 6, 6, INK); R(13, 16, 4, 4, '#e0455a'); R(14, 17, 2, 2, '#ffd2d2'); },
  ask(R) { R(2, 3, 20, 14, INK); R(3, 2, 18, 16, INK); R(5, 17, 6, 5, INK); R(3, 4, 18, 12, '#8fd6ec'); R(4, 3, 16, 14, '#8fd6ec'); R(6, 16, 4, 4, '#8fd6ec'); R(4, 3, 16, 2, '#c9f1ff'); R(11, 5, 2, 10, '#fff6e2'); R(7, 9, 10, 2, '#fff6e2'); R(9, 7, 6, 6, '#fff6e2'); R(11, 9, 2, 2, '#ffc93d'); },
  camera(R) { R(2, 8, 15, 12, INK); R(16, 9, 6, 10, INK); R(4, 3, 6, 6, INK); R(10, 3, 6, 6, INK); R(3, 9, 13, 10, '#7a6bd6'); R(3, 9, 13, 2, '#a79bf2'); R(18, 11, 3, 6, '#5747ad'); R(5, 4, 4, 4, '#ffc93d'); R(11, 4, 4, 4, '#ffc93d'); R(6, 5, 2, 2, INK); R(12, 5, 2, 2, INK); R(5, 14, 3, 3, '#ff5c6c'); },
  bank(R) { R(5, 3, 4, 5, INK); R(15, 3, 4, 5, INK); R(4, 6, 16, 14, INK); R(6, 19, 12, 3, INK); R(6, 4, 2, 4, '#ffdf7e'); R(16, 4, 2, 4, '#ffdf7e'); R(5, 7, 14, 12, '#ffc93d'); R(7, 19, 10, 2, '#ffc93d'); R(5, 7, 14, 2, '#ffe79c'); R(8, 11, 2, 2, INK); R(14, 11, 2, 2, INK); R(11, 13, 2, 1, '#e0455a'); R(8, 16, 8, 2, '#e0455a'); R(11, 17, 2, 3, '#fff6e2'); },
  research(R) { R(4, 2, 11, 15, INK); R(2, 4, 15, 11, INK); R(5, 3, 9, 13, '#fff6e2'); R(3, 5, 13, 9, '#fff6e2'); R(5, 5, 9, 9, '#a5e3d3'); R(6, 6, 3, 3, '#e6fff8'); for (let i = 0; i < 7; i++) R(14 + i, 14 + i, 4, 4, INK); for (let i = 0; i < 6; i++) R(15 + i, 15 + i, 2, 2, '#e8902c'); },
  stats(R) { R(2, 3, 20, 18, INK); R(3, 4, 18, 16, '#fff6e2'); R(5, 13, 3, 6, '#f06d8a'); R(10, 9, 3, 10, '#ffc93d'); R(15, 6, 3, 13, '#5bbfa5'); R(4, 19, 16, 1, '#cbb3d2'); },
  city(R) { R(2, 3, 20, 18, INK); R(3, 4, 18, 16, '#4b3f8f'); R(3, 14, 18, 6, '#6e58b8'); R(15, 6, 4, 4, '#fff1cf'); R(14, 5, 3, 3, '#4b3f8f'); [[5, 6], [9, 9], [6, 11], [12, 5], [17, 12]].forEach(([a, b]) => R(a, b, 1, 1, '#ffe79c')); [[5, 15], [10, 14], [15, 15]].forEach(([a, b]) => { R(a, b, 3, 3, '#ffc6a0'); R(a - 1, b + 3, 5, 2, '#f06d8a'); }); },
  shelf(R) { R(6, 2, 12, 11, INK); R(2, 3, 20, 7, INK); R(8, 12, 8, 6, INK); R(5, 17, 14, 5, INK); R(7, 3, 10, 9, '#ffc93d'); R(3, 4, 3, 5, '#ffc93d'); R(18, 4, 3, 5, '#ffc93d'); R(4, 5, 2, 3, INK); R(18, 5, 2, 3, INK); R(8, 3, 2, 8, '#fff0a6'); R(10, 12, 4, 6, '#e8902c'); R(6, 18, 12, 3, '#7a4c6a'); },
  album(R) { R(3, 3, 16, 17, INK); R(6, 5, 16, 17, INK); R(4, 4, 14, 15, '#ffe9c4'); R(7, 6, 14, 15, '#fff6e2'); R(8, 7, 12, 9, '#8fd6ec'); R(8, 12, 12, 4, '#6fbf6a'); R(15, 8, 3, 3, '#ffe79c'); R(10, 10, 4, 4, '#ffc6a0'); R(9, 14, 6, 2, '#5a7fc0'); R(9, 9, 5, 2, INK); },
  out(R) { R(2, 11, 20, 11, INK); R(3, 12, 18, 9, '#5bbfa5'); R(3, 12, 18, 2, '#a5e3d3'); R(8, 14, 8, 3, INK); R(9, 2, 6, 9, INK); R(6, 5, 12, 3, INK); R(10, 3, 4, 8, '#ffc93d'); R(7, 6, 10, 1, '#ffc93d'); R(8, 5, 8, 1, '#ffc93d'); },
  tabs(R) { R(2, 5, 9, 4, INK); R(2, 7, 20, 14, INK); R(3, 6, 7, 3, '#ffd98a'); R(3, 9, 18, 11, '#ffc93d'); R(3, 9, 18, 2, '#ffe79c'); R(9, 13, 6, 4, '#fff6e2'); R(10, 14, 4, 1, '#e8902c'); },
  look(R) { R(9, 2, 6, 20, INK); R(2, 9, 20, 6, INK); R(4, 4, 16, 16, INK); R(10, 3, 4, 18, '#cbb3d2'); R(3, 10, 18, 4, '#cbb3d2'); R(5, 5, 14, 14, '#cbb3d2'); R(5, 5, 14, 2, '#eadcf0'); R(8, 8, 8, 8, INK); R(9, 9, 6, 6, '#f06d8a'); R(10, 10, 2, 2, '#ffd2d2'); },
  gift(R) { R(2, 7, 20, 6, INK); R(4, 12, 16, 10, INK); R(6, 2, 5, 6, INK); R(13, 2, 5, 6, INK); R(3, 8, 18, 4, '#f06d8a'); R(5, 13, 14, 8, '#ff9db2'); R(10, 8, 4, 13, '#ffc93d'); R(7, 3, 3, 4, '#ffc93d'); R(14, 3, 3, 4, '#ffc93d'); },
};
export function icon(id) { const c = sheet(24, 24); c.setAttribute('aria-hidden', 'true'); (DRAW[id] || DRAW.tabs)(painter(c.getContext('2d'))); return c; }

// --- The daruma, 24 by 24. mood: idle, happy or gift ----------------------------------------------------
export function daruma(c, { blink = false, mood = 'idle', lift = 0 } = {}) {
  c.width = 24; c.height = 26; const x = c.getContext('2d'); const R = painter(x); const y = 3 - lift;
  R(6, y, 12, 1, INK); R(4, y + 1, 16, 2, INK); R(2, y + 3, 20, 4, INK); R(1, y + 7, 22, 10, INK); R(2, y + 17, 20, 3, INK); R(5, y + 20, 14, 2, INK);
  R(6, y + 1, 12, 2, '#e8485c'); R(4, y + 3, 16, 4, '#e8485c'); R(2, y + 7, 20, 10, '#e8485c'); R(3, y + 17, 18, 2, '#c93650'); R(6, y + 19, 12, 2, '#c93650'); R(7, y + 1, 5, 1, '#ff8a92'); R(4, y + 4, 2, 5, '#ff8a92');
  R(6, y + 5, 12, 9, '#ffe9d0'); R(5, y + 7, 14, 6, '#ffe9d0'); R(6, y + 5, 4, 1, INK); R(14, y + 5, 4, 1, INK); R(6, y + 6, 2, 1, INK); R(16, y + 6, 2, 1, INK);
  if (mood === 'happy') { R(7, y + 8, 1, 1, INK); R(8, y + 7, 2, 1, INK); R(10, y + 8, 1, 1, INK); R(13, y + 8, 1, 1, INK); R(14, y + 7, 2, 1, INK); R(16, y + 8, 1, 1, INK); } else if (blink) { R(7, y + 9, 3, 1, INK); R(14, y + 9, 3, 1, INK); } else { R(7, y + 7, 3, 4, '#fff'); R(14, y + 7, 3, 4, '#fff'); R(8, y + 8, 2, 3, INK); R(14, y + 8, 2, 3, INK); R(8, y + 8, 1, 1, '#fff'); R(14, y + 8, 1, 1, '#fff'); }
  R(6, y + 11, 2, 1, '#ffae9e'); R(16, y + 11, 2, 1, '#ffae9e'); R(11, y + 11, 2, 1, INK); if (mood === 'happy') R(10, y + 12, 4, 1, INK); R(9, y + 15, 6, 1, '#ffc93d'); R(8, y + 17, 1, 2, '#ffc93d'); R(11, y + 16, 2, 4, '#ffc93d'); R(15, y + 17, 1, 2, '#ffc93d');
}

// --- Wallpapers ------------------------------------------------------------------------------------------
const mix = (a, b, k) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')}`;
const chance = (n) => { const s = Math.sin(n * 91.7) * 43758.5453; return s - Math.floor(s); };
export function wallpaper(c, kind, w = 256, h = 152) {
  c.width = w; c.height = h; const x = c.getContext('2d'); const R = painter(x);
  // The sky in bands, with a checkered edge between two of them
  const sky = (list, to) => { const n = list.length - 1; const B = 14; R(0, 0, w, h, list[n]); for (let i = 0; i < B; i++) { const k = (i / (B - 1)) * n; const a = Math.min(n - 1, Math.floor(k)); const color = mix(list[a], list[a + 1], k - a); const y = Math.round((i / B) * to); const y2 = Math.round(((i + 1) / B) * to); R(0, y, w, y2 - y, color); if (i) for (let q = 0; q < w; q += 4) R(q + (i % 2) * 2, y - 2, 2, 2, color); } };
  const hill = (base, tall, wide, off, color, edge) => { for (let i = 0; i < w; i++) { const y = Math.round(base - Math.sin((i + off) / wide) * tall - Math.sin((i + off) / (wide * 0.37)) * tall * 0.24); R(i, y, 1, h - y, color); if (edge) R(i, y, 1, 2, edge); } };
  const peak = (cx, top, base, color, snow) => {
    const tall = base - top; for (let y = top; y < h; y++) { const k = (y - top) / tall; const half = Math.round(7 + k * 24 + k ** 2.4 * 48); R(cx - half, y, half * 2, 1, color); const deep = (d) => top + tall * 0.26 + [0, 3, 7, 4, 9, 5, 1, 6][Math.abs(d + 40) >> 2 & 7]; for (let d = -half + 1; d < half - 1; d++) if (y < deep(d)) R(cx + d, y, 1, 1, snow); }
  };
  if (kind === 'yoru') {
    sky(['#1b1740', '#3a2a6b', '#7a4a8e', '#e08a8f'], h * 0.74); for (let i = 0; i < 70; i++) { const a = Math.floor(chance(i) * w); const b = Math.floor(chance(i + 200) * h * 0.5); R(a, b, i % 9 ? 1 : 2, i % 9 ? 1 : 2, i % 4 ? '#cfc4ff' : '#fff1cf'); }
    x.fillStyle = '#fff1cf'; for (let j = -11; j <= 11; j++) { const q = Math.round(Math.sqrt(121 - j * j)); R(196 - q, 34 + j, q * 2, 1, '#fff1cf'); } [[190, 30, 5], [200, 38, 4], [193, 40, 3]].forEach(([a, b, s]) => R(a, b, s, s - 1, '#f0dcb4'));
    peak(92, 52, Math.round(h * 0.78), '#40306f', '#cfc0ee'); hill(h * 0.8, 7, 38, 10, '#2c2156', '#3b2d6e'); hill(h * 0.89, 5, 24, 60, '#1c1538', '#2c2156');
    const lamp = (a, b) => { R(a, b, 7, 9, '#ff9a4a'); R(a + 1, b + 1, 5, 7, '#ffd98a'); R(a + 1, b - 1, 5, 1, INK); R(a + 1, b + 9, 5, 1, INK); R(a + 3, b - 5, 1, 4, INK); }; [[18, 26], [42, 20], [66, 24], [150, 20], [174, 14], [226, 22]].forEach(([a, b]) => lamp(a, b)); for (let i = 0; i < w; i++) R(i, Math.round(16 + Math.sin(i / 40) * 6), 1, 1, '#120d28');
  } else if (kind === 'matcha') {
    sky(['#cfeadf', '#e6f3cf', '#fff3cf'], h * 0.6); for (let j = -9; j <= 9; j++) { const q = Math.round(Math.sqrt(81 - j * j)); R(56 - q, 30 + j, q * 2, 1, '#ffb86a'); } peak(184, 40, Math.round(h * 0.66), '#8fb8a8', '#f6fff6'); hill(h * 0.66, 7, 34, 0, '#9ccb78', '#b9df94');
    for (let r = 0; r < 7; r++) { const y0 = h * (0.7 + r * 0.048); for (let i = 0; i < w; i++) { const y = Math.round(y0 - Math.sin((i + r * 9) / 30) * 4); R(i, y, 1, 8, r % 2 ? '#6fae55' : '#7dbb60'); R(i, y, 1, 2, r % 2 ? '#9ad27a' : '#a9dd88'); if ((i + r * 3) % 7 === 0) R(i, y + 3, 1, 4, '#5b9846'); } }
    [[30, 24, 30], [110, 16, 24], [214, 26, 26]].forEach(([a, b, s]) => { R(a, b, s, 4, '#fffdf2'); R(a + 5, b - 3, s - 12, 3, '#fffdf2'); });
  } else {
    sky(['#ffc9d6', '#ffdcd6', '#fff0d8'], h * 0.7); for (let j = -10; j <= 10; j++) { const q = Math.round(Math.sqrt(100 - j * j)); R(76 - q, 36 + j, q * 2, 1, '#ff8f9c'); } peak(150, 46, Math.round(h * 0.74), '#c79ac6', '#fff8fb'); hill(h * 0.76, 6, 36, 8, '#e59ab5', '#f6b7cb'); hill(h * 0.86, 5, 26, 40, '#c9d98a', '#e0eba8'); hill(h * 0.93, 3, 18, 90, '#a9c46c', '#c6d98a');
    const tree = (a, b, s) => { R(a - 2, b, 5, 34, '#7a4c5a'); R(a - 9, b + 6, 8, 3, '#7a4c5a'); R(a + 3, b + 2, 9, 3, '#7a4c5a'); for (let i = 0; i < 46; i++) { const q = chance(i + a) * 6.28; const r = Math.sqrt(chance(i + a + 50)) * s; R(Math.round(a + Math.cos(q) * r * 1.4) - 3, Math.round(b - 4 + Math.sin(q) * r * 0.8) - 2, 7, 5, ['#ffb7cd', '#ff9fbd', '#ffd3df'][i % 3]); } }; tree(226, 82, 24); tree(16, 96, 17);
    for (let i = 0; i < 34; i++) R(Math.floor(chance(i + 7) * w), Math.floor(chance(i + 77) * h * 0.92), 2, 1, i % 2 ? '#ff9fbd' : '#fff');
  }
}

// The same desktop, tiny, on the screen in the room. x: 96 by 58. news: something main is new
export function tinyDesktop(x, { kind = 'yoru', news = 0, beat = 0, open = true, w = 96, h = 58 }) {
  const R = painter(x); const P = { yoru: ['#3a2a6b', '#7a4a8e', '#2c2156', '#2a2344', '#8f7fd8', '#f6ecff'], matcha: ['#cfeadf', '#e6f3cf', '#7dbb60', '#fffbea', '#6fae55', '#4b6b3c'], sakura: ['#ffc9d6', '#fff0d8', '#e59ab5', '#fff8ec', '#f06d8a', '#8a5a78'] }[kind] || []; const s = w / 96; const B = (a, b, c, d, col) => R(Math.round(a * s), Math.round((b * h) / 58), Math.max(1, Math.round(c * s)), Math.max(1, Math.round((d * h) / 58)), col);
  B(0, 0, 96, 30, P[0]); B(0, 26, 96, 26, P[1]); B(0, 40, 96, 12, P[2]); B(0, 51, 96, 7, INK); B(1, 52, 95, 6, P[3]); B(2, 53, 11, 4, '#f06d8a'); B(82, 53, 11, 4, P[4]);
  [['#fff1cf'], ['#ff7d7d'], ['#ffc93d'], ['#8fd6ec'], ['#f06d8a'], ['#a5e3d3'], ['#7a6bd6'], ['#ffc93d']].forEach(([c], i) => { B(4 + Math.floor(i / 4) * 12, 4 + (i % 4) * 11, 8, 8, INK); B(5 + Math.floor(i / 4) * 12, 5 + (i % 4) * 11, 6, 6, c); });
  if (open) { B(37, 7, 50, 38, INK); B(38, 8, 48, 5, P[4]); B(38, 13, 48, 31, P[3]); [30, 34, 24].forEach((q, i) => { B(42, 17 + i * 8, 4, 4, i ? P[4] : '#ffc93d'); B(49, 18 + i * 8, q - (beat % 3 === i ? 2 : 0), 2, P[5]); }); }
  // Something new: an envelope pops up over it all, and its badge blinks
  if (news) { const up = beat % 4 < 2 ? 0 : 1; B(54, 24 - up, 32, 22, INK); B(55, 25 - up, 30, 20, '#fff6e2'); for (let i = 0; i < 15; i++) { B(55 + i, 25 - up + Math.round(i * 0.7), 1, 2, '#f08aa5'); B(84 - i, 25 - up + Math.round(i * 0.7), 1, 2, '#f08aa5'); } if (beat % 2) { B(79, 18 - up, 11, 11, '#e0455a'); B(84, 20 - up, 2, 4, '#fff6e2'); B(84, 26 - up, 2, 1, '#fff6e2'); } }
}
