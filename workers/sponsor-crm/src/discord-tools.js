// discord-tools.js — the commands of まだまだ日本語, the Discord app the tools' Activity belongs to.
// docs/discord-activity.md, "Commands".
//
//   POST /discord/tools    that app's Interactions Endpoint URL
//
//   /tools                               opens the menu
//   /wordle /crossword /kanji-crossword /kana /kanji /nandoku    open that tool straight away
//   /leaderboard [game] [period] [scope]  the results as text, Show me here, and a button to the leaderboards inside
//   /mystats                             your own day as text (only you see it)
//                                        Both answer with a picture when it can be drawn (discord-pictures.js).
//
// Only an app's own commands can open its Activity, which is why these are here and not on the
// bot (bot.js). The leaderboard and the stats are the bot's own code, so both say the same.
//
// Opening is Discord's LAUNCH_ACTIVITY answer, which can't say which tool. The tool waits in
// activity_opens for that person, and activity/token (discord.js) hands it to their Activity.
//
// This app may be added to other servers one day. Players only agreed to be shown in Jared's
// Discord, so /leaderboard answers there (DISCORD_BOT_GUILD_ID, the bot's server) and points
// everywhere else to the site's own leaderboards, which people join separately.
//
// DISCORD_TOOLS_PUBLIC_KEY (public, wrangler.toml) checks that a request is Discord's.

import { leaderboard, myStats, boardPress } from './bot.js';
import { markMember } from './bot-daily.js';
import { launched } from './discord-card.js';
import { answerWithCard, leaderboardPicture, statsPicture } from './discord-pictures.js';

const EPHEMERAL = 64;                    // only the person who ran the command sees the reply
const FRESH = 5 * 60;                    // seconds: an older signed request is a replay
const WAITS = 3 * 60;                    // seconds a picked tool waits for its Activity
const SNOWFLAKE = /^\d{5,25}$/;
// Command → a key of TOOLS in scripts/activity/hub.js (null: the menu)
export const OPENS = { tools: null, wordle: 'wordle', crossword: 'crossword', 'kanji-crossword': 'kanjicross', kana: 'kana', kanji: 'kanji', nandoku: 'nandoku' };
const KEYS = new Set([...Object.values(OPENS).filter(Boolean), 'scores']);
const GAME = ['crossword', 'wordle', 'all'], PERIOD = ['today', 'week', 'month'], SCOPE = ['server', 'everyone'];
const pick = (list, v, fallback) => (list.includes(v) ? v : fallback);

const hex = (s) => Uint8Array.from(s.match(/../g).map((b) => parseInt(b, 16)));
async function verified(key, request, body) {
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
const opens = (label, tool, style) => ({ type: 2, style, label, custom_id: `open:${tool}` });
const inside = [{ type: 1, components: [opens('Open the leaderboards', 'scores', 1)] }];
// The bot's own row, with the leaderboards inside next to Show me here once there's something on it
const beside = (rows) => [{ type: 1, components: [...rows[0].components, opens('Open the leaderboards', 'scores', 2)] }];
// Playing opens the Activity here, not the site. away: not Jared's server, so no Show me here either
const mine = (r, away) => {
  const [b] = r.components[0].components;
  if (/\/crossword\//.test(b.url || '')) return { ...r, components: [{ type: 1, components: [opens(b.label, 'crossword', 1)] }] };
  return away && b.custom_id ? { ...r, components: [] } : r;
};
const later = (hidden) => send({ type: 5, data: hidden ? { flags: EPHEMERAL } : {} });       // the card is on its way
const say = (data, hidden) => send({ type: 4, data: { ...data, ...(hidden ? { flags: EPHEMERAL } : {}), allowed_mentions: { parse: [] } } });

// Opens the Activity, on `tool` or on the menu (which also forgets a tool picked a moment ago)
async function launch(env, msg, user, tool) {
  if (SNOWFLAKE.test(user)) {
    const now = Math.floor(Date.now() / 1000);
    const stmts = [env.DB.prepare('DELETE FROM activity_opens WHERE discord_id = ? OR at < ?').bind(user, now - WAITS), ...launched(env, msg, user)];
    if (tool) stmts.push(env.DB.prepare('INSERT OR REPLACE INTO activity_opens (discord_id, tool, at) VALUES (?, ?, ?)').bind(user, tool, now));
    await env.DB.batch(stmts).catch((err) => console.error('Discord tools', err && err.message));    // the menu still opens
  }
  return send({ type: 12 });
}
// The tool this person's command asked for, once, or null
export async function takeOpen(env, user) {
  const row = await env.DB.prepare('DELETE FROM activity_opens WHERE discord_id = ? RETURNING tool, at').bind(user).first();
  return row && KEYS.has(row.tool) && row.at >= Date.now() / 1000 - WAITS ? row.tool : null;
}

export async function toolsInteractions(request, env, ctx) {
  const body = await request.text();
  if (body.length > 100000) return new Response('Too big', { status: 413 });
  if (!(await verified(String(env.DISCORD_TOOLS_PUBLIC_KEY || ''), request, body))) return new Response('Bad signature', { status: 401 });
  let msg;
  try { msg = JSON.parse(body); } catch { return new Response('Bad request', { status: 400 }); }
  if (msg.type === 1) return send({ type: 1 });                                        // Discord's PING
  const user = String(((msg.member && msg.member.user) || msg.user || {}).id || '');
  const data = msg.data || {};
  const home = String(env.DISCORD_BOT_GUILD_ID || '');
  const atHome = Boolean(home) && String(msg.guild_id || '') === home;
  const stats = async () => { const text = mine(await myStats(env, user), !atHome); return answerWithCard(env, ctx, msg, () => statsPicture(env, user), text) ? later(true) : say(text, true); };
  try {
    if (msg.type === 3) {                                                                // a button
      if (data.custom_id === 'board:mine') return await stats();
      if (/^board:(join|leave)$/.test(String(data.custom_id || ''))) {
        if (!atHome) return say({ content: 'The leaderboard is only in Jared’s server.' }, true);
        const r = await boardPress(env, data.custom_id, user, msg.member);
        return r.type === 7 ? send({ type: 7, data: { ...r.data, allowed_mentions: { parse: [] } } }) : say(r.data, true);
      }
      const id = /^open:(\w+)$/.exec(String(data.custom_id || ''));
      return id && KEYS.has(id[1]) ? await launch(env, msg, user, id[1]) : say({ content: 'That button is out of date.' }, true);
    }
    const name = msg.type === 2 ? String(data.name || '') : '';
    if (Object.prototype.hasOwnProperty.call(OPENS, name)) return await launch(env, msg, user, OPENS[name]);
    if (msg.type === 2 && data.type === 4) return await launch(env, msg, user, null);        // the App Launcher's own button (Entry Point)
    if (name === 'leaderboard') {
      if (!atHome) return say({ content: 'This leaderboard is only in Jared’s server. The ones on the site are open to everyone.', components: inside }, true);
      if (SNOWFLAKE.test(user)) await markMember(env, user, msg.member);
      const o = Object.fromEntries((data.options || []).map((x) => [x.name, x.value]));
      const ask = { game: pick(GAME, o.game, 'crossword'), period: pick(PERIOD, o.period, 'today'), scope: pick(SCOPE, o.scope, 'server') };
      const text = await leaderboard(env, ask);
      const full = { ...text, components: text.embeds ? beside(text.components) : text.components };
      return answerWithCard(env, ctx, msg, () => leaderboardPicture(env, ask), full) ? later(false) : say(full);
    }
    if (name === 'mystats') return await stats();
    return say({ content: 'Unknown command' }, true);
  } catch (err) {
    console.error('Discord tools command', data.name, err && err.message);
    return say({ content: 'Something went wrong. Please try again in a minute.' }, true);
  }
}
