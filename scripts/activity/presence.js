// presence.js — what a player's Discord profile says while an Activity is open ("Kana Trainer ·
// Daily review · 12 left"), through the Embedded App SDK's setActivity (docs/discord-activity.md).
//
// Discord always shows the app's own name and icon; this adds the tool, the level and how far
// along they are: reviews left, the puzzle's timer, and the colors (only the colors) of each
// Wordle guess. Never an answer, a clue, a letter of a guess, a word or kanji on the screen, or
// the name of someone's own list: every label below comes from a fixed list here, and anything
// not on it is left out.

const SITE = 'https://www.jareddesu.com';
const LEVEL = { beginner: 'N5–N4', intermediate: 'N3–N2', advanced: 'N1+', mixed: 'all levels' };
export const TOOL = {
  menu: { name: 'Choosing what to study', url: '/tools/' },
  wordle: { name: 'Kana Wordle', url: '/tools/wordle/' },
  crossword: { name: 'Kana Crossword', url: '/tools/crossword/' },
  kanjicross: { name: 'Kanji Crossword', url: '/tools/crossword/' },
  kana: { name: 'Kana Trainer', url: '/tools/kana/' },
  kanji: { name: 'Kanji Trainer', url: '/tools/kanji/' },
  nandoku: { name: 'Nandoku Trainer', url: '/tools/nandoku/' },
  scores: { name: 'Leaderboards', url: '/tools/leaderboard/' },
};

const KANA_MODE = {
  'Smart review': 'Daily review', Hiragana: 'Practicing hiragana', Katakana: 'Practicing katakana', Writing: 'Writing kana by hand',
  'Weak kana': 'Drilling weak kana', 'Recently missed': 'Going over misses', Confusables: 'Telling lookalikes apart', Speed: 'Speed round',
  Random: 'Random kana', 'Placement test': 'Taking the placement test',
};
const STUDY_MODE = { Review: 'Daily review', Practice: 'Extra practice', Drill: 'Drill', Challenge: 'Challenge run', Quiz: 'Quiz' };

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
const join = (...parts) => parts.filter(Boolean).join(' · ') || null;
const left = (text) => (/^(?!0 )[\d,]+ (left|reviewed|answered)$/.test(text || '') ? text : null);
const MAX = 128;               // Discord's limit for each line
const seconds = (text) => (/^\d+(:\d\d){1,2}$/.test(text || '') ? text.split(':').reduce((n, x) => n * 60 + Number(x), 0) : null);

// A Wordle grid as Discord can show it, on one line: a square per kana, a space between guesses,
// the newest guess first, because a narrow profile card cuts the end of the line off.
const SQUARE = { correct: '🟩', present: '🟨', close: '🟦', absent: '⬛' };
export function grid(rows) {
  let line = '';
  for (const row of [...rows].reverse()) {
    const next = `${line ? ' ' : ''}${row.map((m) => SQUARE[m] || '⬛').join('')}`;
    if (line.length + next.length > MAX) break;
    line += next;
  }
  return line || null;
}

// "JLPT N5, Jōyō +2". A list of someone's own is only ever "own list"
export function kanjiSets(selection) {
  const one = (id) => {
    const [kind, key] = String(id).split(':');
    if (kind === 'joyo') return 'Jōyō';
    if (kind === 'jinmeiyo') return 'Jinmeiyō';
    if (kind === 'jlpt' && /^[1-5]$/.test(key)) return `JLPT N${key}`;
    if (kind === 'kanken') return 'Kanken';
    return kind === 'custom' ? 'own list' : null;
  };
  const names = [...new Set((selection || []).map(one).filter(Boolean))];
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ') || null;
}
// 漢字でGO!'s levels: "Level 5", "Levels 5–7"
export function nandokuLevels(levels) {
  const n = (levels || []).filter((l) => /^\d+$/.test(l)).map(Number).sort((a, b) => a - b);
  if (!n.length) return (levels || []).includes('alt') ? '別表記' : null;
  return n.length === 1 ? `Level ${n[0]}` : n[n.length - 1] - n[0] === n.length - 1 ? `Levels ${n[0]}–${n[n.length - 1]}` : `${n.length} levels`;
}

// What the open tool is doing (read() below) → { details, state }: Discord's two lines
export function describe(tool, s = {}) {
  const name = (TOOL[tool] || TOOL.menu).name;
  if (tool === 'wordle') {
    const rows = s.rows || [], n = rows.length;
    const how = !n ? null : s.won ? `solved in ${n}/8` : n >= 8 ? 'X/8' : `${n}/8`;
    const what = join(s.mode === 'practice' ? 'Practice' : 'Daily', s.len ? `${s.len} kana` : null, LEVEL[s.level]);
    return { details: join(name, n ? LEVEL[s.level] : null, how), state: grid(rows) || what };
  }
  if (tool === 'crossword' || tool === 'kanjicross') {
    const now = s.done ? `solved${s.time ? ` in ${clock(s.time)}` : ''}` : s.paused ? 'paused' : s.of ? `${s.filled}/${s.of} squares` : null;
    return { details: join(name, s.size === 'mini' ? 'Mini' : 'Daily'), state: join(LEVEL[s.level], now) || 'Solving' };
  }
  if (tool === 'kana') return { details: name, state: s.busy ? join(KANA_MODE[s.mode] || 'Practicing', left(s.count)) : s.waiting ? `${s.waiting} left today` : 'Hiragana and katakana' };
  if (tool === 'kanji') return { details: name, state: join(kanjiSets(s.selection), s.busy ? STUDY_MODE[s.mode] || 'Studying' : null, s.busy ? left(s.count) : s.waiting ? `${s.waiting} left today` : null) || 'Studying kanji' };
  if (tool === 'nandoku') {
    const score = /^Score \d+$/.test(s.count || '') ? s.count : null;
    return { details: name, state: join(nandokuLevels(s.levels), s.busy ? STUDY_MODE[s.mode] || 'Studying' : null, s.busy ? score || left(s.count) : s.waiting ? `${s.waiting} left today` : null) || 'Hard-to-read kanji' };
  }
  if (tool === 'scores') return { details: name, state: 'Checking the rankings' };
  return { details: name, state: 'Wordle, crosswords, kana, kanji, 難読' };
}

// Reads the open tool from the page, without the tool having to know about any of this
export function read(tool, doc = document, win = window) {
  const text = (id) => ((doc.getElementById(id) || {}).textContent || '').trim();
  const picked = (id, key) => { const b = doc.querySelector(`#${id} [aria-checked="true"]`); return b ? b.dataset[key] : null; };
  const level = (doc.getElementById('level') || {}).value;
  if (tool === 'wordle') {
    // A guess that's been checked has a color on every tile. Only the colors are read
    const rows = [...doc.querySelectorAll('#board .wd-row')]
      .map((row) => [...row.querySelectorAll('.wd-tile')].map((x) => Object.keys(SQUARE).find((m) => x.classList.contains(`is-${m}`))))
      .filter((row) => row.length && row.every(Boolean));
    return { mode: picked('mode-seg', 'mode'), len: picked('len-seg', 'len'), level, rows, won: rows.length > 0 && rows[rows.length - 1].every((m) => m === 'correct') };
  }
  if (tool === 'crossword' || tool === 'kanjicross') {
    const cells = [...doc.querySelectorAll('#grid .cw-cell:not(.is-black)')];
    const paused = doc.getElementById('paused');
    return {
      size: picked('size-seg', 'size'), level, of: cells.length,
      filled: cells.filter((c) => { const l = c.querySelector('.cw-letter'); return l && l.textContent; }).length,
      done: cells.length > 0 && cells.every((c) => c.classList.contains('is-done')),
      paused: Boolean(paused && !paused.hidden), time: seconds(text('timer')),
    };
  }
  const study = win.jdStudy;
  if (!study || study.app !== tool) return {};
  const settings = (study.get() || {}).settings || {};
  const waiting = /^([\d,]+) (?:kana )?(?:left )?in today’s queue\.$/.exec(text('continue-line'));
  return { busy: study.busy(), mode: text('hud-mode'), count: text('hud-count'), waiting: waiting ? waiting[1] : null, selection: settings.selection, levels: settings.levels };
}

// Discord counts up from a start time by itself. For a crossword that's the puzzle's own timer,
// so it's worked back from it, and only moved when it's really off (a pause, another puzzle).
// None once it's solved or paused. Everywhere else it's how long the tool has been open.
export function startOf(tool, s, opened, before, now = Date.now()) {
  if (tool !== 'crossword' && tool !== 'kanjicross') return opened;
  if (s.done || s.paused) return null;
  if (s.time == null) return opened;
  const start = now - s.time * 1000;
  return before != null && Math.abs(before - start) < 4000 ? before : start;
}

// The SDK's activity. The picture is the tool's tile; it and the tool's name open the site
export function payload(tool, s, start, links = true) {
  const t = TOOL[tool] || TOOL.menu, url = `${SITE}${t.url}`;
  return {
    type: 0, ...describe(tool, s),
    ...(links ? { details_url: url } : {}),
    assets: { large_image: `${SITE}/images/activity/${TOOL[tool] ? tool : 'menu'}.png`, large_text: t.name, ...(links ? { large_url: url } : {}) },
    ...(start == null ? {} : { timestamps: { start: Math.floor(start / 1000) } }),
  };
}

// Sends at most one update every `gap`, only when something changed, and the latest one wins: quick
// answers in between are skipped, and what's on the profile ends up right. Discord's own limit for
// profile updates is 5 in 20 seconds. One that fails is tried again, more slowly each time.
// send(activity) → a promise; null clears it. An older Discord that refuses the links gets it without.
// tell(activity, error): what became of each one.
export function sender(send, { gap = 5000, now = Date.now, later = setTimeout, tell = () => {} } = {}) {
  let last, next, at = -Infinity, waiting = false, links = true, failed = 0;
  const schedule = () => { waiting = true; later(flush, Math.max(0, at + gap * Math.min(12, 2 ** failed) - now())); };
  const flush = async () => {
    waiting = false;
    const key = JSON.stringify(next);
    if (key === last) return;
    last = key; at = now();
    const sent = next ? payload(next.tool, next.s, next.start, links) : null;
    try {
      await send(sent);
      failed = 0; tell(sent);
    } catch (err) {
      tell(sent, err);
      if (!next && failed >= 2) return;      // clearing it: the SDK can call Discord's empty answer an error
      if (next && links) links = false; else { failed += 1; if (failed > 5) links = true; }
      if (last === key) last = undefined;
      if (!waiting) schedule();
    }
  };
  return (what) => {
    next = what;
    if (waiting || JSON.stringify(next) === last) return;
    schedule();
  };
}
