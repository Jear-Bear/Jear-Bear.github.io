// frames.js — frames round a profile picture, for people supporting the site every month.
// Drawn on a 160 × 160 square with the picture in the middle 128 (from 16 to 144).
const GOLD = '#b8892f', GOLD2 = '#e3c36b', RED = '#c2453d', WHITE = '#fbf6ea', GREEN = '#5d7a3a', GREEN2 = '#8aa45c', BLUE = '#2f5f9e', PINK = '#e59aae';
const rect = (i, w, c, extra = '') => `<rect x="${i}" y="${i}" width="${160 - 2 * i}" height="${160 - 2 * i}" rx="4" fill="none" stroke="${c}" stroke-width="${w}" ${extra}/>`;
const spin = (n, f) => Array.from({ length: n }, (_, i) => f((360 / n) * i)).join('');
const corners = (s) => [[0, 0, 0], [160, 0, 90], [160, 160, 180], [0, 160, 270]].map(([x, y, a]) => `<g transform="translate(${x} ${y}) rotate(${a})">${s}</g>`).join('');
const blossom = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})">${spin(5, (a) => `<path transform="rotate(${a})" d="M0 -1C-6 -5 -6 -13 -2 -15L0 -12.6L2 -15C6 -13 6 -5 0 -1z" fill="${PINK}" stroke="${WHITE}" stroke-width=".8"/>`)}<circle r="2.4" fill="${GOLD}"/></g>`;

const DRAW = {
  // Gold leaf, with flecks where it came loose
  kinpaku: () => rect(11, 7, GOLD) + rect(8.5, 1.4, GOLD2) + rect(14, 1, GOLD2)
    + [[6, 34, 3], [3, 58, 2], [154, 22, 3], [157, 88, 2], [40, 155, 3], [96, 157, 2], [120, 4, 2.4], [70, 3, 2], [155, 128, 3], [4, 122, 2.6]].map(([x, y, r], i) => `<path d="M${x - r} ${y}l${r} ${-r * 1.1}l${r * 1.1} ${r * 0.8}l${-r * 0.7} ${r}z" fill="${i % 2 ? GOLD2 : GOLD}"/>`).join(''),
  // Paper cords, tied at the bottom like a gift
  mizuhiki: () => [[8, RED], [11, WHITE], [14, RED]].map(([i, c]) => rect(i, 2.4, c)).join('')
    + `<g transform="translate(80 150)" fill="none" stroke-width="2.2" stroke-linecap="round">${[[0, RED], [2.8, WHITE], [5.6, RED]].map(([d, c]) => `<path d="M0 0C${-10 - d} ${-14 - d} ${-28 - d} ${-8 - d} ${-22 - d} 0S${-6 - d} ${6 + d} 0 0C${10 + d} ${-14 - d} ${28 + d} ${-8 - d} ${22 + d} 0S${6 + d} ${6 + d} 0 0" stroke="${c}"/>`).join('')}</g><circle cx="80" cy="150" r="4.6" fill="${RED}" stroke="${WHITE}" stroke-width="1.2"/>`,
  // Bamboo poles, crossed at the corners
  take: () => {
    const pole = `<path d="M-1 11H161" stroke="${GREEN}" stroke-width="8"/><path d="M-1 9.2H161" stroke="${GREEN2}" stroke-width="2"/>${[22, 60, 104, 140].map((x) => `<path d="M${x} 6.4V15.6" stroke="${WHITE}" stroke-width="1.6" stroke-opacity=".75"/>`).join('')}`;
    return [0, 90, 180, 270].map((a) => `<g transform="rotate(${a} 80 80)">${pole}</g>`).join('')
      + corners(`<path d="M5 17L17 5M7.5 19L19 7.5" stroke="${GOLD}" stroke-width="2" stroke-linecap="round"/>`);
  },
  // Waves along the bottom, spray above
  nami: () => rect(12, 4, BLUE) + [0, 1, 2, 3, 4, 5].map((i) => { const x = 8 + i * 28.8; return [13, 9, 5].map((r, k) => `<circle cx="${x}" cy="152" r="${r}" fill="${k ? 'none' : BLUE}" stroke="${WHITE}" stroke-width="1.5"/>`).join(''); }).join('')
    + [[20, 128, 2.2], [32, 133, 1.5], [128, 130, 2], [141, 124, 1.5], [146, 134, 2.2]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${WHITE}"/>`).join(''),
  // A branch with blossoms in two corners
  hana: () => rect(12, 4, '#7d5a4a') + `<path d="M10 46C6 26 16 10 48 9M150 114C154 134 144 150 112 151" fill="none" stroke="#7d5a4a" stroke-width="4" stroke-linecap="round"/>`
    + blossom(16, 16, 1.05) + blossom(42, 11, 0.72) + blossom(11, 42, 0.66) + blossom(144, 144, 1.05) + blossom(118, 149, 0.72) + blossom(149, 118, 0.66),
};
export const FRAMES = [['kinpaku', 'Gold leaf', '金箔'], ['mizuhiki', 'Gift cord', '水引'], ['take', 'Bamboo', '竹'], ['nami', 'Waves', '波'], ['hana', 'Blossoms', '花']];
export function frame(id) {
  if (!DRAW[id]) return null;
  const n = document.createElement('span');
  n.className = 'pf-frame';
  n.setAttribute('aria-hidden', 'true');
  n.innerHTML = `<svg viewBox="0 0 160 160">${DRAW[id]()}</svg>`;      // only the drawings above, nothing anyone typed
  return n;
}
