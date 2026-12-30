// The pictures in the bot's daily posts: when they're used, what's on them, and who isn't.
// Drawing them for real needs npm ci and the fonts, so those two tests are skipped without.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { world, player, solve, command, cron, CHANNEL, ROLE } from './helpers.mjs';

const { default: app } = await import('../src/index.js');
const { saveSettings, V2 } = await import('../src/bot-daily.js');
const { buildPost } = await import('../src/board.js');
const { savePicture, savedPicture, resultsAlt } = await import('../src/board-results.js');
const NINE = '2026-12-29T15:05:00Z', TEN = '2026-12-29T16:05:00Z', DAY = '2026-12-28';
const POST = `POST /channels/${CHANNEL}/messages`, PNG = Buffer.from('a picture').toString('base64'), BOTH = ['crossword', 'wordle'];
const live = (env, more = {}) => saveSettings(env, { live: true, channel: CHANNEL, ...more });
const mini = (env, name, seconds, more = {}) => { const id = player(env, { name, ...more }); solve(env, id, `${DAY}-beginner-mini`, { seconds }); return id; };
const wordle = (env, id, guesses, level = 'mixed-4') => { solve(env, id, `wordle-${DAY}-${level}`, { seconds: null, guesses, points: 20 }); env.DB.raw.prepare("UPDATE game_results SET pattern = ? WHERE user_id = ? AND game = 'wordle'").run([...Array(guesses - 1).fill('apna'), 'cccc'].join('|'), id); };
const save = async (env, games = BOTH) => savePicture(env, DAY, games, (await buildPost(env, DAY, games)).card, PNG);
const form = async (body) => ({ ...JSON.parse(body.get('payload_json')), file: Buffer.from(await body.get('files[0]').arrayBuffer()).toString() });

test('the crossword post: the picture, a clue from the grid in it, and three buttons', async () => {
  const w = world(); w.answers.picture = true; await live(w.env, { role: ROLE });
  await cron(app, w.env, NINE);
  const [{ key, body }] = w.posts();
  assert.equal(key, POST);
  assert.equal(body.flags, V2);
  assert.ok(!('content' in body) && !('embeds' in body), 'Discord refuses those in this layout');
  assert.deepEqual(body.allowed_mentions, { parse: [], roles: [ROLE] });
  const [text, gallery, clue, play, more] = body.components;
  assert.equal(text.content, `<@&${ROLE}> Today’s crossword is up!`);
  assert.equal(gallery.items[0].media.url, 'https://www.jareddesu.com/images/discord/crossword/2026-12-29.png');
  assert.match(gallery.items[0].description, /体と健康, Body & health.*9×9/);
  const first = JSON.parse(fs.readFileSync(new URL('../../../data/crossword/puzzles/2026-12-29.json', import.meta.url))).puzzles.find((p) => p.id === '2026-12-29-beginner-daily').clues.find((c) => c.dir === 'across');
  assert.equal(clue.content, `-# Warm-up from this grid: ${first.num} across, ${first.len} kana\n${first.clue}`);
  assert.deepEqual([play.components.map((b) => b.label), more.components.map((b) => b.label)], [['Play today’s crossword'], ['Kana Wordle', 'Leaderboards']]);
});

test('no crossword picture on the site: the post is an embed, as before', async () => {
  const w = world(); await live(w.env);
  await cron(app, w.env, NINE);
  assert.match(w.posts()[0].body.embeds[0].description, /体と健康[^]*Beginner daily, 1 across/);
  assert.equal(w.posts()[0].body.flags, undefined);
});

test('/crossword and its preview use the same layout', async () => {
  const w = world(); w.answers.picture = true;
  const r = (await command(app, w.env, 'crossword')).data;
  assert.equal(r.flags, V2 | 64);
  assert.equal(r.components[0].type, 12);
  const p = (await command(app, w.env, 'bot', [{ type: 1, name: 'preview', options: [{ name: 'post', value: 'crossword' }] }], { permissions: '32' })).data;
  assert.match(p.components[0].content, /^-# Preview.*No role is set/);
});

test('a scheduled message with the crossword card uses it too, with its own words and ping on top', async () => {
  const w = world(); w.answers.picture = true; await live(w.env, { crosswordOn: false, resultsOn: false, wordleOn: false });
  w.env.DB.raw.prepare("INSERT INTO bot_messages (id, name, text, card, channel, role, repeat, days, time, is_on, next_at, updated_at) VALUES ('m', 'Puzzle', 'New one: {{crossword_theme}}', 'crossword', ?, ?, 'daily', '', '09:05', 1, '2026-12-29T15:05:00.000Z', 'x')").run(CHANNEL, ROLE);
  await cron(app, w.env, NINE);
  const [{ body }] = w.posts();
  assert.deepEqual([body.flags, body.content, body.embeds], [V2, undefined, undefined]);
  assert.equal(body.components[0].content, `<@&${ROLE}> New one: Body & health · 体と健康`);
  assert.equal(body.components[1].type, 12);
});

test('the results go out with the card drawn for them, in place of the lists', async () => {
  const w = world(); mini(w.env, 'Aiko', 41); await live(w.env, { resultsRole: ROLE, crosswordOn: false }); await save(w.env);
  await cron(app, w.env, NINE); await cron(app, w.env, TEN);
  assert.equal(w.calls.length, 1, 'posted once, and nothing to add later');
  const m = await form(w.posts()[0].body);
  assert.deepEqual([m.content, m.embeds, m.file, m.allowed_mentions], [`<@&${ROLE}> Daily results for Mon, Dec 28`, [], 'a picture', { parse: [], roles: [ROLE] }]);
  assert.equal(m.components[0].components[0].label, 'Leaderboards');
  assert.match(m.attachments[0].description, /1\. Aiko, Beginner mini, 0:41/);
});

test('through the webhook too, without a button', async () => {
  const w = world(); mini(w.env, 'Aiko', 41); await save(w.env);
  await cron(app, w.env, NINE);
  const m = await form(w.posts()[0].body);
  assert.deepEqual([m.components, m.file], [undefined, 'a picture']);
});

test('no card yet: the lists go out as text, and the card takes their place an hour later', async () => {
  const w = world(); mini(w.env, 'Aiko', 41); await live(w.env, { crosswordOn: false });
  await cron(app, w.env, NINE);
  assert.match(w.posts()[0].body.embeds[0].fields[0].value, /Aiko 0:41/);
  await save(w.env); await cron(app, w.env, TEN);
  const patch = w.calls.find((c) => c.key.startsWith('PATCH'));
  assert.equal((await form(patch.body)).embeds.length, 0);
  assert.equal(w.posts().length, 1);
});

test('Discord refusing a picture, or a broken database row, never costs the post', async () => {
  const w = world(); mini(w.env, 'Aiko', 41); await save(w.env);
  const hook = 'POST /api/webhooks/123456/abc-DEF'; let first = true;
  w.answers[hook] = () => { if (first) { first = false; return new Response('{"message":"Invalid Form Body"}', { status: 400 }); } return Response.json({ id: '910000000000000009' }); };
  await cron(app, w.env, NINE);
  assert.deepEqual(w.posts().map((c) => c.key), [hook, hook]);
  assert.match(w.posts()[1].body.embeds[0].fields[0].value, /Aiko 0:41/);
  await cron(app, w.env, '2026-12-29T15:10:00Z');
  assert.equal(w.posts().length, 2, 'once');

  const x = world(); mini(x.env, 'Aiko', 41); await save(x.env);
  x.env.DB.raw.prepare("UPDATE bot_pictures SET png = 'not base64!'").run();
  await cron(app, x.env, NINE);
  assert.match(x.posts()[0].body.content, /1 player, 1 solve/);

  const y = world(); mini(y.env, 'Aiko', 41); y.env.DB.raw.exec('DROP TABLE bot_pictures');
  await cron(app, y.env, NINE);
  assert.match(y.posts()[0].body.content, /1 player, 1 solve/);
});

test('the crossword post falls back to the older layout if Discord refuses the new one', async () => {
  const w = world(); w.answers.picture = true; await live(w.env); let first = true;
  w.answers[POST] = () => { if (first) { first = false; return new Response('{}', { status: 400 }); } return Response.json({ id: '910000000000000009' }); };
  await cron(app, w.env, NINE);
  assert.deepEqual(w.posts().map((c) => Boolean(c.body.flags)), [true, false]);
  assert.match(w.posts()[1].body.content, /crossword is up/);
});

test('someone who isn’t on the leaderboard is never on it, even if they left after it was drawn', async () => {
  const w = world();
  mini(w.env, 'Aiko', 41);
  const hidden = mini(w.env, 'Secret', 12, { optIn: 0, discord: '700000000000000009' }); wordle(w.env, hidden, 2);
  const gone = mini(w.env, 'Leaver', 20);
  const { card } = await buildPost(w.env, DAY);
  assert.ok(!JSON.stringify(card).includes('Secret') && !resultsAlt(card).includes('Secret'));
  assert.deepEqual([card.players, card.mini.rows.map((r) => r.name), card.wordle], [2, ['Leaver', 'Aiko'], null]);
  await save(w.env); await live(w.env, { crosswordOn: false });
  w.env.DB.raw.prepare('UPDATE board_profiles SET opt_in = 0 WHERE user_id = ?').run(gone);
  await cron(app, w.env, NINE);
  assert.equal(typeof w.posts()[0].body.embeds, 'object', 'the old picture isn’t used');
  assert.ok(!JSON.stringify(w.posts()[0].body).includes('Leaver'));
});

test('the card: each person once, minis and full puzzles apart, and only the first few', async () => {
  const w = world(), ids = [];
  for (let i = 0; i < 14; i++) { const id = mini(w.env, `Player ${i}`, 40 + i); wordle(w.env, id, 2 + (i % 6)); ids.push(id); }
  solve(w.env, ids[5], `${DAY}-kanji-advanced-daily`, { seconds: 700, revealed: 2 });
  solve(w.env, ids[0], `${DAY}-mixed-mini`, { seconds: 30 });
  const { card } = await buildPost(w.env, DAY);
  assert.deepEqual(card.mini.rows.map((r) => [r.name, r.puzzle, r.time]), [['Player 0', 'Mixed mini', '0:30'], ['Player 1', 'Beginner mini', '0:41'], ['Player 2', 'Beginner mini', '0:42']]);
  assert.deepEqual([card.mini.more, card.daily.rows, card.daily.more], [11, [{ name: 'Player 5', avatarUrl: null, puzzle: 'Kanji advanced daily', time: '11:40', clean: false }], 0]);
  assert.deepEqual([card.players, card.wordle.tiles.length, card.wordle.more, card.wordle.tiles[0].score], [14, 4, 10, '2/8']);
});

test('old pictures are cleared, and one is only for its own day and games', async () => {
  const w = world(); mini(w.env, 'Aiko', 41);
  const { card } = await buildPost(w.env, DAY);
  w.env.DB.raw.prepare("INSERT INTO bot_pictures VALUES ('crossword', '2026-12-20', 'x', 'x', 'x')").run();
  await savePicture(w.env, DAY, BOTH, card, PNG);
  assert.equal(w.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM bot_pictures').get().n, 1);
  assert.equal(await savedPicture(w.env, DAY, ['crossword'], card), null);
  assert.equal(Buffer.from(await savedPicture(w.env, DAY, ['wordle', 'crossword'], card)).toString(), 'a picture');
});

const drawing = fs.existsSync(new URL('../node_modules/satori', import.meta.url)) && fs.existsSync(`${process.env.PICTURE_FONTS || `${process.env.HOME}/.cache/discord-pictures`}/ShipporiMincho-Bold.ttf`);
test('drawn for real: any day’s grid, and names of every kind', { skip: !drawing && 'needs npm ci and the fonts' }, async () => {
  const out = process.env.PICTURES_OUT, keep = (name, png) => { assert.equal(png.subarray(1, 4).toString(), 'PNG'); if (out) fs.writeFileSync(`${out}/${name}.png`, png); };
  const { crosswordPicture } = await import('../scripts/pictures/crossword.mjs');
  const { resultsPicture } = await import('../scripts/pictures/results.mjs');
  const f = JSON.parse(fs.readFileSync(new URL('../../../data/crossword/puzzles/2026-12-28.json', import.meta.url)));
  keep('long-theme', await crosswordPicture({ ...f, theme: { ja: 'インターネットとソーシャルメディア', en: 'The internet and social media, all of it' } }));
  keep('no-theme', await crosswordPicture({ ...f, theme: undefined }));
  assert.equal(await crosswordPicture({ date: '2026-12-28', puzzles: [] }), null);

  const one = world(); mini(one.env, 'Aiko', 41);
  keep('one-player', await resultsPicture((await buildPost(one.env, DAY)).card));
  const w = world();
  ['寿限無寿限無五劫の擦り切れ海砂利水魚の', 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW', 'a_very_long_discord_username_1234', '한국어 이름', 'emoji🔥fan', 'さくら', '髙橋﨑', 'x', 'Mina', 'yuki', 'ten', 'eleven'].forEach((name, i) => {
    const id = mini(w.env, name, 40 + i, { discord: `7000000000000001${10 + i}` }); wordle(w.env, id, 2 + (i % 7), i % 3 ? 'mixed-4' : 'beginner-5');
    if (i % 2) solve(w.env, id, `${DAY}-kanji-intermediate-daily`, { seconds: 4000 + i, revealed: i % 4 ? 1 : 0 });
  });
  keep('many-players', await resultsPicture((await buildPost(w.env, DAY)).card));
  const only = world(); wordle(only.env, player(only.env, { name: 'Mina' }), 8);
  keep('wordle-only', await resultsPicture((await buildPost(only.env, DAY)).card));
});

test('the nightly run draws what’s needed once, and its log has no names', { skip: !drawing && 'needs npm ci and the fonts' }, async (t) => {
  const { results } = await import('../scripts/pictures/run.mjs');
  const w = world(), said = [];
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-29T07:20:00Z') });
  t.mock.method(console, 'log', (...a) => said.push(a.join(' ')));
  await results(w.env);
  mini(w.env, 'Aiko', 41);
  await results(w.env); await results(w.env);
  assert.deepEqual(said, ['Nothing new to draw', 'Drew 2', 'Nothing new to draw']);
  await live(w.env, { crosswordOn: false }); await cron(app, w.env, NINE);
  assert.match((await form(w.posts()[0].body)).file, /PNG/);
});

test('the nightly run reaches the database over Cloudflare’s API', { skip: !drawing && 'needs npm ci' }, async (t) => {
  const { database } = await import('../scripts/pictures/run.mjs');
  const w = world(); mini(w.env, 'Aiko', 41);
  const env = { CLOUDFLARE_API_TOKEN: 'cf-token', CLOUDFLARE_ACCOUNT_ID: 'acc' }, had = { ...process.env };
  Object.assign(process.env, env); t.after(() => { for (const k of Object.keys(env)) had[k] === undefined ? delete process.env[k] : (process.env[k] = had[k]); });
  globalThis.fetch = async (url, { headers, body }) => {
    assert.equal(headers.Authorization, 'Bearer cf-token');
    if (url.endsWith('/accounts/acc/d1/database?name=sponsor-crm')) return Response.json({ success: true, result: [{ name: 'sponsor-crm-old', uuid: 'no' }, { name: 'sponsor-crm', uuid: 'yes' }] });
    assert.ok(url.endsWith('/accounts/acc/d1/database/yes/query'));
    const { sql, params } = JSON.parse(body);
    return Response.json({ success: true, result: [{ success: true, meta: {}, results: w.env.DB.raw.prepare(sql).all(...params) }] });
  };
  const DB = await database(), post = await buildPost({ DB }, DAY);
  assert.equal(post.card.mini.rows[0].name, 'Aiko');
  await savePicture({ DB }, DAY, BOTH, post.card, PNG);
  assert.ok(await savedPicture(w.env, DAY, BOTH, post.card), 'the Worker finds what the run saved');
  globalThis.fetch = async () => Response.json({ success: false, errors: [{ code: 10000, message: 'secret detail' }] }, { status: 403 });
  await assert.rejects(database(), { message: 'Cloudflare said 403 (10000)' });
});
