// The desk's Users tab: every account (GET /api/plus) and the numbers made from them
// (scripts/manage/users.js). An account is a site user; some of them support the site.

import test from 'node:test';
import assert from 'node:assert/strict';
import { world, player } from './helpers.mjs';
import { planOf, summarizeUsers, filterUsers, mondayOf, dayOf } from '../../../scripts/manage/users.js';

const { default: app } = await import('../src/index.js');
const { listPlus } = await import('../src/plus.js');
const DAY = 86400000, now = Date.now(), ago = (n) => new Date(now - n * DAY).toISOString();

test('an account says when it was last active, from sign-ins, saves and daily puzzles', async () => {
  const { env } = world(), raw = env.DB.raw;
  const ids = ['in', 'save', 'tool', 'game', 'never'].map((name) => player(env, { name, optIn: 0, discord: name === 'game' ? '55' : null }));
  const [a, b, c, d, e] = ids;
  for (const id of [a, b, c, d]) raw.prepare('UPDATE plus_users SET last_login = ? WHERE id = ?').run(ago(60), id);
  raw.prepare('UPDATE plus_users SET last_login = ? WHERE id = ?').run(ago(1), a);
  raw.prepare("INSERT INTO plus_saves (user_id, data, updated_at) VALUES (?, '{}', ?)").run(b, ago(2));
  for (const [g, n] of [['kana', 9], ['kanji', 3]]) raw.prepare("INSERT INTO tool_saves (user_id, game, data, updated_at) VALUES (?, ?, '{}', ?)").run(c, g, ago(n));
  raw.prepare("INSERT INTO game_results (game, puzzle_id, day, user_id, won, solved_at) VALUES ('wordle', 'w', ?, ?, 1, ?)").run(ago(4).slice(0, 10), d, ago(4));
  const { users } = await listPlus(env.DB), by = Object.fromEntries(users.map((u) => [u.id, u]));
  assert.deepEqual(ids.map((id) => by[id].active_at), [ago(1), ago(2), ago(3), ago(4), null]);
  assert.deepEqual([by[d].discord, by[a].discord], [true, false]);
  assert.ok(!JSON.stringify(users).includes('"55"'), 'the Discord ID itself isn’t sent');
  assert.equal(by[e].last_login, null);
});

const user = (x) => ({ email: 'a@example.com', name: null, created_at: ago(100), last_login: ago(50), active_at: ago(50), supporter: false, granted: false, revoked: false, sub: null, once: { n: 0, total: 0 }, ...x });
const sub = (x) => ({ live: true, status: 'active', old: false, plan: 'month', amount: 500, ends: false, ...x });

test('each account is counted once, under how it supports the site', () => {
  const cases = [
    [{ supporter: true, sub: sub(), granted: true, once: { n: 1, total: 300 } }, 'month'], [{ supporter: true, sub: sub({ status: 'past_due', ends: true }) }, 'month'],
    [{ supporter: true, sub: sub({ old: true }) }, 'old'], [{ supporter: true, granted: true }, 'given'], [{ supporter: true, once: { n: 2, total: 1300 } }, 'once'],
    [{ supporter: true, sub: sub({ live: false, status: 'canceled' }) }, 'once'], [{ sub: sub({ live: false, old: true, status: 'canceled' }) }, 'none'],
    [{ granted: true, revoked: true }, 'none'], [{}, 'none'], [{ last_login: null, supporter: true, granted: true }, 'invited'],
  ];
  for (const [x, want] of cases) assert.equal(planOf(user(x)), want, JSON.stringify(x));
  const sum = summarizeUsers(cases.map(([x]) => user(x)));
  assert.deepEqual([sum.total, sum.invited, sum.supporters], [9, 1, 5]);
  assert.deepEqual([sum.monthly, sum.once, sum.onceN], [500, 1600, 3], 'one that’s ending no longer counts as monthly money');
  assert.equal(sum.plans.month + sum.plans.once + sum.plans.given + sum.plans.old + sum.plans.none, sum.total);
});

test('weeks start on Monday in Jared’s time, and active means the last 30 days', () => {
  const at = Date.parse('2026-12-30T18:00:00Z');          // a Wednesday
  assert.equal(mondayOf('2026-12-28'), '2026-12-28');
  assert.equal(mondayOf('2026-12-27'), '2026-12-21');
  assert.equal(dayOf('2026-12-28T04:00:00Z'), '2026-12-27');
  const sum = summarizeUsers([
    user({ created_at: '2026-12-28T07:00:00Z', active_at: '2026-12-29T00:00:00Z' }),
    user({ created_at: '2026-12-28T04:00:00Z', active_at: '2026-12-01T00:00:00Z' }),          // still Sunday in Chicago
    user({ created_at: '2026-01-01T00:00:00Z', active_at: '2026-11-20T00:00:00Z' }),
  ], at);
  assert.deepEqual([sum.thisWeek, sum.lastWeek, sum.active], [1, 1, 2]);
  assert.equal(sum.weeks.length, 12);
  assert.deepEqual(sum.weeks.at(-1), { week: '2026-12-28', n: 1, now: true });
});

test('search looks at emails and names, and finds invited people too', () => {
  const all = [user({ email: 'mika@example.com', name: 'Mika' }), user({ email: 'ken@example.com', supporter: true, granted: true }), user({ email: 'new@example.com', last_login: null, supporter: true, granted: true, grant_note: 'tester' })];
  const emails = (o) => filterUsers(all, o).map((u) => u.email.split('@')[0]);
  assert.deepEqual(emails({}), ['mika', 'ken']);
  assert.deepEqual(emails({ q: 'MIKA' }), ['mika']);
  assert.deepEqual(emails({ q: 'tester' }), ['new']);
  assert.deepEqual(emails({ plan: 'given' }), ['ken']);
  assert.deepEqual(emails({ plan: 'invited' }), ['new']);
  assert.deepEqual(emails({ plan: 'given', q: 'mika' }), []);
});

test('the waitlist is closed, and the link in its email still answers', async () => {
  const { env } = world(), ask = (method, path) => app.fetch(new Request(`https://worker.test${path}`, { method, headers: { Origin: 'https://www.jareddesu.com' }, body: method === 'POST' ? '{"email":"a@example.com"}' : undefined }), env, { waitUntil() {} });
  env.ALLOWED_ORIGINS = 'https://www.jareddesu.com';
  assert.equal((await ask('POST', '/public/crossword-interest')).status, 404);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM crossword_waitlist').get().n, 0);
  const gone = await ask('GET', `/public/crossword-leave?t=${'a'.repeat(32)}`);
  assert.equal(gone.status, 200);
  assert.match(await gone.text(), /off the list/);
});
