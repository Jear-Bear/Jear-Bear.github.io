// Linking a Discord account to a site account (src/discord.js, and /link/ on the site): who may
// finish it, what's shown before it's saved, and what happens when either side is linked already.

import test from 'node:test';
import assert from 'node:assert/strict';
import { world, player, command, PUBLIC_KEY } from './helpers.mjs';

const { default: app } = await import('../src/index.js');
const { issue } = await import('../src/plus.js');
const { chicagoDate } = await import('../src/board.js');

const SITE = 'https://www.jareddesu.com';
const AIKO = '700000000000000001', BEN = '700000000000000002';

function start() {
  const w = world();
  Object.assign(w.env, { DISCORD_CLIENT_ID: '1572702904320659506', DISCORD_CLIENT_SECRET: 's', ALLOWED_ORIGINS: SITE });
  w.who = AIKO;                          // who's signed in to Discord in that browser
  w.answers['POST /oauth2/token'] = () => Response.json({ access_token: 'tok' });
  w.answers['GET /users/@me'] = () => Response.json({ id: w.who, username: w.who === AIKO ? 'aiko' : 'ben', avatar: null });
  w.account = async (name, discord = null, optIn = 0) => {
    const id = player(w.env, { name, discord, optIn });
    return { id, email: `${id}@example.com`, token: await issue(w.env, w.env.DB.raw.prepare('SELECT * FROM plus_users WHERE id = ?').get(id)) };
  };
  w.call = async (path, who, body = {}) => {
    const r = await app.fetch(new Request(`https://worker.test/public/board/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { Origin: SITE, 'Content-Type': 'application/json', ...(who ? { Authorization: `Bearer ${who.token}` } : {}) } }), w.env, { waitUntil() {} });
    return { status: r.status, ...(await r.json()) };
  };
  w.begin = async (who, mode = 'connect') => {
    const r = await w.call('discord/start', who, { mode, redirect: `${SITE}/discord/`, back: '/link/?from=discord' });
    return { code: 'abcdefghij0123456789ABCDEFGHIJ', state: r.url && new URL(r.url).searchParams.get('state'), r };
  };
  w.linked = (who) => w.env.DB.raw.prepare('SELECT discord_id FROM board_profiles WHERE user_id = ?').get(who.id)?.discord_id || null;
  return w;
}

test('nothing is linked until the person has seen both accounts and said yes', async () => {
  const w = start(), a = await w.account('A');
  const go = await w.begin(a);
  assert.equal(new URL(go.r.url).searchParams.get('prompt'), 'none');
  assert.equal(new URL((await w.call('discord/start', a, { mode: 'connect', pick: true, redirect: `${SITE}/discord/`, back: '/link/' })).url).searchParams.get('prompt'), 'consent');
  const back = await w.call('discord/finish', a, go);
  assert.equal(back.discord.username, 'aiko'); assert.equal(back.account, a.email); assert.equal(back.back, '/link/?from=discord'); assert.equal(back.replaces, null);
  assert.equal(w.linked(a), null);
  assert.equal((await w.call('discord/confirm', a, { ticket: back.ticket })).discord.id, AIKO);
  assert.equal(w.linked(a), AIKO);
  assert.equal((await w.call('discord/finish', a, go)).status, 400);           // the way back from Discord works once
});

test('only the account that started it can finish it, whoever gets the link', async () => {
  const w = start(), a = await w.account('A'), b = await w.account('B');
  assert.equal((await w.begin(null)).r.status, 401);                           // has to be signed in here first
  const go = await w.begin(a);
  w.who = BEN;                                                                 // A sends the Discord page to B, who presses OK there
  assert.equal((await w.call('discord/finish', b, go)).status, 403);
  assert.equal((await w.call('discord/finish', null, go)).status, 401);
  assert.equal(w.linked(a), null); assert.equal(w.linked(b), null);
  // Not signed in used nothing up: signing in as the same account carries on
  w.who = AIKO;
  const back = await w.call('discord/finish', a, go);
  assert.equal((await w.call('discord/confirm', b, { ticket: back.ticket })).status, 403);
  assert.equal((await w.call('discord/confirm', null, { ticket: back.ticket })).status, 401);
  assert.equal(w.linked(b), null); assert.equal(w.linked(a), null);
});

test('a ticket that was changed, made up or is too old links nothing', async () => {
  const w = start(), a = await w.account('A'), b = await w.account('B');
  const { ticket } = await w.call('discord/finish', a, await w.begin(a));
  const [data, sign] = ticket.split('.');
  const forged = btoa(JSON.stringify({ ...JSON.parse(atob(data.replace(/-/g, '+').replace(/_/g, '/'))), u: b.id })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  for (const bad of [undefined, '', 'x', `${data}.`, `${data}.${'0'.repeat(sign.length)}`, `${forged}.${sign}`, `${ticket}.x`]) assert.equal((await w.call('discord/confirm', b, { ticket: bad })).status, 400);
  const now = Date.now;
  Date.now = () => now() + 11 * 60000;
  try { assert.equal((await w.call('discord/confirm', a, { ticket })).status, 400); } finally { Date.now = now; }
  assert.equal(w.linked(a), null); assert.equal(w.linked(b), null);
});

test('already linked: the same one, another one, and one that belongs to another account', async () => {
  const w = start(), a = await w.account('A', AIKO), b = await w.account('B', BEN);
  const same = await w.call('discord/finish', a, await w.begin(a));
  assert.equal(same.already, true); assert.equal(same.ticket, undefined);
  const taken = await w.call('discord/finish', b, await w.begin(b));
  assert.equal(taken.taken, '0•••@example.com'); assert.equal(taken.ticket, undefined); assert.equal(w.linked(b), BEN);
  w.who = '700000000000000003';
  const other = await w.call('discord/finish', a, await w.begin(a));
  assert.equal(other.replaces, 'aiko'); assert.equal(w.linked(a), AIKO);
  await w.call('discord/confirm', a, { ticket: other.ticket });
  assert.equal(w.linked(a), '700000000000000003');
});

test('taken while the question was still on the screen', async () => {
  const w = start(), a = await w.account('A'), b = await w.account('B');
  const one = await w.call('discord/finish', a, await w.begin(a)), two = await w.call('discord/finish', b, await w.begin(b));
  assert.equal((await w.call('discord/confirm', a, one)).status, 200);
  assert.equal((await w.call('discord/confirm', b, two)).status, 409);
  assert.equal(w.linked(a), AIKO); assert.equal(w.linked(b), null);
});

const TOOLS = '/discord/tools', BOT = '/discord/interactions';
const run = (w, user, name, path, more = {}) => { w.env.DISCORD_TOOLS_PUBLIC_KEY = PUBLIC_KEY; return command(app, w.env, name, [], { user, path, ...more }); };
const press = (w, user, id, path, more = {}) => run(w, user, '', path, { type: 3, data: { custom_id: id, component_type: 2 }, ...more });
const buttons = (r) => ((r.data.components || [])[0]?.components || []).map((b) => b.label);
const row = (w, who) => w.env.DB.raw.prepare('SELECT opt_in, discord_member FROM board_profiles WHERE user_id = ?').get(who.id);
const results = (w, who) => w.env.DB.raw.prepare('SELECT puzzle_id, points FROM game_results WHERE user_id = ? ORDER BY puzzle_id').all(who.id);
const DAY = chicagoDate();
// Finished on the site before linking: saved to the account, on no leaderboard
const played = (w, who) => {
  w.env.DB.raw.prepare('INSERT INTO plus_saves (user_id, data, updated_at) VALUES (?, ?, ?)').run(who.id, JSON.stringify({ progress: {
    [`${DAY}-beginner-mini`]: { done: true, time: 83.4, revealed: {}, fixed: { '1,1': 1 }, cells: {} },
    [`${DAY}-advanced-mini`]: { done: false, time: 10 }, '2026-01-05-beginner-mini': { done: true, time: 50 }, 'deck-1': { done: true, time: 50 },
  } }), DAY);
};

for (const path of [BOT, TOOLS]) {
  test(`${path}: linking is all /mystats needs, and only that person sees it`, async () => {
    const w = start(), a = await w.account('A');
    played(w, a);
    let r = await run(w, AIKO, 'mystats', path);
    assert.equal(r.data.flags, 64); assert.deepEqual(buttons(r), ['Link my account']);
    assert.equal(r.data.components[0].components[0].url, `${SITE}/link/?from=discord`);
    assert.doesNotMatch(r.data.content, /https?:|Settings/);
    await w.call('discord/confirm', a, await w.call('discord/finish', a, await w.begin(a)));
    assert.deepEqual(results(w, a).map((x) => x.puzzle_id), [`${DAY}-beginner-mini`]);
    assert.equal(row(w, a).opt_in, 0);
    r = await run(w, AIKO, 'mystats', path);
    assert.equal(r.data.flags, 64); assert.match(JSON.stringify(r.data.embeds), /Beginner mini: 1:23 ✨/); assert.match(JSON.stringify(r.data.embeds), /16 points/);
    assert.deepEqual(buttons(r), ['Show me on the leaderboard']);
    // Nobody else sees it
    assert.doesNotMatch(JSON.stringify(await run(w, BEN, 'leaderboard', path)), /aiko/);
  });

  test(`${path}: linked with nothing played says so, with a way to play`, async () => {
    const w = start(); await w.account('A', AIKO);
    const r = await run(w, AIKO, 'mystats', path);
    assert.match(r.data.content, /^You’re linked\. Finish a daily/); assert.deepEqual(buttons(r), ['Play today’s crossword']);
    assert.equal(Boolean(r.data.components[0].components[0].custom_id), path === TOOLS);
  });

  test(`${path}: Show me here is one press, and so is leaving`, async () => {
    const w = start(), a = await w.account('A', AIKO), b = await w.account('B', BEN, 1);
    w.env.DB.raw.prepare("UPDATE board_profiles SET discord_username = 'aiko' WHERE user_id = ?").run(a.id);
    played(w, a);
    let r = await run(w, AIKO, 'leaderboard', path);
    assert.match(r.data.content, /finished today’s yet/); assert.deepEqual(buttons(r), ['My stats', 'Show me here']); assert.equal(row(w, a).opt_in, 0);
    r = await press(w, AIKO, 'board:join', path);
    assert.equal(r.type, 4); assert.equal(r.data.flags, 64); assert.match(r.data.content, /as \*\*aiko\*\*\. Everyone in this server can see/); assert.deepEqual(buttons(r), ['Take me off the leaderboard']);
    assert.deepEqual({ ...row(w, a) }, { opt_in: 1, discord_member: 1 });
    assert.match(JSON.stringify((await run(w, BEN, 'leaderboard', path)).data.embeds), /aiko/);
    r = await press(w, AIKO, 'board:leave', path);
    assert.equal(r.type, 7); assert.deepEqual(buttons(r), ['Show me here']); assert.equal(row(w, a).opt_in, 0); assert.equal(row(w, b).opt_in, 1);
    assert.doesNotMatch(JSON.stringify(await run(w, BEN, 'leaderboard', path)), /aiko/);
    assert.equal(results(w, a).length, 1);                                       // still theirs, for /mystats
    r = await press(w, '700000000000000005', 'board:join', path);               // not linked: linking first, then it carries on
    assert.equal(r.data.flags, 64); assert.equal(r.data.components[0].components[0].url, `${SITE}/link/?from=discord&then=board`);
    assert.equal((await press(w, AIKO, 'board:nope', path)).data.flags, 64);
  });
}

test('Show me here carries through linking, only if it’s still ticked', async () => {
  for (const show of [true, false]) {
    const w = start(), a = await w.account('A');
    const t = await w.call('discord/finish', a, await w.begin(a));
    await w.call('discord/confirm', a, { ticket: t.ticket, show });
    assert.equal(row(w, a).opt_in, show ? 1 : 0);
  }
});

test('what was finished in Discord before linking counts too, and unlinking deletes it', async () => {
  const w = start(), a = await w.account('A');
  w.env.DB.raw.prepare("INSERT INTO activity_finishes (channel_id, puzzle_id, discord_id, day, game, guesses, hints, won, pattern, at) VALUES ('1', ?, ?, ?, 'wordle', 3, 0, 1, 'aaaa|cppa|cccc', ?)").run(`wordle-${DAY}-mixed-4`, AIKO, DAY, DAY);
  await w.call('discord/confirm', a, await w.call('discord/finish', a, await w.begin(a)));
  assert.deepEqual(results(w, a).map((x) => ({ ...x })), [{ puzzle_id: `wordle-${DAY}-mixed-4`, points: 21 }]);
  await w.call('discord/unlink', a);
  assert.equal(results(w, a).length, 0);
});

test('a finished daily is kept for a linked account, not for one that shares nothing', async () => {
  const w = start(), a = await w.account('A', AIKO), b = await w.account('B');
  const r = { game: 'crossword', puzzleId: `${DAY}-beginner-mini`, seconds: 70, revealed: 0, checked: 0 };
  assert.equal((await w.call('result', a, r)).ok, true);
  assert.deepEqual((await w.call('result', b, r)).reason, 'off');
});

test('outside Jared’s server there’s no leaderboard to join', async () => {
  const w = start(), a = await w.account('A', AIKO), away = { guild: '900000000000000099' };
  played(w, a);
  assert.deepEqual(buttons(await run(w, AIKO, 'mystats', TOOLS, away)), []);
  await press(w, AIKO, 'board:join', TOOLS, away);
  assert.equal(row(w, a).opt_in, 0);
});

test('the Activity notices a link without signing in again', async () => {
  const w = start(), a = await w.account('A');
  const act = { token: (await w.call('activity/token', null, { code: 'abcdefghij0123456789ABCDEFGHIJ' })).activity };
  assert.equal((await w.call('activity/account', act)).account, null);
  await w.call('discord/confirm', a, await w.call('discord/finish', a, await w.begin(a)));
  assert.equal((await w.call('activity/account', act)).account.user.email, a.email);
  assert.equal((await w.call('activity/account', { token: 'act.1.2.3' })).status, 401);
});
