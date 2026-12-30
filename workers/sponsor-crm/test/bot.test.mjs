// The Discord bot (src/bot.js, src/bot-daily.js) and the morning post it takes over (src/board.js).
//   npm test        needs Node 22.15 or later and nothing installed; reaches nothing real

import test from 'node:test';
import assert from 'node:assert/strict';
import { world, player, solve, command, cron, GUILD, OWNER, CHANNEL, ROLE, WORDLE_CHANNEL } from './helpers.mjs';

const { default: app } = await import('../src/index.js');
const { checkMembers, saveSettings } = await import('../src/bot-daily.js');
const { leaderboard, myStats } = await import('../src/bot.js');
const { deletePlus } = await import('../src/plus.js');
const { COMMANDS, lookup, connect } = await import('../scripts/discord-bot.mjs');

const NINE = '2026-12-29T15:05:00Z';         // 9:05 in Chicago
const TEN = '2026-12-29T16:05:00Z';
const BOT_POST = `POST /channels/${CHANNEL}/messages`;
const HOOK_POST = 'POST /api/webhooks/123456/abc-DEF';
const ADMIN = { permissions: '32' };
const sub = (name, options = []) => [{ type: 1, name, options }];
const opt = (o) => Object.entries(o).map(([name, value]) => ({ name, value }));
const live = (env, more = {}) => saveSettings(env, { live: true, channel: CHANNEL, role: ROLE, ...more });
const keys = (w) => w.posts().map((c) => c.key);
const yesterday = (env) => { const a = player(env, { name: 'Aiko', discord: '700000000000000001', member: 1 }); solve(env, a, '2026-12-28-beginner-mini'); return a; };

test('test mode is the default: the bot posts nothing and the webhook works as before', async () => {
  const w = world(); yesterday(w.env);
  await cron(app, w.env, NINE);
  assert.deepEqual(keys(w), [HOOK_POST]);
  assert.equal(w.posts()[0].auth, null);
  assert.match(w.posts()[0].body.content, /Daily results for Mon, Dec 28 · 1 player, 1 solve/);
});

test('live: results and today’s crossword go out as the bot, never through the webhook', async () => {
  const w = world(); yesterday(w.env); await live(w.env);
  await cron(app, w.env, NINE);
  assert.deepEqual(keys(w), [BOT_POST, BOT_POST]);
  const [results, today] = w.posts();
  assert.ok(w.calls.every((c) => c.auth === 'Bot test-token'));
  assert.deepEqual(results.body.allowed_mentions, { parse: [] });
  assert.equal(today.body.content, `<@&${ROLE}> Today’s crossword is up!`);
  assert.deepEqual(today.body.allowed_mentions, { parse: [], roles: [ROLE] });
  assert.match(today.body.embeds[0].description, /\*\*Body & health\*\* · 体と健康/);
  assert.match(today.body.embeds[0].description, /Warm-up/);
  assert.ok(w.calls.some((c) => c.key === `PATCH /channels/${CHANNEL}/messages/910000000000000009`), 'the picture is added to the bot’s post');
});

test('nothing goes out twice: a second run, or a switch right after the webhook posted', async () => {
  const w = world(); yesterday(w.env); await live(w.env);
  await cron(app, w.env, NINE); await cron(app, w.env, TEN);
  assert.equal(w.posts().length, 2);

  const x = world(); yesterday(x.env);
  await cron(app, x.env, NINE); await live(x.env); await cron(app, x.env, TEN);
  assert.deepEqual(keys(x), [HOOK_POST, BOT_POST]);
  assert.match(x.posts()[1].body.content, /crossword is up/);
});

test('two runs at the same moment send one announcement', async () => {
  const w = world(); await live(w.env);
  await Promise.all([cron(app, w.env, NINE), cron(app, w.env, NINE)]);
  assert.equal(w.posts().length, 1);
});

test('the podium points are still added when the bot sends the results', async () => {
  const w = world(); const a = yesterday(w.env); await live(w.env);
  await cron(app, w.env, NINE);
  assert.equal(w.env.DB.raw.prepare('SELECT points FROM game_results WHERE user_id = ?').get(a).points, 18);
});

test('outside the posting time nothing is sent', async () => {
  const w = world(); yesterday(w.env); await live(w.env);
  await cron(app, w.env, '2026-12-29T14:05:00Z');
  assert.equal(w.calls.length, 0);
});

test('Discord says no: the next run tries again, and /bot status says what went wrong', async () => {
  const w = world(); await live(w.env);
  w.answers[BOT_POST] = new Response('{}', { status: 403 });
  await cron(app, w.env, NINE);
  assert.match((await command(app, w.env, 'bot', sub('status'), ADMIN)).data.content, /Couldn’t post today’s crossword \\\(403\)|Couldn’t post today’s crossword/);
  delete w.answers[BOT_POST];
  await cron(app, w.env, TEN);
  assert.equal(w.posts().length, 2);
});

test('a send that may have gone through isn’t repeated, since it pings', async () => {
  const w = world(); await live(w.env);
  w.answers[BOT_POST] = () => { throw new Error('connection lost'); };
  await cron(app, w.env, NINE);
  delete w.answers[BOT_POST];
  await cron(app, w.env, TEN);
  assert.equal(w.posts().length, 1);
});

test('no crossword on the site: no announcement', async () => {
  const w = world(); await live(w.env); w.answers.noPuzzle = true;
  await cron(app, w.env, NINE);
  assert.equal(w.posts().length, 0);
});

test('a failed picture doesn’t hold up the announcement', async () => {
  const w = world(); yesterday(w.env); await live(w.env);
  globalThis.fakePicture = () => { assert.equal(w.posts().length, 2); throw new Error('out of CPU'); };
  await cron(app, w.env, NINE);
  delete globalThis.fakePicture;
  assert.equal(w.posts().length, 2);
});

test('Kana Wordle results can go to their own channel', async () => {
  const w = world(); const a = yesterday(w.env); solve(w.env, a, 'wordle-2026-12-28-mixed-4', { seconds: null, guesses: 3, points: 25 });
  await live(w.env, { wordleChannel: WORDLE_CHANNEL });
  await cron(app, w.env, NINE);
  assert.deepEqual(keys(w), [BOT_POST, `POST /channels/${WORDLE_CHANNEL}/messages`, BOT_POST]);
});

test('without a token the bot is off, even if it was left on', async () => {
  const w = world({ token: '' }); yesterday(w.env); await live(w.env);
  await cron(app, w.env, NINE);
  assert.deepEqual(keys(w), [HOOK_POST]);
});

test('requests need Discord’s signature, a fresh one', async () => {
  const w = world();
  assert.equal((await command(app, w.env, 'crossword', [], { type: 1 })).type, 1);
  assert.equal((await command(app, w.env, 'crossword', [], { sign: false })).status, 401);
  assert.equal((await command(app, w.env, 'crossword', [], { at: Date.now() - 600000 })).status, 401);
  w.env.DISCORD_BOT_PUBLIC_KEY = '';
  assert.equal((await command(app, w.env, 'crossword')).status, 401);
});

test('it answers only in Jared’s server', async () => {
  const w = world(); yesterday(w.env);
  const r = await command(app, w.env, 'leaderboard', opt({ scope: 'everyone' }), { guild: '900000000000000099' });
  assert.match(r.data.content, /only works in Jared’s server/);
});

test('in DMs, before it’s in any server, it answers its owner and nobody else', async () => {
  const w = world(); w.env.DISCORD_BOT_GUILD_ID = ''; yesterday(w.env);
  const ask = (name, o = [], user = OWNER) => command(app, w.env, name, o, { dm: true, user }).then((r) => r.data);
  assert.match((await ask('leaderboard', opt({ period: 'month' }))).content, /everyone/);
  assert.equal((await ask('leaderboard')).flags, undefined);
  assert.match((await ask('mystats')).content, /^Link your jareddesu.com account/);
  assert.ok((await ask('crossword')).embeds || (await ask('crossword')).content);
  assert.match((await ask('bot', sub('status'))).content, /Test mode/);
  assert.ok(!/only works/.test((await ask('bot', sub('preview', opt({ post: 'crossword' })))).content));
  assert.match((await ask('bot', sub('live', opt({ on: true })))).content, /in the server/);
  assert.match((await ask('leaderboard', [], '700000000000000001')).content, /only works in Jared’s server/);
  assert.match((await command(app, w.env, 'leaderboard', [], { user: OWNER, guild: '900000000000000099' })).data.content, /only works/);
  w.env.DISCORD_BOT_OWNER_ID = '';
  assert.match((await ask('leaderboard')).content, /only works/);
  assert.equal(w.posts().length, 0);
});

test('/bot needs Manage Server', async () => {
  const w = world();
  const r = await command(app, w.env, 'bot', sub('live', opt({ on: true })));
  assert.match(r.data.content, /Manage Server/);
  assert.equal(w.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM discord_bot').get().n, 0);
});

test('/bot setup, preview and live: nothing is posted along the way', async () => {
  const w = world(); yesterday(w.env);
  const bot = (name, o = {}) => command(app, w.env, 'bot', sub(name, opt(o)), ADMIN).then((r) => { assert.equal(r.data.flags, 64); assert.deepEqual(r.data.allowed_mentions, { parse: [] }); return r.data; });
  assert.match((await bot('live', { on: true })).content, /setup/);
  assert.match((await bot('setup', { channel: CHANNEL, role: GUILD })).content, /@everyone/);
  assert.match((await bot('setup', { channel: CHANNEL, role: ROLE })).content, /Saved\. Still in test mode/);
  assert.match((await bot('preview', { post: 'crossword' })).content, /crossword is up|no crossword for today/);
  await bot('preview', { post: 'results' });
  assert.match((await bot('live', { on: true })).content, /^Live\./);
  assert.match((await bot('status')).content, /\*\*Live\.\*\*/);
  assert.match((await bot('live', { on: false })).content, /test mode/);
  assert.equal(w.posts().length, 0);
});

test('a bot’s own role can’t be the one to ping, and the preview says who would be', async () => {
  const w = world(), role = (managed) => new Response(JSON.stringify([{ id: ROLE, name: 'まだまだたん', managed }]));
  const bot = (name, o, more) => command(app, w.env, 'bot', sub(name, opt(o)), { ...ADMIN, ...more }).then((r) => r.data.content);
  assert.match(await bot('setup', { channel: CHANNEL, role: ROLE }, { data: { name: 'bot', options: sub('setup', opt({ channel: CHANNEL, role: ROLE })), resolved: { roles: { [ROLE]: { id: ROLE, managed: true } } } } }), /belongs to a bot/);
  assert.equal(w.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM discord_bot').get().n, 0, 'nothing saved');
  if (!/no crossword/.test(await bot('preview', { post: 'crossword' }))) {
    assert.match(await bot('preview', { post: 'crossword' }), /No role is set/);
    await bot('setup', { channel: CHANNEL, role: ROLE });                     // saved before this was checked
    w.answers[`GET /guilds/${GUILD}/roles`] = role(true);
    const told = await bot('preview', { post: 'crossword' });
    assert.match(told, /belongs to a bot/); assert.ok(!told.includes(ROLE));
    w.answers[`GET /guilds/${GUILD}/roles`] = role(false);
    assert.ok((await bot('preview', { post: 'crossword' })).includes(`<@&${ROLE}>`));
  }
  assert.match(await bot('preview', { post: 'results' }), /stay quiet/);
});

test('/bot setup refuses a channel the bot can’t see', async () => {
  const w = world(); w.answers[`GET /channels/${CHANNEL}`] = new Response('{}', { status: 403 });
  assert.match((await command(app, w.env, 'bot', sub('setup', opt({ channel: CHANNEL })), ADMIN)).data.content, /can’t see/);
});

test('in test mode replies are private; once live, /leaderboard and /crossword are public', async () => {
  const w = world(); yesterday(w.env);
  assert.equal((await command(app, w.env, 'leaderboard')).data.flags, 64);
  await live(w.env);
  assert.equal((await command(app, w.env, 'leaderboard')).data.flags, undefined);
  assert.equal((await command(app, w.env, 'crossword')).data.flags, undefined);
  assert.equal((await command(app, w.env, 'mystats')).data.flags, 64);
});

test('leaderboards: this server or everyone, and only players who opted in', async () => {
  const { env } = world();
  const a = player(env, { name: 'Aiko', discord: '700000000000000001', member: 1 });
  const b = player(env, { name: 'Ben', discord: '700000000000000002', member: 0 });
  const c = player(env, { name: 'Chie' });
  const d = player(env, { name: 'Dan', discord: '700000000000000004', member: 1, optIn: 0 });
  [a, b, c, d].forEach((u, i) => solve(env, u, '2026-12-29-beginner-mini', { seconds: 60 + i, points: 20 - i }));
  solve(env, a, '2026-12-28-beginner-mini', { points: 10 });
  solve(env, a, '2026-12-27-beginner-mini', { points: 100 });        // a Sunday: last week, this month
  const ask = async (period, scope) => JSON.stringify(await leaderboard(env, { game: 'crossword', period, scope }, '2026-12-29'));
  const server = await ask('today', 'server'), every = await ask('today', 'everyone');
  assert.ok(/Aiko/.test(server) && !/Ben|Chie|Dan/.test(server));
  assert.ok(/Aiko.*Ben.*Chie/.test(every) && !/Dan/.test(every));
  assert.match(await ask('week', 'server'), /Aiko: 30 \(2 played\)/);
  assert.match(await ask('month', 'everyone'), /Aiko: 130 \(3 played\)/);
});

test('names can’t ping or format', async () => {
  const { env } = world();
  solve(env, player(env, { name: '<@&1> **x**' }), '2026-12-29-beginner-mini');
  const r = JSON.stringify(await leaderboard(env, { game: 'crossword', period: 'week', scope: 'everyone' }, '2026-12-29'));
  assert.ok(!r.includes('<@&') && !r.includes('**x**'));
});

test('/mystats: not linked, linked, and playing', async () => {
  const { env } = world();
  assert.match((await myStats(env, '700000000000000009')).content, /^Link your jareddesu.com account/);
  player(env, { name: 'Off', discord: '700000000000000008', optIn: 0 });
  assert.match((await myStats(env, '700000000000000008')).content, /You’re linked\. Finish a daily/);
  const a = player(env, { name: 'Aiko', discord: '700000000000000001' });
  ['27', '28', '29'].forEach((d) => solve(env, a, `2026-12-${d}-kanji-beginner-mini`, { seconds: 75, points: 10 }));
  const s = JSON.stringify(await myStats(env, '700000000000000001', '2026-12-29'));
  assert.match(s, /🔥 3 days/); assert.match(s, /Kanji beginner mini: 1:15 ✨ · 10 pts/); assert.match(s, /20 points · 1 of 1/);
});

test('member checks: in, out, and an outage that changes nothing', async () => {
  const w = world();
  const [a, b, c] = ['1', '2', '3'].map((x) => player(w.env, { name: `P${x}`, discord: `70000000000000000${x}` }));
  w.answers[`GET /guilds/${GUILD}/members/700000000000000002`] = new Response('{}', { status: 404 });
  w.answers[`GET /guilds/${GUILD}/members/700000000000000003`] = new Response('{}', { status: 500 });
  assert.deepEqual(await checkMembers(w.env), { checked: 2 });
  const member = (id) => w.env.DB.raw.prepare('SELECT discord_member AS m FROM board_profiles WHERE user_id = ?').get(id).m;
  assert.deepEqual([a, b, c].map(member), [1, 0, null]);
  const before = w.calls.length;
  await checkMembers(w.env);
  assert.equal(w.calls.length, before + 1, 'only the one still unknown is asked again');
});

test('deleting an account takes its membership flag with it', async () => {
  const { env } = world(); const a = yesterday(env);
  await deletePlus(env.DB, a);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM board_profiles').get().n, 0);
});

test('the deploy script: finds the server, sets the address, registers the commands', async () => {
  const w = world();
  w.answers['GET /applications/@me'] = Response.json({ id: '800000000000000001', verify_key: 'a'.repeat(64), bot_public: false, owner: { id: OWNER } });
  w.answers['GET /users/@me/guilds'] = Response.json([{ id: GUILD }]);
  const bot = await lookup('t');
  assert.equal(bot.guild, GUILD);
  assert.equal(bot.owner, OWNER);
  let tries = 0;
  w.answers['PATCH /applications/@me'] = () => (++tries < 3 ? new Response('{}', { status: 400 }) : Response.json({}));
  await connect('t', bot, { gap: 1 });
  assert.equal(tries, 3);
  assert.equal(w.calls.at(-1).key, 'PUT /applications/800000000000000001/commands');
  w.answers['GET /users/@me/guilds'] = Response.json([{ id: GUILD }, { id: CHANNEL }]);
  assert.equal((await lookup('t')).guild, null, 'two servers: it doesn’t guess');
  w.answers['GET /users/@me/guilds'] = Response.json([]);
  assert.equal((await lookup('t')).guild, null, 'no server yet: DMs only');
});

test('the commands fit Discord’s rules', () => {
  const check = (o) => {
    assert.match(o.name, /^[a-z_]{1,32}$/);
    [o.description, ...Object.values(o.description_localizations || {})].forEach((d) => assert.ok(d.length >= 1 && d.length <= 100, d));
    (o.options || []).reduce((optional, x) => { check(x); assert.ok(!(optional && x.required), 'required options come first'); return optional || !x.required; }, false);
  };
  COMMANDS.forEach(check);
  assert.equal(COMMANDS.find((c) => c.name === 'bot').default_member_permissions, '32');
});
