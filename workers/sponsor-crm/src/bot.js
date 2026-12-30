// bot.js — the Discord bot's commands, for Jared's server and his own DMs. docs/discord-bot.md.
//
//   POST /discord/interactions    Discord's Interactions Endpoint URL
//
//   /crossword                          today's theme, a warm-up clue and links to play
//   /leaderboard [game] [period] [scope]  the results the site already has (game_results)
//   /mystats                            your own day, streak and points; only you see it. All it takes is a linked Discord
//   [My stats] [Show me here] [Take me off]   buttons on both: on or off the leaderboard in one press
//   Both answer with a picture (discord-pictures.js), or as text when it can't be drawn
//   /bot status|setup|preview|live      Manage Server only; only you see the replies
//
// Discord sends each command here and the reply goes back in the response, so nothing has to stay
// connected. Every request is checked against the app's Ed25519 public key, as Discord requires.
// It answers in one server (DISCORD_BOT_GUILD_ID) and in DMs with the bot's owner
// (DISCORD_BOT_OWNER_ID), so it can be tried before it's in any server. Nobody else can use it:
// players agreed to be shown in Jared's Discord, not elsewhere. It only sees commands; a typed
// message never reaches it, since that needs a program that stays connected. Only players who turned the leaderboard on appear, as plain text, and
// no reply can ping anyone. Until /bot live is on, every reply is visible only to whoever asked.
//
// DISCORD_BOT_PUBLIC_KEY, DISCORD_BOT_GUILD_ID and DISCORD_BOT_OWNER_ID are looked up by the deploy from the bot's
// token, and the commands registered (scripts/discord-bot.mjs).

import { GAMES, setShown, catchUp, buildPost, rankGame, streakOn, chicagoDate, shortDay, dayLabel, esc, medal, fmtSeconds, displayName, avatarUrl } from './board.js';
import { monday } from './board-site.js';
import { answerWithCard, leaderboardPicture, statsPicture } from './discord-pictures.js';
import { addDays } from '../../../scripts/crossword/streak.js';
import { SNOWFLAKE, LINKS, botSettings, saveSettings, lastError, botApi, buildAnnouncement, crosswordPost, playButtons, above, playButton, linkButton, checkMembers, markMember, nameIn, tooFew } from './bot-daily.js';

const EPHEMERAL = 64;                    // only the person who ran the command sees the reply
const MANAGE = 0x20n | 0x8n;             // Manage Server, Administrator
const BOT_DM = 1;                        // an interaction's context: a DM with the bot
const FRESH = 5 * 60;                    // seconds: an older signed request is a replay
const GAME = { crossword: 'Daily Crossword', wordle: 'Kana Wordle', all: 'Every daily' };
const PERIOD = { today: 'Today', week: 'This week', month: 'This month' };
const SCOPE = { server: 'this server', everyone: 'everyone' };
const pick = (map, v, fallback) => (Object.prototype.hasOwnProperty.call(map, v) ? v : fallback);

// --- the leaderboard's buttons, on both bots' replies (discord-tools.js too) ----------------------------
const button = (label, custom_id, style) => ({ type: 2, style, label, custom_id });
const row = (...one) => [{ type: 1, components: [button(...one)] }];
const MINE = button('My stats', 'board:mine', 2), HERE = button('Show me here', 'board:join', 1);
// Under a leaderboard: only they see it and they're on it, or anyone might press
const under = (on) => [{ type: 1, components: on ? [MINE] : [MINE, HERE] }];
const JOIN = row('Show me here', 'board:join', 1), JOIN_MINE = row('Show me on the leaderboard', 'board:join', 1), LEAVE = row('Take me off the leaderboard', 'board:leave', 2);
const SEEN = '\n-# **Show me here** adds your name, picture and daily results, for everyone in this server to see.';
// Whether someone is on the leaderboard already
const onBoard = async (env, user) => Boolean(await env.DB.prepare('SELECT 1 AS x FROM board_profiles WHERE discord_id = ? AND opt_in = 1').bind(user).first());
// → { type, data }: 4 is a new reply only they see, 7 changes the one the button is on (only ever theirs)
export async function boardPress(env, id, user, member) {
  const p = await env.DB.prepare('SELECT user_id, opt_in, nickname, discord_id, discord_username, discord_name FROM board_profiles WHERE discord_id = ?').bind(user).first();
  if (!p) return { type: 4, data: { content: 'Link your jareddesu.com account, and you’ll be on the leaderboard too.', components: linkButton(true) } };
  if (id === 'board:leave') {
    await setShown(env, p.user_id, false);
    return { type: 7, data: { content: 'You’re off the leaderboard. Only you can see your results now, with /mystats.', embeds: [], attachments: [], components: JOIN } };
  }
  if (!p.opt_in) await setShown(env, p.user_id, true);
  await markMember(env, user, member);
  await caught(env, p.user_id);
  return { type: 4, data: { content: `You’re on the leaderboard as **${esc(nameIn(member) || displayName(p))}**. Everyone in this server can see your daily crossword and Wordle results.`, components: LEAVE } };
}
// Discord waits 3 seconds for an answer, so what was played before linking gets half of that
const caught = (env, userId) => Promise.race([catchUp(env, userId).catch((err) => console.error('Discord catch-up', err && err.message)), new Promise((r) => setTimeout(r, 1500))]);

// --- commands ----------------------------------------------------------------------------------------
async function crossword(env) {
  return (await crosswordPost(env, chicagoDate())) || { content: 'Today’s crossword isn’t up yet.', components: playButtons() };
}

const gamesOf = (game) => (game === 'all' ? Object.keys(GAMES) : [game]);
const marks = (list) => list.map(() => '?').join(',');
const here = (scope) => (scope === 'server' ? ' AND p.discord_member = 1' : '');

// Points between two days, best first, with ties sharing a rank. The same sums as the morning
// post's and the site's leaderboards: weeks start on Monday, a season is a calendar month.
async function standings(env, games, from, to, scope) {
  const { results } = await env.DB.prepare(`SELECT r.user_id, p.nickname, p.discord_id, p.discord_username, p.discord_name, SUM(r.points) AS pts, COUNT(*) AS played
    FROM game_results r JOIN board_profiles p ON p.user_id = r.user_id AND p.opt_in = 1${here(scope)}
    WHERE r.day BETWEEN ? AND ? AND r.game IN (${marks(games)}) GROUP BY r.user_id`).bind(from, to, ...games).all();
  const rows = results.map((r) => ({ id: r.user_id, name: displayName(r), pts: r.pts || 0, played: r.played })).sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name));
  rows.forEach((r, i) => { r.rank = i && rows[i - 1].pts === r.pts ? rows[i - 1].rank : i + 1; });
  return rows;
}
const since = (period, today) => (period === 'week' ? monday(today) : `${today.slice(0, 8)}01`);

// on: only the person asking sees it, and they're on the leaderboard, so nothing asks them to join
export async function leaderboard(env, { game, period, scope, on = false }, today = chicagoDate()) {
  const ask = on ? '' : SEEN, buttons = under(on);
  const games = gamesOf(game);
  const head = `**${GAME[game]} · ${PERIOD[period]} · ${SCOPE[scope]}**`;
  if (period === 'today') {
    const { results } = await env.DB.prepare(`SELECT r.*, p.* FROM game_results r JOIN board_profiles p ON p.user_id = r.user_id AND p.opt_in = 1${here(scope)} WHERE r.day = ? AND r.game IN (${marks(games)})`).bind(today, ...games).all();
    if (!results.length) return { content: `${head}\nNobody here has finished today’s yet.${ask}`, components: buttons };
    const embeds = games.flatMap((g) => {
      const entry = GAMES[g];
      const { byPuzzle } = rankGame(entry, results.filter((r) => r.game === g));
      return byPuzzle.size ? entry.embeds({ day: today, byPuzzle, esc, medal, fmtSeconds, displayName, avatarUrl, name: (r) => esc(displayName(r)), dayShort: shortDay(today) }) : [];
    });
    const n = new Set(results.map((r) => r.user_id)).size;
    return { content: `${head}\n${n} ${n === 1 ? 'player' : 'players'} so far, ${dayLabel(today)}${ask}`, embeds: embeds.slice(0, 10), components: buttons };
  }
  const from = since(period, today);
  const rows = await standings(env, games, from, today, scope);
  if (!rows.length) return { content: `${head}\nNobody here has played ${PERIOD[period].toLowerCase()} yet.${ask}`, components: buttons };
  const top = rows.slice(0, 15);
  return {
    content: `${head}${ask}`,
    components: buttons,
    embeds: [{
      title: `Points · ${shortDay(from)} to ${shortDay(today)}`,
      color: 0xc9a227,
      description: top.map((x) => `${medal(x.rank - 1)} ${esc(x.name)}: ${x.pts} (${x.played} played)`).join('\n'),
      ...(rows.length > top.length ? { footer: { text: `+${rows.length - top.length} more` } } : {}),
    }],
  };
}

// Only for the person who asked, so it needs a linked Discord and nothing else
export async function myStats(env, discordId, today = chicagoDate()) {
  const p = await env.DB.prepare('SELECT user_id, opt_in FROM board_profiles WHERE discord_id = ?').bind(discordId).first();
  if (!p) return { content: 'Link your jareddesu.com account to see your results here.', components: linkButton() };
  const day = () => env.DB.prepare('SELECT * FROM game_results WHERE user_id = ? AND day = ? ORDER BY solved_at').bind(p.user_id, today).all();
  let { results } = await day();
  if (!results.length) { await caught(env, p.user_id); ({ results } = await day()); }
  if (!results.length && !(await env.DB.prepare('SELECT 1 AS x FROM game_results WHERE user_id = ? LIMIT 1').bind(p.user_id).first())) {
    return { content: 'You’re linked. Finish a daily crossword or Kana Wordle, and your results show up here.', components: playButton };
  }
  const all = Object.keys(GAMES);
  const fields = [];
  for (const g of all) {
    const mine = results.filter((r) => r.game === g);
    const streak = await streakOn(env, g, p.user_id, today, Boolean(GAMES[g].streakWonOnly), 400);
    const lines = mine.map((r) => (g === 'wordle'
      ? `${puzzleName(r.puzzle_id)}: ${r.won ? r.guesses : 'X'}/8${r.hints ? ' 💡' : ''} · ${r.points} pts`
      : `${puzzleName(r.puzzle_id)}: ${fmtSeconds(r.seconds)}${r.revealed ? '' : ' ✨'} · ${r.points} pts`));
    fields.push({ name: `${GAME[g]}${streak ? ` · 🔥 ${streak} ${streak === 1 ? 'day' : 'days'}` : ''}`, value: (lines.join('\n') || 'Not yet today').slice(0, 1024) });
  }
  for (const period of ['week', 'month']) {
    const s = await myPoints(env, p, all, period, today);
    fields.push({ name: PERIOD[period], value: s.pts == null ? 'No points yet' : `${s.pts} points${s.rank ? ` · ${s.rank} of ${s.of}` : ''}`, inline: true });
  }
  return { embeds: [{ title: `Your day · ${dayLabel(today)}`, color: 0x42602d, fields }], components: p.opt_in ? LEAVE : JOIN_MINE };
}
// Someone's points in a week or month, and their place among everyone on the leaderboard if they're on it
async function myPoints(env, p, games, period, today) {
  if (p.opt_in) {
    const rows = await standings(env, games, since(period, today), today, 'everyone');
    const me = rows.find((r) => r.id === p.user_id);
    return { pts: me ? me.pts : null, rank: me ? me.rank : null, of: rows.length };
  }
  const r = await env.DB.prepare(`SELECT SUM(points) AS pts FROM game_results WHERE user_id = ? AND day BETWEEN ? AND ? AND game IN (${marks(games)})`).bind(p.user_id, since(period, today), today, ...games).first();
  return { pts: r ? r.pts : null, rank: null, of: 0 };
}
// '2026-12-29-kanji-beginner-mini' → 'Kanji beginner mini'; 'wordle-2026-12-29-mixed-4' → 'Mixed · 4 kana'
function puzzleName(id) {
  const w = /^wordle-\d{4}-\d{2}-\d{2}-([a-z]+)-(\d)$/.exec(id);
  const s = w ? `${w[1]} · ${w[2]} kana` : id.slice(11).replace(/-/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// --- /bot ---------------------------------------------------------------------------------------------
async function status(env) {
  const s = await botSettings(env);
  const { results: posts } = await env.DB.prepare("SELECT kind, day, posted_at, skipped FROM discord_posts WHERE kind IN ('daily', 'daily-wordle', 'bot-crossword') ORDER BY posted_at DESC LIMIT 3").all();
  const n = await env.DB.prepare('SELECT COUNT(*) AS players, SUM(discord_id IS NOT NULL) AS linked, SUM(discord_member = 1) AS here FROM board_profiles WHERE opt_in = 1').first();
  const err = await lastError(env);
  const what = { daily: 'results', 'daily-wordle': 'Wordle results', 'bot-crossword': 'today’s crossword' };
  return {
    content: [
      s.live ? '**Live.** The bot sends the morning posts.' : '**Test mode.** The bot posts nothing, and results still go out through the webhook.',
      `Channel: ${s.channel ? `<#${s.channel}>` : 'not set (/bot setup)'}${s.wordleChannel ? ` · Wordle results: <#${s.wordleChannel}>` : ''}`,
      `Daily ping: ${s.role ? `<@&${s.role}>` : 'nobody'}`,
      `Results are posted when at least ${s.minPlayers} ${s.minPlayers === 1 ? 'person' : 'people'} played`,
      `On the leaderboard: ${n.players} ${n.players === 1 ? 'player' : 'players'}, ${n.linked || 0} with Discord linked, ${n.here || 0} known to be in this server`,
      posts.length ? `Last posts: ${posts.map((p) => `${what[p.kind]} for ${shortDay(p.day)}${p.skipped ? ' (skipped, too few players)' : ''}`).join(', ')}` : 'No posts yet',
      ...(err ? [`Last problem: ${esc(err.text)}, ${shortDay(chicagoDate(new Date(err.at)))}`] : []),
    ].join('\n'),
  };
}

// The roles Discord makes for bots and integrations can't be given to people, so pinging one reaches nobody
const forBots = 'That role belongs to a bot, so pinging it would reach nobody. Pick a role people can have, or leave it out for no ping. Nothing was changed.';
async function botsOwn(env, role) {
  if (!role || !SNOWFLAKE.test(String(env.DISCORD_BOT_GUILD_ID || ''))) return false;
  const res = await botApi(env, 'GET', `/guilds/${env.DISCORD_BOT_GUILD_ID}/roles`).catch(() => null);
  if (!res || !res.ok) { res?.body?.cancel().catch(() => {}); return false; }
  const list = await res.json().catch(() => []);
  return Array.isArray(list) && list.some((r) => r.id === role && r.managed);
}

async function setup(env, o, guildId, roles = {}) {
  if (!SNOWFLAKE.test(String(o.channel || ''))) return { content: 'Pick a channel.' };
  if (o.role === guildId) return { content: 'That’s @everyone. Pick a role people choose for themselves, or leave it out for no ping.' };
  if (o.role && roles[o.role]?.managed) return { content: forBots };
  const res = await botApi(env, 'GET', `/channels/${o.channel}`);
  if (!res.ok) return { content: `I can’t see <#${o.channel}> (Discord said ${res.status}). Give the bot View Channel, Send Messages, Embed Links and Attach Files there, then run this again. Nothing was changed.` };
  const s = { ...(await botSettings(env)), channel: o.channel, crosswordChannel: null, wordleChannel: o.wordle_channel || null, role: o.role || null };
  await saveSettings(env, s);
  return { content: `Saved. ${s.live ? 'The bot is live, so the next morning post uses this.' : 'Still in test mode: nothing gets posted. See the posts with /bot preview, then turn them on with /bot live.'}\nChannel: <#${s.channel}> · Wordle results: ${s.wordleChannel ? `<#${s.wordleChannel}>` : 'same channel'} · Daily ping: ${s.role ? `<@&${s.role}>` : 'nobody'}` };
}

async function preview(env, o) {
  const s = await botSettings(env);
  if (o.post === 'results') {
    const day = addDays(chicagoDate(), -1);
    const post = await buildPost(env, day, s.wordleChannel ? Object.keys(GAMES).filter((g) => g !== 'wordle') : undefined);
    if (!post) return { content: `Nobody on the leaderboard played on ${dayLabel(day)}, so the bot would stay quiet about it. ${s.minPlayers === 1 ? 'One player is enough for a results post the next morning.' : `It takes ${s.minPlayers} players to get a results post the next morning.`}` };
    const few = post.players < s.minPlayers ? ` This one won’t be posted: ${tooFew(post.players, 'played', s.minPlayers)}.` : '';
    return { content: `-# Preview, only you see this. The picture is added when it’s posted.${few}\n${post.message.content}`, embeds: post.message.embeds };
  }
  const wrong = await botsOwn(env, s.role);
  const m = await buildAnnouncement(env, chicagoDate(), wrong ? null : s.role);
  if (!m) return { content: 'The site has no crossword for today, so nothing would be posted.' };
  const ping = wrong ? 'The role set belongs to a bot, so pick another with /bot setup.' : s.role ? 'Nobody is pinged by it.' : 'No role is set, so the post pings nobody.';
  return above(`-# Preview, only you see this. ${ping}`, m);
}

async function live(env, o) {
  const s = await botSettings(env);
  if (!o.on) {
    await saveSettings(env, { ...s, live: false });
    return { content: 'Back to test mode. The bot posts nothing, and the results post goes out through the webhook again.' };
  }
  if (!s.channel) return { content: 'Pick a channel first with /bot setup.' };
  await saveSettings(env, { ...s, live: true });
  return { content: `Live. From the next morning post on, the bot sends the results instead of the webhook, and posts the day’s crossword in <#${s.channel}>${s.role ? `, pinging <@&${s.role}>` : ''}.\nTurn off Sapphire’s daily crossword message now, or people will hear about it twice.` };
}

// --- Discord's requests -----------------------------------------------------------------------------------
const hex = (s) => Uint8Array.from(s.match(/../g).map((b) => parseInt(b, 16)));
async function verified(env, request, body) {
  const key = String(env.DISCORD_BOT_PUBLIC_KEY || '');
  const signature = request.headers.get('X-Signature-Ed25519') || '';
  const timestamp = request.headers.get('X-Signature-Timestamp') || '';
  if (!/^[0-9a-f]{64}$/i.test(key) || !/^[0-9a-f]{128}$/i.test(signature) || !/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > FRESH) return false;
  try {
    const k = await crypto.subtle.importKey('raw', hex(key), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, k, hex(signature), new TextEncoder().encode(timestamp + body));
  } catch { return false; }
}

const send = (data) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
const reply = (data, hidden) => send({ type: 4, data: { ...data, ...(hidden ? { flags: (data.flags || 0) | EPHEMERAL } : {}), allowed_mentions: { parse: [] } } });
const later = (hidden) => send({ type: 5, data: hidden ? { flags: EPHEMERAL } : {} });                 // the card is on its way
const options = (list) => Object.fromEntries((list || []).map((o) => [o.name, o.value]));

export async function interactions(request, env, ctx) {
  const body = await request.text();
  if (body.length > 100000) return new Response('Too big', { status: 413 });
  if (!(await verified(env, request, body))) return new Response('Bad signature', { status: 401 });
  let msg;
  try { msg = JSON.parse(body); } catch { return new Response('Bad request', { status: 400 }); }
  if (msg.type === 1) return send({ type: 1 });                                        // Discord's PING
  const name = msg.type === 2 && msg.data && msg.data.name;
  const pressed = msg.type === 3 && msg.data ? String(msg.data.custom_id || '') : '';
  const guildId = String(msg.guild_id || '');
  const user = String(((msg.member && msg.member.user) || msg.user || {}).id || '');
  const stats = async (hidden) => { const text = await myStats(env, user); return answerWithCard(env, ctx, msg, () => statsPicture(env, user), text) ? later(hidden) : reply(text, hidden); };
  const dm = !guildId && msg.context === BOT_DM && SNOWFLAKE.test(user) && user === String(env.DISCORD_BOT_OWNER_ID || '');
  if (!dm && (!guildId || guildId !== String(env.DISCORD_BOT_GUILD_ID || ''))) return reply({ content: 'This bot only works in Jared’s server.' }, true);
  try {
    if (pressed) {
      if (pressed === 'board:mine') return await stats(true);
      if (!/^board:(join|leave)$/.test(pressed)) return reply({ content: 'That button is out of date.' }, true);
      const r = await boardPress(env, pressed, user, msg.member);
      return r.type === 7 ? send({ type: 7, data: { ...r.data, allowed_mentions: { parse: [] } } }) : reply(r.data, true);
    }
    if (name === 'bot') {
      // Discord hides /bot from everyone else (default_member_permissions); checked here too
      let can = dm;
      try { can = can || (BigInt(msg.member.permissions) & MANAGE) !== 0n; } catch { /* no permissions sent */ }
      if (!can) return reply({ content: 'You need Manage Server for that.' }, true);
      const sub = (msg.data.options || [])[0] || {};
      const o = options(sub.options);
      if (dm && (sub.name === 'setup' || sub.name === 'live')) return reply({ content: 'Run that one in the server, once the bot is there. In DMs, /bot status and /bot preview work.' });
      const run = { status: () => status(env), setup: () => setup(env, o, guildId, msg.data.resolved?.roles), preview: () => preview(env, o), live: () => live(env, o) }[sub.name];
      if (sub.name === 'setup') ctx.waitUntil(checkMembers(env).catch((err) => console.error('Discord bot members', err && err.message)));
      return reply(run ? await run() : { content: 'Unknown command' }, !dm);
    }
    if (!dm && SNOWFLAKE.test(user)) await markMember(env, user, msg.member);
    const quiet = !dm && !(await botSettings(env)).live;                                     // test mode: only they see it
    const o = options(msg.data && msg.data.options);
    if (name === 'crossword') return reply(await crossword(env), quiet);
    if (name === 'leaderboard') {
      const ask = { game: pick(GAME, o.game, 'crossword'), period: pick(PERIOD, o.period, 'today'), scope: pick(SCOPE, o.scope, dm ? 'everyone' : 'server'), on: (quiet || dm) && await onBoard(env, user) };
      const text = await leaderboard(env, ask);
      return answerWithCard(env, ctx, msg, () => leaderboardPicture(env, ask), text) ? later(quiet) : reply(text, quiet);
    }
    if (name === 'mystats') return await stats(!dm);
    return reply({ content: 'Unknown command' }, true);
  } catch (err) {
    console.error('Discord command', name, err && err.message);
    return reply({ content: 'Something went wrong. Please try again in a minute.' }, true);
  }
}

// For the picture cards (discord-pictures.js), so a card and the text can't disagree
export { standings, myPoints, since, puzzleName, GAME, PERIOD, SCOPE };
