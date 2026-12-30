// bot-daily.js — what the Discord bot does on its own, and what the rest of it shares: its
// settings, Discord's API, where the daily posts go and who's in the server. The commands are
// in bot.js; docs/discord-bot.md has the whole picture.
//
// One switch, `live` (/bot live in Discord), decides who posts:
//   off (the default)  test mode. The bot posts nothing. The results post still goes out through
//                      the channel webhooks, as before (board.js routes).
//   on                 board.js sends the results post as the bot instead of the webhooks, and
//                      announceToday() posts the day's crossword, pinging the role if one is set.
// Each daily post has its own switch, channel and time (bot-admin.js, the Bot tab in Sponsor desk).
// Every post is a row in discord_posts, whoever sends it, so no day goes out twice.
//
// Needs DISCORD_BOT_TOKEN (a Worker secret). Without it all of this is off.

import { dayFile } from './board-crossword.js';
import { chicagoDate, dayLabel, esc } from './board.js';

const API = 'https://discord.com/api/v10';
const SITE = 'https://www.jareddesu.com';
export const SNOWFLAKE = /^\d{5,25}$/;
export const LINKS = { crossword: `${SITE}/tools/crossword/`, wordle: `${SITE}/tools/wordle/`, leaderboard: `${SITE}/tools/leaderboard/`, link: `${SITE}/link/?from=discord` };
const ANNOUNCE = 'bot-crossword';       // the announcement's kind in discord_posts

// --- settings -------------------------------------------------------------------------------------
// live: the one switch above. channel: the results, and today's crossword unless crosswordChannel
// says otherwise. wordleChannel: Kana Wordle's own post, or null for the same one. role,
// resultsRole, wordleRole: the one role each post pings, or null for nobody. …On: each post's own switch. …At: Chicago time. IDs or null
// minPlayers: with fewer people than this to show, a post with results or points in it isn't sent (the webhook's too)
export const MIN_MAX = 50;
export const minOk = (v) => Number.isInteger(v) && v >= 1 && v <= MIN_MAX;
export const TIME = /^([01]\d|2[0-3]):[0-5][05]$/;                                       // the timer runs every 5 minutes
export async function botSettings(env) {
  const r = await env.DB.prepare("SELECT value FROM discord_bot WHERE key = 'settings'").first();
  let s = {};
  try { s = JSON.parse(r.value) || {}; } catch { /* not set up yet */ }
  const id = (v) => (SNOWFLAKE.test(String(v || '')) ? String(v) : null);
  const usual = [env.DISCORD_POST_HOUR ?? 9, env.DISCORD_POST_MINUTE ?? 5].map((n) => String(Number(n) || 0).padStart(2, '0')).join(':');
  const at = (v) => (TIME.test(String(v || '')) ? v : usual);
  return {
    live: s.live === true, channel: id(s.channel), wordleChannel: id(s.wordleChannel), crosswordChannel: id(s.crosswordChannel), role: id(s.role), resultsRole: id(s.resultsRole), wordleRole: id(s.wordleRole),
    resultsOn: s.resultsOn !== false, wordleOn: s.wordleOn !== false, crosswordOn: s.crosswordOn !== false,
    resultsAt: at(s.resultsAt), crosswordAt: at(s.crosswordAt),
    minPlayers: minOk(s.minPlayers) ? s.minPlayers : Number(env.DISCORD_MIN_PLAYERS) || 3,
  };
}
// n people did it (`did`), and that's too few to post
export const tooFew = (n, did, min) => `${n === 1 ? 'only 1 person' : n ? `only ${n} people` : 'nobody'} ${did}, and the minimum is ${min}`;
export const putBot = (env, key, value) => env.DB.prepare('INSERT INTO discord_bot (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
  .bind(key, JSON.stringify(value), new Date().toISOString()).run();
export const saveSettings = (env, s) => putBot(env, 'settings', s);
export async function lastError(env) {
  const r = await env.DB.prepare("SELECT value, updated_at FROM discord_bot WHERE key = 'error'").first();
  return r ? { text: JSON.parse(r.value), at: r.updated_at } : null;
}
// Kept for /bot status, since nobody reads the Worker's log at 9 in the morning
export async function noteError(env, what, status) {
  console.error('Discord bot:', what, status);
  await putBot(env, 'error', `${what} (${status})`);
}

// --- Discord's API --------------------------------------------------------------------------------
export const botHeaders = (env) => ({ Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'User-Agent': 'DiscordBot (https://www.jareddesu.com, 1.0)' });
export const botUrl = (env, path) => `${env.DISCORD_API_BASE || API}${path}`;       // the override: local tests only
export const botApi = (env, method, path, body) => fetch(botUrl(env, path), {
  method,
  headers: { ...botHeaders(env), ...(body ? { 'Content-Type': 'application/json' } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

// --- the results post ----------------------------------------------------------------------------
// Where board.js sends it while the bot is live (nowhere, if both are switched off), or null:
// then it's the webhooks, as before
export async function botRoutes(env, games) {
  if (!env.DISCORD_BOT_TOKEN) return null;
  const s = await botSettings(env);
  if (!s.live) return null;
  const route = (kind, channel, list, role) => ({ kind, games: list, bot: true, role, hook: botUrl(env, `/channels/${channel}/messages`) });
  const apart = s.wordleChannel && s.wordleChannel !== s.channel;
  const main = games.filter((g) => (g === 'wordle' ? s.wordleOn && !apart : s.resultsOn));
  return [
    ...(s.channel && main.length ? [route('daily', s.channel, main, s.resultsRole)] : []),
    ...(apart && s.wordleOn ? [route('daily-wordle', s.wordleChannel, ['wordle'], s.wordleRole)] : []),
  ];
}

// --- today's crossword ----------------------------------------------------------------------------
const button = (label, url) => ({ type: 2, style: 5, label, url });
// To the page that links a Discord account (link/index.html). The address is the same for everyone
// (board: they also want to be on the leaderboard)
export const linkButton = (board) => [{ type: 1, components: [button('Link my account', `${LINKS.link}${board ? '&then=board' : ''}`)] }];
export const playButton = [{ type: 1, components: [button('Play today’s crossword', LINKS.crossword)] }];
const row = (...buttons) => ({ type: 1, components: buttons });
const more = () => [button('Kana Wordle', LINKS.wordle), button('Leaderboards', LINKS.leaderboard)];
export const boardButton = () => [row(button('Leaderboards', LINKS.leaderboard))];
// Discord draws every link button gray, so the main one stands out by having the first row to itself
export const playButtons = () => [row(button('Play today’s crossword', LINKS.crossword)), row(...more())];

// Discord's newer message layout ("Components V2"): text, pictures and buttons in any order. A
// message with this flag can't also have content or embeds
export const V2 = 1 << 15;
const said = (content) => ({ type: 10, content });
// A line above a message, whichever layout it has
export const above = (text, m) => (m.flags & V2 ? { ...m, components: [said(text), ...m.components] } : { ...m, content: [text, m.content].filter(Boolean).join('\n') });

// The puzzle in the day's picture (scripts/pictures/crossword.mjs draws the same one), and its
// first clue across, so the number in the clue is there to see in the grid
export const pictured = (f, day) => f.puzzles.find((p) => p.id === `${day}-beginner-daily`) || null;
export const warmUp = (f, day) => (pictured(f, day)?.clues || []).find((x) => x.dir === 'across' && x.clue) || null;
const pictureUrl = (env, day) => `${env.CROSSWORD_SITE || 'https://www.jareddesu.com'}/images/discord/crossword/${day}.png`;
async function pictureIsUp(env, day) {
  try { const r = await fetch(pictureUrl(env, day), { method: 'HEAD', cf: { cacheTtl: 300 } }); return r.ok; } catch { return false; }
}

// The day's crossword as a message, straight from the puzzle the site serves: the drawn picture, a
// warm-up clue and the buttons, or an embed while there's no picture. Null when the site has no
// crossword for that day. text: a line above it
// plain: never the picture
export async function crosswordPost(env, day, text = '', plain = false) {
  const f = await dayFile(env, day);
  if (!f || !Array.isArray(f.puzzles) || !f.puzzles.length) return null;
  const c = warmUp(f, day), theme = f.theme && f.theme.en ? f.theme : null;
  if (c && !plain && await pictureIsUp(env, day)) {
    const p = pictured(f, day);
    const alt = `Daily Crossword, ${dayLabel(day)}.${theme ? ` Today’s theme: ${theme.ja ? `${theme.ja}, ` : ''}${theme.en}.` : ''} Beside it, the day’s empty ${p.width}×${p.height} grid.`;
    return { flags: V2, components: [
      ...(text ? [said(text)] : []),
      { type: 12, items: [{ media: { url: pictureUrl(env, day) }, description: alt }] },
      said(`-# Warm-up from this grid: ${c.num} across, ${c.len} kana\n${esc(c.clue)}`),
      ...playButtons(),
    ] };
  }
  const lines = [];
  if (theme) lines.push(`Today’s theme: **${esc(theme.en)}**${theme.ja ? ` · ${esc(theme.ja)}` : ''}`);
  lines.push(`${f.puzzles.some((p) => p.mode === 'kanji') ? 'Kana or kanji, four' : 'Four'} levels, each with a quick mini and a full daily.`);
  if (c) lines.push('', `Warm-up (Beginner daily, ${c.num} across): *${esc(c.clue)}* · ${c.len} kana`);
  return { ...(text ? { content: text } : {}), embeds: [{ title: `Daily Crossword · ${dayLabel(day)}`, url: LINKS.crossword, color: 0x4c6cb3, description: lines.join('\n') }], components: playButtons() };
}

// The announcement as it's sent, or null when there's no crossword to announce
export async function buildAnnouncement(env, day, role, plain) {
  const m = await crosswordPost(env, day, `${role ? `<@&${role}> ` : ''}Today’s crossword is up!`, plain);
  return m && { ...m, allowed_mentions: { parse: [], roles: role ? [role] : [] } };          // that one role, never anything else
}

// Called by board.js's daily post when it's time, after any results. The day is claimed before sending: it can
// ping, so if a send might have gone through, it isn't tried again.
export async function announceToday(env, when = Date.now()) {
  if (!env.DISCORD_BOT_TOKEN) return { skipped: 'no bot' };
  const s = await botSettings(env);
  const channel = s.crosswordChannel || s.channel;
  if (!s.live || !channel) return { skipped: 'test mode' };
  if (!s.crosswordOn) return { skipped: 'off' };
  const day = chicagoDate(new Date(when));
  if (await env.DB.prepare('SELECT 1 AS x FROM discord_posts WHERE day = ? AND kind = ?').bind(day, ANNOUNCE).first()) return { skipped: 'posted' };
  const message = await buildAnnouncement(env, day, s.role);
  if (!message) { await noteError(env, `No crossword on the site for ${day}`, 'not posted'); return { skipped: 'no crossword' }; }
  const claim = await env.DB.prepare('INSERT OR IGNORE INTO discord_posts (day, kind, posted_at) VALUES (?, ?, ?)').bind(day, ANNOUNCE, new Date().toISOString()).run();
  if (!claim.meta.changes) return { skipped: 'posted' };
  let res = await botApi(env, 'POST', `/channels/${channel}/messages`, message);
  if (res.status === 400 && message.flags) res = await botApi(env, 'POST', `/channels/${channel}/messages`, await buildAnnouncement(env, day, s.role, true));      // refused, so nothing went out: the older layout
  if (!res.ok) {
    // Discord said no, so nothing went out: the next cron run tries again
    await env.DB.prepare('DELETE FROM discord_posts WHERE day = ? AND kind = ?').bind(day, ANNOUNCE).run();
    await noteError(env, 'Couldn’t post today’s crossword', res.status);
    return { error: res.status };
  }
  const sent = await res.json().catch(() => ({}));
  await env.DB.prepare('UPDATE discord_posts SET message_id = ? WHERE day = ? AND kind = ?').bind(SNOWFLAKE.test(String(sent.id || '')) ? String(sent.id) : null, day, ANNOUNCE).run();
  return { ok: true };
}

// --- who's in the server --------------------------------------------------------------------------
// For /leaderboard's "This server". One lookup per linked player on the leaderboard, the ones
// checked longest ago first, 25 a run (the free plan allows 50 requests a run). It needs no
// privileged intent, unlike listing a server's members.
const PER_RUN = 25;
const STALE = 20 * 3600000;
export async function checkMembers(env, now = Date.now()) {
  if (!env.DISCORD_BOT_TOKEN || !SNOWFLAKE.test(String(env.DISCORD_BOT_GUILD_ID || ''))) return { checked: 0 };
  const { results } = await env.DB.prepare('SELECT user_id, discord_id FROM board_profiles WHERE opt_in = 1 AND discord_id IS NOT NULL AND (discord_member_at IS NULL OR discord_member_at < ?) ORDER BY discord_member_at IS NOT NULL, discord_member_at LIMIT ?')
    .bind(new Date(now - STALE).toISOString(), PER_RUN).all();
  let checked = 0;
  for (const p of results) {
    const res = await botApi(env, 'GET', `/guilds/${env.DISCORD_BOT_GUILD_ID}/members/${p.discord_id}`);
    // 404: not in the server. Anything else (a rate limit, an outage) isn't an answer: stop, keep what's there
    const member = res.ok ? 1 : res.status === 404 ? 0 : null;
    const name = member ? nameIn(await res.json().catch(() => null)) : (res.body?.cancel().catch(() => {}), null);
    if (member == null) { console.error('Discord bot: member check stopped', res.status); break; }
    await env.DB.prepare('UPDATE board_profiles SET discord_member = ?, discord_member_at = ?, discord_name = COALESCE(?, discord_name) WHERE user_id = ? AND discord_id = ?').bind(member, new Date(now).toISOString(), name, p.user_id, p.discord_id).run();
    checked++;
  }
  return { checked };
}
// The name a member goes by there: their nickname in the server, or else their display name
export const nameIn = (m) => String((m && (m.nick || (m.user && (m.user.global_name || m.user.username)))) || '').replace(/\s+/g, ' ').trim().slice(0, 40) || null;
// Someone who runs a command there is in the server. member: as Discord sends it with the command
export const markMember = (env, discordId, member) => env.DB.prepare('UPDATE board_profiles SET discord_member = 1, discord_member_at = ?, discord_name = COALESCE(?, discord_name) WHERE discord_id = ?').bind(new Date().toISOString(), nameIn(member), discordId).run();
