// crossword.mjs — the picture for the day's crossword post: the date, the theme and the empty grid
// of the Beginner daily. The post's warm-up clue comes from the same puzzle (src/bot-daily.js).
// It only reads the grid's shape and the clues' numbers, never the answers.

import { draw, box, mincho, gothic, squared, fit2, C } from './draw.mjs';

const W = 1200, H = 630, GRID = 500;
const label = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

function grid(p) {
  const border = 5, gap = 3, side = Math.max(p.width, p.height), cell = (GRID - 2 * border - (side - 1) * gap) / side;
  const numbers = new Map(p.clues.map((c) => [`${c.row},${c.col}`, c.num]));
  return box({ flexDirection: 'column', background: C.ink, padding: border, gap, flexShrink: 0 }, p.grid.map((row, r) => box({ gap }, [...row].map((sq, c) => {
    const n = sq !== '#' && numbers.get(`${r},${c}`);
    return box({ width: cell, height: cell, background: sq === '#' ? C.ink : C.cell, padding: `${cell * 0.03}px ${cell * 0.09}px` }, n ? gothic(n, cell * 0.3, C.muted, { fontWeight: 500, lineHeight: 1.1 }) : null);
  }))));
}

// f: a day's file, open (not sealed). Null when it has no Beginner daily
export async function crosswordPicture(f) {
  const p = (f.puzzles || []).find((x) => x.id === `${f.date}-beginner-daily`);
  if (!p) return null;
  const ja = f.theme?.ja || '今日の問題', en = f.theme?.en || 'Today’s puzzles';
  return draw(box({ position: 'relative', width: W, height: H, background: C.paper, padding: '58px 64px 58px 70px', alignItems: 'center', justifyContent: 'space-between' },
    squared(W, H),
    box({ flexDirection: 'column', height: '100%', width: 530, justifyContent: 'space-between' },
      gothic(label(f.date), 48, C.blue),
      box({ flexDirection: 'column' }, mincho(ja, fit2(ja, 512, 128, 72), C.ink, { lineHeight: 1.15, width: 520, wordBreak: 'break-all' }), gothic(en, fit2(en, 500, 48, 38), C.soft, { fontWeight: 500, marginTop: 14, lineHeight: 1.25, width: 520 })),
      box({ alignItems: 'flex-end', gap: 14 }, mincho('Daily Crossword', 46, C.ink, { lineHeight: 1 }), box({ width: 22, height: 22, background: C.red }))),
    grid(p)), W, H);
}
