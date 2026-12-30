// board-site.js — the public leaderboards on the site (/tools/leaderboard/).
//
//   GET  /public/board/top?game=kanji&by=mastered   the top 100, and your own place if signed in
//   GET  /public/board/site                         → { name, games } for the signed-in account
//   POST /public/board/site   { name, games }  join, or change what's shared; games: [] leaves (deletes it)
//   POST /public/board/stats  { stats: { kanji: { … } } }  a trainer's totals (scripts/app/board.js)
// Add &who=following to top for a board of the people you follow, and you.
//
// Opt-in, and separate from the Discord leaderboard (board.js): joining one never joins the
// other. Profiles are their own thing too (profile-site.js). Only the chosen name and the numbers are ever sent out, never an email or account ID.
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

export const split = (s) => String(s || '').split(',').filter((g) => has(BOARDS, g));
// games: on the leaderboards. show: on their profile. Their numbers are kept for either.
export async function siteProfile(db, id) {
  const r = await db.prepare('SELECT site_name, site_games, site_id, profile_on, profile_games FROM board_profiles WHERE user_id = ?').bind(id).first();
  return { name: (r && r.site_name) || null, games: split(r && r.site_games), show: split(r && r.profile_games), made: Boolean(r && r.profile_games != null), profile: Boolean(r && r.profile_on), id: (r && r.site_id) || null };
}
export const newId = (bytes) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((x) => x.toString(16).padStart(2, '0')).join('');
export const nameTaken = (db, name, id) => db.prepare('SELECT 1 AS x FROM board_profiles WHERE lower(site_name) = lower(?) AND user_id <> ?').bind(name, id).first();
// Someone left, was hidden, or changed what the boards show of them: make them all again on the next visit
export async function forget(db) { cache.clear(); await db.prepare('DELETE FROM board_cache').run(); }
// Numbers neither the leaderboards nor the profile shows any more
export async function tidy(db, id) {
  const p = await siteProfile(db, id), keep = [...new Set([...p.games, ...p.show])];
  await db.prepare(`DELETE FROM board_stats WHERE user_id = ?${keep.length ? ` AND game NOT IN (${keep.map(() => '?').join(',')})` : ''}`).bind(id, ...keep).run();
  await db.prepare(PURGE).bind(id).run();
}
export async function getSite(request, env) { return siteProfile(env.DB, (await needUser(request, env)).id); }

// Results nobody needs any more: not the Discord leaderboard, not this game's one here, and not
// /mystats, which shows someone with Discord linked their own (only to them)
export const PURGE = `DELETE FROM game_results WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM board_profiles p WHERE p.user_id = game_results.user_id
  AND (p.opt_in = 1 OR p.discord_id IS NOT NULL OR ',' || COALESCE(p.site_games, '') || ',' || COALESCE(p.profile_games, '') || ',' LIKE '%,' || game_results.game || ',%'))`;

async function readBody(request) { try { return JSON.parse((await request.text()).slice(0, 8000)) || {}; } catch { return {}; } }

export async function putSite(request, env) {
  const u = await needUser(request, env);
  await limit(request, env, 'board-site', 30);
  const b = await readBody(request);
  const games = Object.keys(BOARDS).filter((g) => Array.isArray(b.games) && b.games.includes(g));
  const at = new Date().toISOString();
  if (games.length) {
    const name = cleanName(b.name, u.email);
    if (await nameTaken(env.DB, name, u.id)) throw new HttpError(409, 'Someone already uses that name. Please pick another.');
    await env.DB.prepare(`INSERT INTO board_profiles (user_id, nickname, opt_in, updated_at, site_name, site_games, site_id, site_since) VALUES (?, '', 0, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET site_name = excluded.site_name, site_games = excluded.site_games, updated_at = excluded.updated_at,
      site_id = COALESCE(site_id, excluded.site_id), site_since = COALESCE(site_since, excluded.site_since)`).bind(u.id, at, name, games.join(','), newId(6), at).run();
  } else {
    await env.DB.prepare('UPDATE board_profiles SET site_games = NULL, updated_at = ? WHERE user_id = ?').bind(at, u.id).run();
    // No profile either: nothing shows their name any more, so it goes, and so does following. Removed followers stay removed.
    if (!(await siteProfile(env.DB, u.id)).made) {
      await env.DB.prepare('UPDATE board_profiles SET site_name = NULL, site_id = NULL, site_since = NULL WHERE user_id = ?').bind(u.id).run();
      await env.DB.prepare('DELETE FROM board_follows WHERE (follower = ? OR followed = ?) AND blocked = 0').bind(u.id, u.id).run();
    }
  }
  await tidy(env.DB, u.id);
  await forget(env.DB);
  return { ok: true, ...(await siteProfile(env.DB, u.id)) };
}

// --- numbers --------------------------------------------------------------------------------------
const num = (v, max) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0; };
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') && Date.parse(v) <= Date.now() + 1.6 * DAY ? v : null);

export async function putStats(request, env) {
  const u = await needUser(request, env);
  await limit(request, env, 'board-stats', 120);
  const b = await readBody(request);
  const { games, show } = await siteProfile(env.DB, u.id);
  const at = new Date().toISOString();
  const list = [...new Set([...games, ...show])].filter((g) => !DAILY.has(g) && b.stats && has(b.stats, g) && b.stats[g]);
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
  return { ok: true, saved: list, games, show };
}

// --- a board --------------------------------------------------------------------------------------
const TOP = 100;
// Everyone sees the same board, so each one is kept ready-made in the database (board_cache) and a visit
// reads that one row. Making one reads everybody on it, and the free plan stops at 5 million rows a day, so
// the more it reads the longer it's kept: a minute while it’s small, about 13 at 1,000 people, 6 hours at most.
// Your own row is always looked up fresh.
const KEEP = { least: 60000, most: 6 * 3600000, row: 200 };
const HERE_MS = 15000;
const cache = new Map();             // per running copy of the Worker, for a few seconds: many people look at the same board

function query(game, by, among = '') {
  const col = BOARDS[game][by];
  const on = `p.site_hidden = 0 AND ',' || COALESCE(p.site_games, '') || ',' LIKE '%,${game},%'${among}`;
  if (DAILY.has(game)) {
    const since = by === 'week' ? monday() : by === 'month' ? `${iso().slice(0, 8)}01` : '0';
    return { sql: `SELECT r.user_id, p.site_name AS name, CASE WHEN p.profile_on = 1 THEN p.site_id END AS pid, CASE WHEN p.profile_on = 1 AND p.pics_held = 0 THEN p.avatar END AS pic, ${col === 'points' ? 'SUM(r.points)' : 'SUM(r.won)'} AS v, MAX(r.solved_at) AS at FROM game_results r JOIN board_profiles p ON p.user_id = r.user_id WHERE r.game = ? AND r.day >= ? AND ${on} GROUP BY r.user_id HAVING v > 0`, args: [game, since] };
  }
  const args = [game];
  let extra = '';
  if (by === 'week') { extra = ' AND s.week = ?'; args.push(monday()); }
  if (by === 'streak') { extra = ' AND s.streak_day >= ?'; args.push(iso(Date.now() - 2 * DAY)); }
  return { sql: `SELECT s.user_id, p.site_name AS name, CASE WHEN p.profile_on = 1 THEN p.site_id END AS pid, CASE WHEN p.profile_on = 1 AND p.pics_held = 0 THEN p.avatar END AS pic, s.${col} AS v, s.updated_at AS at FROM board_stats s JOIN board_profiles p ON p.user_id = s.user_id WHERE s.game = ? AND s.${col} > 0${extra} AND ${on}`, args };
}

const rank = (rows) => { rows.forEach((r, i) => { r.rank = i && rows[i - 1].v === r.v ? rows[i - 1].rank : i + 1; }); return rows; };
const ranked = (results) => rank(results.map((r) => ({ id: r.user_id, pid: r.pid, pic: r.pic, name: r.name, v: r.v })));
const who = (game) => `${DAILY.has(game) ? 'r' : 's'}.user_id`;        // on the table with the numbers, so its index does the work
const read = (meta, n) => (meta && meta.rows_read) || n * 2;

// The same board, only you and the people you follow
async function topFollowing(request, env, game, by) {
  const u = await needUser(request, env);
  const { sql, args } = query(game, by, ` AND ${who(game)} IN (SELECT ? UNION SELECT followed FROM board_follows WHERE follower = ? AND blocked = 0)`);
  const { results } = await env.DB.prepare(`SELECT * FROM (${sql}) ORDER BY v DESC, at LIMIT ${TOP}`).bind(...args, u.id, u.id).all();
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM board_follows WHERE follower = ? AND blocked = 0').bind(u.id).first();
  return { players: results.length, following: n.n, rows: ranked(results).map((r) => ({ rank: r.rank, name: r.name, v: r.v, ...(r.pid ? { id: r.pid } : {}), ...(r.pic ? { pic: r.pic } : {}), ...(r.id === u.id ? { me: true } : {}) })), me: null };
}

async function make(env, game, by) {
  const { sql, args } = query(game, by);
  const { results, meta } = await env.DB.prepare(`SELECT *, COUNT(*) OVER () AS n FROM (${sql}) ORDER BY v DESC, at LIMIT ${TOP}`).bind(...args).all();
  const players = results.length ? results[0].n : 0;
  let cost = read(meta, players), all = '';
  if (players > TOP) {                // everybody's number, so anyone further down can be told their place
    const r = await env.DB.prepare(`SELECT group_concat(v) AS vs FROM (${sql})`).bind(...args).all();
    all = r.results[0].vs; cost += read(r.meta, players);
  }
  return { every: Math.min(KEEP.most, Math.max(KEEP.least, cost * KEEP.row)), players, rows: ranked(results), all };
}
async function board(env, game, by) {
  const key = `${game}:${by}${by === 'week' ? `:${monday()}` : by === 'month' ? `:${iso().slice(0, 7)}` : ''}`, now = Date.now();
  const here = cache.get(key);
  if (here && here.read > now - HERE_MS) return here.hit;
  const keep = (hit) => { cache.set(key, { read: now, hit }); return hit; };
  const kept = await env.DB.prepare('SELECT at, data FROM board_cache WHERE key = ?').bind(key).first();
  if (kept) {
    const hit = JSON.parse(kept.data);
    if (kept.at + hit.every > now) return keep(hit);
    // Time for a new one. Whoever gets here first makes it; anyone else meanwhile sees the old one
    const mine = await env.DB.prepare('UPDATE board_cache SET at = ? WHERE key = ? AND at = ?').bind(now, key, kept.at).run();
    if (!mine.meta.changes) return keep(hit);
  }
  const hit = await make(env, game, by);
  await env.DB.prepare('INSERT INTO board_cache (key, at, data) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET at = excluded.at, data = excluded.data').bind(key, now, JSON.stringify(hit)).run();
  if (by === 'week') await env.DB.prepare('DELETE FROM board_cache WHERE at < ?').bind(now - 40 * DAY).run();       // past weeks and months
  return keep(hit);
}

export async function top(request, env) {
  const q = new URL(request.url).searchParams;
  const game = q.get('game') || '', by = q.get('by') || '';
  if (!has(BOARDS, game) || !has(BOARDS[game], by)) throw new HttpError(400, 'Unknown leaderboard');
  if (q.get('who') === 'following') return topFollowing(request, env, game, by);
  const hit = await board(env, game, by), u = request.headers.get('Authorization') ? await sessionUser(request, env) : null;
  let rows = hit.rows, me = null;
  if (u) {
    const { sql, args } = query(game, by, ` AND ${who(game)} = ?`);
    const mine = await env.DB.prepare(sql).bind(...args, u.id).first();
    rows = rows.filter((r) => r.id !== u.id).map((r) => ({ ...r }));
    if (mine) {
      const below = rows.findIndex((r) => r.v < mine.v), i = below < 0 ? rows.length : below;
      if (i < TOP) { rows.splice(i, 0, ...ranked([mine])); rows.length = Math.min(rows.length, TOP); rank(rows); me = rows[i]; }
      else me = { name: mine.name, v: mine.v, rank: hit.all.split(',').filter((v) => Number(v) > mine.v).length + 1 };
    } else rank(rows);
  }
  return {
    players: Math.max(hit.players, rows.length),
    every: Math.round(hit.every / 60000),
    rows: rows.map((r) => ({ rank: r.rank, name: r.name, v: r.v, ...(r.pid ? { id: r.pid } : {}), ...(r.pic ? { pic: r.pic } : {}), ...(u && r.id === u.id ? { me: true } : {}) })),
    me: me ? { rank: me.rank, name: me.name, v: me.v } : null,
  };
}

// Someone's numbers for these games, for their profile (profile-site.js)
export async function numbersFor(db, id, shared) {
  const games = {};
  const { results } = await db.prepare('SELECT * FROM board_stats WHERE user_id = ?').bind(id).all();
  const week = monday(), still = iso(Date.now() - 2 * DAY);
  results.filter((s) => shared.includes(s.game)).forEach((s) => {
    games[s.game] = s.game === 'jis' ? { best: s.best, total: s.total }
      : { xp: s.xp, mastered: s.mastered, streak: s.streak_day && s.streak_day >= still ? s.streak : 0, week: s.week === week ? s.reps : 0, minutes: s.minutes, ...(s.game === 'nandoku' ? { best: s.best } : {}) };
  });
  for (const g of shared.filter((x) => DAILY.has(x))) {
    const r = await db.prepare('SELECT COALESCE(SUM(won), 0) AS solves, COALESCE(SUM(CASE WHEN day >= ? THEN points ELSE 0 END), 0) AS week, COALESCE(SUM(CASE WHEN day >= ? THEN points ELSE 0 END), 0) AS month FROM game_results WHERE game = ? AND user_id = ?').bind(week, `${iso().slice(0, 8)}01`, g, id).first();
    games[g] = { solves: r.solves, week: r.week, month: r.month };
  }
  return games;
}

// The Sponsor desk: hide or show someone (PATCH /api/plus/:id { boardHidden })
export async function setHidden(db, id, hidden) {
  await db.prepare('UPDATE board_profiles SET site_hidden = ? WHERE user_id = ?').bind(hidden ? 1 : 0, id).run();
  await forget(db);
}
