// studio-art.js: draws the studio on a small canvas, one rectangle at a time (no image files, so
// nothing to load and nothing the page's policy has to allow). The room is modeled on the one in the
// videos: the folding screen, the corner shelf, the frog print, the two wall shelves and the red-brown
// desk. Book covers are invented, papers hold no words, and the window shows only sky.

import { arrow, tinyDesktop } from './studio-os-art.js?v=2';

export const W = 384;
export const H = 200;
const FLOOR = 150;

// Where he can put his feet. Everything stands against the wall side, so the floor is one line that dips
// around what sticks out: how far back he can go at x, with the room's own extras counted
export const FRONT = 181; const BACK = 163; const FEET = 9; export const EDGE = [14, 370, 196];
const SOLID = [[52, 70, 166], [282, 317, 181]];                                                    // the softbox's legs, the chair
const EXTRA = { bonsai: [88, 108, 164], fish: [149, 162, 167], cat: [176, 202, 188] };
export const ground = (x, items = []) => [...SOLID, ...items.map((i) => EXTRA[i]).filter(Boolean)].reduce((y, [a, b, d]) => (x > a - FEET && x < b + FEET ? Math.max(y, d) : y), BACK);

const PAL = {
  k: '#17121c', h: '#2c201d', H: '#463229', s: '#f0c39e', S: '#d49a79', e: '#1c1426', m: '#a85a55',
  t: '#3c628f', T: '#28466b', l: '#a9c0d6', w: '#f2efe6', p: '#33353f', P: '#25262f', r: '#b9d3e4', o: '#e8925a', c: '#f7e3bf',
};
const HEAD = [
  '...hhhHhhh....',
  '..hhhHhhhhhh..',
  '.rhhhhhhHhhhr.',
  '.rhhhhhhhhhhr.',
  'rrhhhshhsshhrr',
  'rrhhsssshsshrr',
  'rrhssessssesrr',
  '.rsssessssess.',
  '..sssmsssmsS..',
  '..ssssmmmssS..',
  '...sssssssS...',
  '.....sssS.....',
];
const BODY = [
  '...ttwwwwtTt..',
  '..tlttwwwttlT.',
  '..ttTtwwwtTtT.',
  '..llllwwwlllT.',
  '..stlTwwwttlS.',
  '..sttTwwwtTtS.',
  '...tllwwwllT..',
  '...ppppppppp..',
];
const LEGS = [
  ['...ppppppPP...', '...ppp..PPP...', '...ppp..PPP...', '...ppp..PPP...', '...www..www...'],
  ['...ppppppPP...', '..pppp..PPP...', '..ppp...PPP...', '.wpp.....PP...', '.ww......www..'],
  ['...ppppppPP...', '...ppp.PPPP...', '...ppp..PPPP..', '...ppw...PPw..', '...ww....ww...'],
];
const SIT = ['...pppppppppp.', '...ppppppppPP.', '.........pPP..', '.........pPP..', '.........www..'];
const CAT = ['c....c........', 'cc..cc........', 'cccccc........', 'cecce.........', 'ccmccc......oo', '.ccccccoo....o', '.cccccccco...o', '.ccccccccco.oo', '.cccccccccooo.', '.cc.cc..cc.c..'];
const NAP = ['..............', '......cooc....', '.c.c.cccoocc..', '.cccccccccccc.', 'cccccccccccccc', 'ckccckcccccooc', '.cccmccccooooo'];

const cache = {};
const cached = (key, make) => cache[key] || (cache[key] = make());

// Doubles a sprite while keeping its corners smooth, so he's as tall as the furniture
function doubled(g) {
  const at = (j, i) => (g[j] && g[j][i]) || '.';
  const out = [];
  for (let j = 0; j < g.length; j++) {
    const a = []; const b = [];
    for (let i = 0; i < g[0].length; i++) {
      const e = at(j, i); const n = at(j - 1, i); const w = at(j, i - 1); const r = at(j, i + 1); const u = at(j + 1, i);
      const ok = n !== u && w !== r;
      a.push(ok && w === n ? w : e, ok && n === r ? r : e);
      b.push(ok && w === u ? w : e, ok && u === r ? r : e);
    }
    out.push(a.join(''), b.join(''));
  }
  return out;
}
function hero(pose, step, bob) {
  return cached(`${pose}${step}${bob}`, () => {
    const g = Array.from({ length: 30 }, () => Array(14).fill('.'));
    const put = (rows, b) => rows.forEach((row, j) => [...row].forEach((c, i) => { if (c !== '.') g[b + j][i] = c; }));
    if (pose === 'sit') { put(HEAD, 2); put(BODY, 14); put(SIT, 21); } else { put(LEGS[step], 22); put(BODY, 14 + bob); put(HEAD, 2 + bob); }
    return doubled(g);
  });
}

export const FROG = ['...GG....GG.....', '..GwwG..GwwG....', '..GwGGGGGGwG....', '..GGGGGGGGGGG...', '..GGG.....GGG...', '.GGG........GG..', '.GG..........G..', '.GG..........G..', 'GGG..........G..', 'GGG..........GG.', 'GGGG........GGG.', 'GGGGG......G.GGG', '.GGGGG....GG.GG.', '.G.G.GGGGG...G.G'];
export const LITTLE = ['..GG..GG..', '.GwGGGGwG.', '.GGGGGGGG.', '.GG....GG.', 'GG......G.', 'GG......GG', 'GGG....G.G', '.G.GGGG..G'];

const FONT = {
  F: ['111', '100', '110', '100', '100'], U: ['101', '101', '101', '101', '111'], L: ['100', '100', '100', '100', '111'], T: ['111', '010', '010', '010', '010'],
  I: ['111', '010', '010', '010', '111'], M: ['101', '111', '111', '101', '101'], E: ['111', '100', '110', '100', '111'], O: ['010', '101', '101', '101', '010'],
  N: ['101', '111', '111', '111', '101'], A: ['010', '101', '111', '101', '101'], R: ['110', '101', '110', '101', '101'], ' ': ['0', '0', '0', '0', '0'],
};

// Rain outside a window of w by h at a, b: thin cloud over the sky, streaks behind the glass, and drops that sit on it until they run. t: seconds
export function rainOn(x, a, b, w, h, t, day) {
  const r = (n) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); }; const R = (i, j, c, d, col) => { const y0 = Math.max(0, j); const y1 = Math.min(h, j + d); if (i >= 0 && i + c <= w && y1 > y0) { x.fillStyle = col; x.fillRect(a + i, b + y0, c, y1 - y0); } };
  R(0, 0, w, h, day ? 'rgba(142,160,176,.62)' : 'rgba(26,28,50,.5)'); const many = Math.round((w * h) / 150);
  for (let i = 0; i < many; i++) { const fast = 95 + r(i) * 70; const run = h + 24; const y = Math.floor((r(i + 0.31) * run + t * fast) % run) - 12; const turn = Math.floor((r(i + 0.31) * run + t * fast) / run); const c = Math.floor(r(i * 1.7 + turn * 0.37) * w); const long = 4 + Math.floor(r(i + 0.73) * 6); R(c, y, 1, long, day ? 'rgba(236,244,250,.55)' : 'rgba(168,184,226,.42)'); }
  const drops = Math.round((w * h) / 170);
  for (let i = 0; i < drops; i++) {
    const c = Math.floor(r(i * 2.3 + 5) * (w - 2)); const wait = 6 + r(i + 40) * 18; const at = t + r(i + 90) * wait; const k = (at % wait) / wait; const lap = Math.floor(at / wait); const top = Math.floor(r(i * 3.1 + lap * 0.61) * h * 0.86); const fell = i % 3 === 0 && k > 0.72 ? Math.floor(((k - 0.72) / 0.28) ** 1.6 * h * 0.8) : 0; const y = top + fell; const big = i % 3 === 0;
    if (fell > 2) R(c, Math.max(top, y - 22), 1, Math.min(22, fell), day ? 'rgba(255,255,255,.2)' : 'rgba(190,204,240,.16)');
    if (!big) { R(c, y, 1, 1, day ? 'rgba(255,255,255,.6)' : 'rgba(196,210,244,.42)'); continue; }
    R(c, y, 2, 3, day ? 'rgba(86,112,134,.32)' : 'rgba(150,168,214,.26)'); R(c, y, 1, 1, day ? 'rgba(255,255,255,.9)' : 'rgba(228,236,255,.7)'); R(c + 1, y + 2, 1, 1, day ? 'rgba(255,255,255,.7)' : 'rgba(200,214,250,.5)');      // light above, and the room's light caught below
  }
}

// v: { stage 0 to 4, items [], papers, ring, coin, rec, done, rest, day, daruma, me { x, y, pose, flip }, t, marks [{ x, y }], near [x, y, w, h] }
export function draw(x, v) {
  const R = (a, b, w, h, c) => { x.fillStyle = c; x.fillRect(Math.round(a), Math.round(b), w, h); };
  const spr = (rows, a, b, flip) => rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const c = PAL[row[flip ? row.length - 1 - i : i]]; if (c) R(a + i, b + j, 1, 1, c); } });
  const disc = (cx, cy, r, c) => { for (let j = -r; j <= r; j++) { const w = Math.floor(Math.sqrt((r + 0.4) ** 2 - j * j)); R(cx - w, cy + j, w * 2 + 1, 1, c); } };
  const glow = (cx, cy, r, c, a) => { x.globalAlpha = a; for (let k = 6; k > 0; k--) disc(cx, cy, Math.round((r * k) / 6), c); x.globalAlpha = 1; };
  const word = (s, a, b, c) => { let q = a; [...s].forEach((ch) => { FONT[ch].forEach((row, j) => [...row].forEach((bit, i) => { if (bit === '1') R(q + i * 2, b + j * 2, 2, 2, c); })); q += ch === ' ' ? 5 : 8; }); };
  const { stage: st, day } = v; const t = v.t || 0; const has = (i) => v.items.includes(i);
  const blink = Math.floor(t / 6) % 2;

  // Wall and carpet
  const wall = day ? ['#d9d2bf', '#cfc7b2', '#b7ad95'] : ['#7b7059', '#6f6450', '#4e4636'];
  R(0, 0, W, FLOOR, wall[0]); R(0, 0, W, 6, wall[1]);
  R(170, 0, 1, FLOOR, wall[2]); R(171, 0, W - 171, FLOOR, wall[1]);          // the corner, and the side wall
  R(0, FLOOR - 6, W, 6, day ? '#efe8d8' : '#8f8468'); R(0, FLOOR - 1, W, 1, wall[2]);
  const fl = day ? ['#aaa49a', '#9a948a', '#bab4aa'] : ['#575149', '#4a453e', '#665f56'];
  R(0, FLOOR, W, H - FLOOR, fl[0]); R(0, FLOOR, W, 2, fl[1]);
  for (let j = 0; j < 48; j += 2) for (let i = (j * 7) % 13; i < W; i += 9 + ((i * 5 + j * 3) % 8)) R(i, FLOOR + 2 + j, 2, 1, fl[1 + ((i + j) % 2)]);

  // The window: a plain sky, never a real view. The sky is the audience, so it fills up as the room grows
  const slats = (a, y, w, h) => { R(a, y, w, h, day ? '#e6e2d6' : '#8d8a80'); for (let j = 2; j < h; j += 3) R(a, y + j, w, 1, day ? '#bdb8a8' : '#625f57'); R(a + 6, y, 1, h, '#00000022'); R(a + w - 7, y, 1, h, '#00000022'); };
  const wx = 8, wy = 22, ww = 38, wh = 84;
  R(wx - 3, wy - 3, ww + 6, wh + 6, day ? '#efe8d8' : '#5d5544'); R(wx - 1, wy - 1, ww + 2, wh + 2, '#17151b');
  (day ? ['#8fc4e2', '#a4d0e6', '#bbdcea', '#d2e8ec'] : ['#14132e', '#1d1b40', '#2a2653', '#3a3064']).forEach((c, i) => R(wx, wy + i * 21, ww, 21, c));
  const sky = [[7, 22], [29, 30], [16, 38], [33, 52], [5, 50], [22, 60], [11, 68], [30, 74], [18, 25], [26, 44], [4, 36], [13, 54], [35, 65], [20, 76], [8, 78], [31, 22], [24, 34], [3, 61], [27, 56], [15, 46], [34, 40], [10, 30], [21, 70], [6, 72]].slice(0, 6 + st * 5);
  if (day) { R(wx + 5, wy + 30, 14, 4, '#fff'); R(wx + 9, wy + 27, 8, 4, '#fff'); R(wx + 20, wy + 58, 14, 3, '#f4fafc'); sky.filter((q, i) => i % 2).forEach(([a, b], i) => { const f = (i + blink) % 2; R(wx + a - 1, wy + b - f, 1, 1, '#4d5f70'); R(wx + a, wy + b, 1, 1, '#4d5f70'); R(wx + a + 1, wy + b - f, 1, 1, '#4d5f70'); }); }
  else { disc(wx + 27, wy + 27, 5, '#fff3d0'); sky.forEach(([a, b], i) => { R(wx + a, wy + b, 1, 1, (i + blink) % 4 ? '#f4ecff' : '#9a8bc4'); if (i % 5 === 0) { R(wx + a - 1, wy + b, 3, 1, '#b9aee0'); R(wx + a, wy + b - 1, 1, 3, '#f4ecff'); } }); }
  if (v.rain) rainOn(x, wx, wy, ww, wh, t * 0.07, day);
  R(wx, wy + 48, ww, 2, '#17151b'); slats(wx, wy, ww, 15); R(wx + 32, wy + 15, 1, 22, day ? '#cfc9ba' : '#8d8a80');
  R(67, 19, 46, 40, day ? '#efe8d8' : '#5d5544'); slats(70, 22, 40, 36);          // the second one stays shut behind the screen

  // Ceiling fan with its lamp
  const spin = Math.floor(t / 2) % 4; const bl = [40, 30, 14, 30][spin];
  R(97, 0, 2, 5, '#d8d4c8'); R(98 - bl, 7, bl * 2, 2, day ? '#8d8a80' : '#4c4940'); R(98 - [10, 24, 36, 24][spin], 6, [20, 48, 72, 48][spin], 1, day ? '#a5a196' : '#5f5b50');
  R(91, 4, 14, 5, '#c4c0b4'); R(92, 9, 12, 3, day ? '#fbf6e6' : '#fff3cf'); R(94, 12, 8, 1, day ? '#fbf6e6' : '#fff3cf'); R(103, 12, 1, 12, '#b9b4a4'); R(93, 12, 1, 8, '#b9b4a4');
  if (!day) glow(98, 12, 26, '#ffe9b8', 0.03);

  // The folding screen, lit warm from behind
  [[58, 46, 26], [84, 43, 30], [114, 45, 28]].forEach(([a, y, w], n) => {
    const lit = day ? ['#f4f0e4', '#faf7ee', '#fffdf6', '#faf6ea', '#f1ecde'] : [['#a08a62', '#b99c68', '#cfae70', '#dcb877', '#d3a663'], ['#c3a76c', '#dcbb76', '#f0cd85', '#f8d88f', '#eebd72'], ['#b0955f', '#c9a869', '#dfbb76', '#ecc681', '#dfae68']][n];
    R(a, y, w, 157 - y, '#5b211c'); R(a, y, 1, 157 - y, '#83362c'); R(a + w - 1, y, 1, 157 - y, '#2f100e');
    lit.forEach((c, i) => R(a + 3, y + 3 + i * 21, w - 6, 22, c)); R(a + 3, y + 107, w - 6, 153 - y - 107, lit[4]);
    for (let i = a + 7; i < a + w - 4; i += 5) R(i, y + 3, 1, 150 - y, '#5b211c');
    for (let j = y + 11; j < 150; j += 9) R(a + 3, j, w - 6, 1, '#5b211c');
  });
  if (!day) glow(100, 104, 44, '#ffc56e', 0.022);

  // Corner shelf: the reading corner, where companies get looked up
  R(145, 38, 21, 100, '#33231c'); R(165, 38, 1, 100, '#5a4032'); for (let i = 0; i < 12; i++) R(145 + i, 138 + i, 20 - i, 1, '#33231c');
  [57, 78, 98, 118, 137].forEach((y) => { R(144, y, 23, 2, '#6b4a38'); R(144, y + 2, 23, 1, '#231712'); });
  R(149, 47, 14, 9, '#eceef0'); R(148, 49, 2, 5, '#cfd3d8'); R(151, 45, 9, 2, '#cfd3d8'); R(152, 43, 7, 1, '#a9aeb6'); R(157, 50, 6, 4, '#cfd3d8'); R(153, 54, 1, 1, '#17151b');   // headset
  const book = (a, y, w, h, c, d) => { R(a, y - h, w, h, c); R(a, y - h + 2, w, 2, d || '#ffffff55'); R(a + w - 1, y - h, 1, h, '#00000033'); };
  [[147, 5, 15, '#2f8f72', '#f2d24a'], [152, 5, 16, '#d9604e'], [157, 4, 15, '#e8e2d2', '#7a9a4a'], [161, 4, 16, '#d8cfba', '#d9483b']].forEach(([a, w, h, c, d]) => book(a, 78, w, h, c, d));
  R(147, 86, 6, 3, '#eceef0'); R(148, 89, 4, 8, '#dfe2e6'); R(146, 87, 1, 6, '#cfd3d8'); R(153, 87, 1, 5, '#cfd3d8'); R(149, 91, 2, 1, '#17151b');   // its controllers
  [[155, 4, 14, '#2b55a8'], [159, 3, 15, '#e8ecf4', '#2b55a8'], [162, 3, 15, '#24479a']].forEach(([a, w, h, c, d]) => book(a, 98, w, h, c, d));
  [[147, 6, 15, '#3fae5a', '#e9f6ea'], [153, 3, 14, '#f2efe6', '#e8925a'], [156, 3, 14, '#f2efe6', '#d9483b'], [159, 3, 14, '#d95a68'], [162, 3, 14, '#efe9da', '#d95a68']].forEach(([a, w, h, c, d]) => book(a, 118, w, h, c, d));
  R(155, 128, 2, 8, '#4a2e26'); R(152, 130, 7, 1, '#4a2e26'); R(151, 135, 10, 2, '#2a1815'); [[148, 125], [151, 122], [155, 123], [159, 121], [162, 125], [149, 129], [160, 129], [156, 126], [153, 126]].forEach(([a, b], i) => { R(a, b, 3, 2, i % 2 ? '#f3b3d0' : '#e58ab4'); R(a + 1, b + 2, 1, 1, '#f9d3e4'); });   // blossom tree

  // Frog prints: one on the wall, and two that wait on the floor until the room gets its first upgrade
  const framed = (a, b, w, h, rows, ink, m) => { R(a - 2, b - 2, w + 4, h + 4, '#8a5f34'); R(a - 2, b - 2, w + 4, 1, '#c79a5e'); R(a - 1, b - 1, w + 2, h + 2, '#b98a50'); R(a, b, w, h, m); const ox = a + Math.floor((w - rows[0].length) / 2), oy = b + h - rows.length - (h > 20 ? 5 : 2); rows.forEach((r, j) => [...r].forEach((c, i) => { if (c !== '.') R(ox + i, oy + j, 1, 1, c === 'G' ? ink : '#fffaf0'); })); R(a + w - 4, b + 2, 3, 4, '#c9483b'); R(a + w - 3, b + 3, 1, 2, m); };
  framed(177, 60, 20, 27, FROG, '#234f38', '#efe7d2');
  if (st >= 1) { framed(337, 54, 13, 17, LITTLE, '#234f38', '#efe7d2'); framed(356, 54, 13, 17, LITTLE, '#7a4a2c', '#efe7d2'); }
  else { framed(44, 130, 12, 19, LITTLE, '#234f38', '#efe7d2'); }

  // Two staggered shelves on black brackets
  const plank = (a, y, w, legs) => { R(a, y, w, 4, '#8a5a38'); R(a, y, w, 1, '#b98256'); R(a, y + 3, w, 1, '#4a2e1e'); R(a + Math.floor(w / 2), y, 1, 4, '#4a2e1e'); legs.forEach((q) => { R(a + q, y + 4, 2, 9, '#17151b'); R(a + q - 1, y - 1, 4, 2, '#17151b'); R(a + q - 1, y + 4, 4, 2, '#17151b'); }); };
  plank(200, 46, 118, [8, 54, 62, 108]); plank(224, 84, 106, [8, 48, 56, 96]);
  // Top: books facing out, a small Mt. Fuji, a framed certificate, the daruma and the trophies
  R(203, 24, 14, 22, '#3f5488'); R(208, 31, 9, 6, '#c4504a'); R(203, 38, 14, 8, '#f0d83a'); R(205, 27, 7, 1, '#dfe6f2'); R(205, 40, 3, 5, '#26242c'); R(203, 34, 5, 4, '#8fb06a');
  R(218, 29, 7, 17, '#f4f1e8'); R(218, 40, 7, 6, '#f0d83a'); R(220, 31, 3, 1, '#26242c'); R(220, 35, 3, 2, '#7a4a2c');
  R(226, 28, 11, 18, '#a9aca8'); R(227, 33, 9, 12, '#dfe2e0'); R(228, 35, 3, 8, '#6d7478'); R(233, 37, 2, 6, '#8b9296'); R(228, 30, 6, 1, '#4b4f52');
  R(238, 30, 6, 16, '#e9f2f6'); R(239, 36, 4, 8, '#4a9ac4');
  for (let i = 0; i < 8; i++) { const k = 1 + Math.floor(i * 0.6); R(249 - k, 38 + i, k * 2, 1, i < 2 ? '#c4683a' : i < 5 ? '#f7f3ea' : '#e5dccb'); } R(246, 43, 6, 1, '#7a4a2c');
  R(255, 20, 18, 26, '#3a231c'); R(257, 22, 14, 22, '#f1ece2'); R(261, 24, 6, 2, '#a8663c'); [28, 31, 33, 35].forEach((y, i) => R(259, y, i ? 10 : 7, 1, '#b9ada0')); R(265, 38, 3, 3, '#d99a92'); if (day) R(258, 23, 3, 3, '#ffffff');
  const dx = 282, dy = 39; disc(dx, dy, 6, '#d3352c'); disc(dx - 1, dy - 2, 3, '#e2584a'); disc(dx, dy + 1, 4, '#fbe6c4'); R(dx - 4, dy - 2, 3, 1, '#1c1426'); R(dx + 2, dy - 2, 3, 1, '#1c1426'); R(dx - 3, dy, 2, 2, '#1c1426'); if (v.daruma) R(dx + 2, dy, 2, 2, '#1c1426'); R(dx - 1, dy + 4, 3, 1, '#d99a5b');
  for (let i = 0; i < Math.min(5, v.stamps || 0); i++) { const q = 291 + i * 5; R(q, 37, 4, 5, '#f2b84a'); R(q, 37, 1, 4, '#ffdf8a'); R(q + 1, 42, 2, 2, '#d99a2f'); R(q, 44, 4, 2, '#2a1815'); }
  // Bottom: novels and manga on both sides of the hako, whose screen is this week's calendar, then the coin cat
  R(227, 58, 14, 11, '#22383c'); R(229, 60, 8, 2, '#d9c25a'); [[229, 64], [233, 65], [237, 63]].forEach(([a, b]) => R(a, b, 2, 3, '#c99a7a')); R(227, 58, 14, 1, '#5a7478');
  [['#7a4a30', 14], ['#d9466a', 15], ['#d9466a', 15], ['#e8b04a', 14], ['#26345e', 14], ['#f2efe6', 15], ['#f2efe6', 15], ['#e8743a', 14]].forEach(([c, h], i) => book(226 + i * 3, 84, 3, h, c));
  R(251, 68, 19, 16, '#8a5a38'); R(251, 68, 19, 1, '#b98256'); R(253, 70, 15, 12, '#0c1420'); if (!day) glow(260, 76, 12, '#4ac4e0', 0.03);
  for (let i = 0; i < 7; i++) R(254 + i * 2, 71, 1, 1, '#d9e6ea');
  for (let j = 0; j < 4; j++) for (let i = 0; i < 7; i++) R(254 + i * 2, 73 + j * 2, 1, 1, v.rest && j === 1 && i === 5 ? '#6fd08a' : j === 1 && i === 3 ? '#ffb05a' : ['#1c5a78', '#2f9ac0', '#5ad8f0', '#17384c'][(i * 3 + j * 5) % 4]);
  [['#efe9da', 14], ['#d9483b', 14], ['#e8d9a8', 13], ['#efe9da', 14], ['#a8302a', 13], ['#a8302a', 13], ['#efe9da', 14], ['#f0d83a', 12]].forEach(([c, h], i) => book(272 + i * 3, 84, 3, h, c));
  R(297, 72, 11, 12, '#b5542a'); R(297, 72, 11, 1, '#d97a48'); R(306, 72, 2, 12, '#8a3c1c');
  const cy = 69; R(312, cy, 13, 15, '#f2b84a'); R(312, cy - 3, 4, 4, '#f2b84a'); R(321, cy - 3, 4, 4, '#f2b84a'); R(313, cy - 2, 2, 2, '#d9483b'); R(322, cy - 2, 2, 2, '#d9483b'); R(325, cy - 5 + (v.coin && blink ? 2 : 0), 3, 9, '#f2b84a'); R(314, cy + 4, 2, 1, '#1c1426'); R(320, cy + 4, 2, 1, '#1c1426'); R(317, cy + 5, 2, 1, '#d9483b'); R(313, cy + 8, 11, 1, '#d9483b'); R(316, cy + 9, 5, 5, '#fff0b8'); R(318, cy + 10, 1, 3, '#b07a55');

  // Rugs for a bigger room
  const rug = (a, b, w, h, c, d) => { R(a, b, w, h, c); R(a + 2, b + 2, w - 4, h - 4, d); R(a + 4, b + 4, w - 8, h - 8, c); for (let i = 0; i < w; i += 4) R(a + i, b + h, 2, 2, c); };
  if (st >= 1) rug(120, 168, 96, 22, '#8f3432', '#e6c08a');
  if (st >= 2) rug(14, 172, 80, 18, '#2f5f6a', '#cfe0cc');

  // Before the first upgrade the guest bed lives here, with a few loose cables
  if (st < 1 && !has('arcade')) {
    R(1, 112, 40, 45, '#141219'); [[4, 115], [4, 137]].forEach(([a, b]) => { R(a, b, 34, 18, day ? '#f4f2ec' : '#cfcac0'); R(a, b, 34, 4, day ? '#ffffff' : '#e2ddd2'); for (let i = 4; i < 34; i += 5) R(a + i, b + 4, 1, 14, '#2a2730'); for (let j = 8; j < 18; j += 5) R(a, b + j, 34, 1, '#2a2730'); R(a + 16, b, 2, 18, '#141219'); });
    R(2, 109, 36, 4, day ? '#ffffff' : '#e2ddd2'); R(4, 157, 3, 3, '#141219'); R(34, 157, 3, 3, '#141219');
  }
  if (st < 1) [[70, 165, 12], [81, 164, 8], [88, 165, 9], [96, 166, 5], [334, 165, 10], [343, 164, 8]].forEach(([a, b, w]) => R(a, b, w, 1, '#26242c'));

  // The softbox on its stand, facing him
  R(60, 98, 2, 62, '#141219'); for (let i = 0; i < 16; i++) { R(60 - i / 1.8, 148 + i, 1, 1, '#141219'); R(61 + i / 1.8, 148 + i, 1, 1, '#141219'); } R(58, 128, 6, 3, '#2f2c36');
  R(46, 88, 9, 8, '#1f1d25'); R(44, 90, 2, 4, '#141219'); R(47, 89, 4, 1, '#4b4654');
  for (let i = 0; i < 22; i++) { const k = 6 + Math.round(i * 0.75); R(55 + i, 92 - k, 1, k * 2, i % 7 === 0 ? '#3a3743' : '#1f1d25'); R(55 + i, 92 - k, 1, 1, '#55515f'); R(55 + i, 92 - Math.round(k / 3), 1, 1, '#33303b'); }
  R(77, 71, 4, 42, v.rec ? '#fff9e6' : day ? '#ece6d6' : '#cfc7b2'); R(76, 70, 1, 44, '#8d8a80');
  if (v.rec) { x.globalAlpha = 0.13; for (let i = 0; i < 90; i++) R(81 + i, 72 + i / 3, 1, 40 + i / 3, '#fff0b8'); x.globalAlpha = 1; }

  // A side table with the phone on it
  R(175, 124, 28, 3, '#7a4c34'); R(175, 124, 28, 1, '#a06c4a'); R(177, 127, 3, 30, '#4a2e1e'); R(198, 127, 3, 30, '#4a2e1e'); R(178, 145, 22, 2, '#5e3a28');
  const ring = v.ring && blink ? 1 : 0;
  R(180, 114, 18, 10, '#a92f29'); R(181, 113, 16, 10, '#d9483b'); R(181, 113, 16, 1, '#ef7a62'); disc(189, 118, 3, '#fff4dc'); disc(189, 118, 1, '#d9483b');
  R(177, 108 - ring, 24, 3, '#1c1426'); R(177, 108 - ring, 24, 1, '#453850'); R(176, 109 - ring, 6, 4, '#1c1426'); R(196, 109 - ring, 6, 4, '#1c1426');
  if (ring) [[173, 103], [171, 109], [204, 103], [206, 109]].forEach(([a, b]) => R(a, b, 3, 1, '#ffe9b8'));

  // The instrument case that leans on the desk
  R(237, 112, 7, 22, '#4b4a55'); R(238, 110, 5, 3, '#4b4a55'); R(237, 112, 1, 22, '#6b6a76'); disc(241, 139, 6, '#24232b'); disc(241, 148, 8, '#24232b'); R(240, 118, 1, 34, '#77757f'); disc(241, 149, 1, '#e08a92');

  // The desk: glossy red-brown, black underneath, with the two screens, speakers, lamp, mic and white keyboard
  R(250, 119, 132, 11, '#7d3524'); R(250, 119, 132, 1, '#a9553a'); [[262, 122, 30], [310, 124, 40], [286, 127, 24]].forEach(([a, b, w]) => R(a, b, w, 1, '#94452f')); R(250, 130, 132, 3, '#4c1c14'); R(250, 130, 132, 1, '#61261b');
  R(254, 133, 5, 27, '#17151b'); R(374, 133, 5, 27, '#17151b'); R(259, 133, 115, 15, '#1d1a20'); R(259, 148, 115, 10, '#00000040');
  R(350, 135, 21, 26, '#0e0d12'); R(350, 135, 21, 1, '#33303b'); R(353, 137, 2, 1, '#f2efe6'); [[142], [149], [156]].forEach(([y], i) => { disc(360, y, 3, (blink + i) % 3 ? '#c4283a' : '#ff4a5a'); disc(360, y, 1, '#3a0f16'); });   // the PC
  const speaker = (a) => { R(a, 103, 11, 18, '#7a4630'); R(a, 103, 11, 1, '#a86a4a'); R(a + 1, 105, 9, 15, '#1b191f'); disc(a + 5, 108, 1, '#4b4654'); disc(a + 5, 114, 3, '#3a3743'); disc(a + 5, 114, 1, '#17151b'); };
  speaker(265); speaker(366);
  R(268, 100, 9, 3, '#efe9da'); R(268, 101, 9, 1, '#c9c2b0');
  R(279, 90, 38, 25, '#141219'); R(281, 92, 34, 21, day ? '#23303a' : '#101a24'); R(296, 115, 4, 5, '#141219'); R(290, 119, 16, 2, '#141219'); if (v.think) for (let i = 0; i < 5; i++) R(284, 95 + i * 4, i < Math.floor(t / 2) % 6 ? 26 - ((i * 7) % 11) : 0, 2, '#f2a968');
  else for (let i = 0; i < 5; i++) R(284 + i * 6, 110 - ((i * 7 + 4) % 12), 4, 1 + ((i * 7 + 4) % 12), ['#2f9ac0', '#5ad8f0'][i % 2]); R(283, 111, 30, 1, '#3c5a6a');
  R(319, 88, 46, 28, '#141219'); x.save(); x.translate(321, 90); tinyDesktop(x, { kind: v.wear || 'yoru', news: v.mail, beat: Math.floor(t / 4), open: !v.mail, w: 42, h: 24 }); x.restore(); R(340, 116, 4, 4, '#141219'); R(332, 119, 20, 2, '#141219');
  R(338, 83, 9, 5, '#f2f0ea'); R(337, 84, 2, 3, '#17151b'); R(341, 88, 3, 1, '#cfcac0');   // webcam
  if (!day) glow(258, 108, 30, '#ffce78', 0.04); R(253, 100, 11, 18, day ? '#efe8d6' : '#ffd990'); R(255, 102, 7, 14, day ? '#fbf6e8' : '#fff1c4'); R(253, 100, 11, 1, day ? '#d8cfba' : '#e8b868'); R(254, 118, 9, 3, '#17151b');
  R(286, 123, 58, 6, '#1a181e'); R(299, 122, 27, 6, '#26242c'); for (let j = 0; j < 2; j++) for (let i = 0; i < 9; i++) R(300 + i * 3 - j, 123 + j * 2, 2, 1, (j === 0 && i === 8) ? '#d9483b' : (i === 0 || i === 8) ? '#55515f' : '#f6f3ea');
  R(330, 123, 4, 4, '#0c0b10'); R(331, 123, 1, 2, '#6b6a76'); R(337, 122, 10, 4, '#3ac0c4'); R(336, 124, 3, 4, '#d9486a'); R(345, 124, 3, 4, '#3ac0c4'); R(339, 123, 1, 1, '#f0d83a'); R(343, 123, 1, 1, '#d9486a'); R(351, 124, 7, 2, '#c79a5e'); R(352, 124, 5, 1, '#e8c48a');
  for (let i = 0; i < 9; i++) { R(275 - i / 1.6, 119 + i, 1, 1, '#0c0b10'); R(276 + i / 1.6, 119 + i, 1, 1, '#0c0b10'); } R(275, 112, 2, 10, '#0c0b10'); R(272, 109, 13, 4, '#0c0b10'); R(284, 108, 14, 6, '#24222a'); R(298, 109, 1, 4, '#24222a'); R(285, 109, 12, 1, '#3f3c48'); R(279, 108, 1, 6, '#d9483b'); R(282, 108, 1, 6, '#d9483b');   // the mic on its small tripod
  R(377, 60, 2, 72, '#141219'); R(376, 58, 4, 3, '#2f2c36'); R(374, 129, 8, 6, '#141219'); disc(374, 69, 4, '#9a5426'); disc(374, 64, 3, '#a8602e'); R(371, 61, 2, 2, '#9a5426'); R(376, 61, 2, 2, '#9a5426'); R(373, 64, 1, 1, '#1c1426'); R(375, 64, 1, 1, '#1c1426'); R(372, 67, 5, 1, '#6fc05a');   // pole and plush
  // The paper pile is the number of things waiting in Review
  for (let i = 0; i < v.papers; i++) { R(360 + ((i * 5) % 3), 128 - i * 3 - 2, 13, 3, i % 2 ? '#fff4dc' : '#ecd9b4'); R(360 + ((i * 5) % 3), 128 - i * 3, 13, 1, '#b79a76'); }
  if (v.papers) R(369, 128 - v.papers * 3, 3, 3, '#d9483b');

  // Camera on its tripod, pointed at the desk
  const cx = 212; for (let i = 0; i < 26; i++) { R(cx + 7 - i / 2.8, 133 + i, 1, 1, '#141219'); R(cx + 9 + i / 2.8, 133 + i, 1, 1, '#141219'); } R(cx + 7, 116, 3, 42, '#141219'); R(cx + 7, 121, 3, 2, '#e8743a'); R(cx + 5, 132, 7, 3, '#24212a'); R(cx + 5, 132, 2, 2, '#e8743a'); R(cx + 10, 132, 2, 2, '#e8743a');
  R(cx, 104, 16, 12, '#24212a'); R(cx, 104, 16, 1, '#4b4654'); R(cx + 16, 106, 6, 8, '#3c3844'); R(cx + 22, 107, 2, 6, '#7fc3d4'); R(cx + 5, 101, 7, 3, '#24212a'); R(cx + 2, 107, 5, 5, '#4b4654'); R(cx + 3, 114, 2, 1, '#6fd08a'); if (v.rec && blink) R(cx + 2, 102, 2, 2, '#ff4a3c');
  if (st >= 3) { // an editor's desk
    R(2, 134, 50, 4, '#c88d5e'); R(6, 138, 3, 24, '#7a4c3a'); R(46, 138, 3, 24, '#7a4c3a'); R(15, 110, 26, 19, '#141219'); R(17, 112, 22, 15, '#2b2344'); for (let i = 0; i < 6; i++) R(18 + i * 3, 121, 2, 2 + (i % 3), ['#f2a968', '#8fe0d0', '#d9483b'][i % 3]); R(18 + (Math.floor(t / 3) % 20), 113, 1, 13, '#fff4dc'); R(26, 129, 4, 5, '#141219');
  }
  if (st >= 4) {
    R(286, 1, 82, 18, '#1c1426'); R(288, 3, 78, 14, '#c0392f'); word('FULL TIME', 293, 5, '#fff0b8');
    [[52, 2], [226, 0], [268, 0]].forEach(([a, l]) => { R(a, 0, 1, l, '#1c1426'); disc(a, l + 7, 6, '#e2584a'); R(a - 5, l + 7, 11, 1, '#a8302a'); R(a - 2, l + 13, 5, 1, '#1c1426'); });
  }

  // Things picked at a level up
  if (has('onair')) { R(144, 12, 52, 17, '#1c1426'); R(146, 14, 48, 13, v.rec ? '#ff5a4a' : '#7a2b30'); word('ON AIR', 148, 16, v.rec ? '#fff6dc' : '#e2a08c'); }
  if (has('neon')) { const c = v.day ? '#e86a9a' : blink ? '#ff8fc0' : '#ff7ab2'; [[336, 24, 9, 1], [336, 28, 9, 1], [336, 32, 9, 1], [336, 24, 1, 9], [344, 24, 1, 9], [350, 26, 11, 1], [355, 23, 1, 11], [351, 31, 2, 1], [359, 31, 2, 1], [353, 29, 1, 1], [357, 29, 1, 1]].forEach(([a, b, w, h]) => R(a, b + 6, w, h, c)); }
  if (has('bonsai')) { R(88, 158, 20, 3, '#5a2f27'); R(90, 153, 16, 6, '#2f5f6a'); R(97, 142, 2, 11, '#6d4536'); R(93, 146, 5, 2, '#6d4536'); [[86, 139, 10, 6], [94, 134, 12, 7], [101, 141, 8, 5]].forEach(([a, b, w, h], i) => R(a, b, w, h, i % 2 ? '#57ab68' : '#3f8f5a')); }
  if (has('soda')) { R(288, 118, 6, 9, '#c4283a'); R(288, 118, 1, 9, '#e8606a'); R(288, 117, 6, 1, '#c9ccd8'); R(290, 121, 3, 2, '#f6e9ea'); }
  if (has('turntable')) { R(179, 137, 20, 8, '#2a1815'); disc(188, 138, 6, '#141219'); disc(188, 138, 1, '#d9483b'); R(196, 133, 1, 7, '#c9ccd8'); }
  if (has('arcade')) { const q = st >= 3 ? 114 : 6; R(q, 104, 24, 54, '#26304f'); R(q + 2, 100, 20, 6, '#d9483b'); R(q + 3, 108, 18, 16, '#101820'); for (let i = 0; i < 4; i++) R(q + 5 + ((i * 5 + Math.floor(t / 4)) % 13), 110 + i * 3, 2, 2, ['#8fe0d0', '#f2d24a', '#ff8fc0', '#7fc3ff'][i]); R(q, 126, 24, 5, '#3c4a78'); R(q + 4, 126, 2, 2, '#d9483b'); R(q + 12, 127, 2, 2, '#f2d24a'); R(q + 16, 127, 2, 2, '#57ab68'); }
  if (has('fish')) { disc(155, 155, 7, '#9fd2e0'); disc(155, 156, 5, '#c4e6ee'); R(150, 148, 11, 1, '#e9f3f7'); const f = Math.floor(t / 5) % 6; R(152 + (f < 3 ? f : 6 - f), 155, 4, 2, '#e8703a'); R(149, 162, 13, 3, '#5a2f27'); }
  if (has('cat')) {
    const nap = v.done; spr(nap ? cached('nap', () => doubled(NAP)) : cached('cat', () => doubled(CAT)), 176, nap ? 172 : 166);
    if (nap) { const z = Math.floor(t / 8) % 3; [[0, 0, 4], [2, 1, 1], [1, 2, 1], [0, 3, 4]].forEach(([a, b, w]) => R(202 + z + a, 165 - z * 4 + b, w, 1, day ? '#5a4a40' : '#fff4dc')); }
  }

  // The black leather chair
  const chair = (k) => {
    for (let j = 0; j < 46; j++) { const lean = Math.round((46 - j) / 16); const wide = j < 2 ? 7 : j < 4 ? 9 : 11; R(k - lean, 113 + j, wide, 1, '#1d1b21'); R(k - lean + (j < 2 ? 2 : 1), 113 + j, 1, 1, '#4f4c57'); R(k - lean + wide - 3, 113 + j, 1, 1, '#2d2a33'); }
    [124, 135, 146].forEach((y) => { const lean = Math.round((159 - y) / 16); R(k - lean + 1, y, 9, 1, '#08070a'); R(k - lean + 2, y + 1, 7, 1, '#3a3742'); });
    R(k + 4, 156, 27, 8, '#1d1b21'); R(k + 6, 156, 23, 1, '#4f4c57'); R(k + 29, 157, 3, 6, '#1d1b21'); R(k + 6, 162, 24, 1, '#08070a');
    R(k + 8, 143, 17, 4, '#1d1b21'); R(k + 9, 143, 15, 1, '#5b5863'); R(k + 20, 147, 2, 9, '#9a97a1');
    R(k + 15, 164, 4, 10, '#8d8a94'); R(k + 17, 164, 2, 10, '#4b4852'); R(k + 4, 174, 26, 2, '#141219'); [4, 16, 27].forEach((q) => R(k + q, 176, 3, 3, '#141219'));
  };
  if (!v.me || v.me.pose !== 'sit') chair(285);

  // Whoever is playing
  const m = v.me; const feet = m && m.y ? Math.round(m.y) : FRONT;
  if (m) {
    const sit = m.pose === 'sit'; const bob = m.pose === 'idle' && Math.floor(t / 9) % 2 ? 1 : 0; const a = Math.round(m.x) - 14;
    x.globalAlpha = 0.28; R(m.x - 13, feet, 27, 3, '#120d16'); x.globalAlpha = 1;
    if (sit) chair(a - 4);
    spr(hero(sit ? 'sit' : 'up', m.pose === 'walk' ? 1 + (Math.floor(t / 2) % 2) : 0, bob), a, sit ? 116 : feet - 54, m.flip);
  }
  // An email on its way out of the window
  if (v.plane != null && v.plane >= 0 && v.plane <= 1) { const q = v.plane; const a = 342 + (26 - 342) * q; const b = 96 - Math.sin(q * Math.PI) * 62 + q * -20; [[0, 0, 11, 1], [2, 1, 9, 1], [4, 2, 6, 1], [6, 3, 3, 1], [8, -1, 3, 1], [9, -2, 2, 1]].forEach(([i, j, w, hh]) => R(a + i, b + j, w, hh, j > 1 ? '#d8c9a8' : '#fffaf0')); for (let i = 1; i < 5; i++) R(a + 12 + i * 6, b + 2 + i, 3, 1, '#fff4dc88'); }
  // Corners around what he can open from where he stands
  if (v.near) { const [a, b, w, hh] = v.near; const o = Math.floor(t / 6) % 2; [[a - o, b - o, 1, 1], [a + w - 1 + o, b - o, -1, 1], [a - o, b + hh - 1 + o, 1, -1], [a + w - 1 + o, b + hh - 1 + o, -1, -1]].forEach(([i, j, p, q]) => { [['#1c1426', 1], ['#ffd76a', 0]].forEach(([c, k]) => { R(p > 0 ? i - k : i - 5 - k, j - k, 6 + k * 2, 1 + k * 2, c); R(i - k, q > 0 ? j - k : j - 5 - k, 1 + k * 2, 6 + k * 2, c); }); }); }
  // Arrows over what the main quests need next
  v.marks.forEach((q) => arrow(x, q.x - 8, q.y - 21 - Math.abs((Math.floor(t / 3) % 4) - 2)));
}
