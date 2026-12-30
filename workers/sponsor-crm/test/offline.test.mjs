// Playing without a connection (scripts/manage/offline-rules.js, src/offline.js): what still holds is done once,
// what changed waits, and Claude can only hold an email back.

import test from 'node:test';
import assert from 'node:assert/strict';
import { start, msg, sends, claude, ME } from './google.mjs';
import { toItem, fold, overlay } from '../../../scripts/manage/offline-rules.js';

const HOUR = 3600000;
// What the page would save: made from the desk's answers at that moment, like offline.js does
async function away(w) {
  const get = async (p) => (await w.api('GET', p)).body; const [state, game, review, mail] = [await get('state'), await get('game'), await get('review'), await get('mail')];
  const threads = Object.fromEntries(await Promise.all(mail.threads.map(async (t) => [t.id, await get(`mail/thread/${t.id}`)]))); let items = [];
  const view = () => ({ state: overlay('state', state, items), game: overlay('game', game, items), review, mail, thread: (id) => threads[id] || null, calItem: () => null, occurrence: () => null });
  return { get items() { return items; }, state, press(method, path, body, at = Date.now() - HOUR) { const made = toItem(method, path, body, view(), { key: crypto.randomUUID(), at }); made.forEach((i) => { items = fold(items, i); }); return made[0]; } };
}
const check = async (w, items) => { const r = await w.api('POST', 'offline/check', { items }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const run = async (w, item) => { const r = await w.api('POST', 'offline/do', { item }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const reply = (text = 'Hi Dai,\n\n$600 it is.\n\nJared') => ({ key: crypto.randomUUID(), thread: 'thread-nami', last: 'm-2', to: 'dai@namitravel.example', subject: 'Re: Spring video', text });

test('it needs the owner’s session, and refuses what it doesn’t know', async () => {
  const w = await start();
  for (const p of ['check', 'do']) assert.equal((await w.api('POST', `offline/${p}`, {}, false)).status, 401);
  const key = crypto.randomUUID();
  for (const item of [null, { kind: 'settings', key }, { kind: 'edit', key, type: 'constructor', id: key, data: {} }, { kind: 'step', key, video_id: 'x' }, { kind: 'step', key: 'short', video_id: key }]) assert.equal((await w.api('POST', 'offline/do', { item })).status, 400);
  assert.equal((await w.api('POST', 'offline/check', { items: [] })).status, 400); assert.equal((await w.api('POST', 'offline/check', { items: Array(21).fill({}) })).status, 400);
});

test('an email that still holds goes out once, exactly as written', async () => {
  const w = await start(); const o = await away(w); const i = o.press('POST', 'mail/send', reply());
  assert.match(i.what, /^Email to /); assert.equal(i.about, 'Nami Travel');
  const r = await check(w, o.items); assert.equal(r.results[0].state, 'ok'); assert.equal(r.claude.on, false); assert.equal(sends(w.g).length, 0);
  assert.equal((await run(w, i)).state, 'done'); assert.equal((await run(w, i)).state, 'already'); assert.equal(sends(w.g).length, 1);
  assert.match(Buffer.from(JSON.parse(sends(w.g)[0].body).raw, 'base64url').toString(), /To: dai@namitravel\.example/);
});

test('an email waits when they wrote again, when he answered elsewhere, and when it may have gone', async () => {
  const w = await start(); const o = await away(w); const i = o.press('POST', 'mail/send', reply());
  w.g.threads['thread-nami'].push(msg('m-3', 'dai@namitravel.example', 'Actually, $450?', { at: '2026-12-29T15:00:00Z' }));
  let r = (await check(w, [i])).results[0]; assert.equal(r.state, 'changed'); assert.match(r.why, /wrote again/); assert.equal(r.saw, 'Actually, $450?'); assert.equal(r.can, 'read');
  assert.equal((await run(w, i)).state, 'changed'); assert.equal((await run(w, { ...i, sure: true, at: Date.now() })).state, 'changed');
  w.g.threads['thread-nami'].splice(2, 1, msg('m-3', `Jared <${ME}>`, 'Hold on', { labels: ['SENT'], at: '2026-12-29T15:00:00Z' }));
  r = (await check(w, [i])).results[0]; assert.match(r.why, /already answered/);
  delete w.g.threads['thread-nami']; r = (await check(w, [i])).results[0]; assert.match(r.why, /gone/);
  w.env.DB.raw.prepare("INSERT INTO mail_sent (key, status, at) VALUES (?, 'unsure', '')").run(i.key); assert.match((await run(w, i)).why, /may have gone out/);
  assert.equal(sends(w.g).length, 0);
});

test('an email waits when its deal moved, and his yes to the new facts sends it', async () => {
  const w = await start(); const o = await away(w); const i = o.press('POST', 'mail/send', reply());
  await w.api('PATCH', `deals/${w.deal}`, { quoted: 550 });
  const r = (await check(w, [i])).results[0]; assert.match(r.why, /offer was 500, now 550/); assert.equal(r.can, 'accept');
  assert.equal((await run(w, { ...i, base: r.base })).state, 'done'); assert.equal(sends(w.g).length, 1);
});

test('his own change made offline before the email is no surprise', async () => {
  const w = await start(); const o = await away(w); o.press('PATCH', `deals/${w.deal}`, { quoted: 600 }); o.press('POST', 'mail/send', reply());
  const r = await check(w, o.items); assert.deepEqual(r.results.map((x) => x.state), ['ok', 'ok']);
  for (const i of o.items) assert.equal((await run(w, i)).state, 'done'); assert.equal(sends(w.g).length, 1);
});

test('an old email asks again', async () => {
  const w = await start(); const o = await away(w); const i = o.press('POST', 'mail/send', reply(), Date.now() - 4 * 24 * HOUR);
  assert.match((await check(w, [i])).results[0].why, /three days/); assert.equal((await run(w, { ...i, at: Date.now() })).state, 'done');
});

test('filming steps count once, and undoing one offline leaves nothing to do', async () => {
  const w = await start(); const v = (await w.api('POST', 'videos', { title: 'Kana in a week', publish_date: '2027-01-20' })).body.id;
  const o = await away(w); o.press('POST', 'game/step', { video_id: v, step: 'filmed', done: true }); assert.equal(o.items[0].what, 'Filmed');
  o.press('POST', 'game/step', { video_id: v, step: 'filmed', done: false }); assert.equal(o.items.length, 0);
  const i = o.press('POST', 'game/step', { video_id: v, step: 'filmed', done: true }); const before = (await w.api('GET', 'game')).body.total;
  assert.equal((await run(w, i)).state, 'done'); const after = (await w.api('GET', 'game')).body.total; assert.ok(after > before);
  assert.equal((await run(w, i)).state, 'already'); assert.equal((await w.api('GET', 'game')).body.total, after);
});

test('records: a change made elsewhere is never written over, a new one is made once', async () => {
  const w = await start(); const o = await away(w);
  const e = o.press('PATCH', `companies/${w.co}`, { fit: 'Low', notes: 'Slow to pay' }); const n = o.press('POST', 'companies', { name: 'Kumo Tea', fit: 'High' }); const d = o.press('POST', 'deals', { company_id: n.id, stage: 'Researching', source: 'Cold' });
  assert.ok(overlay('state', o.state, o.items).deals.some((x) => x.company_id === n.id));
  await w.api('PATCH', `companies/${w.co}`, { fit: 'Medium' });
  const r = await check(w, o.items); assert.deepEqual(r.results.map((x) => x.state), ['changed', 'ok', 'ok']); assert.match(r.results[0].why, /is Medium now, you set Low/);
  for (const i of [n, d]) { assert.equal((await run(w, i)).state, 'done'); assert.equal((await run(w, i)).state, 'already'); }
  assert.equal((await w.api('GET', 'state')).body.companies.filter((c) => c.name === 'Kumo Tea').length, 1);
  assert.equal((await run(w, { ...e, base: r.results[0].base })).state, 'done'); assert.equal((await w.api('GET', 'state')).body.companies.find((c) => c.id === w.co).fit, 'Low');
  const twin = o.press('POST', 'companies', { name: 'Kumo Tea' }); assert.match((await run(w, twin)).why, /already one of your companies/);
});

test('vetting, the pile and the calendar follow the same rules', async () => {
  const w = await start(); const o = await away(w);
  const v = o.press('POST', 'game/vet', { name: 'Nami Travel', checks: { fit: 'yes' }, notes: '', verdict: 'keep' });
  await w.api('POST', 'game/vet', { name: 'Nami Travel', checks: {}, verdict: 'pass' }); assert.match((await run(w, v)).why, /turned down/);
  const t = o.press('POST', 'cal-items', { type: 'task', title: 'Send invoice', start: '2027-01-04' }); assert.equal((await run(w, t)).state, 'done'); assert.equal((await run(w, t)).state, 'already');
  const s = o.press('POST', 'game/research', { name: 'Kumo Tea' }); assert.equal((await run(w, s)).state, 'done'); assert.equal((await run(w, s)).state, 'already');
  w.env.DB.raw.prepare("INSERT INTO video_ideas (id, title, why, status, created_at) VALUES (?, 'Idea', '', 'new', '')").run(w.deal);
  const p = { key: crypto.randomUUID(), at: Date.now(), kind: 'decide', of: 'idea', id: w.deal, yes: false }; assert.equal((await run(w, p)).state, 'done'); assert.equal((await run(w, p)).state, 'already'); assert.match((await run(w, { ...p, yes: true })).why, /turned it down/);
});

test('Claude reads the emails before they go, and can only hold them back', async () => {
  const w = await start(); const o = await away(w); const i = o.press('POST', 'mail/send', reply('Hi Dai,\n\nI’ll film it tomorrow.\n\nJared'));
  const asked = claude(w, { text: JSON.stringify({ emails: [{ number: 1, hold: true, why: 'Tomorrow has passed.' }, { number: 9, hold: true, why: 'x' }] }) });
  const r = await check(w, [i]); assert.deepEqual([r.claude.on, r.claude.read], [true, 1]); assert.equal(r.results[0].state, 'changed'); assert.equal(r.results[0].by, 'claude'); assert.equal(r.results[0].why, 'Tomorrow has passed.');
  assert.equal(asked[0].tools, undefined); assert.match(asked[0].messages[0].content, /I’ll film it tomorrow/); assert.equal(sends(w.g).length, 0);
  // He read why and sends it anyway: not asked again
  const again = await check(w, [{ ...i, sure: true }]); assert.equal(again.results[0].state, 'ok'); assert.equal(asked.length, 1); assert.equal((await run(w, i)).state, 'done');
});

test('Claude failing or out of money leaves the desk’s own checks', async () => {
  const w = await start(); const o = await away(w); const i = o.press('POST', 'mail/send', reply());
  claude(w, { stop: 'max_tokens', text: '{' }); let r = await check(w, [i]); assert.equal(r.results[0].state, 'ok'); assert.ok(r.claude.failed);
  await w.api('PUT', 'settings/claude', { value: { level: 'best', limit: 0, voice: '' } }); r = await check(w, [i]); assert.equal(r.results[0].state, 'ok'); assert.ok(r.claude.failed);
});
