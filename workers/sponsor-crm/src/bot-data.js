// bot-data.js — live data in the bot's scheduled messages. A message can hold inserts like
// {{crossword_theme}} and one card (an embed), both filled in from the site's own data at the
// moment it's sent, or previewed. If something it needs isn't there, fill() says what, and the
// message isn't sent: never a blank.
//
// Only players who turned the Discord leaderboard on are ever named, as in the daily posts, and
// everything filled in is escaped, so a name can't become a mention, a link or formatting.

import { GAMES, buildPost, chicagoDate, dayLabel, displayName, esc, medal, shortDay } from './board.js';
import { dayFile } from './board-crossword.js';
import { monday } from './board-site.js';
import { standings } from './bot.js';
import { addDays } from '../../../scripts/crossword/streak.js';
import { lineFor } from '../../discord-status/src/lines.js';
import { LINKS, SNOWFLAKE, botApi, botSettings, crosswordPost, tooFew, warmUp } from './bot-daily.js';

const PERIODS = {
  week: { name: 'This week', from: (d) => [monday(d), d] },
  last_week: { name: 'Last week', from: (d) => [addDays(monday(d), -7), addDays(monday(d), -1)] },
  month: { name: 'This month', from: (d) => [`${d.slice(0, 8)}01`, d] },
};
const line = (r) => `${medal(r.rank - 1)} ${esc(r.name)}: ${r.pts}`;

// Each gets `x`, which looks things up once however many inserts use it. null: not there now.
// what: how a missing one is explained. people: who it's about, for the minimum set in the Bot tab
const played = async (x) => [(await x.yesterday()).players, 'played the day before'];
const scored = (p) => async (x) => [(await x.points(p)).length, `${(await x.points(p)).length > 1 ? 'have' : 'has'} points for ${PERIODS[p].name.toLowerCase()}`];
const points = Object.fromEntries(Object.entries(PERIODS).flatMap(([p, { name }]) => [
  [`${p}_top3`, { label: `${name}: top 3 by points`, what: `nobody has points for ${name.toLowerCase()}`, people: scored(p), get: async (x) => { const r = await x.points(p); return r.length ? r.slice(0, 3).map(line).join('\n') : null; } }],
  [`${p}_leader`, { label: `${name}: who’s first`, what: `nobody has points for ${name.toLowerCase()}`, people: scored(p), get: async (x) => { const r = await x.points(p); return r.length ? r.filter((a) => a.rank === 1).slice(0, 3).map((a) => esc(a.name)).join(', ') : null; } }],
]));
export const INSERTS = {
  crossword_theme: { label: 'Today’s crossword: theme', what: 'the site has no crossword theme for the day', get: async (x) => { const t = (await x.puzzle())?.theme; return t && t.en ? `${esc(t.en)}${t.ja ? ` · ${esc(t.ja)}` : ''}` : null; } },
  crossword_clue: { label: 'Today’s crossword: a warm-up clue', what: 'the site has no warm-up clue for the day', get: async (x) => { const f = await x.puzzle(), c = f && warmUp(f, x.day); return c ? `${esc(c.clue)} (${c.len} kana)` : null; } },
  yesterday_players: { label: 'Yesterday: how many played', what: 'nobody played the day before', people: played, get: async (x) => { const n = (await x.yesterday()).players; return n ? String(n) : null; } },
  yesterday_solves: { label: 'Yesterday: how many solves', what: 'nobody solved one the day before', people: played, get: async (x) => { const n = (await x.yesterday()).solves; return n ? String(n) : null; } },
  ...points,
  server_members: { label: 'How many people are in the server', what: 'Discord didn’t give the member count', get: (x) => x.members() },
  date: { label: 'The date', what: 'no date', get: async (x) => dayLabel(x.day) },
  status_line: { label: 'The bot’s line of the day', what: 'no line', get: (x) => x.line() },
};

const pointsCard = (p) => async (x) => {
  const rows = await x.points(p);
  if (!rows.length) return null;
  const [from, to] = PERIODS[p].from(x.day);
  return { embeds: [{ title: `${PERIODS[p].name}’s points · ${from === to ? shortDay(to) : `${shortDay(from)} to ${shortDay(to)}`}`, url: LINKS.leaderboard, color: 0xc9a227, description: rows.slice(0, 10).map((r) => `${line(r)} (${r.played} played)`).join('\n'), ...(rows.length > 10 ? { footer: { text: `+${rows.length - 10} more` } } : {}) }] };
};
export const CARDS = {
  crossword: { label: 'Today’s crossword, with Play buttons', what: 'the site has no crossword for the day', get: (x) => crosswordPost(x.env, x.day) },
  results: { label: 'Yesterday’s results', what: 'nobody played the day before', people: played, get: async (x) => { const p = await buildPost(x.env, addDays(x.day, -1)); return p && { embeds: p.message.embeds }; } },
  week: { label: 'This week’s points', what: 'nobody has points for this week', people: scored('week'), get: pointsCard('week') },
  last_week: { label: 'Last week’s points', what: 'nobody has points for last week', people: scored('last_week'), get: pointsCard('last_week') },
  month: { label: 'This month’s points', what: 'nobody has points for this month', people: scored('month'), get: pointsCard('month') },
};

const TOKEN = /\{\{([^{}]*)\}\}/g;
const has = (map, k) => Object.prototype.hasOwnProperty.call(map, k);
const names = (text) => [...new Set([...text.matchAll(TOKEN)].map((m) => m[1].trim()))];
export const unknownInserts = (text) => names(text).filter((n) => !has(INSERTS, n));

function lookups(env, channel, now) {
  const day = chicagoDate(new Date(now)), done = new Map();
  const once = (key, run) => { if (!done.has(key)) done.set(key, run()); return done.get(key); };
  return {
    env, day,
    puzzle: () => once('puzzle', async () => { const f = await dayFile(env, day); return f && Array.isArray(f.puzzles) && f.puzzles.length ? f : null; }),
    points: (p) => once(p, () => standings(env, Object.keys(GAMES), ...PERIODS[p].from(day), 'everyone')),
    min: () => once('min', async () => (await botSettings(env)).minPlayers),
    yesterday: () => once('yesterday', () => env.DB.prepare('SELECT COUNT(DISTINCT r.user_id) AS players, SUM(r.won) AS solves FROM game_results r JOIN board_profiles p ON p.user_id = r.user_id AND p.opt_in = 1 WHERE r.day = ?').bind(addDays(day, -1)).first()),
    line: () => once('line', async () => { const r = await env.DB.prepare("SELECT value FROM discord_bot WHERE key = 'status'").first(); return lineFor(day, r ? JSON.parse(r.value) : null); }),
    members: () => once('members', async () => {
      const get = async (path) => { const r = await botApi(env, 'GET', path); if (r.ok) return r.json(); r.body?.cancel().catch(() => {}); return null; };
      const c = await get(`/channels/${channel}`);
      const g = c && SNOWFLAKE.test(String(c.guild_id || '')) ? await get(`/guilds/${c.guild_id}?with_counts=true`) : null;
      return g && g.approximate_member_count ? g.approximate_member_count.toLocaleString('en-US') : null;
    }),
  };
}

// { content, embeds, components, flags, missing }. flags: set when the card uses Discord's newer layout
// (bot-daily.js, V2). missing: what isn't there, or has too few people in it, in words; with any of
// those the message isn't sent
export async function fill(env, { text, card, channel }, now = Date.now()) {
  const x = lookups(env, channel, now), values = {}, missing = new Set();
  const read = async (item) => { try { return await item.get(x); } catch (err) { console.error('Live data', err && err.message); return null; } };
  const crowd = async (item) => { if (!item.people) return; const [n, did] = await item.people(x), min = await x.min(); if (n < min) missing.add(tooFew(n, did, min)); };
  for (const n of names(text)) {
    const v = has(INSERTS, n) ? await read(INSERTS[n]) : null;
    if (v == null || v === '') missing.add(has(INSERTS, n) ? INSERTS[n].what : `there’s no insert called ${n}`);
    else { values[n] = v; await crowd(INSERTS[n]); }
  }
  const extra = card ? has(CARDS, card) && await read(CARDS[card]) : {};
  if (!extra) missing.add(has(CARDS, card) ? CARDS[card].what : 'its card is gone');
  else if (card) await crowd(CARDS[card]);
  // One pass, so what's filled in is never read as an insert itself
  const content = text.replace(TOKEN, (all, n) => values[n.trim()] ?? all);
  return { content, embeds: (extra || {}).embeds || [], components: (extra || {}).components || [], flags: (extra || {}).flags || 0, missing: [...missing] };
}
