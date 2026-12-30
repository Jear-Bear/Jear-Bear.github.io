// patterns.js — traditional Japanese patterns, drawn as repeating tiles for profile banners and backgrounds.
// pattern(id, line, ground) → a CSS background-image; line and ground are any CSS colors.
const R3 = Math.sqrt(3);
const TILES = {
  // Waves: rows of circles, each row over the one above
  seigaiha: () => {
    let s = '';
    for (let k = 0; k <= 5; k++) for (let x = k % 2 ? 20 : 0; x <= 40; x += 40) s += [19.2, 14, 8.8, 3.6].map((r) => `<circle cx="${x}" cy="${k * 10}" r="${r}" fill="G" stroke="L"/>`).join('');
    return [40, 20, s, '0 20 40 20'];
  },
  // Hemp leaf: triangles, with each corner joined to the middle
  asanoha: () => {
    const s = 44, h = (s * R3) / 2, H = 2 * h, L = (a, b, c, d) => `M${a} ${b}L${c} ${d}`;
    const tri = (p, q, r) => { const m = [(p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3]; return [p, q, r].map((v) => L(...m, ...v)).join('') + L(...p, ...q) + L(...q, ...r) + L(...r, ...p); };
    let d = '';
    for (const x of [-s, 0, s]) {
      const A = [x, 0], B = [x + s, 0], C = [x + s / 2, h], D = [x + 1.5 * s, h], E = [x, H], F = [x + s, H];
      d += tri(A, B, C) + tri(B, C, D) + tri(C, E, F) + tri(C, D, F);
    }
    return [s, H, `<path d="${d}" fill="none" stroke="L"/>`];
  },
  // Seven treasures: overlapping circles
  shippo: () => [40, 40, [[0, 0], [40, 0], [0, 40], [40, 40], [20, 20]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="20" fill="none" stroke="L" stroke-width="1.3"/>`).join('')],
  ichimatsu: () => [36, 36, '<path d="M0 0h18v18H0zM18 18h18v18H18z" fill="L" fill-opacity=".55"/>'],
  // Arrow feathers
  yagasuri: () => {
    const f = (x, y) => `<path d="M${x} ${y}l10 10l10 -10v24l-10 10l-10 -10z" fill="L" fill-opacity=".6"/>`;
    return [40, 48, f(0, 0) + f(0, -48) + f(20, 24) + f(20, -24)];
  },
  // Tortoiseshell: hexagons inside hexagons
  kikko: () => {
    const s = 18, w = s * R3, hex = (x, y, r, sw) => `<path d="M${[0, 1, 2, 3, 4, 5].map((i) => { const a = (Math.PI / 3) * i + Math.PI / 6; return `${(x + r * Math.cos(a)).toFixed(2)} ${(y + r * Math.sin(a)).toFixed(2)}`; }).join('L')}Z" fill="none" stroke="L" stroke-width="${sw}"/>`;
    let d = '';
    for (const [x, y] of [[0, 0], [w, 0], [w / 2, 1.5 * s], [0, 3 * s], [w, 3 * s]]) d += hex(x, y, s, 1.5) + hex(x, y, s * 0.62, 0.9);
    return [w, 3 * s, d];
  },
  // The rest are for people supporting the site every month (EXTRAS)
  // Scales: rows of triangles
  uroko: () => [32, 28, '<path d="M0 28L16 0L32 28z" fill="L" fill-opacity=".6"/>'],
  // Rising steam: lines that swell and close
  tatewaku: () => [40, 64, [[0, 1], [20, -1], [40, 1]].map(([x, d]) => `<path d="M${x} 0C${x + 9 * d} 16 ${x + 9 * d} 16 ${x} 32S${x - 9 * d} 48 ${x} 64" fill="none" stroke="L" stroke-width="1.6"/>`).join('')],
  // Sharkskin: fans of dots
  same: () => {
    let s = '';
    for (const [cx, cy] of [[0, 24], [48, 24], [24, 48], [24, 0], [0, 72], [48, 72]]) for (let r = 4; r <= 22; r += 6) for (let i = 0, n = Math.max(3, Math.round((Math.PI * r) / 6)); i <= n; i++) { const a = Math.PI + (Math.PI * i) / n; s += `<circle cx="${(cx + r * Math.cos(a)).toFixed(1)}" cy="${(cy + r * Math.sin(a)).toFixed(1)}" r="1.15" fill="L"/>`; }
    return [48, 48, s];
  },
  // Arabesque: curling vines
  karakusa: () => {
    const curl = (x, y, f) => `<g transform="translate(${x} ${y}) scale(${f} 1)"><path d="M-22 16C-14 16 -13 6 -12 0C-11 -9 -3 -14 5 -12C15 -9 16 4 7 7C0 9 -5 3 -2 -2C1 -6 7 -4 6 0" fill="none" stroke="L" stroke-width="2.1" stroke-linecap="round"/><path d="M-13 5C-19 5 -23 0 -22 -6C-16 -5 -12 -1 -13 5zM-8 -10C-12 -14 -11 -20 -6 -22C-3 -18 -4 -13 -8 -10z" fill="L"/></g>`;
    let s = '';
    for (const dx of [-64, 0, 64]) for (const dy of [-64, 0, 64]) s += curl(22 + dx, 24 + dy, 1) + curl(42 + dx, 56 + dy, -1);
    return [64, 64, s + '<path d="M0 40C16 40 16 72 32 72S48 40 64 40M0 -24C16 -24 16 8 32 8S48 -24 64 -24" fill="none" stroke="L" stroke-width="1.6"/>'];
  },
  // Flower diamonds
  hanabishi: () => {
    const petal = [0, 1, 2, 3].map((i) => { const [dx, dy, rx, ry] = [[0, -5.6, 3.6, 4.6], [9.4, 0, 7, 3], [0, 5.6, 3.6, 4.6], [-9.4, 0, 7, 3]][i]; return `<ellipse cx="${dx}" cy="${dy}" rx="${rx}" ry="${ry}" fill="L" fill-opacity=".62"/>`; }).join('');
    const one = (x, y) => `<g transform="translate(${x} ${y})">${petal}<circle r="1.8" fill="G"/></g>`;
    return [56, 32, `<path d="M0 16L28 0L56 16L28 32z" fill="none" stroke="L" stroke-width="1.1"/>${one(28, 16)}${[[0, 0], [56, 0], [0, 32], [56, 32]].map(([x, y]) => one(x, y)).join('')}`];
  },
  // Scattered cherry blossoms
  sakura: () => {
    const flower = (x, y, k, a) => `<g transform="translate(${x} ${y}) rotate(${a}) scale(${k})">${[0, 72, 144, 216, 288].map((r) => `<path transform="rotate(${r})" d="M0 -2C-6 -6 -6 -14 -2 -16L0 -13.6L2 -16C6 -14 6 -6 0 -2z" fill="L" fill-opacity=".7"/>`).join('')}<circle r="1.8" fill="G"/></g>`;
    const petal = (x, y, a) => `<path transform="translate(${x} ${y}) rotate(${a}) scale(.62)" d="M0 -2C-6 -6 -6 -14 -2 -16L0 -13.6L2 -16C6 -14 6 -6 0 -2z" fill="L" fill-opacity=".5"/>`;
    return [84, 84, flower(24, 26, 1, 12) + flower(64, 60, 0.74, 40) + petal(62, 22, 70) + petal(18, 64, 200) + petal(42, 76, 130)];
  },
};
export const PATTERNS = [['seigaiha', 'Waves', '青海波'], ['asanoha', 'Hemp leaf', '麻の葉'], ['shippo', 'Seven treasures', '七宝'], ['ichimatsu', 'Checks', '市松'], ['yagasuri', 'Arrow feathers', '矢絣'], ['kikko', 'Tortoiseshell', '亀甲']];
export const EXTRAS = [['uroko', 'Scales', '鱗'], ['tatewaku', 'Rising steam', '立涌'], ['same', 'Sharkskin', '鮫小紋'], ['karakusa', 'Vines', '唐草'], ['hanabishi', 'Flower diamonds', '花菱'], ['sakura', 'Blossoms', '桜']];
const clean = (c) => String(c).replace(/["<>&]/g, '');
export function pattern(id, line, ground) {
  const [w, h, s, box] = (TILES[id] || TILES.seigaiha)();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${box || `0 0 ${w} ${h}`}">${s.replace(/"L"/g, `"${clean(line)}"`).replace(/"G"/g, `"${clean(ground)}"`)}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
