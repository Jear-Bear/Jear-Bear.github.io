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
};
export const PATTERNS = [['seigaiha', 'Waves', '青海波'], ['asanoha', 'Hemp leaf', '麻の葉'], ['shippo', 'Seven treasures', '七宝'], ['ichimatsu', 'Checks', '市松'], ['yagasuri', 'Arrow feathers', '矢絣'], ['kikko', 'Tortoiseshell', '亀甲']];
const clean = (c) => String(c).replace(/["<>&]/g, '');
export function pattern(id, line, ground) {
  const [w, h, s, box] = (TILES[id] || TILES.seigaiha)();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${box || `0 0 ${w} ${h}`}">${s.replace(/"L"/g, `"${clean(line)}"`).replace(/"G"/g, `"${clean(ground)}"`)}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
