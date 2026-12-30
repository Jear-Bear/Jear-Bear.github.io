// discord-pictures.js — /leaderboard and /mystats as picture cards (board-cards.js draws them).
//
// The text goes out at once, because Discord waits 3 seconds for an answer. The card is drawn
// after that and put on the same message. If drawing fails, or is stopped for using too much
// CPU, the text is simply still there. DISCORD_CARDS (wrangler.toml) turns the cards on.
//
// The numbers come from the same queries as the text. The trainers' levels are here only for
// someone who shares them on the site (board_stats); -1 there means they don't share their XP.

import { GAMES, streakOn, chicagoDate, dayLabel, fmtSeconds, displayName, avatarUrl } from './board.js';
import { standings, since, puzzleName, GAME, PERIOD, SCOPE } from './bot.js';
import { leaderboardCard, statsCard } from './board-cards.js';
import { rankOf } from '../../../scripts/study-progress.js';

const API = 'https://discord.com/api/v10';
const TRAINERS = { kanji: 'Kanji Trainer', kana: 'Kana Trainer', nandoku: 'Nandoku Trainer' };
const SHORT = { crossword: 'Crossword', wordle: 'Kana Wordle' };
const SHOWN = 10;

export async function leaderboardPicture(env, { game, period, scope }, today = chicagoDate()) {
  const rows = await standings(env, game === 'all' ? Object.keys(GAMES) : [game], period === 'today' ? today : since(period, today), today, scope);
  if (!rows.length) return null;
  const top = rows.slice(0, SHOWN);
  const { results } = await env.DB.prepare(`SELECT user_id, discord_id, discord_avatar FROM board_profiles WHERE user_id IN (${top.map(() => '?').join(',')})`).bind(...top.map((r) => r.id)).all();
  const pics = new Map(results.map((r) => [r.user_id, avatarUrl(r)]));
  return leaderboardCard({ title: GAME[game], period: PERIOD[period], scope: SCOPE[scope], rows: top.map((r) => ({ rank: r.rank, name: r.name, pts: r.pts, played: r.played, avatarUrl: pics.get(r.id) })), more: rows.length - top.length });
}

export async function statsPicture(env, discordId, today = chicagoDate()) {
  const p = await env.DB.prepare('SELECT * FROM board_profiles WHERE discord_id = ? AND opt_in = 1').bind(discordId).first();
  if (!p) return null;
  const all = Object.keys(GAMES);
  const { results } = await env.DB.prepare('SELECT * FROM game_results WHERE user_id = ? AND day = ? ORDER BY solved_at').bind(p.user_id, today).all();
  const { results: trained } = await env.DB.prepare('SELECT game, xp FROM board_stats WHERE user_id = ? AND xp > 0').bind(p.user_id).all();
  const points = await Promise.all(['week', 'month'].map(async (period) => {
    const rows = await standings(env, all, since(period, today), today, 'everyone');
    const me = rows.find((r) => r.id === p.user_id);
    return { label: PERIOD[period], pts: me ? me.pts : 0, rank: me ? me.rank : null, of: rows.length };
  }));
  return statsCard({
    name: displayName(p), avatarUrl: avatarUrl(p), day: dayLabel(today), points,
    streaks: await Promise.all(all.map(async (g) => ({ label: SHORT[g] || GAMES[g].label || g, days: await streakOn(env, g, p.user_id, today, Boolean(GAMES[g].streakWonOnly), 400) }))),
    levels: Object.keys(TRAINERS).flatMap((g) => { const t = trained.find((x) => x.game === g); return t ? [{ label: TRAINERS[g], level: rankOf(t.xp).level }] : []; }),
    today: results.map((r) => ({ label: `${SHORT[r.game] || r.game} · ${puzzleName(r.puzzle_id)}`, pts: r.points, clean: r.game !== 'wordle' && !r.revealed, value: r.game === 'wordle' ? `${r.won ? r.guesses : 'X'}/8` : `${fmtSeconds(r.seconds)}${r.revealed ? '' : ' ★'}` })),
  });
}

// Puts the card on the reply to `msg` (an interaction). keep: the text's embeds to leave under it.
export function addCard(env, ctx, msg, draw, keep) {
  if (env.DISCORD_CARDS !== 'on' || !ctx || !/^\d{5,25}$/.test(String(msg.application_id || '')) || !/^[\w.-]{20,400}$/.test(String(msg.token || ''))) return;
  ctx.waitUntil((async () => {
    const card = await draw();
    if (!card) return;
    const edit = () => {
      const form = new FormData();
      form.append('payload_json', JSON.stringify({ embeds: keep, attachments: [{ id: 0, filename: 'card.png', description: card.alt }], allowed_mentions: { parse: [] } }));
      form.append('files[0]', new Blob([card.png], { type: 'image/png' }), 'card.png');
      return fetch(`${API}/webhooks/${msg.application_id}/${msg.token}/messages/@original`, { method: 'PATCH', body: form });
    };
    let res = await edit();
    if (res.status === 404) { await new Promise((r) => setTimeout(r, 1500)); res = await edit(); }     // the reply isn't up yet
    if (!res.ok) console.error('Adding the card failed', res.status);
  })().catch((err) => console.error('Drawing the card failed', err && err.message)));
}
