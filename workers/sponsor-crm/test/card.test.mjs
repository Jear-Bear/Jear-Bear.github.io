// The live Kana Wordle card in the channel (src/discord-card.js): one message, brought up to date
// with each guess, colors only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { world, command, GUILD, CHANNEL, PUBLIC_KEY } from './helpers.mjs';

const { default: app } = await import('../src/index.js');
const { chicagoDate } = await import('../src/board.js');
const ME = '700000000000000001', OTHER = '700000000000000002', APP = '1572702904320659506';
const INSTANCE = 'i-1234567890-gc-900000000000000001-900000000000000002', TOKEN = 'interaction-token-abcdefghijkl';
const word = (level = 'mixed', len = 4) => `wordle-${chicagoDate()}-${level}-${len}`;
const HOOK = `/webhooks/${APP}/${TOKEN}`;

function start(card = 'server') {
  const w = world();
  Object.assign(w.env, { DISCORD_TOOLS_PUBLIC_KEY: PUBLIC_KEY, DISCORD_LIVE_CARD: card, DISCORD_CLIENT_ID: APP, DISCORD_CLIENT_SECRET: 's' });
  return w;
}
const run = (w, name, more = {}) => command(app, w.env, name, [], { user: ME, path: '/discord/tools', extra: { application_id: APP, channel_id: CHANNEL, token: TOKEN }, ...more });
async function bearer(w, id) {
  const fake = globalThis.fetch;
  globalThis.fetch = async (u) => Response.json(String(u).includes('oauth2') ? { access_token: 'tok' } : { id, username: 'someone', avatar: null });
  const r = await post(w, 'token', { code: 'abcdefghijkl', clientId: APP });
  globalThis.fetch = fake;
  return r.activity;
}
async function post(w, what, body, token) {
  const later = [];
  const res = await app.fetch(new Request(`https://worker.test/public/board/activity/${what}`, { method: 'POST', headers: { Origin: `https://${APP}.discordsays.com`, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }), w.env, { waitUntil: (p) => later.push(p) });
  await Promise.all(later);
  return { status: res.status, ...(await res.json()) };
}
const guess = (w, token, pattern, more = {}) => post(w, 'progress', { instanceId: INSTANCE, channelId: CHANNEL, puzzleId: word(), pattern, hints: 0, ...more }, token);
const sent = (w) => w.calls.filter((c) => c.key.includes('/webhooks/'));

test('the first guess posts one card, and every guess after it edits that card', async () => {
  const w = start(); await run(w, 'wordle'); const me = await bearer(w, ME);
  assert.equal((await guess(w, me, ['aaaa'])).status, 200);
  await guess(w, me, ['aaaa', 'acaa']);
  await guess(w, me, ['aaaa', 'acaa', 'cccc'], { hints: 1 });
  assert.deepEqual(sent(w).map((c) => c.key), [`POST ${HOOK}`, `PATCH ${HOOK}/messages/910000000000000009`, `PATCH ${HOOK}/messages/910000000000000009`]);
  const [a, , c] = sent(w).map((x) => x.body);
  assert.deepEqual(a.embeds[0].fields, [{ name: 'Playing · 1/8', inline: true, value: `<@${ME}>\nMixed · 4 kana\n⬛⬛⬛⬛` }]);
  assert.deepEqual(c.embeds[0].fields[0], { name: 'Solved in 3/8 💡', inline: true, value: `<@${ME}>\nMixed · 4 kana\n⬛⬛⬛⬛\n⬛🟩⬛⬛\n🟩🟩🟩🟩` });
  assert.deepEqual(a.allowed_mentions, { parse: [] });
  assert.equal(a.components[0].components[0].custom_id, 'open:wordle');
});

test('a friend who joins goes on the same card, and can take their guesses off it', async () => {
  const w = start(); await run(w, 'wordle'); const me = await bearer(w, ME), you = await bearer(w, OTHER);
  await guess(w, me, ['aaaa']); await guess(w, you, ['paaaa', 'ncccc'], { puzzleId: word('advanced', 5) });
  assert.equal(sent(w).length, 2);
  const { fields } = sent(w)[1].body.embeds[0];
  assert.equal(fields.length, 2);
  assert.ok(fields.some((f) => f.value === `<@${OTHER}>\nN1+ · 5 kana\n🟨⬛⬛⬛⬛\n🟦🟩🟩🟩🟩`));
  await post(w, 'hide', { instanceId: INSTANCE, channelId: CHANNEL }, you);
  assert.doesNotMatch(JSON.stringify(sent(w)[2].body), new RegExp(OTHER));
});

test('eight wrong guesses read as X/8, and a late update never takes a guess back', async () => {
  const w = start(); await run(w, 'wordle'); const me = await bearer(w, ME);
  await guess(w, me, Array(8).fill('aaaa')); await guess(w, me, Array(7).fill('aaaa'));
  assert.ok(sent(w).every((c) => c.body.embeds[0].fields[0].name === 'X/8'));
});

test('no card without a command that opened it here, in another server, or when it’s off', async () => {
  for (const [card, more] of [['server', { guild: '900000000000000099' }], ['server', { dm: true }], ['off', {}], ['server', null], ['server', { extra: { application_id: APP, channel_id: '900000000000000077', token: TOKEN } }]]) {
    const w = start(card); if (more) await run(w, 'wordle', more);
    assert.equal((await guess(w, await bearer(w, ME), ['aaaa'])).status, 200);
    assert.equal(sent(w).length, 0, JSON.stringify([card, more]));
  }
  const dm = start('everywhere'); await run(dm, 'wordle', { dm: true });
  await guess(dm, await bearer(dm, ME), ['aaaa']);
  assert.equal(sent(dm).length, 1);
});

test('after Discord’s 15 minutes the card is left alone, and the next command starts a new one', async () => {
  const w = start(); await run(w, 'wordle'); const me = await bearer(w, ME); await guess(w, me, ['aaaa']);
  for (const t of ['activity_cards', 'activity_launches']) w.env.DB.raw.exec(`UPDATE ${t} SET at = at - 900`);
  await guess(w, me, ['aaaa', 'aaaa']);
  assert.equal(sent(w).length, 1);
  await run(w, 'wordle'); await guess(w, me, ['aaaa', 'aaaa', 'aaaa']);
  assert.deepEqual(sent(w).map((c) => c.key.split(' ')[0]), ['POST', 'POST']);
});

test('a card Discord turned down can be tried again; made-up progress is refused', async () => {
  const w = start(); await run(w, 'wordle'); const me = await bearer(w, ME);
  w.answers[`POST ${HOOK}`] = () => new Response('{}', { status: 403 });
  await guess(w, me, ['aaaa']); delete w.answers[`POST ${HOOK}`]; await guess(w, me, ['aaaa', 'aaaa']);
  assert.equal(sent(w).length, 2);
  for (const bad of [[], ['aaa'], ['かaaa'], ['cccc', 'aaaa'], Array(9).fill('aaaa')]) assert.equal((await guess(w, me, bad)).status, 400, JSON.stringify(bad));
  assert.equal((await guess(w, me, ['aaaa'], { puzzleId: 'wordle-2020-01-01-mixed-4' })).status, 400);
  assert.equal((await guess(w, 'nobody', ['aaaa'])).status, 401);
});

test('“Remove my results” takes everything with it', async () => {
  const w = start(); await run(w, 'wordle'); const me = await bearer(w, ME); await guess(w, me, ['aaaa']);
  await post(w, 'forget', {}, me);
  for (const t of ['activity_progress', 'activity_launches']) assert.equal(w.env.DB.raw.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, 0);
});
