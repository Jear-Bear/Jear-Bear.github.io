// The smallest number of players a post with results in it needs (Bot tab, "Post results only if…").

import test from 'node:test';
import assert from 'node:assert/strict';
import { world as plain, player, solve, cron, CHANNEL, WORDLE_CHANNEL } from './helpers.mjs';

const { default: app } = await import('../src/index.js');
const { saveSettings, botSettings } = await import('../src/bot-daily.js');
const { fill } = await import('../src/bot-data.js');
const { leaderboard } = await import('../src/bot.js');
const { chicagoDate } = await import('../src/board.js');
const { addDays } = await import('../../../scripts/crossword/streak.js');
const { botAdmin } = await import('../src/bot-admin.js');
const NINE = '2026-12-29T15:05:00Z', TEN = '2026-12-29T16:05:00Z', DAY = '2026-12-28', NOW = Date.parse(NINE);
const world = () => { const w = plain(); delete w.env.DISCORD_MIN_PLAYERS; return w; };          // as it really is: 3 until it's changed
const people = (env, n, id = `${DAY}-beginner-mini`) => Array.from({ length: n }, (_, i) => { const p = player(env, { name: `Player${i}` }); solve(env, p, id); return p; });
const rows = (env) => env.DB.raw.prepare('SELECT kind, day, skipped, message_id FROM discord_posts ORDER BY kind').all().map((r) => ({ ...r }));
const live = (env, more = {}) => saveSettings(env, { live: true, channel: CHANNEL, crosswordOn: false, ...more });

test('the webhook’s post: 2 people is too few, 3 is enough, and the day is decided once', async () => {
  const w = world(); people(w.env, 2);
  await cron(app, w.env, NINE);
  assert.equal(w.posts().length, 0);
  assert.deepEqual(rows(w.env), [{ kind: 'daily', day: DAY, skipped: '2/3', message_id: null }]);
  people(w.env, 0); const late = player(w.env, { name: 'Late' }); solve(w.env, late, `${DAY}-beginner-mini`);
  await cron(app, w.env, TEN);
  assert.equal(w.posts().length, 0, 'not an hour later either');

  const x = world(); people(x.env, 3);
  await cron(app, x.env, NINE);
  assert.equal(x.posts().length, 1);
  assert.equal(rows(x.env)[0].skipped, null);
});

test('one person with several puzzles is one person, and someone off the leaderboard is nobody', async () => {
  const w = world(); const [a] = people(w.env, 2);
  for (const id of [`${DAY}-beginner-daily`, `wordle-${DAY}-mixed-4`]) solve(w.env, a, id);
  const off = player(w.env, { name: 'Off' }); solve(w.env, off, `${DAY}-beginner-mini`);
  w.env.DB.raw.prepare('UPDATE board_profiles SET opt_in = 0 WHERE user_id = ?').run(off);
  await cron(app, w.env, NINE);
  assert.deepEqual([w.posts().length, rows(w.env)[0].skipped], [0, '2/3']);
});

test('the points of a day that’s left out are the same as if it was posted', async () => {
  const pts = async (min) => { const w = plain(); w.env.DISCORD_MIN_PLAYERS = min; people(w.env, 2); await cron(app, w.env, NINE); await cron(app, w.env, TEN); return [w.posts().length, w.env.DB.raw.prepare('SELECT points FROM game_results ORDER BY points').all().map((r) => r.points)]; };
  const [sent, a] = await pts('1'), [none, b] = await pts('3');
  assert.deepEqual([sent, none], [1, 0]);
  assert.deepEqual(a, b);
});

test('the bot’s own posts: each channel counts its own players, and today’s crossword still goes out', async () => {
  const w = world(); await live(w.env, { crosswordOn: true, wordleChannel: WORDLE_CHANNEL });
  people(w.env, 3); people(w.env, 1, `wordle-${DAY}-mixed-4`);
  await cron(app, w.env, NINE);
  assert.equal(w.posts().length, 2);
  assert.ok(w.posts().every((c) => !c.key.includes(WORDLE_CHANNEL)));
  assert.equal(rows(w.env).find((r) => r.kind === 'daily-wordle').skipped, '1/3');
  assert.match(w.posts()[1].body.content, /crossword is up/);
});

test('nobody played: nothing goes out, and the dashboard can say so', async () => {
  const w = world(); await cron(app, w.env, NINE);
  assert.deepEqual([w.posts().length, rows(w.env)[0].skipped], [0, '0/3']);
  const d = await botAdmin(w.env, 'GET', '', '', null, new URL('https://x/'));
  assert.equal(d.posts[0].skipped, '0/3');
});

test('scheduled messages with results or points in them follow it, others don’t', async () => {
  const w = world(); people(w.env, 2);
  const why = async (text, card = null) => (await fill(w.env, { text, card, channel: CHANNEL }, NOW)).missing;
  assert.deepEqual(await why('', 'results'), ['only 2 people played the day before, and the minimum is 3']);
  assert.deepEqual(await why('{{yesterday_players}} played, {{yesterday_solves}} solves'), ['only 2 people played the day before, and the minimum is 3']);
  assert.deepEqual(await why('{{week_top3}}'), ['only 2 people have points for this week, and the minimum is 3']);
  assert.deepEqual(await why('', 'month'), ['only 2 people have points for this month, and the minimum is 3']);
  assert.deepEqual(await why('{{crossword_theme}} {{date}}', 'crossword'), []);
  people(w.env, 1);
  assert.deepEqual(await why('{{week_leader}}', 'results'), []);
});

test('the setting: a whole number from 1 to 50, and nothing else changes', async () => {
  const w = world(); await live(w.env);
  const put = (minPlayers) => botAdmin(w.env, 'PUT', 'settings', '', async () => ({ minPlayers }), new URL('https://x/'));
  assert.equal((await botSettings(w.env)).minPlayers, 3);
  assert.equal((await put(5)).settings.minPlayers, 5);
  for (const v of [0, 51, 2.5, '4', null]) await assert.rejects(put(v), /from 1 to 50/);
  const s = await botSettings(w.env);
  assert.deepEqual([s.minPlayers, s.live, s.channel], [5, true, CHANNEL]);
});

test('commands always answer, and the previews say when a post wouldn’t go out', async () => {
  const w = world(); people(w.env, 1); people(w.env, 1, '2026-12-29-beginner-mini');
  const board = await leaderboard(w.env, { game: 'all', period: 'today', scope: 'everyone' }, '2026-12-29');
  assert.match(board.content, /1 player so far/);
  const yesterday = addDays(chicagoDate(), -1); people(w.env, 1, `${yesterday}-beginner-mini`);
  const r = await botAdmin(w.env, 'GET', 'preview', '', null, new URL('https://x/?post=results'));
  assert.match(r.few, /only \d (person|people) played, and the minimum is 3/);
  assert.ok(r.message, 'the post is still shown');
});
