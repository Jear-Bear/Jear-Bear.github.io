// board.js — the Discord leaderboard: opt-in results from the games, points, and one
// results post a day to a Discord channel. It goes through the channel's webhook until the
// Discord bot is switched on (/bot live); then the bot sends it, and the day's crossword with
// it (bot-daily.js, docs/discord-bot.md). The results post itself never pings anyone.
//
//   GET  /public/board/profile                     → { opt_in, nickname, discord } for the signed-in account
//   POST /public/board/profile { opt_in, nickname }  turning it off deletes their results, or with
//                                                    Discord linked keeps them for only them (/mystats)
//   POST /public/board/result  { game, puzzleId, … } a finished game (accounts on a leaderboard, or with Discord linked)
//   GET  /api/board/preview?day=YYYY-MM-DD           the post for a day, built but not sent (desk login)
//
// Each game joins through GAMES below: one entry per game (board-<game>.js) with its puzzle
// ID pattern, the checks on a result, its points, how a puzzle's finishers are ranked, the
// podium bonus (if any) and the embeds it adds to the daily post. docs/crossword.md,
// "Discord leaderboard".
//
// The nickname and the opt-in belong to the account, so one switch covers every game.

import { HttpError } from './data.js';
import { needUser, limit } from './plus.js';
import { text } from './public.js';
import { dailyStreak, addDays } from '../../../scripts/crossword/streak.js';
import crossword from './board-crossword.js';
import wordle from './board-wordle.js';
import { resultsCard, resultsAlt, savedPicture } from './board-results.js';
import { discordOf } from './discord.js';
import { PURGE } from './board-site.js';
import { botRoutes, botHeaders, botSettings, announceToday, noteError, boardButton } from './bot-daily.js';

// The order is the order of their sections in the daily post
export const GAMES = { crossword, wordle };

const TZ = 'America/Chicago';
const MEDALS = ['🥇', '🥈', '🥉'];
const NICK = /^[\p{L}\p{N}\p{M}][\p{L}\p{N}\p{M} .'\-ー・]*$/u;
const WEBHOOK = /^https:\/\/(?:canary\.|ptb\.)?(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/;

async function readBody(request) {
  try { return JSON.parse((await request.text()).slice(0, 4000)) || {}; } catch { return {}; }
}

// A nickname as it will show in Discord: 2–20 characters of letters, numbers, spaces and
// a little punctuation, so no @, links, mentions or Discord markdown can get through.
export function cleanNickname(v) {
  const s = text(v, 60).replace(/\s+/g, ' ');
  const n = [...s].length;
  if (n < 2 || n > 20) throw new HttpError(400, 'Pick a nickname of 2 to 20 characters.');
  if (!NICK.test(s) || /\.\p{L}{2,}/u.test(s) || /discord|https?|www/i.test(s)) throw new HttpError(400, 'Nicknames can use letters, numbers, spaces, dots, dashes and apostrophes, but no links.');
  return s;
}

// --- the signed-in account's profile ------------------------------------------------------
// discord: the linked Discord account ({ id, username, avatar }) or null (discord.js)
const PROFILE = 'SELECT nickname, opt_in, discord_id, discord_username, discord_avatar, site_games, profile_games FROM board_profiles WHERE user_id = ?';
const sent = (r) => [...new Set(`${r.site_games || ''},${r.profile_games || ''}`.split(',').filter(Boolean))];      // for the site's leaderboards or their profile
const profileOut = (r) => ({ opt_in: Boolean(r && r.opt_in), nickname: r ? r.nickname || null : null, discord: discordOf(r), site: r ? sent(r) : [] });

export async function getProfile(request, env) {
  const u = await needUser(request, env);
  return profileOut(await env.DB.prepare(PROFILE).bind(u.id).first());
}

export async function putProfile(request, env) {
  const u = await needUser(request, env);
  await limit(request, env, 'board-profile', 30);
  const b = await readBody(request);
  const at = new Date().toISOString();
  if (!b.opt_in) {
    // Off: nobody else sees their results, and what isn't kept for them goes (PURGE); the nickname stays
    await setShown(env, u.id, false);
    return getProfileFor(env, u.id);
  }
  // With Discord linked, the Discord name shows instead, so a nickname is optional
  const had = await env.DB.prepare('SELECT discord_id FROM board_profiles WHERE user_id = ?').bind(u.id).first();
  const nickname = had && had.discord_id && !text(b.nickname, 60) ? '' : cleanNickname(b.nickname);
  await env.DB.prepare('INSERT INTO board_profiles (user_id, nickname, opt_in, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT(user_id) DO UPDATE SET nickname = excluded.nickname, opt_in = 1, updated_at = excluded.updated_at')
    .bind(u.id, nickname, at).run();
  return getProfileFor(env, u.id);
}
// On or off the Discord leaderboard, for an account that has a row (the bots' Show me here and Take me off, and /link/)
export async function setShown(env, userId, on) {
  await env.DB.batch([
    env.DB.prepare('UPDATE board_profiles SET opt_in = ?, updated_at = ? WHERE user_id = ?').bind(on ? 1 : 0, new Date().toISOString(), userId),
    ...(on ? [] : [env.DB.prepare(PURGE).bind(userId)]),
  ]);
}
async function getProfileFor(env, id) {
  return { ok: true, ...profileOut(await env.DB.prepare(PROFILE).bind(id).first()) };
}

// --- results ----------------------------------------------------------------------------------
// The account's current streak in a game on `day`, by the rule in streak.js: consecutive
// days each with a counted result. Results only exist inside each day's 48 hours, so a
// day with a row is a day that kept the streak.
export async function streakOn(env, game, userId, day, wonOnly, back = 10) {
  const { results } = await env.DB.prepare(`SELECT DISTINCT day FROM game_results WHERE game = ? AND user_id = ? AND day BETWEEN ? AND ?${wonOnly ? ' AND won = 1' : ''}`)
    .bind(game, userId, addDays(day, -back), day).all();
  const progress = Object.fromEntries(results.map((r) => [`${r.day}-board`, { done: true }]));
  return dailyStreak(progress, day).current;
}

export async function postResult(request, env) {
  const u = await needUser(request, env);
  await limit(request, env, 'board-result', 120);
  const b = await readBody(request);
  const entry = Object.prototype.hasOwnProperty.call(GAMES, b.game) ? GAMES[b.game] : null;
  if (!entry) throw new HttpError(400, 'Unknown game');
  const p = await env.DB.prepare('SELECT opt_in, discord_id, site_games, profile_games FROM board_profiles WHERE user_id = ?').bind(u.id).first();
  if (!p || !(p.opt_in || p.discord_id || sent(p).includes(b.game))) return { ok: false, reason: 'off' };
  return record(env, u.id, entry, await entry.check(b, env));
}

// r: a checked result { puzzleId, day, seconds, guesses, hints, revealed, checked, won }
async function record(env, userId, entry, r) {
  const row = { seconds: null, guesses: null, hints: null, revealed: null, checked: null, pattern: null, won: 1, ...r };
  const at = new Date().toISOString();
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO game_results (game, puzzle_id, day, user_id, seconds, guesses, hints, revealed, checked, pattern, won, solved_at, points) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)')
    .bind(entry.id, row.puzzleId, row.day, userId, row.seconds, row.guesses, row.hints, row.revealed, row.checked, row.pattern, row.won ? 1 : 0, at).run();
  if (!ins.meta || !ins.meta.changes) return { ok: true, duplicate: true };        // the first result counts
  // Points need this day in the streak, so they're set right after the row is in
  const streak = row.won ? await streakOn(env, entry.id, userId, row.day, Boolean(entry.streakWonOnly)) : 0;
  const points = entry.points(row, streak);
  await env.DB.prepare('UPDATE game_results SET points = ? WHERE game = ? AND puzzle_id = ? AND user_id = ?').bind(points, entry.id, row.puzzleId, userId).run();
  return { ok: true, points, streak };
}

// Dailies someone finished before their Discord was linked: in Discord (activity_finishes) or on the
// site, from the progress saved to their account. Today's and yesterday's, checked like any result,
// so /mystats has something to say right after linking.
export async function catchUp(env, userId) {
  const now = new Date().toISOString().slice(0, 10);
  const days = [addDays(now, 1), now, addDays(now, -1), addDays(now, -2)];
  const [had, played, cw, wd] = await Promise.all([
    env.DB.prepare('SELECT puzzle_id FROM game_results WHERE user_id = ? AND day >= ?').bind(userId, days[3]).all(),
    env.DB.prepare('SELECT f.* FROM activity_finishes f JOIN board_profiles p ON p.discord_id = f.discord_id WHERE p.user_id = ?').bind(userId).all(),
    env.DB.prepare('SELECT data FROM plus_saves WHERE user_id = ?').bind(userId).all(),
    env.DB.prepare("SELECT data FROM tool_saves WHERE user_id = ? AND game = 'wordle'").bind(userId).all(),
  ]);
  const have = new Set(had.results.map((r) => r.puzzle_id));
  const add = async (entry, id, get) => {
    if (have.has(id)) return;
    have.add(id);
    try { await record(env, userId, entry, await get()); } catch { /* closed, or not a result that counts */ }
  };
  for (const f of played.results) await add(GAMES[f.game], f.puzzle_id, () => ({ puzzleId: f.puzzle_id, day: f.day, guesses: f.guesses, hints: f.hints, pattern: f.pattern, seconds: f.seconds, revealed: f.revealed, won: f.won }));
  const saved = (r) => { try { return JSON.parse(r.results[0].data) || {}; } catch { return {}; } };
  const size = (o) => Object.keys(o || {}).length;
  for (const [id, x] of Object.entries(saved(cw).progress || {})) {
    if (x && x.done && days.includes(id.slice(0, 10)) && GAMES.crossword.idPattern.test(id)) await add(GAMES.crossword, id, () => GAMES.crossword.check({ puzzleId: id, seconds: Math.round(x.time), revealed: size(x.revealed), checked: size(x.fixed) }, env));
  }
  for (const [key, g] of Object.entries(saved(wd).games || {})) {
    const [kind, day, level, len] = key.split(':');
    const id = `wordle-${day}-${level}-${len}`;
    if (kind === 'daily' && g && g.done && Array.isArray(g.guesses) && days.includes(day)) await add(GAMES.wordle, id, () => GAMES.wordle.check({ puzzleId: id, guesses: g.guesses.length, hints: g.usedHints ?? g.hints ?? 0, won: Boolean(g.won), word: g.guesses[g.guesses.length - 1] }, env));
  }
}

// --- the daily post -----------------------------------------------------------------------------
const chicagoParts = (d) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  .formatToParts(d).map((p) => [p.type, p.value]));
export const chicagoDate = (d = new Date()) => { const p = chicagoParts(d); return `${p.year}-${p.month}-${p.day}`; };
export const dayLabel = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
export const shortDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthLabel = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
// Names are plain text: anything that reaches Discord is escaped, and nothing can ping
export const esc = (s) => String(s).replace(/[\\*_~`|>#[\]()<@:]/g, (c) => `\\${c}`);
export const fmtSeconds = (s) => { s = Math.max(0, Math.round(s || 0)); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`; };
export const medal = (i) => MEDALS[i] || `${i + 1}.`;

// Who a player is in the post and the picture: the name they go by in the server and their avatar when their
// account has Discord linked (the discord_* columns on board_profiles, discord.js), else their
// nickname and an initial circle
export const displayName = (r) => String((r.discord_id && (r.discord_name || r.discord_username)) || r.nickname || '?');
export function avatarUrl(r) {
  if (!r.discord_id || !r.discord_avatar || !/^\d{5,25}$/.test(r.discord_id) || !/^(a_)?[0-9a-f]{20,40}$/.test(r.discord_avatar)) return null;
  return `https://cdn.discordapp.com/avatars/${r.discord_id}/${r.discord_avatar}.png?size=64`;
}

// Each puzzle's finishers in the game's order, with rank (0 = first) and the podium bonus
export function rankGame(entry, rows) {
  const byPuzzle = new Map();
  rows.forEach((r) => { if (!byPuzzle.has(r.puzzle_id)) byPuzzle.set(r.puzzle_id, []); byPuzzle.get(r.puzzle_id).push(r); });
  const bonuses = [];
  byPuzzle.forEach((list) => {
    list.sort(entry.compare);
    list.forEach((r, i) => {
      r.rank = i;
      const bonus = (entry.podium && r.won && entry.podium[i]) || 0;
      if (bonus) bonuses.push({ game: entry.id, puzzle_id: r.puzzle_id, user_id: r.user_id, bonus });
    });
  });
  return { byPuzzle, bonuses };
}

// The group's streak in a game: days in a row, up to `day`, with at least one result from
// someone on the leaderboard
async function groupStreak(env, game, day) {
  const { results } = await env.DB.prepare('SELECT DISTINCT r.day FROM game_results r JOIN board_profiles p ON p.user_id = r.user_id AND p.opt_in = 1 WHERE r.game = ? AND r.day <= ? AND r.day > ?')
    .bind(game, day, addDays(day, -400)).all();
  const days = new Set(results.map((r) => r.day));
  let n = 0;
  for (let d = day; days.has(d); d = addDays(d, -1)) n++;
  return n;
}

async function totals(env, from, to, pending, games) {
  const { results } = await env.DB.prepare(`SELECT r.user_id, p.*, SUM(r.points) AS pts FROM game_results r JOIN board_profiles p ON p.user_id = r.user_id AND p.opt_in = 1 WHERE r.day BETWEEN ? AND ? AND r.game IN (${games.map(() => '?').join(',')}) GROUP BY r.user_id`)
    .bind(from, to, ...games).all();
  const map = new Map(results.map((r) => [r.user_id, { name: displayName(r), pts: r.pts || 0 }]));
  pending.forEach((b) => { const x = map.get(b.user_id); if (x) x.pts += b.bonus; });
  return [...map.values()].sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name));
}

// Discord's limits: 10 embeds, 4096 per description, 25 fields of 1024, 6000 characters in all
function trimLines(text, max) {
  if (text.length <= max) return text;
  const lines = text.split('\n');
  while (lines.length > 1 && lines.join('\n').length > max - 2) lines.splice(lines.length - 1, 1);
  const out = lines.join('\n');
  return out.length > max - 2 ? `${out.slice(0, max - 2)}…` : `${out}\n…`;
}
function fit(embeds) {
  const list = embeds.slice(0, 10).map((e) => ({
    ...e,
    ...(e.description != null ? { description: trimLines(String(e.description), 4096) } : {}),
    ...(e.fields ? { fields: e.fields.slice(0, 25).map((f) => ({ ...f, name: String(f.name).slice(0, 256), value: trimLines(String(f.value), 1024) })) } : {}),
  }));
  const size = () => list.reduce((n, e) => n + (e.title || '').length + (e.description || '').length + ((e.footer && e.footer.text) || '').length
    + (e.fields || []).reduce((m, f) => m + f.name.length + f.value.length, 0), 0);
  while (size() > 5800) {
    // Shorten the longest block by its last line
    let best = null;
    list.forEach((e) => {
      if (e.description && (!best || e.description.length > best.len)) best = { len: e.description.length, set: (v) => { e.description = v; }, get: () => e.description };
      (e.fields || []).forEach((f) => { if (!best || f.value.length > best.len) best = { len: f.value.length, set: (v) => { f.value = v; }, get: () => f.value }; });
    });
    if (!best || best.len < 4) break;
    best.set(trimLines(best.get(), best.len - 40));
  }
  return list;
}

// The message for `day` (a Chicago date) covering `games` (default: all of them), or null when
// nobody played them. bonuses: the podium points to add once it's sent; card: what the picture
// shows (board-results.js); extras: the embeds that stay beside the picture (weekly and monthly points).
export async function buildPost(env, day, games = Object.keys(GAMES)) {
  const { results } = await env.DB.prepare(`SELECT r.*, p.* FROM game_results r JOIN board_profiles p ON p.user_id = r.user_id AND p.opt_in = 1 WHERE r.day = ? AND r.game IN (${games.map(() => '?').join(',')})`).bind(day, ...games).all();
  if (!results.length) return null;
  const embeds = [];
  const streaks = [];
  let longest = 0;
  let bonuses = [];
  const helpers = { day, esc, medal, fmtSeconds, displayName, avatarUrl, name: (r) => esc(displayName(r)), dayShort: shortDay(day) };
  for (const entry of Object.values(GAMES).filter((g) => games.includes(g.id))) {
    const rows = results.filter((r) => r.game === entry.id);
    if (!rows.length) continue;
    const ranked = rankGame(entry, rows);
    bonuses = bonuses.concat(ranked.bonuses);
    const streak = await groupStreak(env, entry.id, day);
    streaks.push(streak > 1 ? `**Your group is on a ${streak} day ${entry.streakName} streak! 🔥**` : `**Day 1 of a new ${entry.streakName} group streak! 🔥**`);
    embeds.push(...entry.embeds({ ...helpers, byPuzzle: ranked.byPuzzle }));
    longest = Math.max(longest, streak);
  }
  const players = new Set(results.map((r) => r.user_id)).size;
  const solves = results.filter((r) => r.won).length;
  const posting = addDays(day, 1);
  const own = embeds.length;
  // Mondays: last week's points (Mon–Sun, the day being posted is that Sunday)
  if (new Date(`${posting}T12:00:00Z`).getUTCDay() === 1) {
    const top = (await totals(env, addDays(day, -6), day, bonuses, games)).slice(0, 10);
    if (top.length) embeds.push({ title: 'Last week’s points', color: 0xc9a227, description: top.map((x, i) => `${medal(i)} ${esc(x.name)}: ${x.pts}`).join('\n') });
  }
  // The 1st: last month's season winners
  if (posting.endsWith('-01')) {
    const top = (await totals(env, `${day.slice(0, 7)}-01`, day, bonuses, games)).slice(0, 3);
    if (top.length) embeds.push({ title: `Season winners · ${monthLabel(day)}`, color: 0xc9a227, description: top.map((x, i) => `${medal(i)} ${esc(x.name)}: ${x.pts} points`).join('\n') });
  }
  return {
    message: {
      content: [...streaks, `Daily results for ${dayLabel(day)} · ${players} ${players === 1 ? 'player' : 'players'}, ${solves} ${solves === 1 ? 'solve' : 'solves'}`].join('\n'),
      embeds: fit(embeds).slice(0, 9),          // room for the picture's embed
      allowed_mentions: { parse: [] },
    },
    bonuses, players,
    card: cardOf({ ...helpers, label: dayLabel(day), rows: results, streak: longest }),
    extras: embeds.slice(own),
  };
}

// The picture is an extra: if anything about it goes wrong, the post is the text it always was
function cardOf(x) {
  try { return resultsCard(x); } catch (err) { console.error('Results card', err && err.message); return null; }
}

// A built post with its picture in place of the lists, as Discord takes it (the file comes with it),
// or null when there's no picture of exactly these results
async function withPicture(env, day, games, post, more = {}) {
  if (!post || !post.card) return null;
  try {
    const png = await savedPicture(env, day, games, post.card);
    return png && pictureForm(png, post, more);
  } catch (err) { console.error('Results picture', err && err.message); return null; }
}
function pictureForm(png, post, more) {
  const form = new FormData();
  form.append('payload_json', JSON.stringify({ embeds: post.extras, attachments: [{ id: 0, filename: 'results.png', description: resultsAlt(post.card) }], allowed_mentions: { parse: [] }, ...more }));
  form.append('files[0]', new Blob([png], { type: 'image/png' }), 'results.png');
  return form;
}

// GET /api/board/preview?day=…[&game=crossword|wordle][&format=png]: the message as it would be
// sent, or the picture drawn for it (nothing is sent or saved). game: just that game's post; leave it out
// for the post as it goes out with the current webhooks (the first one when there are two).
export async function previewPost(env, dayParam, format, game) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(dayParam || '') ? dayParam : addDays(chicagoDate(), -1);
  const games = Object.prototype.hasOwnProperty.call(GAMES, game) ? [game] : ((await activeRoutes(env))[0] || { games: Object.keys(GAMES) }).games;
  const post = await buildPost(env, day, games);
  if (format === 'png') {
    const png = post && post.card && await savedPicture(env, day, games, post.card);
    if (!png) return new Response(JSON.stringify({ error: post ? 'No picture of these results yet' : 'Nobody played that day' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' } });
  }
  const all = await activeRoutes(env);
  const route = all.find((r) => r.games.includes(games[0])) || all[0] || { kind: 'daily' };
  const sent = await env.DB.prepare('SELECT posted_at FROM discord_posts WHERE day = ? AND kind = ? AND skipped IS NULL').bind(day, route.kind).first();
  return { day, games, posted_at: sent ? sent.posted_at : null, message: post ? post.message : null, bonuses: post ? post.bonuses.length : 0, picture: post ? 'add &format=png to see it, once it’s drawn' : null };
}

// When the picture wasn't ready, the lists went out as text. If it's there by the next run, it takes
// their place (Discord lets a webhook edit its own messages)
async function attachPicture(env, route, day, messageId, post) {
  const form = await withPicture(env, day, route.games, post, route.bot ? { components: boardButton() } : {});
  if (!form) return false;
  const res = await fetch(route.bot ? `${route.hook}/${messageId}` : `${route.hook}/messages/${messageId}`, { method: 'PATCH', headers: route.bot ? botHeaders(env) : {}, body: form });
  if (!res.ok) { console.error('Adding the picture failed', res.status, (await res.text().catch(() => '')).slice(0, 300)); return false; }
  await env.DB.prepare('UPDATE discord_posts SET picture_at = ? WHERE day = ? AND kind = ?').bind(new Date().toISOString(), day, route.kind).run();
  return true;
}

// Where each game's post goes. DISCORD_CROSSWORD_WEBHOOK gets every game, unless
// DISCORD_WORDLE_WEBHOOK is set: then Kana Wordle has its own post in that channel.
// kind: the post's row in discord_posts ('daily' as before, 'daily-wordle' for the Wordle one).
const hookOk = (env, url) => Boolean(url) && (WEBHOOK.test(url) || (env.ALLOW_LOCALHOST === 'true' && /^http:\/\/localhost:\d+\//.test(url)));
export function routes(env) {
  const all = Object.keys(GAMES);
  if (!hookOk(env, env.DISCORD_WORDLE_WEBHOOK)) return [{ kind: 'daily', hook: env.DISCORD_CROSSWORD_WEBHOOK, games: all }];
  return [
    { kind: 'daily', hook: env.DISCORD_CROSSWORD_WEBHOOK, games: all.filter((g) => g !== 'wordle') },
    { kind: 'daily-wordle', hook: env.DISCORD_WORDLE_WEBHOOK, games: ['wordle'] },
  ];
}

// The routes in use: the bot's channels while it's live, otherwise the webhooks. Never both.
const activeRoutes = async (env) => (await botRoutes(env, Object.keys(GAMES))) || routes(env);

const podium = (env, post) => post.bonuses.map((x) => env.DB.prepare('UPDATE game_results SET points = points + ? WHERE game = ? AND puzzle_id = ? AND user_id = ?').bind(x.bonus, x.game, x.puzzle_id, x.user_id));

// The cron, every 5 minutes; most runs find nothing to do.
// Posts yesterday's results when it's time in Chicago (DISCORD_POST_HOUR:MINUTE, default 9:05, or
// the time set in the dashboard while the bot is live) and once more an hour later, if they
// haven't been posted yet, one post per channel (routes), each with the card drawn for it overnight,
// or as text when there's none. The later run retries a failed post, or adds a picture that came
// late. A post with fewer players on it than the minimum set in the dashboard is left out. While the bot is live, the day's crossword goes out too, at its own time (bot-daily.js).
export async function dailyPost(env, when = Date.now()) {
  const p = chicagoParts(new Date(when));
  const now = Number(p.hour) * 60 + Number(p.minute);
  const s = await botSettings(env);
  // Due in the first 5 minutes, then again every `again` minutes, for two hours
  const due = (at, again) => { const [h, m] = at.split(':').map(Number), late = now - h * 60 - m; return late >= 0 && late < 120 && late % again < 5; };
  const usual = `${env.DISCORD_POST_HOUR ?? 9}:${env.DISCORD_POST_MINUTE ?? 5}`;
  const results = due(s.live ? s.resultsAt : usual, 60), crossword = s.live && due(s.crosswordAt, 15);
  if (!results && !crossword) return { skipped: 'not time' };
  const day = addDays(`${p.year}-${p.month}-${p.day}`, -1);
  const pictures = [];
  const out = [];
  for (const route of results ? await activeRoutes(env) : []) {
    if (!route.hook) { out.push({ kind: route.kind, skipped: 'no webhook' }); continue; }
    if (!route.bot && !hookOk(env, route.hook)) { console.error(`The ${route.kind} webhook isn’t a Discord webhook URL`); out.push({ kind: route.kind, skipped: 'bad webhook' }); continue; }
    const done = await env.DB.prepare('SELECT message_id, picture_at FROM discord_posts WHERE day = ? AND kind = ?').bind(day, route.kind).first();
    if (done) {
      if (done.message_id && !done.picture_at) pictures.push({ route, messageId: done.message_id, post: null });
      out.push({ kind: route.kind, skipped: 'posted' });
      continue;
    }
    const post = await buildPost(env, day, route.games);
    if (!post || post.players < s.minPlayers) {
      // Left out, and decided once: the row says why, and the points for the day are the same as if it had gone out
      const n = post ? post.players : 0;
      await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO discord_posts (day, kind, posted_at, skipped) VALUES (?, ?, ?, ?)').bind(day, route.kind, new Date().toISOString(), `${n}/${s.minPlayers}`),
        ...(post ? podium(env, post) : []),
      ]);
      out.push({ kind: route.kind, skipped: `${n} played` });
      continue;
    }
    const ping = route.bot && route.role ? { text: `<@&${route.role}> `, allowed_mentions: { parse: [], roles: [route.role] } } : { text: '', allowed_mentions: { parse: [] } };
    let pictured = await withPicture(env, day, route.games, post, { content: `${ping.text}Daily results for ${dayLabel(day)}`, allowed_mentions: ping.allowed_mentions, ...(route.bot ? { components: boardButton() } : {}) });
    const text = JSON.stringify({ ...post.message, content: ping.text + post.message.content, allowed_mentions: ping.allowed_mentions });
    const send = (body) => fetch(route.bot ? route.hook : `${route.hook}?wait=true`, { method: 'POST', headers: { ...(body === text ? { 'Content-Type': 'application/json' } : {}), ...(route.bot ? botHeaders(env) : {}) }, body });
    let res = await send(pictured || text);
    if (pictured && [400, 413, 415].includes(res.status)) {       // Discord refused the picture, so nothing went out: the text instead
      console.error('Discord refused the picture', route.kind, res.status, (await res.text().catch(() => '')).slice(0, 300));
      pictured = null; res = await send(text);
    }
    if (!res.ok) {
      console.error('Discord post failed', route.kind, res.status, (await res.text().catch(() => '')).slice(0, 300));
      if (route.bot) await noteError(env, 'Couldn’t post the results', res.status);
      out.push({ kind: route.kind, error: res.status });
      continue;
    }
    const sent = await res.json().catch(() => ({}));
    const messageId = /^\d{5,25}$/.test(String(sent.id || '')) ? String(sent.id) : null;
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO discord_posts (day, kind, posted_at, message_id, picture_at) VALUES (?, ?, ?, ?, ?)').bind(day, route.kind, new Date().toISOString(), messageId, pictured ? new Date().toISOString() : null),
      ...podium(env, post),
    ]);
    if (messageId && !pictured) pictures.push({ route, messageId, post });
    out.push({ kind: route.kind, ok: true });
  }
  const announced = !crossword ? { skipped: 'not time' } : await announceToday(env, when).catch((err) => { console.error('Crossword announcement', err && err.message); return { error: 'failed' }; });
  for (const x of pictures) await attachPicture(env, x.route, day, x.messageId, x.post || await buildPost(env, day, x.route.games));
  return { day, posts: out, announced };
}
