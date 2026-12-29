// The bot's dashboard (src/bot-admin.js): who can open it, what it saves, and what it sends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, player, solve, cron, GUILD, CHANNEL, ROLE, WORDLE_CHANNEL } from './helpers.mjs';

const { default: app } = await import('../src/index.js');
const { issueToken } = await import('../src/auth.js');
const { saveSettings, botSettings } = await import('../src/bot-daily.js');
const { chicagoTime, nextTime, sendDue } = await import('../src/bot-admin.js');
const { LINES } = await import('../../discord-status/src/lines.js');

console.error = () => {};
const OTHER = '900000000000000009';
const post = (id) => `POST /channels/${id}/messages`;
const sent = (w) => w.posts().filter((c) => c.auth).map((c) => c.key);

async function desk(more) {
  const w = world(more);
  w.answers[`GET /guilds/${GUILD}`] = Response.json({ name: 'まだまだ' });
  w.answers[`GET /guilds/${GUILD}/channels`] = Response.json([
    { id: '1', type: 4, name: 'Games', position: 1 }, { id: CHANNEL, type: 0, name: 'crossword', parent_id: '1', position: 2 },
    { id: WORDLE_CHANNEL, type: 0, name: 'wordle', parent_id: '1', position: 1 }, { id: OTHER, type: 5, name: 'news', position: 0 }, { id: '5', type: 2, name: 'Voice', position: 3 },
  ]);
  w.answers[`GET /guilds/${GUILD}/roles`] = Response.json([{ id: GUILD, name: '@everyone', position: 0 }, { id: ROLE, name: 'Daily', position: 1 }, { id: '7', name: 'Bot', managed: true, position: 2 }]);
  const { token } = await issueToken(w.env, 1);
  w.call = async (method, path, body, auth = `Bearer ${token}`) => {
    const res = await app.fetch(new Request(`https://worker.test/api/bot${path}`, { method, headers: { ...(auth ? { Authorization: auth } : {}), Origin: 'https://www.jareddesu.com' }, ...(body ? { body: JSON.stringify(body) } : {}) }), { ...w.env, ALLOWED_ORIGINS: 'https://www.jareddesu.com' }, { waitUntil() {} });
    return { status: res.status, ...(await res.json()) };
  };
  return w;
}
const MESSAGE = { name: 'Stream', text: 'Live at 7!', channel: CHANNEL, repeat: 'weekly', days: '5', time: '18:00' };

test('nobody gets in without Jared’s session: every route, reading or changing', async () => {
  const w = await desk();
  for (const [m, p] of [['GET', ''], ['GET', '/preview?post=crossword'], ['PUT', '/settings'], ['PUT', '/status'], ['POST', '/messages'], ['PATCH', '/messages/x'], ['DELETE', '/messages/x']]) {
    for (const auth of ['', 'Bearer nope', `Bearer ${(await issueToken(w.env, 2)).token}`]) {
      const r = await w.call(m, p, m === 'GET' || m === 'DELETE' ? null : { live: true, ...MESSAGE }, auth);
      assert.deepEqual([r.status, Object.keys(r)], [401, ['status', 'error', 'details'].filter((k) => k in r)], `${m} ${p}`);
    }
  }
  assert.equal(w.calls.length, 0);
  assert.equal((await botSettings(w.env)).live, false);
});

test('it shows the server’s own channels in order, and never the token', async () => {
  const w = await desk();
  const r = await w.call('GET', '');
  assert.equal(r.server.name, 'まだまだ');
  assert.deepEqual(r.server.channels.map((c) => [c.name, c.group]), [['news', null], ['wordle', 'Games'], ['crossword', 'Games']]);
  assert.deepEqual(r.server.roles, [{ id: ROLE, name: 'Daily' }]);
  assert.equal(r.settings.live, false);
  assert.equal(r.settings.resultsAt, '09:05');
  assert.equal(r.status.lines.length, LINES.length);
  assert.ok(!JSON.stringify(r).includes('test-token'));
});

test('before it’s in a server: it opens, and channels can’t be picked yet', async () => {
  const w = await desk(); w.env.DISCORD_BOT_GUILD_ID = undefined;
  assert.equal((await w.call('GET', '')).server, null);
  assert.equal((await w.call('PUT', '/settings', { channel: CHANNEL })).status, 400);
  assert.equal((await w.call('POST', '/messages', MESSAGE)).status, 400);
});

test('only channels and roles in that server, and it can’t go live with nowhere to post', async () => {
  const w = await desk();
  assert.equal((await w.call('PUT', '/settings', { channel: '123456789' })).status, 400);
  assert.equal((await w.call('PUT', '/settings', { role: GUILD })).status, 400, '@everyone');
  assert.equal((await w.call('PUT', '/settings', { live: true })).status, 400);
  assert.equal((await w.call('PUT', '/settings', { resultsAt: '09:07' })).status, 400);
  assert.equal((await w.call('PUT', '/settings', { channel: CHANNEL, role: ROLE })).settings.live, false);
  assert.equal((await w.call('PUT', '/settings', { live: true })).settings.live, true);
  assert.equal(w.posts().length, 0);
});

test('each daily post: its own switch, channel and time', async () => {
  const w = await desk();
  const a = player(w.env, { name: 'Aiko' }); solve(w.env, a, '2026-12-28-beginner-mini'); solve(w.env, a, 'wordle-2026-12-28-mixed-4', { guesses: 4 });
  await saveSettings(w.env, { live: true, channel: CHANNEL, crosswordChannel: OTHER, wordleChannel: WORDLE_CHANNEL, crosswordAt: '07:30', resultsAt: '20:00', wordleOn: false });
  await cron(app, w.env, '2026-12-29T13:30:00Z');
  assert.deepEqual(sent(w), [post(OTHER)]);
  await cron(app, w.env, '2026-12-29T15:05:00Z');            // the old time: nothing
  await cron(app, w.env, '2026-12-30T01:55:00Z');
  assert.equal(sent(w).length, 1);
  await cron(app, w.env, '2026-12-30T02:00:00Z');            // 8 PM on the 29th in Chicago
  assert.deepEqual(sent(w), [post(OTHER), post(CHANNEL)]);
  await saveSettings(w.env, { live: true, channel: CHANNEL, crosswordOn: false, resultsOn: false, wordleOn: false });
  await cron(app, w.env, '2026-12-30T15:05:00Z');
  assert.equal(w.posts().length, 2, 'all off: not even the webhook');
});

test('a scheduled message goes out once, at its time, pinging only its role', async () => {
  const w = await desk();
  await saveSettings(w.env, { live: true, channel: CHANNEL });
  const r = await w.call('POST', '/messages', { ...MESSAGE, role: ROLE, text: 'Live at 7! @everyone' });
  const [m] = r.messages, at = Date.parse(m.next_at);
  assert.equal(new Date(at).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'long', hour: 'numeric' }), 'Friday 6 PM');
  await sendDue(w.env, at - 60000);
  assert.equal(w.posts().length, 0);
  await Promise.all([sendDue(w.env, at + 1000), sendDue(w.env, at + 1000)]);
  await sendDue(w.env, at + 300000);
  assert.deepEqual(w.posts().map((c) => [c.key, c.body]), [[post(CHANNEL), { content: `<@&${ROLE}> Live at 7! @everyone`, allowed_mentions: { parse: [], roles: [ROLE] } }]]);
  const [after] = (await w.call('GET', '')).messages;
  assert.equal(Date.parse(after.next_at) - at, 7 * 86400000);
  assert.ok(after.last_at);
});

test('test mode, late, refused, off: what happens to a scheduled message', async () => {
  const w = await desk();
  const [m] = (await w.call('POST', '/messages', { ...MESSAGE, repeat: 'daily' })).messages, at = Date.parse(m.next_at), DAY = 86400000;
  const one = async () => (await w.call('GET', '')).messages[0];
  await sendDue(w.env, at);
  assert.equal(w.posts().length, 0);
  assert.match((await one()).note, /test mode/);
  await saveSettings(w.env, { live: true, channel: CHANNEL });
  await sendDue(w.env, at + DAY + 3 * 3600000);
  assert.equal(w.posts().length, 0);
  assert.match((await one()).note, /late/);
  w.answers[post(CHANNEL)] = new Response('{}', { status: 503 });
  await sendDue(w.env, at + 2 * DAY);
  w.answers[post(CHANNEL)] = null;
  await sendDue(w.env, at + 2 * DAY + 300000);
  assert.equal(w.posts().length, 2);
  assert.equal((await one()).note, null);
  w.answers[post(CHANNEL)] = () => { throw new Error('cut off'); };
  await sendDue(w.env, at + 3 * DAY); await sendDue(w.env, at + 3 * DAY + 300000);
  assert.equal(w.posts().length, 3, 'it may have gone out, so it isn’t sent again');
  assert.equal((await w.call('PATCH', `/messages/${m.id}`, { on: false })).messages[0].on, false);
  await sendDue(w.env, at + 9 * DAY);
  assert.equal(w.posts().length, 3);
  assert.deepEqual((await w.call('DELETE', `/messages/${m.id}`)).messages, []);
});

test('what a scheduled message has to have', async () => {
  const w = await desk();
  const no = async (x) => assert.equal((await w.call('POST', '/messages', { ...MESSAGE, ...x })).status, 400, JSON.stringify(x));
  await no({ text: ' ' }); await no({ text: 'x'.repeat(2001) }); await no({ days: '' }); await no({ time: '18:01' }); await no({ time: '25:00' });
  await no({ repeat: 'hourly' }); await no({ channel: '5' }); await no({ role: '7' }); await no({ repeat: 'once', date: '2020-01-01' }); await no({ repeat: 'once', date: '2027-02-30' });
  assert.equal((await w.call('PATCH', '/messages/none', { on: false })).status, 404);
});

test('Chicago time, through both clock changes', () => {
  const at = (d, t) => new Date(chicagoTime(d, t)).toISOString();
  assert.equal(at('2027-01-15', '09:05'), '2027-01-15T15:05:00.000Z');
  assert.equal(at('2027-07-15', '09:05'), '2027-07-15T14:05:00.000Z');
  assert.equal(at('2027-03-14', '02:30'), '2027-03-14T08:30:00.000Z');      // skipped: 3:30 instead
  assert.equal(at('2027-11-07', '01:30'), '2027-11-07T06:30:00.000Z');      // happens twice: the first
  const daily = { repeat: 'daily', days: '', time: '09:00' };
  assert.equal(new Date(nextTime(daily, Date.parse('2027-03-13T15:00:00Z'))).toISOString(), '2027-03-14T14:00:00.000Z');
  assert.equal(nextTime({ repeat: 'once', date: '2027-01-01', time: '09:00' }, Date.parse('2027-01-02')), null);
});

test('the online status: on or off, his own lines, and back to the built-in ones', async () => {
  const w = await desk();
  const saved = () => JSON.parse(w.env.DB.raw.prepare("SELECT value FROM discord_bot WHERE key = 'status'").get().value);
  assert.equal((await w.call('PUT', '/status', { on: false })).status.on, false);
  assert.deepEqual(saved(), { on: false });
  const r = await w.call('PUT', '/status', { lines: ['まだまだ', ' まだまだ ', '', '復習中'] });
  assert.deepEqual(saved(), { on: false, lines: ['まだまだ', '復習中'] });
  assert.ok(['まだまだ', '復習中'].includes(r.status.today));
  await w.call('PUT', '/status', { on: true });
  assert.deepEqual(saved(), { on: true, lines: ['まだまだ', '復習中'] });
  assert.equal((await w.call('PUT', '/status', { lines: ['x'.repeat(129)] })).status, 400);
  await w.call('PUT', '/status', { lines: LINES });
  assert.deepEqual(saved(), { on: true });
});

test('previews send nothing', async () => {
  const w = await desk();
  assert.match((await w.call('GET', '/preview?post=crossword')).message.content, /crossword/);
  assert.equal((await w.call('GET', '/preview?post=results')).message, null);
  assert.equal(w.posts().length, 0);
});
