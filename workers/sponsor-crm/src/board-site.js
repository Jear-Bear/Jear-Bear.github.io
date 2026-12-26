// board-site.js — the public leaderboards on the site (/tools/leaderboard/).
//
//   GET  /public/board/top?game=kanji&by=mastered   the top 100, and your own place if signed in
//   GET  /public/board/site                         → { name, games } for the signed-in account
//   POST /public/board/site   { name, games }       join, or change what's shared; games: [] leaves (deletes it)
//   POST /public/board/stats  { stats: { kanji: { … } } }  a trainer's totals (scripts/app/board.js)
//
// Opt-in, and separate from the Discord leaderboard (board.js): joining one never joins the
// other. Only the chosen name and the numbers are ever sent out, never an email or account ID.
// The trainers run in the browser, so their numbers are what the page says; the limits below
// only catch the impossible. The Sponsor desk can hide someone. The crossword and Wordle
// boards add up game_results, which the server checked.

import { HttpError } from './data.js';
import { needUser, sessionUser, limit } from './plus.js';
import { text } from './public.js';

const DAY = 86400000;
const iso = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
export const monday = (day = iso()) => { const d = new Date(`${day}T12:00:00Z`); return iso(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY); };

const TRAINER = { mastered: 'mastered', level: 'xp', streak: 'streak', week: 'reps', time: 'minutes' };
export const BOARDS = {
  kana: TRAINER,
  kanji: TRAINER,
  nandoku: { ...TRAINER, best: 'best' },
  jis: { best: 'best', total: 'total' },
  crossword: { week: 'points', month: 'points', solves: 'solves' },
  wordle: { week: 'points', month: 'points', solves: 'solves' },
};
const DAILY = new Set(['crossword', 'wordle']);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// More than these isn't studying: every kana, kanji or word there is; a week of nonstop answers…
const MAX = {
  kana: { mastered: 250 }, kanji: { mastered: 7000 }, nandoku: { mastered: 13000 }, jis: {},
  all: { streak: 3650, reps: 20000, minutes: 600000, best: 20000, total: 5000000, xp: 5000000 },
};

// --- names ----------------------------------------------------------------------------------------
const NAME = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} .'\-ー・_]*$/u;
const PLAIN = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', $: 's', '@': 'a' };
const RUDE = /nigg|faggot|kike|chink|gook|tranny|retard|rapist|hitler|nazi|cunt|fuck|porn|whore|slut|死ね|ちんこ|まんこ/;
const STAFF = /jareddesu|まだまだjared|admin|moderator|official/;
export function cleanName(v, email = '') {
  const s = text(v, 60).normalize('NFKC').replace(/\s+/g, ' ').trim();
  const n = [...s].length;
  if (n < 2 || n > 20) throw new HttpError(400, 'Pick a name of 2 to 20 characters.');
  if (!NAME.test(s) || /\.\p{L}{2,}/u.test(s) || /https?|www/i.test(s)) throw new HttpError(400, 'Names can use letters, numbers, spaces, dots, dashes and apostrophes, but no links.');
  const flat = [...s.toLowerCase()].map((c) => PLAIN[c] || c).join('').replace(/[\s.'\-_・]/g, '');
  if (RUDE.test(flat) || (STAFF.test(flat) && !/@jareddesu\.com$/i.test(email))) throw new HttpError(400, 'That name can’t be used. Please pick another.');
  return s;
}

const split = (s) => String(s || '').split(',').filter((g) => has(BOARDS, g));
export async function siteProfile(db, id) {
  const r = await db.prepare('SELECT site_name, site_games FROM board_profiles WHERE user_id = ?').bind(id).first();
  return { name: (r && r.site_name) || null, games: split(r && r.site_games) };
}
export async function getSite(request, env) { return siteProfile(env.DB, (await needUser(request, env)).id); }

// Results no board needs any more: neither the Discord one nor this game's one here
export const PURGE = `DELETE FROM game_results WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM board_profiles p WHERE p.user_id = game_results.user_id
  AND (p.opt_in = 1 OR ',' || COALESCE(p.site_games, '') || ',' LIKE '%,' || game_results.game || ',%'))`;

async function readBody(request) { try { return JSON.parse((await request.text()).slice(0, 8000)) || {}; } catch { return {}; } }

export async function putSite(request, env) {
  const u = await needUser(request, env);
  await limit(request, env, 'board-site', 30);
  const b = await readBody(request);
  const games = Object.keys(BOARDS).filter((g) => Array.isArray(b.games) && b.games.includes(g));
  const at = new Date().toISOString();
  if (games.length) {
    const name = cleanName(b.name, u.email);
    const taken = await env.DB.prepare('SELECT 1 AS x FROM board_profiles WHERE site_games IS NOT NULL AND lower(site_name) = lower(?) AND user_id <> ?').bind(name, u.id).first();
    if (taken) throw new HttpError(409, 'Someone already uses that name. Please pick another.');
    await env.DB.prepare(`INSERT INTO board_profiles (user_id, nickname, opt_in, updated_at, site_name, site_games) VALUES (?, '', 0, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET site_name = excluded.site_name, site_games = excluded.site_games, updated_at = excluded.updated_at`).bind(u.id, at, name, games.join(',')).run();
  } else await env.DB.prepare('UPDATE board_profiles SET site_games = NULL, site_name = NULL, updated_at = ? WHERE user_id = ?').bind(at, u.id).run();
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM board_stats WHERE user_id = ?${games.length ? ` AND game NOT IN (${games.map(() => '?').join(',')})` : ''}`).bind(u.id, ...games),
    env.DB.prepare(PURGE).bind(u.id),
  ]);
  cache.clear();
  return { ok: true, ...(await siteProfile(env.DB, u.id)) };
}

// --- numbers --------------------------------------------------------------------------------------
const num = (v, max) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0; };
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') && Date.parse(v) <= Date.now() + 1.6 * DAY ? v : null);

export async function putStats(request, env) {
  const u = await needUser(request, env);
  await limit(request, env, 'board-stats', 120);
  const b = await readBody(request);
  const { games } = await siteProfile(env.DB, u.id);
  const at = new Date().toISOString();
  const list = games.filter((g) => !DAILY.has(g) && b.stats && has(b.stats, g) && b.stats[g]);
  const stmts = list.map((g) => {
    const s = b.stats[g], M = { ...MAX.all, ...MAX[g] };
    // The typing trainer isn't synced between devices, so it keeps the higher of two
    const keep = (c) => (g === 'jis' ? `${c} = MAX(${c}, excluded.${c})` : `${c} = excluded.${c}`);
    return env.DB.prepare(`INSERT INTO board_stats (game, user_id, mastered, streak, streak_day, reps, week, minutes, best, total, xp, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(game, user_id) DO UPDATE SET mastered = excluded.mastered, streak = excluded.streak, streak_day = excluded.streak_day, reps = excluded.reps, week = excluded.week, minutes = excluded.minutes, ${keep('best')}, ${keep('total')},
      xp = CASE WHEN excluded.xp < 0 THEN board_stats.xp ELSE excluded.xp END, updated_at = excluded.updated_at`)
      .bind(g, u.id, num(s.mastered, M.mastered || 0), num(s.streak, M.streak), date(s.day), num(s.reps, M.reps), date(s.week), num(s.minutes, M.minutes), num(s.best, M.best), num(s.total, M.total), s.xp == null ? -1 : num(s.xp, M.xp), at);      // -1: a page from before levels, keep what's there
  });
  if (stmts.length) await env.DB.batch(stmts);
  list.forEach((g) => { for (const k of cache.keys()) if (k.startsWith(`${g}:`)) cache.delete(k); });
  return { ok: true, saved: list, games };
}

// --- a board --------------------------------------------------------------------------------------
const TOP = 100;
const FRESH_MS = 60000;
const cache = new Map();             // per running copy of the Worker: many people look at the same board

function query(game, by) {
  const col = BOARDS[game][by];
  const on = `p.site_hidden = 0 AND ',' || COALESCE(p.site_games, '') || ',' LIKE '%,${game},%'`;
  if (DAILY.has(game)) {
    const since = by === 'week' ? monday() : by === 'month' ? `${iso().slice(0, 8)}01` : '0';
    return { sql: `SELECT r.user_id, p.site_name AS name, ${col === 'points' ? 'SUM(r.points)' : 'SUM(r.won)'} AS v, MAX(r.solved_at) AS at FROM game_results r JOIN board_profiles p ON p.user_id = r.user_id WHERE r.game = ? AND r.day >= ? AND ${on} GROUP BY r.user_id HAVING v > 0`, args: [game, since] };
  }
  const args = [game];
  let extra = '';
  if (by === 'week') { extra = ' AND s.week = ?'; args.push(monday()); }
  if (by === 'streak') { extra = ' AND s.streak_day >= ?'; args.push(iso(Date.now() - 2 * DAY)); }
  return { sql: `SELECT s.user_id, p.site_name AS name, s.${col} AS v, s.updated_at AS at FROM board_stats s JOIN board_profiles p ON p.user_id = s.user_id WHERE s.game = ? AND s.${col} > 0${extra} AND ${on}`, args };
}

export async function top(request, env) {
  const q = new URL(request.url).searchParams;
  const game = q.get('game') || '', by = q.get('by') || '';
  if (!has(BOARDS, game) || !has(BOARDS[game], by)) throw new HttpError(400, 'Unknown leaderboard');
  const { sql, args } = query(game, by);
  const key = `${game}:${by}`;
  let hit = cache.get(key);
  if (!hit || hit.at < Date.now() - FRESH_MS) {
    const [{ results }, count] = [await env.DB.prepare(`SELECT * FROM (${sql}) ORDER BY v DESC, at LIMIT ${TOP}`).bind(...args).all(), await env.DB.prepare(`SELECT COUNT(*) AS n FROM (${sql})`).bind(...args).first()];
    hit = { at: Date.now(), players: count ? count.n : 0, rows: results.map((r) => ({ id: r.user_id, name: r.name, v: r.v })) };
    hit.rows.forEach((r, i) => { r.rank = i && hit.rows[i - 1].v === r.v ? hit.rows[i - 1].rank : i + 1; });
    cache.set(key, hit);
  }
  const u = request.headers.get('Authorization') ? await sessionUser(request, env) : null;
  let me = null;
  if (u) {
    me = hit.rows.find((r) => r.id === u.id) || null;
    if (!me && hit.players > TOP) {
      const mine = await env.DB.prepare(`SELECT * FROM (${sql}) WHERE user_id = ?`).bind(...args, u.id).first();
      if (mine) { const above = await env.DB.prepare(`SELECT COUNT(*) AS n FROM (${sql}) WHERE v > ?`).bind(...args, mine.v).first(); me = { name: mine.name, v: mine.v, rank: above.n + 1 }; }
    }
  }
  return {
    players: hit.players,
    rows: hit.rows.map((r) => ({ rank: r.rank, name: r.name, v: r.v, ...(u && r.id === u.id ? { me: true } : {}) })),
    me: me ? { rank: me.rank, name: me.name, v: me.v } : null,
  };
}

// The Sponsor desk: hide or show someone (PATCH /api/plus/:id { boardHidden })
export async function setHidden(db, id, hidden) {
  await db.prepare('UPDATE board_profiles SET site_hidden = ? WHERE user_id = ?').bind(hidden ? 1 : 0, id).run();
  cache.clear();
}
