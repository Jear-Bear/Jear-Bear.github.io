// fsrs.js — FSRS-6, the scheduler Anki uses, with its published default
// weights (open-spaced-repetition/ts-fsrs, MIT; tests compare against it).
//
// Each memory has a stability `s` (days until recall drops to 90%) and a
// difficulty `d` (1–10). The next review lands when recall is expected to
// have dropped to your target retention. Also keeps the review log that the
// stats page reads. Pure logic, no DOM.

const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614,
  0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];
const DECAY = -W[20];
const FACTOR = 0.9 ** (1 / DECAY) - 1;
const DAY = 86400000;
const MAX_DAYS = 1825;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export const AGAIN = 1;
export const HARD = 2;
export const GOOD = 3;
export const RETENTION = { min: 80, max: 95, default: 90 };
export const target = (settings) => clamp(Number(settings && settings.retention) || RETENTION.default, RETENTION.min, RETENTION.max) / 100;

const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
// Whole calendar days between two moments (0 = same day)
export const daysBetween = (a, b) => Math.max(0, Math.round((startOfDay(b) - startOfDay(a)) / DAY));

const initD = (g) => W[4] - Math.exp((g - 1) * W[5]) + 1;
export const recall = (days, s) => (1 + (FACTOR * days) / s) ** DECAY;

// mem: { s, d } or null for a first answer. days: whole days since the last one.
export function next(mem, days, g) {
  if (!mem) return { s: W[g - 1], d: clamp(initD(g), 1, 10) };
  const { s, d } = mem;
  const r = recall(days, s);
  let s2;
  if (days === 0) {
    const inc = s ** -W[19] * Math.exp(W[17] * (g - 3 + W[18]));
    s2 = s * (g >= HARD ? Math.max(1, inc) : inc);
  } else if (g === AGAIN) {
    const forget = W[11] * d ** -W[12] * ((s + 1) ** W[13] - 1) * Math.exp((1 - r) * W[14]);
    s2 = Math.min(s / Math.exp(W[17] * W[18]), forget);
  } else {
    s2 = s * (1 + Math.exp(W[8]) * (11 - d) * s ** -W[9] * (Math.exp((1 - r) * W[10]) - 1) * (g === HARD ? W[15] : 1));
  }
  const moved = d + (-W[6] * (g - 3) * (10 - d)) / 9;
  return { s: clamp(s2, 0.001, 36500), d: clamp(W[7] * initD(4) + (1 - W[7]) * moved, 1, 10) };
}

// Days until recall falls to `retention` (0–1)
export const interval = (s, retention) => clamp(Math.round((s / FACTOR) * (retention ** (1 / DECAY) - 1)), 1, MAX_DAYS);

// When it's due: the start of that day, so a card isn't "not due yet" just
// because you studied late last time. Longer waits vary by about 5%, so cards
// learned together don't all come back together.
export function dueAt(s, retention, now = Date.now()) {
  let days = interval(s, retention);
  if (days >= 4) { const spread = Math.max(1, Math.round(days * 0.05)); days += Math.round((Math.random() * 2 - 1) * spread); }
  const d = new Date(startOfDay(now));
  d.setDate(d.getDate() + days);
  return d.getTime();
}

// Reviews a day a set of memories needs right now, at a given retention
export const dailyLoad = (stabilities, retention) => stabilities.reduce((n, s) => n + 1 / interval(s, retention), 0);

// --- Review log --------------------------------------------------------------
// store.log: the latest answers, [minute, key, skill, grade, days since last]
// global.ret: per day, [remembered, asked] for cards last seen on an earlier day
export const LOG_MAX = 4000;
export function record(store, key, skill, g, days, now = Date.now()) {
  store.log = store.log || [];
  store.log.push([Math.round(now / 60000), key, skill, g, days == null ? -1 : days]);
  if (store.log.length > LOG_MAX + 200) store.log = store.log.slice(-LOG_MAX);
  if (!days) return;
  const ret = (store.global.ret = store.global.ret || {});
  const day = (ret[dayKey(now)] = ret[dayKey(now)] || [0, 0]);
  if (g !== AGAIN) day[0]++;
  day[1]++;
}

// --- Today's queue ------------------------------------------------------------
// How many of today's cards are cleared, so the bar carries on where you left it
export const clearedToday = (g, now = Date.now()) => (g.cleared && g.cleared.day === dayKey(now) ? g.cleared.n : 0);
export function clearOne(g, now = Date.now()) { g.cleared = { day: dayKey(now), n: clearedToday(g, now) + 1 }; }
