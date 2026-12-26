// board.js — sends your totals to the leaderboards (/tools/leaderboard/), for the tools you
// chose to share there or on your profile (/tools/profile/), and nothing else. Loaded by sync.js; the page is leaderboard-page.js,
// the server is workers/sponsor-crm/src/board-site.js. The crossword and Wordle send each
// daily result themselves (scripts/games/board.js).
import { signedIn, accountId, boardCall } from '../crossword/account.js?v=12';

const KEY = 'jareddesu.board.v1';
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } };
// What this account shares, as last heard from the server: { uid, name, games, sent }
const state = () => { const s = read(KEY); return s && s.uid && s.uid === accountId() ? s : null; };
export const sharing = () => (state() && state().games) || [];           // on the leaderboards
const sending = () => { const s = state(); return s ? [...new Set([...(s.games || []), ...(s.show || [])])] : []; };
export function heard(b) {
  if (!b || !accountId()) return;
  const s = state();
  write({ uid: accountId(), name: b.name || null, games: b.games || [], show: b.show || [], sent: (s && s.sent) || {} });
}
addEventListener('jd-board', (e) => heard(e.detail));

const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const monday = () => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return day(d); };
function habits(g) {
  const days = new Set(g.sessionDates || []), d = new Date(), week = monday();
  if (!days.has(day(d))) d.setDate(d.getDate() - 1);
  const last = day(d);
  let streak = 0;
  while (days.has(day(d))) { streak++; d.setDate(d.getDate() - 1); }
  return {
    streak, day: streak ? last : null, week,
    reps: Object.entries(g.dailyCounts || {}).reduce((n, [k, v]) => n + (k >= week ? v : 0), 0),
    minutes: Math.floor((g.studyTimeMs || 0) / 60000),
  };
}
// XP as the trainer's own Progress page counts it, so the level here matches the one there
async function xpOf(s, levels) { const P = await import('../study-progress.js?v=4'); return P.totalXp(s.global, P.tally(levels).xp); }
const skillsOf = (R, s) => (s.settings && s.settings.questions ? R.skillsFor(s.settings) : ['meaning', 'reading']);
const TOTALS = {
  async kana(s) {
    const E = await import('../kana/engine.js?v=14'), lv = Object.values(s.kana || {}).filter(Boolean).map(E.masteryLevel);
    return { ...habits(s.global), mastered: lv.filter((l) => l === 4).length, xp: await xpOf(s, lv) };
  },
  // Everyone's counted the same way, whatever question types they have on: meaning and reading
  async kanji(s) {
    const R = await import('../kanji/srs.js?v=2'), keys = Object.keys(s.cards || {}).filter((k) => k.startsWith('k:'));
    return { ...habits(s.global), mastered: keys.filter((k) => R.mastery(s, k, ['meaning', 'reading']) === 4).length, xp: await xpOf(s, keys.map((k) => R.mastery(s, k, skillsOf(R, s)))) };
  },
  async nandoku(s) {
    const R = await import('../kanji/srs.js?v=2'), keys = Object.keys(s.cards || {});
    return { ...habits(s.global), mastered: keys.filter((k) => R.mastery(s, k, ['reading', 'meaning']) === 4).length, xp: await xpOf(s, keys.map((k) => R.mastery(s, k, skillsOf(R, s)))), best: Math.max(0, ...Object.values(s.best || {}).map((b) => (b && b.score) || 0)) };
  },
  async jis(s) { return { best: s.best || 0, total: s.totalHits || 0 }; },
};
const STORE = { jis: 'jisgrind:v2' };
export async function totals(app) {
  const s = TOTALS[app] && read(STORE[app] || `jareddesu.${app}.v1`);
  return s && (app === 'jis' || s.global) ? TOTALS[app](s) : null;
}

// Sends what changed. Called often (after every sync), so at most once every half minute.
const GAP = 30000;
let last = 0, timer = null, going = null;
export function share({ now = false } = {}) {
  if (!signedIn() || !sending().length) return Promise.resolve();
  if (going) return going.then(() => share({ now }));
  const wait = last + GAP - Date.now();
  if (!now && wait > 0) { if (!timer) timer = setTimeout(() => { timer = null; share(); }, wait); return Promise.resolve(); }
  going = (async () => {
    const s = state(), stats = {};
    for (const app of sending()) { const t = await totals(app); if (t && JSON.stringify(t) !== s.sent[app]) stats[app] = t; }
    if (!Object.keys(stats).length) return;
    last = Date.now();
    const r = await boardCall('stats', { stats });
    const cur = state();
    if (cur) write({ ...cur, games: r.games || cur.games, show: r.show || cur.show, sent: { ...cur.sent, ...Object.fromEntries((r.saved || []).map((a) => [a, JSON.stringify(stats[a])])) } });
  })().catch(() => {}).finally(() => { going = null; });
  return going;
}
