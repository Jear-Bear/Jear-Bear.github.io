// merge.js — joins two copies of a trainer's or the guide's progress (this browser's and the
// account's) without losing answers from either. Pure functions, no storage: scripts/app/sync.js.

const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const keys = (a, b) => new Set([...Object.keys(obj(a)), ...Object.keys(obj(b))]);
const map = (a, b, pick) => { const out = {}; keys(a, b).forEach((k) => { out[k] = pick(obj(a)[k], obj(b)[k]); }); return out; };
const max = (a, b) => Math.max(Number(a) || 0, Number(b) || 0);
const has = (x) => x !== undefined && x !== null;
const total = (r) => (Array.isArray(r) ? r[1] || 0 : 0);

// One skill of a card (or one kana): whichever was answered last
const when = (r) => (r && (r.last || r.lastReviewed)) || 0;
const newer = (a, b) => (!a ? b : !b ? a : when(b) > when(a) ? b : a);
// A kanji or nandoku card: { meaning: {…}, reading: {…}, added }
const isSkill = (v) => v && typeof v === 'object' && !Array.isArray(v);
function card(a, b) {
  if (!a) return b;
  if (!b) return a;
  return map(a, b, (x, y) => (isSkill(x) || isSkill(y) ? newer(x, y) : has(x) && has(y) && typeof x === 'number' && typeof y === 'number' ? Math.min(x, y) : has(x) ? x : y));
}

function globals(a, b) {
  const x = obj(a), y = obj(b), out = { ...y, ...x };
  ['reviewCount', 'totalCorrect', 'studyTimeMs', 'xpBank', 'earned', 'games'].forEach((k) => { if (has(x[k]) || has(y[k])) out[k] = max(x[k], y[k]); });
  ['dailyCounts', 'newByDay'].forEach((k) => { out[k] = map(x[k], y[k], max); });
  if (x.ret || y.ret) out.ret = map(x.ret, y.ret, (p, q) => (total(q) > total(p) ? q : p || q));
  out.sessionDates = [...new Set([...(x.sessionDates || []), ...(y.sessionDates || [])])].sort();
  if (x.cleared || y.cleared) { const p = x.cleared || {}, q = y.cleared || {}; out.cleared = (q.day || '') > (p.day || '') ? q : p.day === q.day ? { day: p.day, n: max(p.n, q.n) } : p; }
  return out;
}

// Progress was reset on one side after both had been synced: what came before it is gone
function since(s, t) {
  const old = (r) => when(r) <= t;
  const cards = {};
  Object.entries(obj(s.cards)).forEach(([k, c]) => { const left = Object.fromEntries(Object.entries(c).filter(([, v]) => !isSkill(v) || !old(v))); if (Object.values(left).some(isSkill)) cards[k] = left; });
  const kana = Object.fromEntries(Object.entries(obj(s.kana)).filter(([, r]) => !old(r)));
  const write = Object.fromEntries(Object.entries(obj(s.write)).filter(([, r]) => !old(r)));
  return { ...s, cards, kana, write, confusions: {}, recentMisses: [], misses: {}, best: {}, custom: [], overrides: {}, log: (s.log || []).filter((l) => l[0] * 60000 > t), global: {} };
}

export const isFresh = (s) => !s || !((s.global && s.global.reviewCount) || (s.custom && s.custom.length));

// mine: this browser's copy (its settings win, unless it has never been used).
// base: what both sides had last time, so a list deleted here isn't brought back.
export function mergeTrainer(mine, theirs, base) {
  if (!theirs) return mine;
  if (!mine) return theirs;
  const back = max(mine.restoredAt, theirs.restoredAt);
  const last = max(mine.resetAt, theirs.resetAt);
  const t = back > last ? 0 : last;                    // a backup was imported after the reset: keep it all
  const a = (mine.resetAt || 0) < t ? since(mine, t) : mine;
  const b = (theirs.resetAt || 0) < t ? since(theirs, t) : theirs;
  const more = max(a.global && a.global.reviewCount) >= max(b.global && b.global.reviewCount) ? a : b;
  const out = { ...b, ...a, settings: isFresh(mine) && !mine.resetAt ? b.settings || a.settings : a.settings, global: globals(a.global, b.global) };
  delete out.resetAt; delete out.restoredAt;
  if (t) out.resetAt = t; else if (back) out.restoredAt = back;
  if (a.cards || b.cards) out.cards = map(a.cards, b.cards, card);
  if (a.kana || b.kana) out.kana = map(a.kana, b.kana, newer);
  if (a.write || b.write) out.write = map(a.write, b.write, newer);
  if (a.misses || b.misses) out.misses = obj(more.misses);
  if (a.confusions || b.confusions) { out.confusions = obj(more.confusions); out.recentMisses = more.recentMisses || []; }
  if (a.best || b.best) out.best = map(a.best, b.best, (x, y) => (!x ? y : !y ? x : y.score > x.score ? y : x));
  if (a.overrides || b.overrides) out.overrides = { ...obj(b.overrides), ...obj(a.overrides), unlockedStages: [...new Set([...(obj(a.overrides).unlockedStages || []), ...(obj(b.overrides).unlockedStages || [])])] };
  if (a.custom || b.custom) {
    const was = new Set((base && base.lists) || []), ids = (s) => new Set((s.custom || []).map((l) => l.id)), ia = ids(a), ib = ids(b);
    const gone = new Set([...was].filter((id) => !ia.has(id) || !ib.has(id)));
    out.custom = [...(a.custom || []), ...(b.custom || []).filter((l) => !ia.has(l.id))].filter((l) => !gone.has(l.id));
  }
  const seen = new Set();
  out.log = [...(a.log || []), ...(b.log || [])].filter((l) => { const k = l.join(); if (seen.has(k)) return false; seen.add(k); return true; }).sort((x, y) => x[0] - y[0]).slice(-4000);
  out.createdAt = Math.min(a.createdAt || Infinity, b.createdAt || Infinity);
  if (!Number.isFinite(out.createdAt)) delete out.createdAt;
  return out;
}

// Importing a backup while signed in adds it to what's there, like another device would
export function addBackup(mine, backup) {
  const { resetAt, ...now } = JSON.parse(JSON.stringify(mine || {}));   // a copy: the trainers empty and refill their own objects
  return { ...mergeTrainer(now, backup), restoredAt: Date.now() };
}

// The guide: chapters read, boxes ticked, the "why". Something unticked since the last sync stays unticked.
export function mergeGuide(mine, theirs, base) {
  if (!theirs) return mine;
  const m = obj(mine), t = obj(theirs), b = obj(base);
  const three = (k) => { const out = {}; keys(m[k], t[k]).forEach((id) => { const x = obj(m[k])[id], y = obj(t[k])[id], z = obj(b[k])[id]; if (x && y) out[id] = x; else if (!z) out[id] = x || y; }); return out; };
  const why = m.why === b.why ? (has(t.why) ? t.why : m.why) : m.why || t.why;
  return { ...t, ...m, done: three('done'), checks: three('checks'), why: why || '', last: m.last || t.last || null };
}

// What to remember about a merged copy for next time
export const baseOf = (app, s) => (app === 'guide' ? { done: s.done, checks: s.checks, why: s.why } : { lists: (s.custom || []).map((l) => l.id) });
