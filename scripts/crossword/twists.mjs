// twists.mjs — now and then a kana puzzle gets an NYT-style twist (Node only; docs/crossword.md, "Twists").
//
//   pictures  a drawing in a square is the clue for both words that cross there, and the two
//             answers are different: a sun is あつい going across and あさ going down.
//             data/crossword/pictures.json says which words each drawing can clue.
//   same      every ★ hides the same kana, and every ◆ another one.
//
// Both keep the usual rules: answers from the puzzle's own level, a keyword, few unchecked squares.
// When a twist won't fill, the puzzle quietly gets a normal grid, as shapes do.

import { SIZES, rng, pool, indexPool, maxRunFor, fill, keyword, toDraft, unches } from './construct.mjs';

export const TWISTS = ['pictures', 'same'];
export const MARKS = ['★', '◆'];

// Two days in every seven, never two in a row: one of each twist a week, on the Mini or the
// Daily. It's worked out from the date, so a day always gets the same one.
const TWISTS_FROM = '2027-01-08';
export function twistFor(date, shapeFor = () => null) {
  if (date < TWISTS_FROM) return null;
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
  const week = Math.floor(day / 7), at = day % 7;
  const rand = rng(`twist:${week}`);
  const days = [Math.floor(rand() * 3), 4 + Math.floor(rand() * 2)];      // 0–2 and 4–5, so at least two apart, into the next week too
  const kinds = rand() < 0.5 ? TWISTS : [...TWISTS].reverse();
  const i = days.indexOf(at);
  if (i < 0) return null;
  // Not on a size that has a shape that day: one trick per puzzle
  const sizes = Object.keys(SIZES).filter((s) => !shapeFor(date, s));
  if (!sizes.length) return null;
  return { kind: kinds[i], size: sizes[Math.floor(rng(`twist-size:${date}`)() * sizes.length)] };
}

// --- Picture clues ----------------------------------------------------------------------------
// Pairs of words a drawing can clue at once: both on this level's list, sharing a kana, and not
// two forms of one word (はな and はなみ, 温泉 and 温室)
function picturePairs(pictures, list) {
  const pairs = [];
  const kanji = (w) => [...w].filter((c) => /[一-鿿]/.test(c));
  for (const [id, p] of Object.entries(pictures)) {
    const words = p.words.map((x) => ({ x, k: list.findIndex((w) => w.pic === id && w.a === x.answer) })).filter((w) => w.k >= 0);
    for (const a of words) {
      for (const b of words) {
        const [s, t] = [a.x.answer, b.x.answer];
        if (a === b || s.includes(t) || t.includes(s) || s.slice(0, 2) === t.slice(0, 2)) continue;
        if (kanji(a.x.word[0]).some((c) => b.x.word[0].includes(c))) continue;
        if ([...s].some((c) => t.includes(c))) pairs.push({ id, across: a.k, down: b.k });
      }
    }
  }
  return pairs;
}

const crossings = (slots) => {
  const at = new Map();
  slots.forEach((s, k) => s.cells.forEach((c, i) => { if (!at.has(c)) at.set(c, {}); at.get(c)[s.dir] = [k, i]; }));
  return [...at].filter(([, x]) => x.across && x.down).map(([cell, x]) => ({ cell, ...x }));
};
const shuffled = (list, rand) => list.map((x) => [rand(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

const PICTURES_WANTED = { mini: 2, daily: 3 };
function pictures({ size, level, words, exclude, theme, rand, pictures: table }) {
  // The drawings' own words, by written form, so 熱い by the fire isn't 暑い
  const list = pool(words, level, { exclude, theme });
  const all = pool(words.map((w) => ({ ...w, a: `${w.a}|${w.w}` })), level, { theme })
    .map((w) => ({ ...w, a: w.a.split('|')[0] })).filter((w) => !exclude.has(w.a));
  for (const [id, p] of Object.entries(table)) {
    p.words.forEach((x) => { const w = all.find((y) => y.a === x.answer && x.word.includes(y.w)); if (w) list.push({ ...w, only: true, pic: id }); });
  }
  const pairs = picturePairs(table, list);
  if (!pairs.length) return null;
  const idx = indexPool(list, SIZES[size].maxRun);
  const maxRun = maxRunFor(size, level, null);
  let best = null, found = 0;
  const limit = size === 'mini' ? 60000 : 2500;
  for (let attempt = 0; attempt < limit && found < (size === 'mini' ? 3 : 1); attempt++) {
    // A grid with fewer drawings is better than none
    const want = attempt < limit / 2 ? PICTURES_WANTED[size] : 2;
    let squares = null;
    const f = fill(size, list, idx, rand, {
      maxRun, tries: attempt < limit / 4 ? 12 : 4, budget: size === 'mini' ? 2500 : 8000,
      place: (slots) => {
        const taken = new Set(), used = new Set(), out = [];
        squares = [];
        for (const x of shuffled(crossings(slots), rand)) {
          if (squares.length >= want) break;
          const [a, i] = x.across, [d, j] = x.down;
          if (taken.has(a) || taken.has(d)) continue;
          const fits = pairs.filter((p) => !used.has(p.id) && !used.has(list[p.across].a) && !used.has(list[p.down].a)
            && list[p.across].a.length === slots[a].cells.length && list[p.down].a.length === slots[d].cells.length && list[p.across].a[i] === list[p.down].a[j]);
          if (!fits.length) continue;
          const p = fits[Math.floor(rand() * fits.length)];
          out.push([a, p.across], [d, p.down]);
          taken.add(a).add(d);
          used.add(p.id).add(list[p.across].a).add(list[p.down].a);
          squares.push({ cell: x.cell, pic: p.id });
        }
        return squares.length >= want ? out : null;
      },
    });
    if (!f) continue;
    const kw = keyword(size, f, list, rand);
    if (!kw) continue;
    found++;
    const score = squares.length * 2 + f.assigned.filter((id) => list[id].th).length - unches(f.black, f.n) / 3;
    if (!best || score > best.score) best = { f, kw, squares, score };
  }
  if (!best) return null;
  const draft = toDraft({ size, level, f: best.f, list, kw: best.kw });
  const { n } = best.f;
  draft.twist = { kind: 'pictures', squares: best.squares.map((s) => ({ at: [Math.floor(s.cell / n), s.cell % n], pic: s.pic })).sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1]) };
  draft.twist.squares.forEach(({ at: [r, c], pic }) => {
    draft.entries.filter((e) => covers(e, r, c)).forEach((e) => {
      const x = table[pic].words.find((w) => w.answer === e.answer);
      e.pic = { id: pic, en: x.en, ja: x.ja };
    });
  });
  return draft;
}
export const covers = (e, r, c) => (e.dir === 'across' ? e.row === r && c >= e.col && c < e.col + e.len : e.col === c && r >= e.row && r < e.row + e.len);

// --- Same kana ----------------------------------------------------------------------------------
// Fill grids the usual way and keep one where a kana comes up often. All of its squares are
// marked, so "every ★ is the same kana" also means no other square has it.
const OFTEN = { mini: [4, 3], daily: [6, 4] };          // squares needed for ★, and for ◆
const DULL = new Set(['い', 'う', 'ん', 'ー']);          // everywhere anyway, so finding them is no fun
const COMMON = 'よし';                                  // from じょ, しょ and the like: fine, but not every time
function same({ size, level, words, exclude, theme, rand }) {
  const list = pool(words, level, { exclude, theme });
  const idx = indexPool(list, SIZES[size].maxRun);
  const maxRun = maxRunFor(size, level, null);
  let best = null, found = 0;
  const [first, second] = OFTEN[size];
  const limit = size === 'mini' ? 12000 : 1500, enough = size === 'mini' ? 15 : 1;
  for (let attempt = 0; attempt < limit && found < enough; attempt++) {
    const f = fill(size, list, idx, rand, { maxRun, tries: attempt < limit / 2 ? 20 : 4, seeds: theme && attempt < limit / 4 ? 1 : 0, budget: size === 'mini' ? 3000 : 12000 });
    if (!f) continue;
    const where = new Map();
    f.letters.forEach((ch, i) => { if (ch) where.set(ch, [...(where.get(ch) || []), i]); });
    const often = [...where].filter(([, c]) => c.length >= second).sort((a, b) => DULL.has(a[0]) - DULL.has(b[0]) || b[1].length - a[1].length);
    // Later on, a dull kana will do
    const star = often.find(([ch, c]) => c.length >= first && (!DULL.has(ch) || attempt > limit / 2));
    if (!star) continue;
    const kw = keyword(size, f, list, rand);
    if (!kw) continue;
    found++;
    const other = often.find((x) => x !== star && !DULL.has(x[0]));
    const score = star[1].length - (COMMON.includes(star[0]) ? 2 : 0) + (other ? 2 : 0) + f.assigned.filter((id) => list[id].th).length / 2 - unches(f.black, f.n) / 3;
    if (!best || score > best.score) best = { f, kw, score, marks: [star, other].filter(Boolean) };
  }
  if (!best) return null;
  const draft = toDraft({ size, level, f: best.f, list, kw: best.kw });
  const { n } = best.f;
  draft.twist = { kind: 'same', marks: Object.fromEntries(best.marks.map(([, cells], i) => [MARKS[i], cells.map((c) => [Math.floor(c / n), c % n])])) };
  return draft;
}

// A draft puzzle with this twist, or null if it won't fill. Advanced words are too abstract to
// draw, so on a picture day that level gets same kana instead.
export function buildTwist({ kind, size, level, words, seed, exclude = new Set(), theme = null, pictures: table = {} }) {
  const rand = rng(seed);
  const opts = { size, level, words, exclude, theme, rand };
  return (kind === 'pictures' && pictures({ ...opts, pictures: table })) || same(opts);
}

// What's wrong with a published puzzle's twist ('' when it's fine). rows: the answers' grid
export function twistProblem(p, rows, known = null) {
  const t = p.twist;
  if (!t) return '';
  const at = ([r, c]) => (rows[r] ? [...rows[r]][c] : undefined);
  if (t.kind === 'same') {
    const groups = Object.entries(t.marks || {});
    if (!groups.length || groups.some(([m]) => !MARKS.includes(m))) return 'unknown marks';
    for (const [m, cells] of groups) {
      const ch = at(cells[0]);
      if (!ch || ch === '#' || cells.some((x) => at(x) !== ch)) return `${m} squares differ`;
      if (rows.join('').split(ch).length - 1 !== cells.length) return `${m} isn’t on every ${ch}`;
    }
    return '';
  }
  if (t.kind === 'pictures') {
    for (const { at: [r, c], pic } of t.squares || []) {
      const through = p.clues.filter((e) => covers(e, r, c));
      if (through.length !== 2 || through.some((e) => !e.pic || e.pic.id !== pic || !e.pic.en || !e.pic.ja)) return `picture ${pic} doesn’t clue two words`;
      if (known && !known[pic]) return `no picture called ${pic}`;
    }
    return (t.squares || []).length ? '' : 'no pictures';
  }
  return `unknown twist ${t.kind}`;
}
