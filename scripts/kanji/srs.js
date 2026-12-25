// srs.js — spaced repetition for the Kanji Trainer.
//
// Each item ('k:学' kanji, 'w:大学' word) keeps a separate schedule per skill:
//   meaning  — meaning multiple choice, and meaning → kanji
//   reading  — reading multiple choice, and typed reading
//   writing  — handwriting
// Two schedulers, chosen in the settings:
//   fsrs  — the default. Waits come from each card's own memory strength and
//           your target retention (scripts/fsrs.js).
//   steps — boxes 1–9 with fixed, growing waits. Right: up a box. Hard: same
//           box, shorter wait. Wrong: back to box 1.
// Memory strength is tracked in both, so switching loses nothing. `box` is
// kept in both too: it drives mastery, XP and the time-left estimates.

import * as F from '../fsrs.js?v=1';

const MIN = 60000;
const DAY = 86400000;
export const INTERVALS = [0, 10 * MIN, 1 * DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY, 60 * DAY, 120 * DAY, 240 * DAY];
const MAX_BOX = INTERVALS.length - 1;

export const today = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function skillsFor(settings) {
  const q = settings.questions;
  const out = [];
  if (q.meaning || q.reverse) out.push('meaning');
  if (q.reading || q.typed) out.push('reading');
  if (q.writing) out.push('writing');
  return out.length ? out : ['meaning'];
}

export function state(store, key, skill) {
  const c = store.cards[key];
  return c && c[skill];
}

export function isNew(store, key) {
  const c = store.cards[key];
  return !c || !['meaning', 'reading', 'writing'].some((s) => c[s]);
}

const boxFor = (days) => { let b = 1; while (b < MAX_BOX && INTERVALS[b + 1] <= days * DAY) b++; return b; };

// Memory strength of a skill. Cards from before FSRS start from their box:
// a card waiting 30 days has about 30 days of strength.
export function memory(s) {
  if (!s || !s.box) return null;
  if (s.s) return { s: s.s, d: s.d };
  const tries = s.right + s.wrong;
  return { s: Math.max(0.4, INTERVALS[s.box] / DAY), d: Math.min(9, Math.max(2, 5 + 8 * ((tries ? s.wrong / tries : 0) - 0.1))) };
}

// result: 'good' | 'hard' | 'again'
export function grade(store, key, skill, result, now = Date.now()) {
  const card = (store.cards[key] = store.cards[key] || {});
  const g = store.global;
  const d = today(now);
  if (!card[skill] && card.added && (card.placed || today(card.added) !== d)) {      // an older item starting a new question type
    g.skillDay = { day: d, n: (g.skillDay && g.skillDay.day === d ? g.skillDay.n : 0) + 1 };
  }
  const s = (card[skill] = card[skill] || { box: 0, due: 0, right: 0, wrong: 0, last: 0 });
  const fsrs = store.settings.scheduler !== 'steps';
  const rating = result === 'good' ? F.GOOD : result === 'hard' ? F.HARD : F.AGAIN;
  const days = s.last ? F.daysBetween(s.last, now) : null;
  const mem = F.next(memory(s), days || 0, rating);
  s.s = Math.round(mem.s * 1000) / 1000;
  s.d = Math.round(mem.d * 1000) / 1000;

  if (result === 'again') {
    s.box = fsrs ? Math.min(s.box || 1, boxFor(s.s)) : 1;
    s.due = now + INTERVALS[1];
    s.lapse = 1;                       // still to be got right today
    s.wrong++;
    store.misses[key] = (store.misses[key] || 0) + 1;
  } else {
    if (fsrs) {
      s.box = boxFor(s.s);
      s.due = F.dueAt(s.s, F.target(store.settings), now);
    } else if (result === 'good') {
      s.box = Math.min(MAX_BOX, s.box + 1);
      s.due = now + INTERVALS[s.box];
    } else {
      s.box = Math.max(1, s.box);
      s.due = now + Math.max(10 * MIN, INTERVALS[s.box] / 2);
    }
    delete s.lapse;
    s.right++;
  }
  s.last = now;
  F.record(store, key, skill[0], rating, days, now);

  g.reviewCount++;
  if (result !== 'again') g.totalCorrect++;
  g.dailyCounts[d] = (g.dailyCounts[d] || 0) + 1;
}

export function markIntroduced(store, key, data, now = Date.now()) {
  const card = (store.cards[key] = store.cards[key] || {});
  if (data) card.d = data;            // word info: [word, reading, meaning]
  card.added = card.added || now;
  const d = today(now);
  store.global.newByDay[d] = (store.global.newByDay[d] || 0) + 1;
}

export const newToday = (store) => store.global.newByDay[today()] || 0;

// 0 new · 1 learning · 2 familiar · 3 strong · 4 mastered
export function mastery(store, key, skills) {
  const c = store.cards[key];
  if (!c) return 0;
  const boxes = skills.map((s) => (c[s] ? c[s].box : 0));
  if (boxes.every((b) => b === 0)) return 0;
  const avg = boxes.reduce((a, b) => a + b, 0) / boxes.length;
  if (avg >= 7) return 4;
  if (avg >= 5) return 3;
  if (avg >= 3) return 2;
  return 1;
}

// Missed cards wait 10 minutes, but stay in today's queue the whole time
const isDue = (s, now) => s.due <= now || (s.lapse && s.due <= now + 15 * MIN);

export function dueCount(store, keys, skills, now = Date.now()) {
  let n = 0;
  for (const key of keys) {
    const c = store.cards[key];
    if (!c) continue;
    for (const s of skills) if (c[s] && isDue(c[s], now)) n++;
  }
  return n;
}

// Everything left to do today, as questions: { due, fresh, size }.
// can(key, skill) skips questions that can't be asked (no stroke data).
const EXTRA_SKILLS = 20;    // a question type you turn on later is phased in, this many cards a day
export function plan(store, keys, skills, { newAllowance = 0, newKeys = [], can = () => true } = {}, now = Date.now()) {
  const due = [], late = [];
  const d = today(now);
  let extra = EXTRA_SKILLS - (store.global.skillDay && store.global.skillDay.day === d ? store.global.skillDay.n : 0);
  for (const key of keys) {
    const c = store.cards[key];
    if (!c || isNew(store, key)) continue;
    const started = c.added && !c.placed && today(c.added) === d;
    for (const s of skills) {
      if (!can(key, s)) continue;
      if (c[s]) { if (isDue(c[s], now)) due.push({ key, skill: s, isNew: false, due: c[s].due }); }
      else if (started || extra-- > 0) late.push({ key, skill: s, isNew: false });
    }
  }
  due.sort((a, b) => a.due - b.due);
  const fresh = newKeys.slice(0, Math.max(0, newAllowance)).filter((k) => skills.some((s) => can(k, s)));
  const freshQs = [];
  // New items arrive a few at a time: meet four, then their other questions
  for (let i = 0; i < fresh.length; i += 4) {
    const group = fresh.slice(i, i + 4);
    for (const s of skills) for (const key of group) if (can(key, s)) freshQs.push({ key, skill: s, isNew: true });
  }
  return { due: [...due, ...late], fresh: freshQs, newItems: fresh.length, size: due.length + late.length + freshQs.length };
}

// Smart review: the whole of today's queue, new items spread through the
// reviews. Leave whenever: every answer is saved, and the rest is still here.
export function smartQueue(store, keys, skills, opts, now = Date.now()) {
  const { due, fresh } = plan(store, keys, skills, opts, now);
  const old = interleave(due);
  if (!old.length || !fresh.length) return [...old, ...fresh];
  const out = [];
  const every = (old.length + fresh.length) / fresh.length;
  let f = 0;
  for (let i = 0; out.length < old.length + fresh.length; i++) {
    if (f < fresh.length && (out.length >= Math.floor((f + 0.5) * every) || i - f >= old.length)) out.push(fresh[f++]);
    else out.push(old[i - f]);
  }
  return out;
}

// Practice: extra study that doesn't wait for due dates. Weakest first,
// with some randomness.
export function practiceQueue(store, keys, skills, size) {
  const scored = keys.map((key) => {
    const c = store.cards[key] || {};
    const box = skills.reduce((t, s) => t + (c[s] ? c[s].box : 0), 0) / skills.length;
    return { key, score: box - (store.misses[key] || 0) * 0.5 + Math.random() * 2 };
  });
  scored.sort((a, b) => a.score - b.score);
  const out = [];
  for (const { key } of scored) {
    for (const s of skills) {
      if (out.length >= size) break;
      out.push({ key, skill: s, isNew: false });
    }
    if (out.length >= size) break;
  }
  return interleave(out);
}

// Spread an item's questions apart so the same kanji isn't asked twice in a row
function interleave(list) {
  const byKey = new Map();
  list.forEach((q) => { if (!byKey.has(q.key)) byKey.set(q.key, []); byKey.get(q.key).push(q); });
  const groups = [...byKey.values()];
  const out = [];
  let round = 0;
  while (out.length < list.length) {
    groups.forEach((g) => { if (g[round]) out.push(g[round]); });
    round++;
  }
  return out;
}
