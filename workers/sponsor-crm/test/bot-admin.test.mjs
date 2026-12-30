// The bot's dashboard (src/bot-admin.js): who can open it, what it saves, and what it sends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, player, solve, cron, GUILD, CHANNEL, ROLE, WORDLE_CHANNEL } from './helpers.mjs';

const { default: app } = await import('../src/index.js');
const { issueToken } = await import('../src/auth.js');
const { saveSettings, botSettings } = await import('../src/bot-daily.js');
const { chicagoTime, nextTime, sendDue } = await import('../src/bot-admin.js');
const { LINES, DATES } = await import('../../discord-status/src/lines.js');

console.error = () => {};
const OTHER = '900000000000000009', QUIET = '900000000000000010', SECOND = '900000000000000011', ELSEWHERE = '900000000000000012', THEIRS = '900000000000000013';
const post = (id) => `POST /channels/${id}/messages`;
const sent = (w) => w.posts().filter((c) => c.auth).map((c) => c.key);

const BASE = String(1024 + 2048 + 16384);            // see, send, embed
const me = '1587587182380720230';
async function desk(more) {
  const w = world(more);
  const server = (id, name, channels, roles) => {
    w.answers[`GET /guilds/${id}`] = Response.json({ name, approximate_member_count: 1234 });
    w.answers[`GET /guilds/${id}/channels`] = Response.json(channels);
    w.answers[`GET /guilds/${id}/roles`] = Response.json([{ id, name: '@everyone', position: 0, permissions: BASE }, ...roles]);
    w.answers[`GET /guilds/${id}/members/${me}`] = Response.json({ roles: ['7'] });
    channels.forEach((c) => { w.answers[`GET /channels/${c.id}`] = Response.json({ id: c.id, guild_id: id }); });
  };
  w.answers['GET /users/@me'] = Response.json({ id: me });
  w.answers['GET /users/@me/guilds'] = Response.json([{ id: GUILD, name: 'まだまだ' }, { id: SECOND, name: 'Test' }]);
  server(GUILD, 'まだまだ', [
    { id: '1', type: 4, name: 'Games', position: 1 }, { id: CHANNEL, type: 0, name: 'crossword', parent_id: '1', position: 2 },
    { id: WORDLE_CHANNEL, type: 0, name: 'wordle', parent_id: '1', position: 1, permission_overwrites: [{ id: '7', type: 0, allow: String(1 << 17), deny: '0' }] },
    { id: OTHER, type: 5, name: 'news', position: 0, permission_overwrites: [{ id: GUILD, type: 0, allow: '0', deny: '2048' }] }, { id: '5', type: 2, name: 'Voice', position: 3 },
  ], [{ id: ROLE, name: 'Daily', position: 1, permissions: '0', mentionable: true }, { id: QUIET, name: 'Quiet', position: 3, permissions: '0' }, { id: '7', name: 'Bot', managed: true, position: 2, permissions: '0' }]);
  server(SECOND, 'Test', [{ id: ELSEWHERE, type: 0, name: 'general', position: 0 }], [{ id: THEIRS, name: 'Theirs', position: 1, permissions: '0' }]);
  // The owner, already signed in
  w.env.DB.raw.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('desk_owner', ?, ?)").run(JSON.stringify({ sub: '1001', email: 'jared@jareddesu.com' }), '2026-12-01');
  const { token } = await issueToken(w.env, 1, '1001');
  w.call = async (method, path, body, auth = `Bearer ${token}`) => {
    const res = await app.fetch(new Request(`https://worker.test/api/bot${path}`, { method, headers: { ...(auth ? { Authorization: auth } : {}), Origin: 'https://www.jareddesu.com' }, ...(body ? { body: JSON.stringify(body) } : {}) }), { ...w.env, ALLOWED_ORIGINS: 'https://www.jareddesu.com' }, { waitUntil() {} });
    return { status: res.status, ...(await res.json()) };
  };
  return w;
}
const people = (w, day = '2026-12-28') => { for (const [name, points] of [['Aiko', 30], ['@everyone <@&900000000000000010>', 20], ['{{date}} $& **x**', 10]]) solve(w.env, player(w.env, { name }), `${day}-beginner-mini`, { points }); player(w.env, { name: 'Hidden', optIn: 0 }); };
const MESSAGE = { name: 'Stream', text: 'Live at 7!', channel: CHANNEL, repeat: 'weekly', days: '5', time: '18:00' };

test('nobody gets in without Jared’s session: every route, reading or changing', async () => {
  const w = await desk();
  for (const [m, p] of [['GET', ''], ['GET', '/preview?post=crossword'], ['PUT', '/settings'], ['PUT', '/status'], ['POST', '/try'], ['POST', '/messages'], ['PATCH', '/messages/x'], ['DELETE', '/messages/x']]) {
    for (const auth of ['', 'Bearer nope', `Bearer ${(await issueToken(w.env, 2, '1001')).token}`]) {
      const r = await w.call(m, p, m === 'GET' || m === 'DELETE' ? null : { live: true, ...MESSAGE }, auth);
      assert.deepEqual([r.status, Object.keys(r)], [401, ['status', 'error', 'details'].filter((k) => k in r)], `${m} ${p}`);
    }
  }
  assert.equal(w.calls.length, 0);
  assert.equal((await botSettings(w.env)).live, false);
});

test('it shows the channels and roles of the servers the bot is in, what it may do there, and never the token', async () => {
  const w = await desk();
  const r = await w.call('GET', '');
  assert.deepEqual(r.servers.map((x) => x.name), ['まだまだ', 'Test']);
  assert.deepEqual(r.servers[0].channels.map((c) => [c.name, c.group, c.post, c.pingAny]), [['news', null, false, false], ['wordle', 'Games', true, true], ['crossword', 'Games', true, false]]);
  assert.deepEqual(r.servers[0].roles, [{ id: QUIET, name: 'Quiet', mentionable: false }, { id: ROLE, name: 'Daily', mentionable: true }]);
  assert.equal(r.settings.live, false);
  assert.deepEqual([r.settings.role, r.settings.resultsRole, r.settings.wordleRole], [null, null, null], 'nobody is pinged to start with');
  assert.equal(r.settings.resultsAt, '09:05');
  assert.equal(r.status.lines.length, LINES.length);
  assert.ok(!JSON.stringify(r).includes('test-token'));
});

test('before it’s in a server, or with Discord down: it opens, and channels can’t be picked', async () => {
  const w = await desk();
  w.answers['GET /users/@me/guilds'] = Response.json([]);
  assert.deepEqual((await w.call('GET', '')).servers, []);
  assert.equal((await w.call('PUT', '/settings', { channel: CHANNEL })).status, 400);
  assert.equal((await w.call('POST', '/messages', MESSAGE)).status, 400);
  w.answers['GET /users/@me/guilds'] = new Response('{}', { status: 503 });
  assert.match((await w.call('GET', '')).problem, /Discord/);
  assert.equal((await w.call('POST', '/messages', MESSAGE)).status, 502);
});

test('only channels and roles in that server, and it can’t go live with nowhere to post', async () => {
  const w = await desk();
  assert.equal((await w.call('PUT', '/settings', { channel: '123456789' })).status, 400);
  assert.equal((await w.call('PUT', '/settings', { channel: CHANNEL, role: GUILD })).status, 400, '@everyone');
  assert.equal((await w.call('PUT', '/settings', { channel: CHANNEL, resultsRole: THEIRS })).status, 400, 'another server’s role');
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
  assert.deepEqual(w.posts().map((c) => [c.key, c.body]), [[post(CHANNEL), { content: `<@&${ROLE}> Live at 7! @everyone`, embeds: [], components: [], allowed_mentions: { parse: [], roles: [ROLE] } }]]);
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
  await no({ repeat: 'hourly' }); await no({ text: 'Hi {{name}}' }); await no({ text: '', card: 'nope' }); await no({ role: THEIRS }); await no({ channel: '5' }); await no({ role: '7' }); await no({ repeat: 'once', date: '2020-01-01' }); await no({ repeat: 'once', date: '2027-02-30' });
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

test('the online status: on or off, his own lines, special dates, and what’s coming', async () => {
  const w = await desk();
  const saved = () => JSON.parse(w.env.DB.raw.prepare("SELECT value FROM discord_bot WHERE key = 'status'").get().value);
  assert.equal((await w.call('PUT', '/status', { on: false })).status.on, false);
  assert.deepEqual(saved(), { on: false });
  let r = await w.call('PUT', '/status', { lines: ['まだまだ', ' まだまだ ', '', '復習中'] });
  assert.deepEqual(saved().lines, ['まだまだ', '復習中']);
  assert.equal(r.status.dates.length, DATES.length, 'the special dates stay');
  assert.ok(['まだまだ', '復習中', ...DATES.map((x) => x.text)].includes(r.status.today));
  assert.equal(r.status.next.length, 14);
  const before = saved();
  await w.call('PUT', '/status', { on: true });
  assert.deepEqual(saved(), { ...before, on: true }, 'switching it off and on forgets nothing');
  assert.equal((await w.call('PUT', '/status', { lines: ['x'.repeat(129)] })).status, 400);

  const dates = r.status.dates.map((x) => ({ ...x, on: false }));
  r = await w.call('PUT', '/status', { dates });
  assert.ok(r.status.dates.every((x) => !x.on) && r.status.next.every((x) => !x.special));
  assert.deepEqual(r.status.lines, ['まだまだ', '復習中'], 'the lines stay');
  for (const more of [{ when: '02-30', text: 'x' }, { when: '01-01', text: 'x' }, { when: '05-05', text: ' ' }, null]) assert.equal((await w.call('PUT', '/status', { dates: [...dates, more] })).status, 400);
  r = await w.call('PUT', '/status', { lines: LINES, dates: DATES });
  assert.deepEqual([r.status.own, r.status.soonest, saved().lines, saved().dates], [false, 57, undefined, undefined]);
});

test('each daily post pings its own role, and only that one', async () => {
  const w = await desk(); people(w);
  solve(w.env, player(w.env, { name: 'Ken' }), 'wordle-2026-12-28-mixed-4', { guesses: 4 });
  await w.call('PUT', '/settings', { channel: CHANNEL, wordleChannel: WORDLE_CHANNEL });
  await w.call('PUT', '/settings', { live: true, resultsRole: ROLE });
  await cron(app, w.env, '2026-12-29T15:05:00Z');
  const posts = w.posts().filter((c) => c.auth);
  assert.deepEqual(posts.map((c) => [c.key, c.body.allowed_mentions]), [[post(CHANNEL), { parse: [], roles: [ROLE] }], [post(WORDLE_CHANNEL), { parse: [] }], [post(CHANNEL), { parse: [], roles: [] }]]);
  assert.ok(posts[0].body.content.startsWith(`<@&${ROLE}> `));
  assert.ok(posts.slice(1).every((c) => !c.body.content.includes('<@&')));
  const moved = await w.call('PUT', '/settings', { channel: ELSEWHERE });
  assert.equal(moved.settings.resultsRole, null, 'its role isn’t in the other server');
});

test('live data is filled in when it’s sent, and a player’s name can’t ping or format anything', async () => {
  const w = await desk(); people(w);
  await saveSettings(w.env, { live: true, channel: CHANNEL });
  const text = 'Hi @everyone {{date}}\n{{ week_top3 }}\n{{crossword_theme}} · {{yesterday_players}} played, {{server_members}} here';
  const r = await w.call('POST', '/messages', { ...MESSAGE, text, card: 'week', role: ROLE, repeat: 'daily', time: '09:00' });
  assert.equal(r.messages[0].text, text, 'kept as written');
  w.env.DB.raw.prepare('UPDATE bot_messages SET next_at = ?').run('2026-12-29T15:00:00.000Z');
  await sendDue(w.env, Date.parse('2026-12-29T15:00:00Z'));
  const [{ body }] = w.posts();
  assert.equal(body.content, [
    `<@&${ROLE}> Hi @everyone Tue, Dec 29`, '🥇 Aiko: 30', '🥈 \\@everyone \\<\\@&900000000000000010\\>: 20', '🥉 {{date}} $& \\*\\*x\\*\\*: 10',
    'Body & health · 体と健康 · 3 played, 1,234 here',
  ].join('\n'));
  assert.deepEqual(body.allowed_mentions, { parse: [], roles: [ROLE] });
  assert.match(body.embeds[0].title, /This week’s points · Dec 28 to Dec 29/);
  assert.ok(!JSON.stringify(body).includes('Hidden'));
});

test('no data when it’s time: nothing is posted, and the dashboard says why', async () => {
  const w = await desk();
  await saveSettings(w.env, { live: true, channel: CHANNEL });
  const at = Date.parse('2026-12-29T15:00:00Z');
  for (const [text, card, why] of [['Top: {{last_week_leader}}', null, /nobody has points for last week/], ['Look', 'results', /nobody played the day before/], ['{{crossword_theme}}', 'crossword', /no crossword theme for the day, and the site has no crossword/], ['{{server_members}}', null, /member count/]]) {
    w.answers.noPuzzle = true; w.answers[`GET /guilds/${GUILD}`] = new Response('{}', { status: 500 });
    const { messages: [m] } = await w.call('POST', '/messages', { ...MESSAGE, text, card, repeat: 'daily' });
    w.env.DB.raw.prepare('UPDATE bot_messages SET next_at = ? WHERE id = ?').run(new Date(at).toISOString(), m.id);
    await sendDue(w.env, at);
    const [after] = (await w.call('GET', '')).messages;
    assert.match(after.note, /^Skipped: /); assert.match(after.note, why);
    assert.ok(Date.parse(after.next_at) > at, 'and it’s still on for the next time');
    await w.call('DELETE', `/messages/${m.id}`);
  }
  assert.equal(w.posts().length, 0);
});

test('trying a message shows it filled in and changes nothing', async () => {
  const w = await desk();
  const r = await w.call('POST', '/try', { ...MESSAGE, text: 'Today: {{crossword_theme}}', card: 'crossword', role: ROLE, repeat: 'daily' });
  assert.equal(r.role, ROLE);
  assert.ok(!r.message.content.includes('{{') && !r.message.content.includes('<@&'));
  assert.equal((await w.call('POST', '/try', { ...MESSAGE, text: '{{last_week_top3}}' })).problem, 'nobody has points for last week');
  assert.equal((await w.call('POST', '/try', { ...MESSAGE, text: '{{oops}}' })).status, 400);
  assert.equal(w.posts().length, 0);
  assert.deepEqual((await w.call('GET', '')).messages, []);
});

test('previews send nothing', async () => {
  const w = await desk();
  assert.match((await w.call('GET', '/preview?post=crossword')).message.content, /crossword/);
  assert.equal((await w.call('GET', '/preview?post=results')).message, null);
  assert.equal(w.posts().length, 0);
});
