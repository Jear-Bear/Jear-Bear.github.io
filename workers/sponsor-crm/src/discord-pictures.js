// discord-pictures.js — /leaderboard and /mystats as picture cards. This part gathers what goes on
// one; card-room.js draws it (player-card.js) and puts it on the reply.
//
// Discord is told at once that an answer is coming, the card is drawn, and the reply becomes the
// card. If anything about that fails, the reply becomes the same text as before. DISCORD_CARDS
// (wrangler.toml) turns the cards off.
//
// The numbers come from the same queries as the text. Pictures and banners are the ones from
// someone's own jareddesu.com profile, only while it's on and they aren't held after reports;
// otherwise it's their Discord picture and one of the site's patterns.

import { GAMES, streakOn, chicagoDate, dayLabel, shortDay, fmtSeconds, displayName, avatarUrl } from './board.js';
import { standings, myPoints, since, puzzleName, PERIOD } from './bot.js';
import { levelOf } from './levels.js';

const API = 'https://discord.com/api/v10';
const SHOWN = 10, PATIENCE = 20000;
const TITLE = { today: '今日の順位', week: '今週の順位', month: '今月の順位' };
const WHICH = { crossword: 'crossword', wordle: 'Kana Wordle', all: 'every daily' };
const nf = new Intl.NumberFormat('en');
const count = (n, one) => `${nf.format(n)} ${n === 1 ? one : `${one}s`}`;
export const cardsOn = (env) => Boolean(env.CARDS) && env.DISCORD_CARDS !== 'off';

// --- a player's own look ------------------------------------------------------------------------------
const HEX = /^#[0-9a-f]{6}$/i;
const ACCENTS = { sumi: '#95483f', ai: '#12355c', sakura: '#b2536f', matcha: '#48662a', yuyake: '#a43a20', fuji: '#55448c', yuki: '#3b4a57' };      // look.js accentOf
const mix = (a, b, t) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('')}`;
function lookOf(p) {
  // Off, or its pictures held after reports: nothing of the profile shows
  const open = p.profile_on === 1 && p.profile_games != null && !p.site_hidden && !p.pics_held;
  const discord = avatarUrl(p), pattern = open && /^p:\w+$/.test(p.banner || '') ? p.banner : null;
  let accent = null;
  try { const l = pattern && JSON.parse(p.look); if (l) accent = HEX.test(l.accent || '') ? l.accent : ACCENTS[l.id] || null; } catch { /* no theme */ }
  return {
    face: open && p.avatar ? { media: p.avatar } : discord ? { url: discord.replace(/size=\d+$/, 'size=256') } : null,
    banner: pattern || (open && p.banner ? { media: p.banner } : null),
    ...(accent ? { colors: [mix(accent, '#1f1c18', 0.2), mix(accent, '#ffffff', 0.55)] } : {}),
  };
}
async function people(env, ids) {
  const marks = ids.map(() => '?').join(',');
  const [{ results: who }, { results: sums }] = await Promise.all([
    env.DB.prepare(`SELECT * FROM board_profiles WHERE user_id IN (${marks})`).bind(...ids).all(),
    env.DB.prepare(`SELECT user_id, SUM(points) AS pts FROM game_results WHERE user_id IN (${marks}) GROUP BY user_id`).bind(...ids).all(),
  ]);
  const total = new Map(sums.map((s) => [s.user_id, s.pts || 0]));
  return new Map(who.map((p) => [p.user_id, { ...lookOf(p), total: total.get(p.user_id) || 0 }]));
}
const result = (r) => (r.game === 'wordle' ? `Kana Wordle ${r.won ? r.guesses : 'X'}/8` : `${puzzleName(r.puzzle_id)} ${fmtSeconds(r.seconds)}`);

// --- the cards --------------------------------------------------------------------------------------------
export async function leaderboardPicture(env, { game, period, scope }, today = chicagoDate()) {
  const games = game === 'all' ? Object.keys(GAMES) : [game], from = period === 'today' ? today : since(period, today);
  const rows = await standings(env, games, from, today, scope);
  if (!rows.length) return null;
  const top = rows.slice(0, SHOWN), ids = top.map((r) => r.id), who = await people(env, ids), did = new Map();
  if (period === 'today') {
    const { results } = await env.DB.prepare(`SELECT * FROM game_results WHERE day = ? AND game IN (${games.map(() => '?').join(',')}) AND user_id IN (${ids.map(() => '?').join(',')}) ORDER BY points DESC, seconds`).bind(today, ...games, ...ids).all();
    results.forEach((r) => did.set(r.user_id, [...(did.get(r.user_id) || []), r]));
  }
  const note = (id) => { const d = did.get(id); return d ? `${result(d[0])}${d.length > 1 ? `, and ${d.length - 1} more` : ''}` : `Level ${levelOf(who.get(id).total).level}`; };
  const day = `${period === 'today' ? dayLabel(today) : from === today ? shortDay(today) : `${shortDay(from)} to ${shortDay(today)}`}, ${WHICH[game]}`;
  return {
    kind: 'board', title: TITLE[period], day, right: [count(rows.length, 'player'), ...(scope === 'everyone' ? ['every server'] : [])], more: rows.length - top.length,
    rows: top.map((r) => { const { total, ...look } = who.get(r.id); return { id: r.id, name: r.name, rank: r.rank, note: note(r.id), value: nf.format(r.pts), unit: r.pts === 1 ? 'point' : 'points', ...look }; }),
    alt: `${PERIOD[period]}, ${day}. ${top.map((r) => `${r.rank}. ${r.name}, ${count(r.pts, 'point')}`).join('. ')}.`.slice(0, 1024),
  };
}

export async function statsPicture(env, discordId, today = chicagoDate()) {
  const p = await env.DB.prepare('SELECT * FROM board_profiles WHERE discord_id = ?').bind(discordId).first();
  if (!p) return null;
  const all = Object.keys(GAMES), { total, ...look } = (await people(env, [p.user_id])).get(p.user_id), lv = levelOf(total);
  // A place on the leaderboard only for someone who's on it
  const place = p.opt_in ? (await standings(env, all, '2000-01-01', today, p.discord_member ? 'server' : 'everyone')).find((r) => r.id === p.user_id) : null;
  const [week, month] = await Promise.all(['week', 'month'].map((x) => myPoints(env, p, all, x, today)));
  const streaks = await Promise.all(all.map((g) => streakOn(env, g, p.user_id, today, Boolean(GAMES[g].streakWonOnly), 400)));
  const facts = [['This week', count(week.pts || 0, 'point')], ['This month', count(month.pts || 0, 'point')], ...all.map((g, i) => [g === 'wordle' ? 'Wordle streak' : 'Crossword streak', count(streaks[i], 'day')])];
  const { results } = await env.DB.prepare('SELECT * FROM game_results WHERE user_id = ? AND day = ? ORDER BY solved_at').bind(p.user_id, today).all();
  const said = results.slice(0, 4).map((r) => `${result(r)}${r.game !== 'wordle' && !r.revealed ? ' ✨' : ''}`).join(' · ') + (results.length > 4 ? `, and ${results.length - 4} more` : '');
  const left = `${count(lv.need - lv.into, 'point')} to level ${lv.level + 1}`, name = displayName(p);
  return {
    kind: 'stats', player: { id: p.user_id, name, level: lv.level, rank: place ? place.rank : null, points: total, into: lv.into, need: lv.need, note: left, ...look }, facts,
    text: said ? `-# Today: ${said}` : '-# Nothing finished yet today',
    alt: `${name}, level ${lv.level}${place ? `, rank ${place.rank}` : ''}, ${left}. ${facts.map(([a, b]) => `${a}: ${b}`).join('. ')}.`.slice(0, 1024),
  };
}

// --- answering -----------------------------------------------------------------------------------------------
// Changes the reply to an interaction. files: FormData instead of JSON
export async function editReply({ app, token }, data, png) {
  const payload = JSON.stringify({ ...data, allowed_mentions: { parse: [] } });
  const send = () => {
    if (!png) return fetch(`${API}/webhooks/${app}/${token}/messages/@original`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: payload });
    const form = new FormData();
    form.append('payload_json', payload);
    form.append('files[0]', new Blob([png], { type: 'image/png' }), 'card.png');
    return fetch(`${API}/webhooks/${app}/${token}/messages/@original`, { method: 'PATCH', body: form });
  };
  let res = await send();
  if (res.status === 404) { await new Promise((r) => setTimeout(r, 1000)); res = await send(); }     // Discord hasn't put the reply up yet
  return res.ok;
}

// Draws make()'s card onto the reply to `msg`, or puts `text` there. → false: answer with the text now
export function answerWithCard(env, ctx, msg, make, text) {
  const reply = { app: String(msg.application_id || ''), token: String(msg.token || '') };
  if (!cardsOn(env) || !ctx || !text.embeds || !/^\d{5,25}$/.test(reply.app) || !/^[\w.-]{20,400}$/.test(reply.token)) return false;
  ctx.waitUntil((async () => {
    let ok = false;
    try {
      const card = await make();
      if (card) {
        const room = env.CARDS.get(env.CARDS.idFromName('cards'));
        const res = await room.fetch('https://cards.invalid/draw', { method: 'POST', body: JSON.stringify({ card, reply, components: text.components || [] }), signal: AbortSignal.timeout(PATIENCE) });
        ok = res.ok && (await res.json()).ok === true;
      }
    } catch (err) { console.error('Drawing the card failed', err && err.message); }
    if (!ok) await editReply(reply, text);
  })().catch((err) => console.error('Discord reply', err && err.message)));
  return true;
}
