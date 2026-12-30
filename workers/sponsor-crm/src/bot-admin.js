// bot-admin.js — the Discord bot's dashboard (the Bot tab in Sponsor desk) and the messages
// scheduled there. Every route is under /api/, so index.js has already checked Jared's session.
//
//   GET    /api/bot                  everything the tab shows
//   GET    /api/bot/preview?post=…   a daily post as it would be sent now (crossword|results|wordle)
//   PUT    /api/bot/settings         any of: live, channel, crosswordChannel, wordleChannel, role,
//                                    resultsRole, wordleRole, resultsOn, wordleOn, crosswordOn,
//                                    resultsAt, crosswordAt, minPlayers
//   PUT    /api/bot/status           { on, lines, dates }: the online status (workers/discord-status)
//   POST   /api/bot/messages         a scheduled message; PATCH and DELETE /api/bot/messages/ID
//   POST   /api/bot/try              a message as it would go out right now, live data and all
//
// Nothing here posts by itself. sendDue(), from the 5-minute cron, sends what's due, and only
// while the bot is live. A message can ping the one role picked for it and nothing else: Discord
// is told so with every post (allowed_mentions), whatever the text or the data in it says.

import { HttpError } from './data.js';
import { GAMES, buildPost, chicagoDate, dayLabel } from './board.js';
import { resultsHash } from './board-results.js';
import { addDays } from '../../../scripts/crossword/streak.js';
import { LINES, DATES, change, cleanDates, cleanLines, linesFrom, soonest, validDate } from '../../discord-status/src/lines.js';
import { CARDS, INSERTS, fill, unknownInserts } from './bot-data.js';
import { TIME, MIN_MAX, minOk, tooFew, botApi, botSettings, saveSettings, putBot, lastError, noteError, buildAnnouncement, boardButton, above } from './bot-daily.js';

const TEXT_MAX = 2000;                               // Discord's limit
const MESSAGES_MAX = 50, LINES_MAX = 400, DATES_MAX = 60;
const LATE = 2 * 3600000;                            // older than this, a message is skipped, not sent
const REPEATS = ['once', 'daily', 'weekly'];
const bad = (message) => { throw new HttpError(400, message); };

// --- when a message goes out ------------------------------------------------------------------------
// A Chicago date and time as UTC milliseconds, through the clock changes. A time the spring change
// skips (2:30) lands an hour later; one the autumn change repeats is the first of the two
const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function chicagoTime(day, time) {
  const want = `${day}, ${time}`, base = Date.parse(`${day}T${time}:00Z`);
  for (const h of [5, 6]) if (local.format(new Date(base + h * 3600000)) === want) return base + h * 3600000;
  return base + 6 * 3600000;
}
// The first time after `after`, or null when there isn't one
export function nextTime({ repeat, days, date, time }, after) {
  if (repeat === 'once') { const t = chicagoTime(date, time); return t > after ? t : null; }
  const today = chicagoDate(new Date(after));
  for (let i = 0; i <= 8; i++) {
    const day = addDays(today, i);
    if (repeat === 'weekly' && !days.includes(String(new Date(`${day}T12:00:00Z`).getUTCDay()))) continue;
    const t = chicagoTime(day, time);
    if (t > after) return t;
  }
  return null;
}
const iso = (t) => (t == null ? null : new Date(t).toISOString());

// The message as Discord gets it, or the problem that stops it. shown: for the preview, without the ping
async function outgoing(env, m, now, shown) {
  const { content, embeds, components, flags, missing } = await fill(env, m, now);
  const ping = m.role ? `<@&${m.role}> ` : '', text = `${shown ? '' : ping}${content}`;
  const message = { ...(!flags ? { content: text, embeds, components } : text.trim() ? above(text, { flags, components }) : { flags, components }), allowed_mentions: { parse: [], roles: m.role ? [m.role] : [] } };
  const problem = missing.length ? missing.join(', and ') : ping.length + content.length > TEXT_MAX ? `it’s over ${TEXT_MAX} characters once the live data is in` : null;
  return { message, problem };
}

// --- sending ------------------------------------------------------------------------------------------
// Each one is claimed (moved on to its next time) before it's sent, so two runs can't both send
// it. If Discord clearly refused it for now, it's tried again on the next run, for two hours
export async function sendDue(env, now = Date.now()) {
  if (!env.DISCORD_BOT_TOKEN) return [];
  const { results } = await env.DB.prepare('SELECT * FROM bot_messages WHERE is_on = 1 AND next_at <= ? ORDER BY next_at LIMIT 10').bind(iso(now)).all();
  if (!results.length) return [];
  const { live } = await botSettings(env);
  const out = [];
  for (const m of results) {
    const next = iso(nextTime(m, now));
    const claim = await env.DB.prepare('UPDATE bot_messages SET next_at = ? WHERE id = ? AND is_on = 1 AND next_at = ?').bind(next, m.id, m.next_at).run();
    if (!claim.meta.changes) continue;
    const say = (note) => { out.push({ id: m.id, note }); return env.DB.prepare('UPDATE bot_messages SET note = ? WHERE id = ?').bind(note, m.id).run(); };
    if (!live) { await say('Not sent: the bot was in test mode'); continue; }
    if (now - Date.parse(m.next_at) > LATE) { await say('Not sent: it was more than two hours late'); continue; }
    const post = await outgoing(env, m, now);
    if (post.problem) { await say(`Skipped: ${post.problem}`); continue; }
    let res;
    try { res = await botApi(env, 'POST', `/channels/${m.channel}/messages`, post.message); } catch {
      await say('Discord didn’t answer, so it may or may not have gone out');        // so it isn't sent twice
      continue;
    }
    res.body?.cancel().catch(() => {});
    if (res.ok) { out.push({ id: m.id, ok: true }); await env.DB.prepare('UPDATE bot_messages SET last_at = ?, note = NULL WHERE id = ?').bind(iso(now), m.id).run(); continue; }
    if (res.status === 429 || res.status >= 500) await env.DB.prepare('UPDATE bot_messages SET next_at = ? WHERE id = ?').bind(m.next_at, m.id).run();
    await say(res.status === 403 ? 'Not sent: the bot can’t post in that channel' : res.status === 404 ? 'Not sent: that channel is gone' : `Not sent: Discord said ${res.status}`);
    await noteError(env, 'Couldn’t send a scheduled message', res.status);
  }
  return out;
}

// --- what the servers have ----------------------------------------------------------------------------
// Every server the bot is in (only Jared can add it), with the channels it could post in and the
// roles it could ping. `post` and `pingAny` are the bot's own permissions in that channel: Discord
// lets it ping a role that's set to be mentioned by anyone, or any role with Mention Everyone
const ADMIN = 1n << 3n, VIEW = 1n << 10n, SEND = 1n << 11n, EMBED = 1n << 14n, MENTION = 1n << 17n;
function allowed(channel, base, mine, bot) {
  if (base & ADMIN) return ~0n;
  const o = (channel.permission_overwrites || []).map((x) => ({ id: x.id, allow: BigInt(x.allow), deny: BigInt(x.deny) }));
  const apply = (p, list) => (p & ~list.reduce((a, x) => a | x.deny, 0n)) | list.reduce((a, x) => a | x.allow, 0n);
  return [o.filter((x) => x.id === channel.guild), o.filter((x) => mine.has(x.id)), o.filter((x) => x.id === bot)].reduce(apply, base);
}
async function servers(env) {
  if (!env.DISCORD_BOT_TOKEN) return { list: [], problem: null };
  const get = async (path) => { const r = await botApi(env, 'GET', path).catch(() => null); if (!r) return null; if (!r.ok) { r.body?.cancel().catch(() => {}); return null; } return r.json(); };
  const [guilds, me] = await Promise.all([get('/users/@me/guilds'), get('/users/@me')]);
  if (!Array.isArray(guilds) || !me) return { list: [], problem: 'Couldn’t reach Discord just now, so channels can’t be picked' };
  const list = await Promise.all(guilds.slice(0, 5).map(async ({ id, name }) => {
    const [channels, roles, member] = await Promise.all([get(`/guilds/${id}/channels`), get(`/guilds/${id}/roles`), get(`/guilds/${id}/members/${me.id}`)]);
    if (!Array.isArray(channels) || !Array.isArray(roles) || !member) return { id, name, channels: [], roles: [], problem: true };
    const mine = new Set(member.roles), base = roles.filter((r) => r.id === id || mine.has(r.id)).reduce((a, r) => a | BigInt(r.permissions || 0), 0n);
    const groups = new Map(channels.filter((c) => c.type === 4).map((c) => [c.id, c]));
    const place = (c) => { const g = groups.get(c.parent_id); return (g ? g.position + 1 : 0) * 1000 + c.position; };
    return {
      id, name,
      channels: channels.filter((c) => c.type === 0 || c.type === 5).sort((a, b) => place(a) - place(b)).map((c) => {
        const can = allowed({ ...c, guild: id }, base, mine, me.id), needs = VIEW | SEND | EMBED;
        return { id: c.id, name: c.name, group: groups.get(c.parent_id)?.name || null, post: (can & needs) === needs, pingAny: (can & MENTION) !== 0n };
      }),
      roles: roles.filter((r) => r.id !== id && !r.managed).sort((a, b) => b.position - a.position).map((r) => ({ id: r.id, name: r.name, mentionable: r.mentionable === true })),
    };
  }));
  return { list, problem: list.some((s) => s.problem) ? 'Couldn’t read one of the bot’s servers just now' : null };
}
// A channel the bot's servers have, and a role from that same server: never anything else
const known = async (env) => {
  const { list, problem } = await servers(env);
  if (!list.length || problem) { if (problem) throw new HttpError(502, problem); bad('Add the bot to a server first'); }
  const home = (channel) => list.find((s) => s.channels.some((c) => c.id === channel));
  return {
    channel: (v) => (home(v) ? v : bad('That channel isn’t in the bot’s server')),
    pings: (role, channel) => Boolean(home(channel)?.roles.some((r) => r.id === role)),
  };
};

// --- routes ---------------------------------------------------------------------------------------------
async function statusOf(env) {
  const { results } = await env.DB.prepare("SELECT key, value, updated_at FROM discord_bot WHERE key IN ('status', 'status-now')").all();
  const row = (k) => { const r = results.find((x) => x.key === k); try { return r ? { ...JSON.parse(r.value), at: r.updated_at } : null; } catch { return null; } };
  const set = row('status') || {}, own = cleanLines(set.lines), lines = own.length ? own : LINES;
  const [today, ...next] = linesFrom(chicagoDate(), 15, set);
  const dates = (Array.isArray(set.dates) ? cleanDates(set.dates) : DATES).map((x) => ({ when: x.when, text: x.text, on: x.on !== false, builtIn: DATES.some((d) => d.when === x.when) }));
  return { on: set.on !== false, own: own.length > 0, lines, dates, today: today.text, next, soonest: soonest(lines.length), now: row('status-now') };
}

async function overview(env) {
  const [settings, status, error, places, messages, posts] = await Promise.all([
    botSettings(env), statusOf(env), lastError(env), servers(env),
    env.DB.prepare('SELECT * FROM bot_messages ORDER BY is_on DESC, next_at IS NULL, next_at, name').all(),
    env.DB.prepare("SELECT kind, day, posted_at, skipped FROM discord_posts WHERE kind IN ('daily', 'daily-wordle', 'bot-crossword') ORDER BY posted_at DESC LIMIT 6").all(),
  ]);
  return { connected: Boolean(env.DISCORD_BOT_TOKEN), settings, status, error, servers: places.list, problem: places.problem, inserts: labels(INSERTS), cards: labels(CARDS), messages: messages.results.map(shown), posts: posts.results };
}
const labels = (map) => Object.entries(map).map(([id, x]) => ({ id, label: x.label }));
const shown = (m) => ({ id: m.id, name: m.name, text: m.text, card: m.card, channel: m.channel, role: m.role, repeat: m.repeat, days: m.days, date: m.date, time: m.time, on: m.is_on === 1, next_at: m.is_on ? m.next_at : null, last_at: m.last_at, note: m.note });

async function putSettings(env, body) {
  const was = await botSettings(env), s = { ...was };
  const set = new Set(Object.keys(body));
  for (const k of ['live', 'resultsOn', 'wordleOn', 'crosswordOn']) if (set.has(k)) s[k] = typeof body[k] === 'boolean' ? body[k] : bad('That switch is on or off');
  for (const k of ['resultsAt', 'crosswordAt']) if (set.has(k)) s[k] = TIME.test(body[k]) ? body[k] : bad('Pick a time that ends in 0 or 5');
  if (set.has('minPlayers')) s.minPlayers = minOk(body.minPlayers) ? body.minPlayers : bad(`Pick a number from 1 to ${MIN_MAX}`);
  const ids = ['channel', 'crosswordChannel', 'wordleChannel', 'role', 'resultsRole', 'wordleRole'].filter((k) => set.has(k));
  ids.forEach((k) => { s[k] = body[k] || null; });
  if (ids.some((k) => body[k])) {
    const ok = await known(env);
    for (const k of ['channel', 'crosswordChannel', 'wordleChannel']) if (body[k]) ok.channel(body[k]);
    // A role only pings in its own server: moving a post to another one drops the ping
    for (const [k, channel] of [['role', s.crosswordChannel || s.channel], ['resultsRole', s.channel], ['wordleRole', s.wordleChannel]]) {
      if (s[k] && !ok.pings(s[k], channel)) { if (body[k]) bad('Pick a role from the same server as the channel'); s[k] = null; }
    }
  }
  if (s.live && !was.live && !env.DISCORD_BOT_TOKEN) bad('The bot isn’t connected');
  if (s.live) {
    if (s.crosswordOn && !s.crosswordChannel && !s.channel) bad('Pick a channel for today’s crossword, or switch it off');
    if (s.resultsOn && !s.channel) bad('Pick a channel for the crossword results, or switch them off');
    if (s.wordleOn && !s.wordleChannel && !s.channel) bad('Pick a channel for the Kana Wordle results, or switch them off');
  }
  await saveSettings(env, s);
  return overview(env);
}

async function putStatus(env, body) {
  const r = await env.DB.prepare("SELECT value FROM discord_bot WHERE key = 'status'").first();
  let was = {}; try { was = (r && JSON.parse(r.value)) || {}; } catch { /* start over */ }
  const long = (l) => typeof l === 'string' && [...l.trim()].length > 128;
  const { lines, dates } = body;
  if (lines !== undefined && !Array.isArray(lines)) bad('Lines have to be a list');
  if (dates !== undefined && !Array.isArray(dates)) bad('Dates have to be a list');
  if (lines?.some(long) || dates?.some((x) => long(x?.text))) bad('Each line can be up to 128 characters');
  if (lines && cleanLines(lines).length > LINES_MAX) bad(`Up to ${LINES_MAX} lines`);
  if (dates) {
    if (dates.length > DATES_MAX) bad(`Up to ${DATES_MAX} special dates`);
    if (dates.some((x) => !validDate(String(x?.when)))) bad('One of the dates doesn’t exist');
    if (dates.some((x) => !cleanLines([x.text]).length)) bad('Every special date needs a line. To stop showing one, turn it off');
    if (new Set(dates.map((x) => x.when)).size < dates.length) bad('Two special dates are on the same day');
  }
  const on = typeof body.on === 'boolean' ? body.on : was.on !== false;
  await putBot(env, 'status', { ...(lines || dates ? change(was, { lines, dates }, chicagoDate()) : was), on });
  return overview(env);
}

async function readMessage(env, body, was) {
  const v = { ...(was ? shown(was) : { on: true, repeat: 'weekly', days: '', date: null, role: null, card: null }), ...body };
  const text = typeof v.text === 'string' ? v.text.trim() : '';
  const m = { name: String(v.name || '').trim().slice(0, 60), text, card: v.card || null, channel: v.channel, role: v.role || null, repeat: v.repeat, days: '', date: null, time: v.time, on: v.on === true };
  if (!text && !m.card) bad('Write the message, or pick a card');
  if (m.card && !Object.prototype.hasOwnProperty.call(CARDS, m.card)) bad('Pick a card from the list');
  const [odd] = unknownInserts(text);
  if (odd !== undefined) bad(`There’s no live data called {{${odd.slice(0, 40)}}}. Pick one from the list`);
  if (text.length + (m.role ? 30 : 0) > TEXT_MAX) bad(`A message can be up to ${TEXT_MAX} characters`);
  if (!m.channel) bad('Pick a channel');
  if (!m.name) m.name = (text.split('\n')[0].replace(/\{\{[^{}]*\}\}/g, '…') || CARDS[m.card].label).slice(0, 40);
  if (!REPEATS.includes(m.repeat)) bad('Pick how often it’s sent');
  if (!TIME.test(m.time || '')) bad('Pick a time that ends in 0 or 5');
  if (m.repeat === 'weekly') { m.days = [...new Set(String(v.days || '').match(/[0-6]/g) || [])].sort().join(''); if (!m.days) bad('Pick at least one day'); }
  if (m.repeat === 'once') { if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date || '') || Number.isNaN(Date.parse(v.date)) || new Date(v.date).toISOString().slice(0, 10) !== v.date) bad('Pick a date'); m.date = v.date; }
  // Only what's new is checked with Discord, so switching one off always works
  if (!was || m.channel !== was.channel || (m.role && m.role !== was.role)) { const ok = await known(env); ok.channel(m.channel); if (m.role && !ok.pings(m.role, m.channel)) bad('Pick a role from the same server as the channel'); }
  const next = nextTime(m, Date.now());
  if (m.on && !next) bad('That time has already passed');
  return { ...m, next: m.on ? iso(next) : null };
}
async function saveMessage(env, id, body) {
  const was = id ? await env.DB.prepare('SELECT * FROM bot_messages WHERE id = ?').bind(id).first() : null;
  if (id && !was) throw new HttpError(404, 'That message is gone');
  if (!id && (await env.DB.prepare('SELECT COUNT(*) AS n FROM bot_messages').first()).n >= MESSAGES_MAX) bad(`Up to ${MESSAGES_MAX} scheduled messages`);
  const m = await readMessage(env, body, was);
  const values = [m.name, m.text, m.card, m.channel, m.role, m.repeat, m.days, m.date, m.time, m.on ? 1 : 0, m.next, new Date().toISOString()];
  if (was) await env.DB.prepare('UPDATE bot_messages SET name = ?, text = ?, card = ?, channel = ?, role = ?, repeat = ?, days = ?, date = ?, time = ?, is_on = ?, next_at = ?, updated_at = ?, note = NULL WHERE id = ?').bind(...values, id).run();
  else await env.DB.prepare('INSERT INTO bot_messages (name, text, card, channel, role, repeat, days, date, time, is_on, next_at, updated_at, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(...values, crypto.randomUUID()).run();
  return overview(env);
}

async function preview(env, post) {
  const s = await botSettings(env);
  if (post === 'crossword') return { message: await buildAnnouncement(env, chicagoDate(), null), none: 'The site has no crossword for today, so nothing would be posted.' };
  const apart = Boolean(s.wordleChannel && s.wordleChannel !== s.channel);
  const games = post === 'wordle' ? ['wordle'] : Object.keys(GAMES).filter((g) => (g === 'wordle' ? s.wordleOn && !apart : true));
  const day = addDays(chicagoDate(), -1), built = await buildPost(env, day, games);
  const few = built && built.players < s.minPlayers ? `This one doesn’t get posted: ${tooFew(built.players, 'played', s.minPlayers)}.` : null;
  const { results } = built ? await env.DB.prepare('SELECT hash, png FROM bot_pictures WHERE day = ?').bind(day).all() : { results: [] };
  const hash = results.length && built.card ? await resultsHash(built.card) : null, png = results.find((r) => r.hash === hash)?.png;
  if (png) return { message: { content: `Daily results for ${dayLabel(day)}`, embeds: built.extras, components: boardButton() }, image: `data:image/png;base64,${png}`, few };
  return { message: built ? built.message : null, picture: Boolean(built), few, none: 'Nobody on the leaderboard played yesterday, so nothing would be posted.' };
}

// The same checks and the same filling-in as the real thing, with the data as it is now
async function tryMessage(env, body) {
  const was = body.id ? await env.DB.prepare('SELECT * FROM bot_messages WHERE id = ?').bind(String(body.id)).first() : null;
  const m = await readMessage(env, body, was);
  const { message, problem } = await outgoing(env, m, Date.now(), true);
  return { message, role: m.role, problem, next: m.next };
}

export async function botAdmin(env, method, a, b, body, url) {
  if (method === 'GET' && !a) return overview(env);
  if (method === 'GET' && a === 'preview' && !b) return preview(env, url.searchParams.get('post'));
  if (method === 'PUT' && a === 'settings' && !b) return putSettings(env, await body());
  if (method === 'PUT' && a === 'status' && !b) return putStatus(env, await body());
  if (method === 'POST' && a === 'try' && !b) return tryMessage(env, await body());
  if (a === 'messages') {
    if (method === 'POST' && !b) return saveMessage(env, null, await body());
    if (method === 'PATCH' && b) return saveMessage(env, b, await body());
    if (method === 'DELETE' && b) { await env.DB.prepare('DELETE FROM bot_messages WHERE id = ?').bind(b).run(); return overview(env); }
  }
  throw new HttpError(404, 'Not found');
}
