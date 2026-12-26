// engine.js — pure logic. No DOM, no storage. Everything testable.
import { KANA, BY_CHAR, stageItems, SEED_PAIRS } from './data.js?v=12';
import * as F from '../fsrs.js?v=1';

// ---------- records ----------
export function freshRecord() {
  return {
    reviews: 0, correct: 0, streak: 0, bestStreak: 0,
    lastReviewed: 0, ease: 2.0, interval: 0, duePosition: 0, recent: '',
  };
}

export const getRecord = (store, char) => store.kana[char] || (store.kana[char] = freshRecord());

// ---------- grading ----------
export const normalize = (input) => input.trim().toLowerCase().replace(/\s+/g, '');

export function grade(kana, input) {
  return kana.accepted.includes(normalize(input));
}

// If the wrong answer is exactly another kana's *primary* reading, name it.
// When several kana share that reading (つ/ツ), prefer the same script as the
// shown kana — that's almost always the actual confusion.
export function detectConfusion(shownKana, input, unlockedChars) {
  const n = normalize(input);
  if (!n || shownKana.accepted.includes(n)) return null;
  const matches = KANA.filter(
    (k) => k.reading === n && k.char !== shownKana.char &&
           k.reading !== shownKana.reading && unlockedChars.has(k.char)
  );
  if (!matches.length) return null;
  const sameScript = matches.find((k) => k.script === shownKana.script);
  return (sameScript || matches[0]).char;
}

// ---------- mastery ----------
// 0 New · 1 Learning · 2 Familiar · 3 Strong · 4 Mastered
export const LEVEL_NAMES = ['New', 'Learning', 'Familiar', 'Strong', 'Mastered'];

export function recentAccuracy(rec) {
  if (!rec.recent.length) return 0;
  const hits = [...rec.recent].filter((c) => c === '1').length;
  return hits / rec.recent.length;
}

// Two ways up: lots of right answers in a row, or remembering it across days
// (memory strength from FSRS; 21 days = mastered). The better one counts.
export function masteryLevel(rec) {
  return Math.max(answerLevel(rec), memoryLevel(rec));
}
function memoryLevel(rec) {
  if (!rec.s || !rec.streak) return 0;
  if (rec.s >= 21 && rec.reviews >= 3) return 4;
  if (rec.s >= 7 && rec.reviews >= 3) return 3;
  return rec.s >= 2.5 && rec.reviews >= 2 ? 2 : 0;
}
function answerLevel(rec) {
  if (rec.reviews < 3) return 0;
  const acc = recentAccuracy(rec);
  if (acc >= 0.92 && rec.streak >= 6 && rec.reviews >= 12) return 4;
  if (acc >= 0.85 && rec.streak >= 4 && rec.reviews >= 8) return 3;
  if (acc >= 0.75 && rec.streak >= 2) return 2;
  return 1;
}

// ---------- scheduling ----------
// Which day a kana comes back is FSRS (scripts/fsrs.js). Inside a session,
// duePosition still spaces repeats by number of cards.
const LEGACY_DAYS = [0.5, 1, 4, 12, 35];      // strength for records from before FSRS, by mastery level
export function memory(rec) {
  if (!rec || !rec.reviews) return null;
  if (rec.s) return { s: rec.s, d: rec.d };
  return { s: LEGACY_DAYS[answerLevel(rec)], d: Math.min(9, Math.max(2, 5 + 6 * (0.9 - recentAccuracy(rec)))) };
}
const MISSED = 10 * 60000;
export function isDue(rec, now = Date.now()) {
  if (!rec || !rec.reviews) return false;
  if (rec.due == null) return F.daysBetween(rec.lastReviewed || 0, now) >= F.interval(memory(rec).s, 0.9);
  return rec.due <= now || (!rec.streak && rec.due <= now + 1.5 * MISSED);
}

export function applyAnswer(store, kana, correct, now = Date.now(), skill = 'r') {
  const rec = getRecord(store, kana.char);
  const days = rec.lastReviewed ? F.daysBetween(rec.lastReviewed, now) : null;
  const mem = F.next(memory(rec), days || 0, correct ? F.GOOD : F.AGAIN);
  rec.s = Math.round(mem.s * 1000) / 1000;
  rec.d = Math.round(mem.d * 1000) / 1000;
  rec.due = correct ? F.dueAt(rec.s, F.target(store.settings), now) : now + MISSED;
  F.record(store, kana.char, skill, correct ? F.GOOD : F.AGAIN, days, now);
  rec.reviews++;
  rec.lastReviewed = now;
  rec.recent = (rec.recent + (correct ? '1' : '0')).slice(-20);
  if (correct) {
    rec.correct++;
    rec.streak++;
    rec.bestStreak = Math.max(rec.bestStreak, rec.streak);
    rec.interval = Math.max(4, Math.round(Math.max(rec.interval, 2) * rec.ease));
    if (masteryLevel(rec) === 4) rec.interval = Math.max(rec.interval, 40); // mastered floor
    rec.ease = Math.min(3.0, rec.ease + 0.05);
    store.global.totalCorrect++;
  } else {
    rec.streak = 0;
    rec.interval = 2 + Math.floor(Math.random() * 3); // reappear in 2–4 cards
    rec.ease = Math.max(1.3, rec.ease - 0.25);
  }
  rec.duePosition = store.global.reviewCount + rec.interval;
  store.global.reviewCount++;
  return rec;
}

// ---------- writing ----------
// Kept apart from reading (store.write, same records), so a kana you can read but not
// write yet doesn't lose its place. Only kana you've already met come up.
export const seenKana = (store) => KANA.filter((k) => store.kana[k.char] && store.kana[k.char].reviews > 0);

export function applyWriting(store, kana, correct, now = Date.now()) {
  const w = { ...store, kana: (store.write = store.write || {}) };
  applyAnswer(w, kana, correct, now, 'w');
  store.log = w.log;
}

// What to write now: what's due, then ones you've never written, up to `size`.
// With nothing due and nothing new, the shakiest ones again.
export function writeQueue(store, size = 20) {
  const w = store.write || {}, seen = seenKana(store);
  const due = seen.filter((k) => isDue(w[k.char])).sort((a, b) => (w[a.char].due || 0) - (w[b.char].due || 0));
  const fresh = seen.filter((k) => !w[k.char] || !w[k.char].reviews).sort((a, b) => a.stage - b.stage || a.row - b.row);
  const now = [...due, ...fresh.slice(0, Math.max(0, size - due.length))];
  if (now.length) return now;
  return [...seen].sort((a, b) => memory(w[a.char]).s - memory(w[b.char]).s).slice(0, size);
}

function weight(store, kana, recentMissSet, newDrawShare) {
  const rec = store.kana[kana.char];
  if (!rec || rec.reviews === 0) {
    // new card — drip-feed while new cards are under ~15% of recent draws
    return newDrawShare < 0.15 ? 2.0 : 0.3;
  }
  const g = store.global.reviewCount;
  const overdue = Math.max(0.01, (g - rec.duePosition) / Math.max(rec.interval, 1));
  const err = 1 + 2 * (1 - recentAccuracy(rec));
  const recency = recentMissSet.has(kana.char) ? 3 : 1;
  return overdue * overdue * err * recency;
}

// Weighted pick avoiding the last 3 shown.
export function pickNext(store, pool, history, { uniform = false } = {}) {
  const recent3 = new Set(history.slice(-3));
  let candidates = pool.filter((k) => !recent3.has(k.char));
  if (!candidates.length) candidates = pool;
  if (uniform) return candidates[Math.floor(Math.random() * candidates.length)];

  const last20 = history.slice(-20);
  const newDraws = last20.filter((c) => !store.kana[c] || store.kana[c].reviews <= 1).length;
  const newShare = last20.length ? newDraws / last20.length : 0;
  const missSet = new Set(store.recentMisses.slice(-10));

  const weights = candidates.map((k) => weight(store, k, missSet, newShare));
  let total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

// ---------- stages / unlocks ----------
export function stageProgress(store, stageId) {
  const items = stageItems(stageId === 8 ? 0 : stageId);
  const pool = stageId === 8 ? KANA : items;
  if (!pool.length) return { pct: 0, mastered: 0, total: 0 };
  let score = 0, mastered = 0;
  for (const k of pool) {
    const lvl = store.kana[k.char] ? masteryLevel(store.kana[k.char]) : 0;
    score += lvl / 4;
    if (lvl === 4) mastered++;
  }
  return { pct: Math.round((score / pool.length) * 100), mastered, total: pool.length };
}

// A stage "clears" for unlock purposes when ≥70% of its kana are Familiar+.
function stageCleared(store, stageId) {
  const items = stageItems(stageId);
  if (!items.length) return false;
  const ok = items.filter((k) => store.kana[k.char] && masteryLevel(store.kana[k.char]) >= 2).length;
  return ok / items.length >= 0.7;
}

export function unlockedStageIds(store) {
  const unlocked = new Set([1, ...store.overrides.unlockedStages]);
  for (let s = 1; s <= 7; s++) {
    if (unlocked.has(s) && stageCleared(store, s)) unlocked.add(s + 1);
  }
  // mixed unlocks once 7 is cleared or manually
  return unlocked;
}

export function unlockedKana(store) {
  const ids = unlockedStageIds(store);
  return KANA.filter((k) => ids.has(k.stage));
}

// ---------- confusion ----------
export function recordConfusion(store, shownChar, answeredAsChar) {
  const key = `${shownChar}→${answeredAsChar}`;
  store.confusions[key] = (store.confusions[key] || 0) + 1;
}

export function troublePairs(store) {
  const agg = {};
  for (const [key, count] of Object.entries(store.confusions)) {
    const [a, b] = key.split('→');
    const pairKey = [a, b].sort().join('|');
    agg[pairKey] = (agg[pairKey] || 0) + count;
  }
  return Object.entries(agg)
    .filter(([, count]) => count >= 3)
    .map(([pairKey, count]) => {
      const [a, b] = pairKey.split('|');
      const acc = (rec) => (rec ? recentAccuracy(rec) : 0);
      const pairAcc = Math.round(((acc(store.kana[a]) + acc(store.kana[b])) / 2) * 100);
      return { a, b, count, pairAcc };
    })
    .sort((x, y) => y.count - x.count || x.pairAcc - y.pairAcc);
}

// Pool for Confusables mode: detected pairs first, padded with classic pairs.
export function confusablePool(store, unlockedChars) {
  const chars = new Set();
  troublePairs(store).forEach(({ a, b }) => { chars.add(a); chars.add(b); });
  for (const [a, b] of SEED_PAIRS) {
    if (chars.size >= 16) break;
    if (unlockedChars.has(a) && unlockedChars.has(b)) { chars.add(a); chars.add(b); }
  }
  return [...chars].map((c) => BY_CHAR[c]).filter(Boolean);
}

// ---------- placement ----------
export const PLACEMENT_SAMPLE = 6;
export const PLACEMENT_PASS = 5;

export function placementSample(stageId) {
  const items = [...stageItems(stageId)];
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items.slice(0, PLACEMENT_SAMPLE);
}

// Seed records after a passed/failed placement stage.
export function seedPlacement(store, stageId, results /* Map<char, boolean> */, passed) {
  const now = Date.now();
  for (const k of stageItems(stageId)) {
    const rec = getRecord(store, k.char);
    if (rec.reviews > 0) continue; // never overwrite real history
    const answered = results.get(k.char);
    if (answered === false) {
      Object.assign(rec, { reviews: 1, correct: 0, streak: 0, recent: '0', ease: 1.7, interval: 2, duePosition: store.global.reviewCount + 1, lastReviewed: now, s: 0.5, d: 6, due: now });
    } else if (answered === true) {
      Object.assign(rec, { reviews: 3, correct: 3, streak: 3, bestStreak: 3, recent: '111', ease: 2.2, interval: 24, duePosition: store.global.reviewCount + 24, lastReviewed: now, s: 7, d: 5, due: F.dueAt(7, 0.9, now) });
    } else if (passed) {
      Object.assign(rec, { reviews: 2, correct: 2, streak: 2, bestStreak: 2, recent: '11', ease: 2.1, interval: 16, duePosition: store.global.reviewCount + 16, lastReviewed: now, s: 4, d: 5, due: F.dueAt(1 + Math.random() * 4, 0.9, now) });
    }
  }
}

// ---------- misc derived ----------
export function dueCount(store) {
  return unlockedKana(store).filter((k) => isDue(store.kana[k.char])).length;
}

// New (never-reviewed) unlocked kana, in stage/row order so rows introduce together.
export function newKana(store) {
  return unlockedKana(store)
    .filter((k) => !store.kana[k.char] || store.kana[k.char].reviews === 0)
    .sort((a, b) => a.stage - b.stage || a.row - b.row);
}

// How many new kana the user has already started today (for the daily gate).
export function newSeenToday(store) {
  const today = isoDay();
  return (store.global.newByDay && store.global.newByDay[today]) || 0;
}

// The finite Smart-review queue: every due kana + up to `remaining new` cards.
// Returns the chars to study this session (ordering still handled by pickNext).
export function dueQueue(store, newPerDay) {
  const due = unlockedKana(store).filter((k) => isDue(store.kana[k.char]));
  const remaining = Math.max(0, newPerDay - newSeenToday(store));
  const fresh = newKana(store).slice(0, remaining);
  return { due, fresh, pool: due.concat(fresh) };
}

export function nearlyMastered(store) {
  return unlockedKana(store)
    .map((k) => ({ k, rec: store.kana[k.char] }))
    .filter(({ rec }) => rec && masteryLevel(rec) === 3 && rec.streak >= 4)
    .map(({ k }) => k.char)
    .slice(0, 6);
}

export function dayStreak(store) {
  const days = new Set(store.global.sessionDates);
  const d = new Date();
  let streak = 0;
  // streak may start today or yesterday
  if (!days.has(isoDay(d))) d.setDate(d.getDate() - 1);
  while (days.has(isoDay(d))) { streak++; d.setDate(d.getDate() - 1); }
  return streak;
}

export const isoDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Days until a kana is mastered if you keep getting it right
export function daysToMaster(rec, retention, now = Date.now()) {
  let mem = memory(rec);
  let days = rec && rec.due ? Math.max(0, (rec.due - now) / 86400000) : 0;
  let n = rec ? rec.reviews : 0;
  let gap = mem ? F.interval(mem.s, retention) : 0;
  for (let i = 0; i < 8; i++) {
    if (mem && mem.s >= 21 && n >= 3) break;
    mem = F.next(mem, gap, F.GOOD);
    n++;
    if (mem.s >= 21 && n >= 3) break;
    gap = F.interval(mem.s, retention);
    days += gap;
  }
  return days;
}
