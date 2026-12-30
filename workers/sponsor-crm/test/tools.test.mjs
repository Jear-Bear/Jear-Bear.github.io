// まだまだ日本語's commands (src/discord-tools.js): opening the Activity on the right tool, and the
// results as text.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { world, player, solve, command, GUILD, PUBLIC_KEY } from './helpers.mjs';

const { default: app } = await import('../src/index.js');
const { OPENS, takeOpen } = await import('../src/discord-tools.js');
const { chicagoDate } = await import('../src/board.js');
const { forServer, everywhere, connect, RESULTS } = await import('../scripts/discord-tools.mjs');
const { COMMANDS: BOT } = await import('../scripts/discord-bot.mjs');

const ME = '700000000000000001', OTHER = '700000000000000002';
const start = () => { const w = world(); w.env.DISCORD_TOOLS_PUBLIC_KEY = PUBLIC_KEY; return w; };
const run = (w, name, options = [], more = {}) => command(app, w.env, name, options, { user: ME, path: '/discord/tools', ...more });
const press = (w, id, more = {}) => run(w, '', [], { type: 3, data: { custom_id: id, component_type: 2 }, ...more });

test('each command opens the Activity, on its own tool, once and only for the person who ran it', async () => {
  const w = start();
  for (const [name, tool] of Object.entries(OPENS)) {
    assert.deepEqual(await run(w, name), { status: 200, type: 12 }, name);
    assert.equal(await takeOpen(w.env, OTHER), null);
    assert.equal(await takeOpen(w.env, ME), tool, name);
    assert.equal(await takeOpen(w.env, ME), null);
  }
});

test('the last command wins, /tools goes to the menu, and an old one is forgotten', async () => {
  const w = start();
  await run(w, 'wordle'); await run(w, 'kanji');
  assert.equal(await takeOpen(w.env, ME), 'kanji');
  await run(w, 'wordle'); await run(w, 'tools');
  assert.equal(await takeOpen(w.env, ME), null);
  await run(w, 'wordle');
  w.env.DB.raw.exec('UPDATE activity_opens SET at = at - 600');
  assert.equal(await takeOpen(w.env, ME), null);
});

test('the same everywhere: a DM, another server, a text channel', async () => {
  const w = start();
  assert.equal((await run(w, 'kana', [], { dm: true })).type, 12);
  assert.equal((await run(w, 'kana', [], { guild: '900000000000000099' })).type, 12);
});

test('the Activity is told which tool as it signs in', async () => {
  const w = start();
  Object.assign(w.env, { DISCORD_CLIENT_ID: '1572702904320659506', DISCORD_CLIENT_SECRET: 's' });
  const answer = () => { w.answers['POST /oauth2/token'] = Response.json({ access_token: 'tok' }); w.answers['GET /users/@me'] = Response.json({ id: ME, username: 'jared', avatar: null }); };
  answer();
  const origin = 'https://1572702904320659506.discordsays.com';
  const token = async () => (await app.fetch(new Request('https://worker.test/public/board/activity/token', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'abcdefghijkl', clientId: '1572702904320659506' }) }), w.env, { waitUntil() {} })).json();
  // helpers' fetch reads JSON bodies only; the token request is a form
  const real = globalThis.fetch; globalThis.fetch = (u, i = {}) => real(u, { ...i, body: undefined });
  await run(w, 'nandoku');
  assert.equal((await token()).open, 'nandoku');
  assert.equal((await token()).open, null);
});

test('/leaderboard is the bot’s own, as text with a button that opens the full one', async () => {
  const w = start(); const day = chicagoDate();
  const a = player(w.env, { name: 'Aiko', discord: OTHER, member: 1 }); solve(w.env, a, `${day}-beginner-mini`);
  const r = await run(w, 'leaderboard', [{ name: 'period', value: 'week' }]);
  assert.equal(r.type, 4);
  assert.match(r.data.embeds[0].description, /Aiko: 15/);
  assert.deepEqual(r.data.allowed_mentions, { parse: [] });
  const [join, button] = r.data.components[0].components;
  assert.equal(join.custom_id, 'board:join');
  assert.deepEqual(await press(w, button.custom_id), { status: 200, type: 12 });
  assert.equal(await takeOpen(w.env, ME), 'scores');
  assert.equal((await press(w, 'open:nothing')).type, 4);
});

test('nobody’s name shows outside Jared’s server', async () => {
  const w = start(); const a = player(w.env, { name: 'Aiko', discord: OTHER, member: 1 }); solve(w.env, a, `${chicagoDate()}-beginner-mini`);
  for (const where of [{ guild: '900000000000000099' }, { dm: true }]) {
    const r = await run(w, 'leaderboard', [{ name: 'scope', value: 'everyone' }], where);
    assert.doesNotMatch(JSON.stringify(r), /Aiko/);
    assert.equal(r.data.flags, 64);
  }
  delete w.env.DISCORD_BOT_GUILD_ID;
  assert.doesNotMatch(JSON.stringify(await run(w, 'leaderboard', [{ name: 'scope', value: 'everyone' }])), /Aiko/);
});

test('/mystats is only for the person who asked, anywhere', async () => {
  const w = start(); const me = player(w.env, { name: 'Jared', discord: ME, member: 1 }); solve(w.env, me, `${chicagoDate()}-beginner-mini`);
  const r = await run(w, 'mystats', [], { guild: '900000000000000099' });
  assert.equal(r.data.flags, 64);
  assert.match(JSON.stringify(r.data.embeds), /15 pts/);
});

test('only Discord can call it, and not with the bot’s key', async () => {
  const w = start();
  assert.equal((await run(w, 'wordle', [], { sign: false })).status, 401);
  assert.equal((await run(w, 'wordle', [], { at: Date.now() - 3600e3 })).status, 401);
  w.env.DISCORD_TOOLS_PUBLIC_KEY = '0'.repeat(64);
  assert.equal((await run(w, 'wordle')).status, 401);
  w.env.DISCORD_TOOLS_PUBLIC_KEY = PUBLIC_KEY;
  assert.equal((await run(w, '', [], { type: 1 })).type, 1);
  assert.equal((await run(w, 'bot')).data.content, 'Unknown command');
});

test('the commands: one per tool, valid for Discord, nothing for admins, and only one server by default', async () => {
  const names = forServer().map((c) => c.name);
  assert.deepEqual(names, Object.keys(OPENS));                                // the results are the bot's while it has them
  forServer().forEach((c) => { assert.match(c.name, /^[-\w]{1,32}$/); assert.ok(c.description.length <= 100); assert.ok(!c.contexts); });
  assert.deepEqual(everywhere().filter((c) => c.type === 4).map((c) => [c.name, c.handler]), [['tools', 2]]);
  assert.deepEqual(RESULTS.find((c) => c.name === 'leaderboard').options, BOT.find((c) => c.name === 'leaderboard').options);
  const hub = fs.readFileSync(new URL('../../../scripts/activity/mount.js', import.meta.url), 'utf8');
  Object.values(OPENS).filter(Boolean).forEach((t) => assert.match(hub, new RegExp(`^  ${t}: `, 'm')));

  const calls = [];
  globalThis.fetch = async (u, i) => { calls.push(`${i.method} ${new URL(u).pathname}`); return Response.json({ access_token: 't' }); };
  await connect({ id: '1', secret: 's', guild: GUILD, where: '' });
  assert.deepEqual(calls, ['POST /api/v10/oauth2/token', `PUT /api/v10/applications/1/guilds/${GUILD}/commands`]);
});

const EXTRA = { application_id: '1572702904320659506', token: 'interaction-token-abcdefghijkl' };
const EDIT = `PATCH /webhooks/${EXTRA.application_id}/${EXTRA.token}/messages/@original`;
const edits = (w) => w.calls.filter((c) => c.key === EDIT);
const payload = (c) => JSON.parse(c.body.get('payload_json'));

test('/leaderboard and /mystats turn into a picture with the same numbers, when that’s on', async () => {
  const w = start(); w.env.DISCORD_CARDS = 'on'; const day = chicagoDate();
  const me = player(w.env, { name: 'Jared', discord: ME, member: 1 }), a = player(w.env, { name: 'Aiko', discord: OTHER, member: 1 });
  solve(w.env, me, `${day}-beginner-mini`, { seconds: 102 }); solve(w.env, a, `${day}-beginner-mini`, { points: 20 });
  w.env.DB.raw.prepare("INSERT INTO board_stats (game, user_id, xp, updated_at) VALUES ('kanji', ?, 260, 'x'), ('kana', ?, -1, 'x')").run(me, me);
  globalThis.cards = [];
  const r = await run(w, 'leaderboard', [{ name: 'period', value: 'week' }], { extra: EXTRA });
  assert.match(r.data.embeds[0].description, /Aiko: 20/);                 // the text is there first
  assert.deepEqual(globalThis.cards[0].rows.map((x) => [x.rank, x.name, x.pts]), [[1, 'Aiko', 20], [2, 'Jared', 15]]);
  assert.deepEqual(payload(edits(w)[0]), { embeds: [], attachments: [{ id: 0, filename: 'card.png', description: 'leaderboard in words' }], allowed_mentions: { parse: [] } });
  await run(w, 'mystats', [], { extra: EXTRA });
  const s = globalThis.cards[1];
  assert.deepEqual([s.name, s.points[0], s.levels, s.today], ['Jared', { label: 'This week', pts: 15, rank: 2, of: 2 }, [{ label: 'Kanji Trainer', level: 2 }], [{ label: 'Crossword · Beginner mini', pts: 15, clean: true, value: '1:42 ★' }]]);
  await run(w, 'leaderboard', [], { extra: EXTRA });                      // today keeps the times under the picture
  assert.ok(payload(edits(w)[2]).embeds.length);
});

test('no picture when it’s off, can’t be drawn, or there’s nothing to show: the text stays', async () => {
  const w = start(); await run(w, 'leaderboard', [], { extra: EXTRA });
  const a = player(w.env, { name: 'Aiko', discord: OTHER, member: 1 }); solve(w.env, a, `${chicagoDate()}-beginner-mini`);
  await run(w, 'leaderboard', [], { extra: EXTRA });
  w.env.DISCORD_CARDS = 'on'; globalThis.cardFails = true;
  assert.ok((await run(w, 'leaderboard', [], { extra: EXTRA })).data.embeds.length);
  globalThis.cardFails = false;
  assert.equal(edits(w).length, 0);
});
