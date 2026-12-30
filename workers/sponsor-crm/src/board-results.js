// board-results.js — what the results card in the daily Discord post shows, as plain data. The card
// is drawn overnight by a GitHub workflow (scripts/pictures/, .github/workflows/discord-pictures.yml),
// because drawing takes more CPU than the free Workers plan gives, and kept in D1 (bot_pictures).
//
// Everything here comes from buildPost (board.js), whose rows are only people on the leaderboard.
// The picture is used only when its hash matches the data at posting time. So someone who left the
// leaderboard after it was drawn, or a result that came in late, means a new picture or none.

import crosswordGame from './board-crossword.js';
import wordleGame from './board-wordle.js';

const TOP = 3;
const LOOK = 1;                                      // raise it when the drawing changes, so old pictures aren't used
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Each person once, with their best result
function best(rows, compare) {
  const seen = new Set();
  return [...rows].sort(compare).filter((r) => !seen.has(r.user_id) && seen.add(r.user_id));
}

export function resultsCard({ day, label, rows, streak, fmtSeconds, displayName, avatarUrl }) {
  const who = (r) => ({ name: displayName(r), avatarUrl: avatarUrl(r) });
  const crosswords = (size) => {
    const list = best(rows.filter((r) => r.game === 'crossword' && r.puzzle_id.endsWith(`-${size}`)), crosswordGame.compare);
    return list.length ? { rows: list.slice(0, TOP).map((r) => ({ ...who(r), puzzle: cap(r.puzzle_id.slice(11).replace(/-/g, ' ')), time: fmtSeconds(r.seconds), clean: !r.revealed })), more: Math.max(0, list.length - TOP) } : null;
  };
  const mini = crosswords('mini'), daily = crosswords('daily');
  const words = best(rows.filter((r) => r.game === 'wordle'), wordleGame.compare), tiles = mini && daily ? 4 : 8;      // Discord shrinks very tall pictures
  return {
    day, label, players: new Set(rows.map((r) => r.user_id)).size, streak,
    mini, daily,
    wordle: words.length ? { tiles: words.slice(0, tiles).map((r) => ({ ...who(r), score: `${r.won ? r.guesses : 'X'}/8`, pattern: r.pattern ? String(r.pattern).split('|') : [] })), more: Math.max(0, words.length - tiles) } : null,
  };
}

// The same in words, for people who can't see the picture
export function resultsAlt(c) {
  const list = (title, x) => (x ? `${title}: ${x.rows.map((r, i) => `${i + 1}. ${r.name}, ${r.puzzle}, ${r.time}`).join('; ')}.` : '');
  return [`Results for ${c.label}, ${c.players} ${c.players === 1 ? 'player' : 'players'}.`, list('Fastest minis', c.mini), list('Fastest full crosswords', c.daily),
    c.wordle ? `Kana Wordle: ${c.wordle.tiles.map((t) => `${t.name} ${t.score}`).join(', ')}.` : ''].filter(Boolean).join(' ').slice(0, 1000);
}

export async function resultsHash(card) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([LOOK, card])));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Which games a picture covers: 'crossword', 'wordle' or both
const kind = (games) => [...games].sort().join('+');

export async function savedPicture(env, day, games, card) {
  const r = await env.DB.prepare('SELECT png FROM bot_pictures WHERE kind = ? AND day = ? AND hash = ?').bind(kind(games), day, await resultsHash(card)).first();
  return r ? Uint8Array.from(atob(r.png), (c) => c.charCodeAt(0)) : null;
}
// Only the last few days are kept: Discord has its own copy of what was posted
export async function savePicture(env, day, games, card, base64) {
  await env.DB.prepare('INSERT INTO bot_pictures (kind, day, hash, png, made_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(kind, day) DO UPDATE SET hash = excluded.hash, png = excluded.png, made_at = excluded.made_at')
    .bind(kind(games), day, await resultsHash(card), base64, new Date().toISOString()).run();
  await env.DB.prepare('DELETE FROM bot_pictures WHERE day < date(?, ?)').bind(day, '-3 days').run();
}
export async function pictureIsSaved(env, day, games, card) {
  return Boolean(await env.DB.prepare('SELECT 1 AS x FROM bot_pictures WHERE kind = ? AND day = ? AND hash = ?').bind(kind(games), day, await resultsHash(card)).first());
}
