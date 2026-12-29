// presence.js — what a player's Discord profile says while an Activity is open ("Kana Trainer ·
// Daily review · 12 left"), through the Embedded App SDK's setActivity (docs/discord-activity.md).
//
// Discord always shows the app's own name and icon; this adds the tool, the level and how far
// along they are. It says only that. Never an answer, a clue, a guess, a word or kanji on the
// screen, or the name of someone's own list: every label below comes from a fixed list here, and
// anything not on it is left out.

const SITE = 'https://www.jareddesu.com';
const LEVEL = { beginner: 'N5–N4', intermediate: 'N3–N2', advanced: 'N1+', mixed: 'all levels' };
export const TOOL = {
  menu: { name: 'Japanese practice', url: '/tools/' },
  wordle: { name: 'Kana Wordle', url: '/tools/wordle/' },
  crossword: { name: 'Kana Crossword', url: '/tools/crossword/' },
  kanjicross: { name: 'Kanji Crossword', url: '/tools/crossword/' },
  kana: { name: 'Kana Trainer', url: '/tools/kana/' },
  kanji: { name: 'Kanji Trainer', url: '/tools/kanji/' },
  nandoku: { name: 'Nandoku Trainer', url: '/tools/nandoku/' },
};

const KANA_MODE = {
  'Smart review': 'Daily review', Hiragana: 'Practicing hiragana', Katakana: 'Practicing katakana', Writing: 'Writing kana by hand',
  'Weak kana': 'Drilling weak kana', 'Recently missed': 'Going over misses', Confusables: 'Telling lookalikes apart', Speed: 'Speed round',
  Random: 'Random kana', 'Placement test': 'Taking the placement test',
};
const STUDY_MODE = { Review: 'Daily review', Practice: 'Extra practice', Drill: 'Drill', Challenge: 'Challenge run' };

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
const join = (...parts) => parts.filter(Boolean).join(' · ') || null;
const left = (text) => (/^([\d,]+) left$/.test(text || '') ? text : null);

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

// What the open tool is doing (read() below) → { details, state }
export function describe(tool, s = {}) {
  const details = (TOOL[tool] || TOOL.menu).name;
  if (tool === 'wordle') {
    const what = join(s.mode === 'practice' ? 'Practice' : 'Daily', s.len ? `${s.len} kana` : null, LEVEL[s.level]);
    return { details, state: join(what, s.finish && (s.finish.won ? `solved in ${s.finish.guesses}/8` : 'finished')) };
  }
  if (tool === 'crossword' || tool === 'kanjicross') {
    return { details, state: join(s.size === 'mini' ? 'Mini' : 'Daily', LEVEL[s.level], s.finish && `solved in ${clock(s.finish.seconds || 0)}`) };
  }
  if (tool === 'kana') return { details, state: s.busy ? join(KANA_MODE[s.mode] || 'Practicing', left(s.count)) : 'Hiragana and katakana' };
  if (tool === 'kanji') return { details, state: join(kanjiSets(s.selection), s.busy ? STUDY_MODE[s.mode] || 'Studying' : null, s.busy ? left(s.count) : null) || 'Studying kanji' };
  if (tool === 'nandoku') {
    const score = /^Score \d+$/.test(s.count || '') ? s.count : null;
    return { details, state: join(nandokuLevels(s.levels), s.busy ? STUDY_MODE[s.mode] || 'Studying' : null, s.busy ? score || left(s.count) : null) || 'Hard-to-read kanji' };
  }
  return { details, state: 'Choosing what to study' };
}

// Reads the open tool from the page, without the tool having to know about any of this.
// finish: the last daily finished in this Activity ({ puzzleId, … }, activity.js), if any
export function read(tool, finish, doc = document, win = window) {
  const text = (id) => ((doc.getElementById(id) || {}).textContent || '').trim();
  const picked = (id, key) => { const b = doc.querySelector(`#${id} [aria-checked="true"]`); return b ? b.dataset[key] : null; };
  const level = (doc.getElementById('level') || {}).value;
  if (tool === 'wordle') {
    const s = { mode: picked('mode-seg', 'mode'), len: picked('len-seg', 'len'), level };
    const same = finish && s.mode === 'daily' && finish.puzzleId.endsWith(`-${level}-${s.len}`);
    return { ...s, finish: same ? finish : null };
  }
  if (tool === 'crossword' || tool === 'kanjicross') {
    const s = { size: picked('size-seg', 'size'), level };
    const same = finish && finish.puzzleId.endsWith(`-${level}-${s.size}`);
    return { ...s, finish: same ? finish : null };
  }
  const study = win.jdStudy;
  if (!study || study.app !== tool) return {};
  const settings = (study.get() || {}).settings || {};
  return { busy: study.busy(), mode: text('hud-mode'), count: text('hud-count'), selection: settings.selection, levels: settings.levels };
}

// The SDK's activity. The picture is the tool's tile; it and the tool's name open the site
export function payload(tool, s, start, links = true) {
  const t = TOOL[tool] || TOOL.menu, url = `${SITE}${t.url}`;
  return {
    type: 0, ...describe(tool, s),
    ...(links ? { details_url: url } : {}),
    assets: { large_image: `${SITE}/images/activity/${TOOL[tool] ? tool : 'menu'}.png`, large_text: t.name, ...(links ? { large_url: url } : {}) },
    timestamps: { start: Math.floor(start / 1000) },
  };
}

// Sends at most one update every `gap`, only when something changed, and the latest one wins.
// send(activity) → a promise; null clears it. An older Discord that refuses the links gets it without.
export function sender(send, { gap = 5000, now = Date.now, later = setTimeout } = {}) {
  let last = null, next = null, at = -Infinity, waiting = false, links = true;
  const flush = async () => {
    waiting = false;
    const key = JSON.stringify(next);
    if (key === last) return;
    last = key; at = now();
    const make = () => (next ? payload(next.tool, next.s, next.start, links) : null);
    try { await send(make()); } catch {
      if (!links || !next) return;
      links = false;
      try { await send(make()); } catch { /* Discord still shows the app's name */ }
    }
  };
  return (what) => {
    next = what;
    if (waiting || JSON.stringify(next) === last) return;
    waiting = true;
    later(flush, Math.max(0, at + gap - now()));
  };
}
