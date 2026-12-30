// The picture cards for /leaderboard and /mystats: what goes on them (src/discord-pictures.js), who
// gets which button, levels, and that the text is there when a card can't be drawn.

import test from 'node:test';
import assert from 'node:assert/strict';
import { world, player, solve, command, PUBLIC_KEY } from './helpers.mjs';

const { default: app } = await import('../src/index.js');
const { chicagoDate } = await import('../src/board.js');
const { levelOf, needFor } = await import('../src/levels.js');
const { checkMembers } = await import('../src/bot-daily.js');

const ME = '700000000000000001', OTHER = '700000000000000002', day = chicagoDate();
const EXTRA = { application_id: '1572702904320659506', token: 'interaction-token-abcdefghijkl' };
const EDIT = `PATCH /webhooks/${EXTRA.application_id}/${EXTRA.token}/messages/@original`;
const start = () => { const w = world(); w.env.DISCORD_TOOLS_PUBLIC_KEY = PUBLIC_KEY; w.env.DISCORD_CARDS = 'on'; return w; };
const run = (w, name, o = {}, more = {}) => command(app, w.env, name, Object.entries(o).map(([k, value]) => ({ name: k, value })), { user: ME, extra: EXTRA, ...more });
const press = (w, id, more = {}) => run(w, '', {}, { type: 3, data: { custom_id: id, component_type: 2 }, ...more });
const set = (w, id, cols) => w.env.DB.raw.prepare(`UPDATE board_profiles SET ${Object.keys(cols).map((k) => `${k} = ?`).join(', ')} WHERE user_id = ?`).run(...Object.values(cols), id);
const edits = (w) => w.calls.filter((c) => c.key === EDIT);
const labels = (rows) => rows.flatMap((r) => r.components.map((b) => b.label));
const PIC = 'a'.repeat(32), BANNER = 'b'.repeat(32);

test('levels: 50 points for level 2, then 25 more each time', () => {
  assert.deepEqual([1, 2, 3].map(needFor), [50, 75, 100]);
  assert.deepEqual([0, 49, 50, 124, 125, 1349, 1350].map((p) => levelOf(p).level), [1, 1, 2, 2, 3, 9, 10]);
  assert.deepEqual(levelOf(140), { level: 3, into: 15, need: 100 });
  assert.equal(levelOf(null).level, 1);
});

for (const path of ['/discord/interactions', '/discord/tools']) {
  test(`${path}: both commands answer with a card that has the text’s numbers`, async () => {
    const w = start();
    const me = player(w.env, { name: 'jared_handle', discord: ME, member: 1 }), a = player(w.env, { name: 'aiko', discord: OTHER, member: 1 });
    solve(w.env, me, `${day}-kanji-beginner-mini`, { seconds: 52, points: 16 }); solve(w.env, a, `${day}-beginner-mini`, { points: 20 }); solve(w.env, a, '2026-01-05-beginner-mini', { points: 200 });
    const r = await run(w, 'leaderboard', { period: 'month', game: 'all' }, { path });
    assert.equal(r.type, 5);                                                     // on its way
    const { card, reply } = w.cards[0];
    assert.deepEqual(reply, { app: EXTRA.application_id, token: EXTRA.token });
    assert.deepEqual([card.kind, card.title, card.right, card.more], ['board', '今月の順位', ['2 players'], 0]);
    assert.deepEqual(card.rows.map((x) => [x.rank, x.name, x.value, x.note]), [[1, 'aiko', '20', 'Level 3'], [2, 'jared_handle', '16', 'Level 1']]);
    assert.match(card.alt, /1\. aiko, 20 points\. 2\. jared_handle, 16 points/);

    const s = await run(w, 'mystats', {}, { path });
    assert.deepEqual([s.type, s.data.flags], [5, 64]);
    const mine = w.cards[1].card;
    assert.deepEqual([mine.player.level, mine.player.into, mine.player.need, mine.player.rank, mine.player.note], [1, 16, 50, 2, '34 points to level 2']);
    assert.deepEqual(mine.facts.slice(0, 2), [['This week', '16 points'], ['This month', '16 points']]);
    assert.equal(mine.text, '-# Today: Kanji beginner mini 0:52 ✨');
    assert.equal(edits(w).length, 0);                                            // the card room puts it there
  });
}

test('today’s leaderboard says what each person finished', async () => {
  const w = start(); const me = player(w.env, { name: 'jared', discord: ME, member: 1 });
  solve(w.env, me, `${day}-beginner-mini`, { seconds: 61, points: 15 }); solve(w.env, me, `${day}-beginner-daily`, { seconds: 300, points: 20 });
  await run(w, 'leaderboard');
  assert.equal(w.cards[0].card.title, '今日の順位');
  assert.equal(w.cards[0].card.rows[0].note, 'Beginner daily 5:00, and 1 more');
});

test('the text goes out if the card can’t be drawn, Discord refuses it, or cards are off', async () => {
  for (const how of ['fails', 'refused']) {
    const w = start(); w.drawing[how] = true; const me = player(w.env, { name: 'jared', discord: ME, member: 1 }); solve(w.env, me, `${day}-beginner-mini`);
    assert.equal((await run(w, 'mystats')).type, 5);
    assert.match(JSON.stringify(edits(w)[0].body.embeds), /15 pts/);
    assert.deepEqual(edits(w)[0].body.allowed_mentions, { parse: [] });
  }
  for (const off of [(w) => { w.env.DISCORD_CARDS = 'off'; }, (w) => { delete w.env.CARDS; }]) {
    const w = start(); off(w); const me = player(w.env, { name: 'jared', discord: ME, member: 1 }); solve(w.env, me, `${day}-beginner-mini`);
    const r = await run(w, 'mystats');
    assert.equal(r.type, 4); assert.ok(r.data.embeds.length); assert.equal(w.cards.length, 0);
  }
  const w = start(); const r = await run(w, 'leaderboard');                       // nothing to draw: one line, at once
  assert.equal(r.type, 4); assert.match(r.data.content, /Nobody here has finished/);
});

test('a card shows someone’s site picture and banner only while their profile is on and not held', async () => {
  const w = start(); const me = player(w.env, { name: 'jared', discord: ME, member: 1 }); solve(w.env, me, `${day}-beginner-mini`);
  const face = 'c'.repeat(32), look = async () => { w.cards.length = 0; await run(w, 'mystats'); const { face: f, banner, colors } = w.cards[0].card.player; return { f, banner, colors }; };
  set(w, me, { discord_avatar: face });
  const plain = { f: { url: `https://cdn.discordapp.com/avatars/${ME}/${face}.png?size=256` }, banner: null, colors: undefined };
  assert.deepEqual(await look(), plain);
  set(w, me, { site_id: 'abcdefabcdef', site_name: 'Jared', profile_on: 1, profile_games: 'kanji', avatar: PIC, banner: BANNER });
  assert.deepEqual(await look(), { f: { media: PIC }, banner: { media: BANNER }, colors: undefined });
  set(w, me, { banner: 'p:asanoha', look: '{"id":"own","accent":"#336699"}' });
  const own = await look();
  assert.equal(own.banner, 'p:asanoha'); assert.equal(own.colors.length, 2); own.colors.forEach((c) => assert.match(c, /^#[0-9a-f]{6}$/));
  for (const off of [{ pics_held: 1 }, { pics_held: 0, profile_on: 0 }, { profile_on: 1, site_hidden: 1 }]) { set(w, me, off); assert.deepEqual(await look(), plain, JSON.stringify(off)); }
});

test('the name is the one they go by in the server', async () => {
  const w = start(); const me = player(w.env, { name: 'jodabeats', discord: ME, member: 1 }), a = player(w.env, { name: 'aiko_handle', discord: OTHER }); solve(w.env, me, `${day}-beginner-mini`); solve(w.env, a, `${day}-beginner-mini`);
  const member = (m) => ({ member: { user: { id: ME, username: 'jodabeats', ...m.user }, nick: m.nick || null } });
  await run(w, 'leaderboard', { scope: 'everyone' }, member({ user: { global_name: 'Jared' } }));
  assert.ok(w.cards[0].card.rows.some((r) => r.name === 'Jared'));
  await run(w, 'leaderboard', { scope: 'everyone' }, member({ user: { global_name: 'Jared' }, nick: '  まだまだ  Jared ' }));
  assert.ok(w.cards[1].card.rows.some((r) => r.name === 'まだまだ Jared'));
  // Someone who hasn't used a command: the daily check
  w.answers[`GET /guilds/${w.env.DISCORD_BOT_GUILD_ID}/members/${OTHER}`] = Response.json({ nick: null, user: { id: OTHER, username: 'aiko_handle', global_name: 'Aiko' } });
  w.answers[`GET /guilds/${w.env.DISCORD_BOT_GUILD_ID}/members/${ME}`] = Response.json({ nick: null, user: { id: ME, username: 'jodabeats' } });
  await checkMembers(w.env);
  assert.equal(w.env.DB.raw.prepare('SELECT discord_name FROM board_profiles WHERE user_id = ?').get(a).discord_name, 'Aiko');
});

test('the right buttons: nobody on the leaderboard is asked to join it', async () => {
  const w = start(); w.env.DISCORD_CARDS = 'off';
  const me = player(w.env, { name: 'jared', discord: ME, member: 1, optIn: 0 }); solve(w.env, me, `${day}-beginner-mini`); const a = player(w.env, { name: 'aiko', discord: OTHER, member: 1 }); solve(w.env, a, `${day}-beginner-mini`);
  let r = await run(w, 'leaderboard');
  assert.deepEqual(labels(r.data.components), ['My stats', 'Show me here']); assert.match(r.data.content, /Show me here/);
  assert.deepEqual(labels((await run(w, 'mystats')).data.components), ['Show me on the leaderboard']);
  await press(w, 'board:join');
  r = await run(w, 'leaderboard');
  assert.deepEqual(labels(r.data.components), ['My stats']); assert.doesNotMatch(r.data.content, /Show me here/);
  assert.deepEqual(labels((await run(w, 'mystats')).data.components), ['Take me off the leaderboard']);
  const mine = await press(w, 'board:mine');
  assert.equal(mine.data.flags, 64); assert.match(JSON.stringify(mine.data.embeds), /Your day/);
});

test('off the leaderboard: a level, and no place on it', async () => {
  const w = start(); const me = player(w.env, { name: 'jared', discord: ME, member: 1, optIn: 0 }); solve(w.env, me, `${day}-beginner-mini`);
  await run(w, 'mystats');
  assert.equal(w.cards[0].card.player.rank, null); assert.equal(w.cards[0].card.player.level, 1);
  assert.doesNotMatch(w.cards[0].card.alt, /rank/);
  assert.deepEqual((await press(w, 'board:leave')).data.attachments, []);        // the picture goes with it
});

test('twelve players: ten rows, and the two that don’t fit are counted', async () => {
  const w = start();
  for (let i = 0; i < 12; i++) solve(w.env, player(w.env, { name: `p${i}`, discord: String(700000000000000001n + BigInt(i)), member: 1 }), `${day}-beginner-mini`, { points: 40 - i });
  await run(w, 'leaderboard');
  const { rows, right, more } = w.cards[0].card;
  assert.deepEqual([rows.length, right[0], more], [10, '12 players', 2]);
});
