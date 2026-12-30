// studio-art.js: draws the studio on a small canvas, one rectangle at a time (no image files, so
// nothing to load and nothing the page's policy has to allow). The room is modeled on the one in the
// videos: the folding screens, the print wall, the corner shelf, the floating shelves and the red-brown
// desk. The prints and book covers are invented, not copies.

export const W = 384;
export const H = 200;
const FLOOR = 150;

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

const FONT = {
  F: ['111', '100', '110', '100', '100'], U: ['101', '101', '101', '101', '111'], L: ['100', '100', '100', '100', '111'], T: ['111', '010', '010', '010', '010'],
  I: ['111', '010', '010', '010', '111'], M: ['101', '111', '111', '101', '101'], E: ['111', '100', '110', '100', '111'], O: ['010', '101', '101', '101', '010'],
  N: ['101', '111', '111', '111', '101'], A: ['010', '101', '111', '101', '101'], R: ['110', '101', '110', '101', '101'], ' ': ['0', '0', '0', '0', '0'],
};

// v: { stage 0 to 4, items [], papers, ring, coin, rec, done, rest, day, daruma, me { x, pose, flip }, t, marks [{ x, y }] }
export function draw(x, v) {
  const R = (a, b, w, h, c) => { x.fillStyle = c; x.fillRect(Math.round(a), Math.round(b), w, h); };
  const spr = (rows, a, b, flip) => rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const c = PAL[row[flip ? row.length - 1 - i : i]]; if (c) R(a + i, b + j, 1, 1, c); } });
  const disc = (cx, cy, r, c) => { for (let j = -r; j <= r; j++) { const w = Math.floor(Math.sqrt(r * r - j * j)); R(cx - w, cy + j, w * 2 + 1, 1, c); } };
  const glow = (cx, cy, r, c, a) => { x.globalAlpha = a; for (let k = 6; k > 0; k--) disc(cx, cy, Math.round((r * k) / 6), c); x.globalAlpha = 1; };
  const word = (s, a, b, c) => { let q = a; [...s].forEach((ch) => { FONT[ch].forEach((row, j) => [...row].forEach((bit, i) => { if (bit === '1') R(q + i * 2, b + j * 2, 2, 2, c); })); q += ch === ' ' ? 5 : 8; }); };
  const { stage: st, day } = v; const t = v.t || 0; const has = (i) => v.items.includes(i);
  const blink = Math.floor(t / 6) % 2;
  const wood = '#4a2620', woodL = '#6d3b2f', woodD = '#2f1714';

  // Wall and floor
  const wall = day ? ['#d9d2bf', '#cfc7b2', '#b7ad95'] : ['#6f6a56', '#66614f', '#4b4739'];
  R(0, 0, W, FLOOR, wall[0]);
  R(0, 0, W, 10, wall[1]);
  R(228, 0, 1, FLOOR, wall[2]); R(229, 0, W - 229, FLOOR, wall[1]);          // the corner, and the side wall
  R(0, FLOOR - 6, W, 6, day ? '#efe8d8' : '#8b8468'); R(0, FLOOR - 1, W, 1, wall[2]);
  const fl = day ? ['#b98b66', '#a27553', '#c99c76'] : ['#6d4536', '#583528', '#7d5141'];
  R(0, FLOOR, W, H - FLOOR, fl[0]);
  for (let j = 0; j < 6; j++) { const y = FLOOR + j * 9; R(0, y, W, 1, fl[2]); R(0, y + 8, W, 1, fl[1]); for (let i = (j % 2) * 34 + 6; i < W; i += 68) R(i, y, 1, 8, fl[1]); }

  // The city behind the screens: this is the audience, so more windows light up as the room grows
  const wx = 40, wy = 26, ww = 40, wh = 100;
  R(wx - 3, wy - 3, ww + 6, wh + 6, woodD);
  const sky = day ? ['#8fc4e2', '#a4d0e6', '#bbdcea', '#d2e8ec', '#e6f0ea'] : ['#1d1b40', '#2f2a5a', '#54396c', '#8a4d70', '#cf7663'];
  sky.forEach((c, i) => R(wx, wy + i * 20, ww, 20, c));
  if (day) { R(wx + 6, wy + 14, 14, 4, '#fff'); R(wx + 10, wy + 11, 8, 4, '#fff'); } else { disc(wx + 28, wy + 17, 5, '#fff3d0'); [[5, 6], [14, 22], [33, 34], [8, 40]].forEach(([a, b], i) => R(wx + a, wy + b, 1, 1, (i + blink) % 3 ? '#e9dcff' : '#8f7bb0')); }
  [[0, 40, 11], [11, 56, 9], [20, 34, 10], [30, 48, 10]].forEach(([a, h, w], i) => {
    R(wx + a, wy + wh - h, w, h, day ? ['#8fa3b5', '#a5b5c2'][i % 2] : ['#2a1f45', '#382853'][i % 2]);
    for (let q = 0; q < h - 5; q += 5) for (let u = 2; u < w - 2; u += 3) { const on = (a * 7 + q * 3 + u * 5) % 5 < 1 + st; R(wx + a + u, wy + wh - h + 3 + q, 1, 2, day ? (on ? '#e9f3f7' : '#7d91a3') : on ? '#ffd27a' : '#463563'); }
  });

  // Two folding screens: the left one lit warm, the right one purple, the way they're set up on camera
  const screen = (a, w, lit) => {
    R(a, 12, w, 142, wood); R(a, 12, 1, 142, woodL); R(a + w - 1, 12, 1, 142, woodD);
    lit.forEach((c, i) => R(a + 3, 15 + i * 26, w - 6, 27, c)); R(a + 3, 145, w - 6, 6, lit[4]);
    for (let i = a + 9; i < a + w - 4; i += 7) R(i, 15, 1, 136, wood);
    for (let j = 28; j < 150; j += 14) R(a + 3, j, w - 6, 1, wood);
  };
  screen(-6, 40, day ? ['#f7f4ea', '#fbf9f2', '#ffffff', '#fbf9f2', '#f2eee2'] : ['#7d5a4c', '#a26d50', '#cf8a55', '#f0ae68', '#ffd08a']);
  screen(84, 30, day ? ['#f4f1ea', '#faf8f4', '#ffffff', '#faf8f4', '#efebe2'] : ['#5b4a86', '#6a4fae', '#7646d6', '#7b45f0', '#6a3ad8']);
  if (!day) { glow(16, 128, 30, '#ffb060', 0.02); glow(104, 118, 28, '#8a5cff', 0.025); }

  // The print wall
  const frame = (a, b, w, h, c, m) => { R(a - 1, b - 1, w + 2, h + 2, c); R(a, b, w, h, m); };
  frame(120, 14, 24, 30, '#e8d9c4', '#ecd9c6'); R(123, 18, 18, 14, '#1f1b22'); disc(131, 25, 5, '#38323c'); disc(131, 25, 1, '#d9483b'); R(138, 19, 1, 8, '#c9ccd8'); R(134, 36, 9, 6, '#d3352c'); R(136, 38, 5, 1, '#fff4dc'); R(122, 37, 8, 1, '#8a6a5a'); R(122, 40, 6, 1, '#8a6a5a');
  frame(152, 10, 18, 24, '#3a2320', '#efe9e0'); [15, 18, 21, 24].forEach((y) => R(155, y, 12, 1, '#b9ada0')); R(157, 29, 3, 2, '#d3352c'); R(163, 29, 3, 2, '#d3352c');
  frame(178, 8, 26, 20, '#8d6a24', '#d2a63c'); R(185, 11, 12, 13, '#25202a'); disc(191, 17, 4, '#5a4a2a'); [[181, 11], [181, 17], [181, 23], [201, 11], [201, 17], [201, 23]].forEach(([a, b]) => disc(a, b, 1, '#fff0b8'));
  frame(178, 34, 26, 24, '#1a2f63', '#2759a8'); R(178, 34, 4, 24, '#173a78'); R(184, 46, 12, 8, '#f2efe6'); R(186, 48, 4, 3, '#d9483b'); R(192, 40, 2, 6, '#f2d24a'); disc(199, 41, 3, '#6fc07c'); R(182, 54, 22, 4, '#1e7a62'); R(179, 50, 2, 4, '#e8925a');
  frame(178, 64, 26, 22, '#c9b48a', '#23304f'); disc(198, 69, 2, '#ffe08a'); for (let i = 0; i < 26; i++) { const k = Math.abs(((i * 5) % 22) - 11); R(178 + i, 73 + Math.round(k / 2), 1, 13 - Math.round(k / 2), i % 5 ? '#d8c3a0' : '#b79a76'); } R(178, 82, 26, 4, '#7d5a44');
  frame(120, 52, 22, 24, '#c9bda4', '#ded3bb'); R(123, 55, 16, 2, '#5a4a40'); R(123, 59, 10, 9, '#8a6f5a'); [59, 62, 65, 70, 73].forEach((y) => R(135, y, 5, 1, '#8f8370')); R(123, 70, 10, 1, '#8f8370');
  R(159, 38, 3, 20, '#3a2320'); R(158, 36, 5, 4, '#2a1815'); disc(160, 62, 5, '#8a4a2c'); disc(160, 70, 7, '#a35a35'); disc(160, 66, 2, '#2a1815'); R(160, 40, 1, 32, '#f0d9b0');   // ukulele

  // Low cabinet: speaker, paper lamp, plant, phone
  R(118, 122, 86, 5, woodL); R(118, 126, 86, 2, woodD); R(120, 128, 82, 24, wood); R(122, 130, 38, 20, '#5a2f27'); R(162, 130, 38, 20, '#5a2f27'); R(156, 139, 2, 3, '#d2a63c'); R(164, 139, 2, 3, '#d2a63c');
  R(121, 96, 15, 26, '#17151b'); disc(128, 104, 3, '#34303c'); disc(128, 114, 5, '#34303c'); disc(128, 114, 2, '#17151b');
  if (!day) glow(147, 107, 26, '#ffd27a', 0.03);
  R(141, 92, 13, 28, day ? '#f6ecd2' : '#ffe3a0'); R(143, 95, 9, 22, day ? '#fdf6e4' : '#fff6d2'); R(141, 92, 13, 1, '#d8b878'); R(141, 119, 13, 3, '#2a1815');
  R(188, 113, 10, 9, '#e6dcc8'); R(188, 113, 10, 1, '#fff'); [[186, 104, 7, 6], [193, 101, 7, 7], [189, 98, 6, 6], [198, 107, 5, 5], [183, 109, 5, 4], [200, 112, 2, 7]].forEach(([a, b, w, h], i) => { R(a, b, w, h, i % 2 ? '#3f8f5a' : '#57ab68'); R(a + 1, b + h - 2, w - 2, 1, '#2f6b47'); });
  const ring = v.ring && blink ? 1 : 0;
  R(162, 112, 18, 10, '#a92f29'); R(163, 111, 16, 10, '#d9483b'); R(163, 111, 16, 1, '#ef7a62'); disc(171, 116, 3, '#fff4dc'); disc(171, 116, 1, '#d9483b');
  R(159, 106 - ring, 24, 3, '#1c1426'); R(159, 106 - ring, 24, 1, '#453850'); R(158, 107 - ring, 6, 4, '#1c1426'); R(178, 107 - ring, 6, 4, '#1c1426');
  if (ring) [[155, 101], [153, 107], [186, 101], [188, 107]].forEach(([a, b]) => R(a, b, 3, 1, '#ffe9b8'));

  // Corner shelf: the reading corner, where companies get looked up
  R(210, 12, 3, 112, woodL); R(226, 12, 2, 112, wood);
  [[208, 32], [213, 54], [208, 76], [213, 98], [208, 120]].forEach(([a, y]) => { R(a, y, 19, 3, woodL); R(a, y + 2, 19, 1, woodD); });
  [[210, 20, 5, 12, '#f2d24a'], [216, 18, 4, 14, '#e8e2d2'], [221, 21, 4, 11, '#d9483b'], [215, 41, 4, 13, '#e8925a'], [220, 40, 3, 14, '#e8e2d2'], [224, 42, 3, 12, '#2f9a6a'], [209, 63, 9, 13, '#2c4a44'], [211, 66, 5, 4, '#d3a86a'], [219, 61, 7, 15, '#efe9da'], [214, 86, 3, 12, '#d9483b'], [218, 85, 2, 13, '#f2e2c8'], [221, 87, 2, 11, '#b4352d'], [224, 86, 3, 12, '#d9483b'], [209, 107, 3, 13, '#efe9da'], [213, 106, 2, 14, '#5a5560'], [216, 108, 3, 12, '#efe9da'], [220, 107, 3, 13, '#e8925a']].forEach(([a, b, w, h, c]) => { R(a, b, w, h, c); R(a, b + 2, w, 1, '#00000022'); });
  R(219, 123, 1, 4, '#d2a63c'); disc(219, 130, 4, '#b4402d'); R(218, 126, 3, 1, '#3f8f5a');   // the red charm that hangs under it
  R(232, 20, 2, 134, '#17151b'); R(227, 152, 12, 2, '#17151b'); R(230, 14, 6, 7, day ? '#e8dcc0' : '#ffe3a0'); if (!day) glow(233, 16, 20, '#ffd27a', 0.02);

  // Side wall: green print, calendar, two floating shelves lit from underneath
  frame(243, 52, 16, 26, '#c29a5c', '#eee7d3'); [[249, 57, 6, 2], [247, 59, 2, 5], [248, 64, 2, 8], [255, 59, 2, 6], [254, 65, 2, 7], [249, 72, 6, 2]].forEach(([a, b, w, h]) => R(a, b, w, h, '#2f5b45'));
  R(241, 16, 22, 28, '#1c1426'); R(242, 17, 20, 26, '#fff4dc'); R(242, 17, 20, 6, '#d9483b'); R(246, 14, 2, 5, '#1c1426'); R(256, 14, 2, 5, '#1c1426');
  for (let j = 0; j < 4; j++) for (let i = 0; i < 5; i++) R(244 + i * 3.5, 26 + j * 4, 2, 2, v.rest && j === 1 && i === 3 ? '#3f8f5a' : j === 1 && i === 2 ? '#d9483b' : j === 0 ? '#b79a76' : '#dcc8a2');
  const plank = (y) => { R(272, y, 104, 4, '#7a4c34'); R(272, y, 104, 1, '#a06c4a'); R(272, y + 3, 104, 1, '#3d241a'); [282, 324, 364].forEach((a) => { R(a, y + 4, 2, 9, '#17151b'); R(a - 3, y + 4, 8, 2, '#17151b'); }); if (!day) { x.globalAlpha = 0.16; R(276, y + 5, 96, 4, '#ffe0a0'); x.globalAlpha = 0.08; R(276, y + 9, 96, 8, '#ffe0a0'); x.globalAlpha = 1; } };
  plank(42); plank(84);
  // Top shelf: plant, small box, the daruma and the trophies
  R(278, 34, 9, 8, '#d8cfba'); [[276, 26, 6, 5], [282, 23, 6, 6], [286, 29, 5, 4], [274, 31, 4, 4]].forEach(([a, b, w, h], i) => R(a, b, w, h, i % 2 ? '#3f8f5a' : '#57ab68'));
  R(294, 30, 14, 12, '#2f7d9a'); R(297, 33, 8, 6, '#e9f3f7'); R(300, 34, 2, 4, '#2f7d9a');
  const dx = 320, dy = 34; disc(dx, dy, 7, '#d3352c'); disc(dx - 1, dy - 2, 4, '#e2584a'); disc(dx, dy + 1, 4, '#fbe6c4'); R(dx - 4, dy - 3, 3, 1, '#1c1426'); R(dx + 2, dy - 3, 3, 1, '#1c1426'); R(dx - 3, dy, 2, 2, '#1c1426'); if (v.daruma) R(dx + 2, dy, 2, 2, '#1c1426'); R(dx - 1, dy + 6, 3, 1, '#f0c98b');
  for (let i = 0; i < Math.min(5, v.stamps || 0); i++) { const a = 334 + i * 8; R(a, 33, 5, 5, '#f2b84a'); R(a - 1, 34, 7, 2, '#d99a2f'); R(a + 1, 38, 3, 2, '#d99a2f'); R(a, 40, 5, 2, '#2a1815'); }
  // Lower shelf: the red spines, a big book, and the coin cat
  [['#d9483b', 14], ['#e8e2d2', 13], ['#c23a30', 14], ['#d9483b', 12], ['#f2e2c8', 14], ['#b4352d', 13], ['#d9483b', 14], ['#e8e2d2', 12], ['#c23a30', 13]].forEach(([c, h], i) => { R(276 + i * 4, 84 - h, 3, h, c); R(276 + i * 4, 84 - h + 3, 3, 1, '#fff4dc88'); });
  R(316, 68, 13, 16, '#dfe6d2'); R(318, 71, 9, 5, '#57825a'); R(331, 73, 15, 11, '#26405e'); R(333, 75, 5, 5, '#e8925a'); R(340, 77, 4, 4, '#57ab68');
  const cy = 69; R(354, cy, 13, 15, '#f2b84a'); R(354, cy - 3, 4, 4, '#f2b84a'); R(363, cy - 3, 4, 4, '#f2b84a'); R(355, cy - 2, 2, 2, '#d9483b'); R(364, cy - 2, 2, 2, '#d9483b'); R(367, cy - 5 + (v.coin && blink ? 2 : 0), 3, 9, '#f2b84a'); R(356, cy + 4, 2, 1, '#1c1426'); R(362, cy + 4, 2, 1, '#1c1426'); R(359, cy + 5, 2, 1, '#d9483b'); R(355, cy + 8, 11, 1, '#d9483b'); R(358, cy + 9, 5, 5, '#fff0b8'); R(360, cy + 10, 1, 3, '#b07a55');

  // Rugs for a bigger room
  const rug = (a, b, w, h, c, d) => { R(a, b, w, h, c); R(a + 2, b + 2, w - 4, h - 4, d); R(a + 4, b + 4, w - 8, h - 8, c); for (let i = 0; i < w; i += 4) R(a + i, b + h, 2, 2, c); };
  if (st >= 1) rug(120, 168, 96, 22, '#8f3432', '#e6c08a');
  if (st >= 2) rug(14, 172, 80, 18, '#2f5f6a', '#cfe0cc');

  // The desk: dark red-brown, with the screen, the white keyboard, the mic on its red mount and a paper lamp
  R(266, 124, 112, 5, '#7a3a2a'); R(266, 124, 112, 1, '#a85a40'); R(266, 129, 112, 3, '#4a2018'); R(270, 132, 4, 30, '#4a2018'); R(370, 132, 4, 30, '#4a2018'); R(346, 132, 24, 22, '#5e2b20'); R(348, 134, 20, 8, '#743828'); R(348, 144, 20, 8, '#743828'); R(356, 137, 4, 1, '#d2a63c'); R(356, 147, 4, 1, '#d2a63c');
  R(296, 90, 46, 30, '#141219'); R(298, 92, 42, 25, '#17303f'); R(298, 92, 42, 4, '#2a5f78'); R(317, 120, 5, 3, '#141219'); R(309, 122, 21, 2, '#141219');
  [[301, 99, 14, '#8fd0e0'], [301, 103, 20, '#5a93b0'], [301, 107, 17, '#5a93b0'], [301, 111, 9, '#f2a968']].forEach(([a, b, w, c], i) => R(a, b, w - (i === Math.floor(t / 8) % 4 ? 2 : 0), 2, c)); R(326, 99, 11, 14, '#d9483b'); R(328, 102, 7, 6, '#fff4dc');
  R(302, 121, 26, 3, '#26242c'); for (let i = 0; i < 8; i++) R(303 + i * 3, 121, 2, 2, i === 7 ? '#d9483b' : '#f2efe6'); R(332, 121, 4, 3, '#8a62d8');
  R(276, 120, 14, 1, '#17151b'); R(281, 108, 2, 12, '#17151b'); R(278, 103, 5, 5, '#d3352c'); R(282, 96, 15, 7, '#1c1a21'); R(284, 97, 11, 1, '#3a3642');   // mic
  if (!day) glow(362, 111, 22, '#ffd27a', 0.03); R(355, 102, 14, 17, day ? '#f3e7cc' : '#ffdf9a'); R(357, 104, 10, 13, day ? '#fbf3e0' : '#fff2c8'); R(357, 119, 10, 5, '#2a1815');
  // The paper pile is the number of things waiting in Review
  for (let i = 0; i < v.papers; i++) { R(270 + ((i * 5) % 3), 124 - i * 3 - 2, 13, 3, i % 2 ? '#fff4dc' : '#ecd9b4'); R(270 + ((i * 5) % 3), 124 - i * 3, 13, 1, '#b79a76'); }
  if (v.papers) R(279, 124 - v.papers * 3, 3, 3, '#d9483b');

  // Camera on its tripod, facing the prints; a softbox joins it as the room grows
  const cx = 232; for (let i = 0; i < 22; i++) { R(cx + 7 - i / 2.6, 136 + i, 1, 1, '#141219'); R(cx + 8 + i / 2.6, 136 + i, 1, 1, '#141219'); } R(cx + 7, 131, 2, 26, '#141219');
  R(cx, 119, 16, 12, '#24212a'); R(cx - 6, 121, 6, 8, '#3c3844'); R(cx - 8, 122, 2, 6, '#7fc3d4'); R(cx + 4, 116, 7, 3, '#24212a'); R(cx + 10, 121, 4, 3, '#4b4654'); if (v.rec && blink) R(cx + 12, 117, 2, 2, '#ff4a3c');
  if (st >= 1) { R(258, 92, 1, 66, '#141219'); R(252, 157, 13, 1, '#141219'); R(250, 74, 16, 20, '#141219'); R(247, 75, 4, 18, v.rec ? '#fff6dc' : '#e8d9b8'); if (v.rec) { x.globalAlpha = 0.14; for (let i = 0; i < 60; i++) R(247 - i, 78 + i, 1, 16 + i, '#fff0b8'); x.globalAlpha = 1; } }
  if (st >= 3) { // an editor's desk
    R(34, 134, 50, 4, '#c88d5e'); R(38, 138, 3, 24, '#7a4c3a'); R(78, 138, 3, 24, '#7a4c3a'); R(47, 110, 26, 19, '#141219'); R(49, 112, 22, 15, '#2b2344'); for (let i = 0; i < 6; i++) R(50 + i * 3, 121, 2, 2 + (i % 3), ['#f2a968', '#8fe0d0', '#d9483b'][i % 3]); R(50 + (Math.floor(t / 3) % 20), 113, 1, 13, '#fff4dc'); R(58, 129, 4, 5, '#141219');
  }
  if (st >= 4) {
    R(286, 4, 82, 18, '#1c1426'); R(288, 6, 78, 14, '#c0392f'); word('FULL TIME', 293, 8, '#fff0b8');
    [[118, 2], [150, 0], [212, 2]].forEach(([a, l]) => { R(a, 0, 1, l, '#1c1426'); disc(a, l + 7, 6, '#e2584a'); R(a - 5, l + 7, 11, 1, '#a8302a'); R(a - 2, l + 13, 5, 1, '#1c1426'); });
  }

  // Things picked at a level up
  if (has('onair')) { R(34, 3, 52, 17, '#1c1426'); R(36, 5, 48, 13, v.rec ? '#ff5a4a' : '#7a2b30'); word('ON AIR', 38, 7, v.rec ? '#fff6dc' : '#e2a08c'); }
  if (has('neon')) { const c = v.day ? '#e86a9a' : blink ? '#ff8fc0' : '#ff7ab2'; [[346, 4, 9, 1], [346, 8, 9, 1], [346, 12, 9, 1], [346, 4, 1, 9], [354, 4, 1, 9], [360, 6, 11, 1], [365, 3, 1, 11], [361, 11, 2, 1], [369, 11, 2, 1], [363, 9, 1, 1], [367, 9, 1, 1]].forEach(([a, b, w, h]) => { if (st < 4) R(a, b + 6, w, h, c); }); }
  if (has('bonsai')) { R(98, 158, 20, 3, '#5a2f27'); R(100, 153, 16, 6, '#2f5f6a'); R(107, 142, 2, 11, '#6d4536'); R(103, 146, 5, 2, '#6d4536'); [[96, 139, 10, 6], [104, 134, 12, 7], [111, 141, 8, 5]].forEach(([a, b, w, h], i) => R(a, b, w, h, i % 2 ? '#57ab68' : '#3f8f5a')); }
  if (has('hako')) { R(340, 116, 11, 8, '#7a4c34'); R(341, 117, 9, 6, '#dfe6d2'); R(343, 119, 1, 1, '#1c1426'); R(347, 119, 1, 1, '#1c1426'); R(344, 121, 3, 1, '#1c1426'); }
  if (has('turntable')) { R(119, 88, 20, 8, '#2a1815'); disc(128, 89, 6, '#141219'); disc(128, 89, 1, '#d9483b'); R(136, 84, 1, 7, '#c9ccd8'); }
  if (has('arcade')) { R(4, 104, 24, 54, '#26304f'); R(6, 100, 20, 6, '#d9483b'); R(7, 108, 18, 16, '#101820'); for (let i = 0; i < 4; i++) R(9 + ((i * 5 + Math.floor(t / 4)) % 13), 110 + i * 3, 2, 2, ['#8fe0d0', '#f2d24a', '#ff8fc0', '#7fc3ff'][i]); R(4, 126, 24, 5, '#3c4a78'); R(8, 126, 2, 2, '#d9483b'); R(16, 127, 2, 2, '#f2d24a'); R(20, 127, 2, 2, '#57ab68'); }
  if (has('fish')) { disc(205, 144, 7, '#9fd2e0'); disc(205, 145, 5, '#c4e6ee'); R(200, 137, 11, 1, '#e9f3f7'); const f = Math.floor(t / 5) % 6; R(202 + (f < 3 ? f : 6 - f), 144, 4, 2, '#e8703a'); R(199, 151, 13, 3, '#5a2f27'); }
  if (has('cat')) {
    const nap = v.done; spr(nap ? cached('nap', () => doubled(NAP)) : cached('cat', () => doubled(CAT)), 176, nap ? 172 : 166);
    if (nap) { const z = Math.floor(t / 8) % 3; [[0, 0, 4], [2, 1, 1], [1, 2, 1], [0, 3, 4]].forEach(([a, b, w]) => R(202 + z + a, 165 - z * 4 + b, w, 1, day ? '#5a4a40' : '#fff4dc')); }
  }

  // Whoever is playing
  const m = v.me;
  if (m) {
    const sit = m.pose === 'sit'; const bob = m.pose === 'idle' && Math.floor(t / 9) % 2 ? 1 : 0; const a = Math.round(m.x) - 14;
    x.globalAlpha = 0.28; R(m.x - 13, 181, 27, 3, '#120d16'); x.globalAlpha = 1;
    if (sit) { const k = m.flip ? a + 23 : a - 1; R(k, 126, 6, 36, '#1c1a21'); R(k + 1, 128, 1, 32, '#3a3642'); R(a + 3, 158, 23, 5, '#1c1a21'); R(a + 13, 163, 3, 14, '#2a2730'); R(a + 5, 177, 19, 3, '#141219'); }
    spr(hero(sit ? 'sit' : 'up', m.pose === 'walk' ? 1 + (Math.floor(t / 2) % 2) : 0, bob), a, sit ? 116 : 127, m.flip);
  }
  // Marks over the places that need something
  v.marks.forEach((q) => { const y = q.y - (Math.floor(t / 5) % 2); R(q.x - 5, y - 13, 11, 12, '#1c1426'); R(q.x - 4, y - 12, 9, 10, '#ffe9b8'); R(q.x - 1, y - 1, 3, 2, '#1c1426'); R(q.x, y - 10, 1, 5, '#d9483b'); R(q.x, y - 4, 1, 1, '#d9483b'); });
}
