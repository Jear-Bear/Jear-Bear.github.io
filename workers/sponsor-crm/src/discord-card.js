// discord-card.js — the live Kana Wordle card in the channel: each player's colored grid while
// they play, never a letter. docs/discord-activity.md, "The live card".
//
//   POST /public/board/activity/progress  { instanceId, channelId, puzzleId, pattern, won, hints }
//   POST /public/board/activity/hide      { instanceId }   takes the player off the card
//
// It's written with the token of the command (or Play button) that opened the Activity, so the
// app doesn't have to be a member of the server and it works in a DM too. Discord gives that
// token 15 minutes. After that the card stays as it is, and the next command starts a new one.
//
// Players come from the same running Activity: they send its instance ID, which only people in it
// have. A card needs one of them to have opened it with a command, in that same channel.
//
// DISCORD_LIVE_CARD (wrangler.toml): "server" (only DISCORD_BOT_GUILD_ID), "everywhere" or "off".

import { shortDay, dayLabel } from './board.js';

const API = 'https://discord.com/api/v10';
const TOKEN = 14.5 * 60;                 // seconds a command's token is good for, with room to spare
const KEEP = 24 * 3600;
const TRIES = 8, SHOWN = 12;
const ID = /^wordle-(\d{4}-\d{2}-\d{2})-(mixed|beginner|intermediate|advanced)-([45])$/;
const INSTANCE = /^[\w-]{8,120}$/, SNOWFLAKE = /^\d{5,25}$/;
const LEVEL = { mixed: 'Mixed', beginner: 'N5–N4', intermediate: 'N3–N2', advanced: 'N1+' };
const SQUARE = { c: '🟩', p: '🟨', n: '🟦', a: '⬛' };
const now = () => Math.floor(Date.now() / 1000);

// A command or button opened the Activity: remember where, for the person who pressed it
export function launched(env, msg, user) {
  const on = env.DISCORD_LIVE_CARD, guild = String(msg.guild_id || '');
  const here = on === 'everywhere' || (on === 'server' && guild && guild === String(env.DISCORD_BOT_GUILD_ID || ''));
  const app = String(msg.application_id || ''), channel = String(msg.channel_id || (msg.channel && msg.channel.id) || ''), token = String(msg.token || '');
  if (!here || !SNOWFLAKE.test(app) || !SNOWFLAKE.test(channel) || !/^[\w.-]{20,400}$/.test(token)) return [];
  return [
    env.DB.prepare('DELETE FROM activity_launches WHERE at < ?').bind(now() - TOKEN),
    env.DB.prepare('INSERT OR REPLACE INTO activity_launches (discord_id, channel_id, app_id, token, at) VALUES (?, ?, ?, ?, ?)').bind(user, channel, app, token, now()),
  ];
}

// → an error message, or null once it's saved
export async function saveProgress(env, user, b) {
  const m = ID.exec(String(b.puzzleId || '')), instance = String(b.instanceId || '');
  const rows = Array.isArray(b.pattern) ? b.pattern.map(String) : [];
  if (!m || !INSTANCE.test(instance)) return 'Not a daily word';
  const age = Date.now() - Date.parse(`${m[1]}T00:00:00Z`), hour = 3600e3;
  if (!(age >= -14 * hour && age <= 60 * hour)) return 'That word is closed';
  const len = Number(m[3]), full = 'c'.repeat(len), won = rows[rows.length - 1] === full;
  if (!rows.length || rows.length > TRIES || rows.some((x, i) => x.length !== len || !/^[cpna]+$/.test(x) || (x === full && i < rows.length - 1))) return 'Bad progress';
  const hints = Number.isInteger(b.hints) && b.hints >= 0 && b.hints <= 2 ? b.hints : 0;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM activity_progress WHERE at < ?').bind(now() - KEEP),
    env.DB.prepare('DELETE FROM activity_cards WHERE at < ?').bind(now() - KEEP),
    // Two updates can arrive out of order: the longer one is the newer one
    env.DB.prepare(`INSERT INTO activity_progress (instance_id, discord_id, puzzle_id, pattern, won, hints, at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (instance_id, discord_id, puzzle_id) DO UPDATE SET pattern = excluded.pattern, won = excluded.won, hints = excluded.hints, at = excluded.at
      WHERE LENGTH(excluded.pattern) >= LENGTH(activity_progress.pattern)`)
      .bind(instance, user, m[0], rows.join('|'), won ? 1 : 0, hints, now()),
  ]);
  return null;
}
export const hideProgress = (env, user, instance) => env.DB.prepare('DELETE FROM activity_progress WHERE discord_id = ? AND instance_id = ?').bind(user, String(instance || '')).run();

// The message. A name is a mention, so Discord shows it as people know it there; nobody is pinged
export function cardOf(rows) {
  const days = [...new Set(rows.map((r) => ID.exec(r.puzzle_id)[1]))].sort();
  const fields = rows.slice(0, SHOWN).map((r) => {
    const [, day, level, len] = ID.exec(r.puzzle_id), guesses = r.pattern.split('|');
    const over = r.won || guesses.length >= TRIES;
    const how = r.won ? `Solved in ${guesses.length}/${TRIES}` : over ? `X/${TRIES}` : `Playing · ${guesses.length}/${TRIES}`;
    return {
      name: `${how}${r.hints ? ` ${'💡'.repeat(r.hints)}` : ''}`, inline: true,
      value: `<@${r.discord_id}>\n${LEVEL[level]} · ${len} kana${days.length > 1 ? ` · ${shortDay(day)}` : ''}\n${guesses.map((g) => [...g].map((c) => SQUARE[c]).join('')).join('\n')}`,
    };
  });
  return {
    embeds: [{ title: 'Kana Wordle', color: 0x5d8a3a, description: rows.length ? dayLabel(days[days.length - 1]) : 'Nobody is showing their guesses.', fields, ...(rows.length > SHOWN ? { footer: { text: `+${rows.length - SHOWN} more playing` } } : {}) }],
    components: [{ type: 1, components: [{ type: 2, style: 3, label: 'Play', custom_id: 'open:wordle' }] }],
    allowed_mentions: { parse: [] },
  };
}

// Posts the card, or brings it up to date. Called after the player has their answer (waitUntil)
export async function drawCard(env, user, instance, channel) {
  const rows = async () => (await env.DB.prepare('SELECT * FROM activity_progress WHERE instance_id = ? ORDER BY at DESC, discord_id').bind(instance).all()).results;
  const card = await env.DB.prepare('SELECT * FROM activity_cards WHERE instance_id = ?').bind(instance).first();
  const write = async (method, path, token, app) => {
    for (let i = 0; ; i++) {
      const res = await fetch(`${API}/webhooks/${app}/${token}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cardOf(await rows())) });
      if (res.status !== 429 || i >= 2) return res;
      const s = Number((await res.json().catch(() => ({}))).retry_after) || 1;
      await new Promise((r) => setTimeout(r, Math.min(5, s) * 1000));
    }
  };
  if (card && card.at >= now() - TOKEN) {
    if (!card.message_id) return;                                     // being posted right now: it's brought up to date after that
    const res = await write('PATCH', `/messages/${card.message_id}`, card.token, card.app_id);
    if (res.status === 404) await env.DB.prepare('DELETE FROM activity_cards WHERE instance_id = ?').bind(instance).run();      // someone deleted it: the next command can start another
    else if (!res.ok) console.error('Live card', res.status);
    return;
  }
  const from = await env.DB.prepare('SELECT * FROM activity_launches WHERE discord_id = ? AND channel_id = ? AND at >= ?').bind(user, String(channel || ''), now() - TOKEN).first();
  const before = await rows();
  if (!from || !before.length) return;
  if (card) await env.DB.prepare('DELETE FROM activity_cards WHERE instance_id = ? AND at = ?').bind(instance, card.at).run();
  const mine = await env.DB.prepare('INSERT OR IGNORE INTO activity_cards (instance_id, app_id, token, message_id, at) VALUES (?, ?, ?, NULL, ?)').bind(instance, from.app_id, from.token, from.at).run();
  if (!mine.meta.changes) return;                                     // somebody else's guess got there first
  const res = await write('POST', '?wait=true', from.token, from.app_id);
  const id = res.ok ? String((await res.json().catch(() => ({}))).id || '') : '';
  if (!SNOWFLAKE.test(id)) {
    console.error('Live card not posted', res.status);
    await env.DB.prepare('DELETE FROM activity_cards WHERE instance_id = ? AND message_id IS NULL').bind(instance).run();
    return;
  }
  await env.DB.prepare('UPDATE activity_cards SET message_id = ? WHERE instance_id = ?').bind(id, instance).run();
  if (JSON.stringify(await rows()) !== JSON.stringify(before)) await write('PATCH', `/messages/${id}`, from.token, from.app_id);
}
