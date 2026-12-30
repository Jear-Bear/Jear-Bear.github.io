// The studio's points (scripts/manage/game.js, src/game.js): each real event counts once, old work earns
// nothing, nothing is taken back, and research only ever lands in a brand's file.

import test from 'node:test';
import assert from 'node:assert/strict';
import { world } from './helpers.mjs';
import { todayIn, addDays } from '../../../scripts/manage/rules.js';
import { levelFor, need, rankFor, roomStage, suggestVerdict, autoChecks, brandKey, tonight, POINTS } from '../../../scripts/manage/game.js';

const { default: app } = await import('../src/index.js');
const { issueToken } = await import('../src/auth.js');
const { createProposal } = await import('../src/claude.js');
const { researchRequests, saveResearch } = await import('../src/game.js');
const SITE = 'https://www.jareddesu.com';
const today = todayIn();

async function start() {
  const w = world(); w.env.ALLOWED_ORIGINS = SITE;
  w.env.DB.raw.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('desk_owner', ?, ?)").run(JSON.stringify({ sub: '1001', email: 'jared@jareddesu.com' }), '2026-12-01');
  const { token } = await issueToken(w.env, 1, '1001');
  w.api = async (method, path, body, signedIn = true) => {
    const r = await app.fetch(new Request(`https://worker.test/api/${path}`, { method, body: body && JSON.stringify(body), headers: { Origin: SITE, ...(signedIn ? { Authorization: `Bearer ${token}` } : {}) } }), w.env, { waitUntil() {} });
    return { status: r.status, body: await r.json() };
  };
  w.add = async (type, data) => (await w.api('POST', type, data)).body.id;
  w.game = async () => (await w.api('GET', 'game')).body;
  return w;
}

test('levels take a little more each time, and full-time is never bought with points', () => {
  assert.deepEqual(levelFor(0), { level: 1, into: 0, need: need(1) });
  assert.equal(levelFor(need(1) - 1).level, 1);
  assert.deepEqual(levelFor(need(1) + 5), { level: 2, into: 5, need: need(2) });
  assert.equal(rankFor(80), 'Small team');
  assert.equal(rankFor(2, true), 'Full-time');
  assert.equal(roomStage(500, 1000).stage, 2);
  assert.equal(roomStage(500, null).stage, 0);
});

test('work from before the studio fills in the history and earns nothing', async () => {
  const w = await start();
  const company_id = await w.add('companies', { name: 'Old Brand', fit: 'High' });
  const deal = await w.add('deals', { company_id, stage: 'Paid', pitched_on: '2026-08-01', replied_on: '2026-08-03', final: 500 });
  await w.add('payments', { deal_id: deal, amount: 500, invoiced_on: '2026-09-01', paid_on: '2026-09-09' });
  assert.equal((await w.game()).total, 0);
  // and the same when an old deal is only found later
  const late = await w.add('deals', { company_id, stage: 'Paid', pitched_on: '2026-07-01', final: 300, publish_date: '2026-07-20' });
  await w.add('payments', { deal_id: late, amount: 300, paid_on: '2026-07-28' });
  assert.equal((await w.game()).total, 0);
});

test('a new event counts once, and going back never takes points away', async () => {
  const w = await start(); await w.game();
  const company_id = await w.add('companies', { name: 'New Brand', fit: 'High' });
  const deal = await w.add('deals', { company_id, stage: 'Won', package: 'Integration', final: 600, pitched_on: '2026-11-02' });
  await w.add('rate-card', { package: 'Integration', standard: 600, floor: 450 });
  const pay = await w.add('payments', { deal_id: deal, amount: 600, invoiced_on: today });
  const total = POINTS.won + POINTS.wonAtPrice + POINTS.invoiced;
  assert.equal((await w.game()).total, total);
  assert.equal((await w.game()).total, total);
  await w.api('PATCH', `deals/${deal}`, { stage: 'Lost' });
  assert.equal((await w.game()).total, total);
  await w.api('PATCH', `payments/${pay}`, { paid_on: today });
  assert.equal((await w.game()).total, total + POINTS.paid);
});

test('only the first five good-fit pitches of a week count', async () => {
  const w = await start(); await w.game();
  const good = await w.add('companies', { name: 'Good', fit: 'High' }); const weak = await w.add('companies', { name: 'Weak', fit: 'Low' });
  await w.add('deals', { company_id: weak, stage: 'Pitched', pitched_on: today });
  for (let i = 0; i < 8; i++) await w.add('deals', { company_id: good, stage: 'Pitched', pitched_on: today });
  assert.equal((await w.game()).total, 5 * POINTS.pitch);
});

test('a video’s steps can be pressed and taken back; a cut-off stream counts for nothing', async () => {
  const w = await start(); await w.game();
  const video_id = await w.add('videos', { title: 'Desk tour', publish_date: addDays(today, 5) });
  assert.equal((await w.api('POST', 'game/step', { video_id, step: 'filmed' })).body.points, POINTS.filmed);
  assert.equal((await w.api('POST', 'game/step', { video_id, step: 'filmed' })).body.points, 0);
  assert.deepEqual((await w.game()).steps, [`${video_id}:filmed`]);
  await w.api('POST', 'game/step', { video_id, step: 'filmed', done: false });
  assert.equal((await w.game()).total, 0);
  assert.equal((await w.api('POST', 'game/step', { video_id, step: 'constructor' })).status, 400);
  const up = w.env.DB.raw.prepare("INSERT INTO uploads (youtube_id, title, published_at, duration_s, privacy, fetched_at) VALUES (?, 'x', ?, ?, 'public', '')");
  up.run('aaaaaaaaaaa', `${today}T12:00:00Z`, 0); up.run('bbbbbbbbbbb', `${today}T12:00:00Z`, 600); up.run('ccccccccccc', `${today}T12:00:00Z`, 40);
  assert.equal((await w.game()).total, POINTS.video + POINTS.short);
});

test('something for the room needs a level, and only once each', async () => {
  const w = await start(); await w.game();
  assert.equal((await w.api('POST', 'game/item', { id: 'cat' })).status, 409);
  w.env.DB.raw.prepare("INSERT INTO game_events VALUES ('t', 't', 175, 't', ?)").run(today);
  assert.equal((await w.game()).picks, 1);
  assert.deepEqual((await w.api('POST', 'game/item', { id: 'cat' })).body.items, ['cat']);
  assert.equal((await w.api('POST', 'game/item', { id: 'fish' })).status, 409);
  assert.equal((await w.api('POST', 'game/item', { id: 'yacht' })).status, 400);
  assert.deepEqual((await w.game()).items, ['cat']);
});

test('nobody reaches the studio without signing in', async () => {
  const w = await start();
  for (const [m, p] of [['GET', 'game'], ['POST', 'game/vet'], ['POST', 'game/research'], ['POST', 'game/step'], ['POST', 'game/item']]) assert.equal((await w.api(m, p, m === 'POST' ? {} : undefined, false)).status, 401, p);
});

test('a brand has one file, before and after it becomes a company', async () => {
  const w = await start(); await w.game(); const db = w.env.DB;
  await createProposal(db, { kind: 'new_company_deal', values: { company: { name: 'Sora & Co.', category: 'Snack boxes', website: 'https://sora.example.com' }, deal: { source: 'Cold', stage: 'Researching' } }, reason: 'Fits', confidence: 'medium' });
  await w.api('POST', 'game/research', { name: 'Sora & Co.', ask: 'Do they pay?' });
  const [ask] = await researchRequests(db);
  assert.equal(ask.jared_wants_to_know, 'Do they pay?'); assert.equal(ask.known.category, 'Snack boxes'); assert.equal(new URL(ask.website).host, 'sora.example.com');
  await saveResearch(db, { brand: ask.brand, summary: 'A snack box.', sources: [{ title: 'Site', url: 'https://sora.example.com' }, { title: 'Bad', url: 'javascript:alert(1)' }], suggests: { flat_fee: 'yes', made_up: 'yes', niche: 'perhaps' } });
  assert.equal((await researchRequests(db)).length, 0);
  const [f] = (await w.game()).files;
  assert.equal(f.research.sources.length, 1); assert.deepEqual(f.research.suggests, { flat_fee: 'yes' });
  assert.deepEqual(f.checks, {}); assert.equal(f.verdict, null);                    // Claude never answers for him
  await assert.rejects(saveResearch(db, { brand: 'nobody', summary: 'x' }));
  await w.add('companies', { name: 'SORA & CO' });
  assert.equal((await w.api('POST', 'game/vet', { name: 'Sora & Co', checks: { flat_fee: 'yes', niche: 'yes', track: 'no' }, verdict: 'keep' })).body.points, POINTS.vet);
  assert.equal((await w.game()).files.length, 1);
  assert.equal((await w.api('POST', 'game/vet', { name: 'Sora & Co', checks: { flat_fee: 'no' }, verdict: 'pass' })).body.points, 0);   // changing his mind isn't a second reward
  assert.equal((await w.api('POST', 'game/vet', { name: 'Sora', checks: { flat_fee: 'perhaps' } })).status, 400);
  assert.equal((await w.api('POST', 'game/vet', { name: '!!!' })).status, 400);
});

test('the desk’s own checks and the suggested verdict', () => {
  const state = { settings: {}, companies: [{ id: 'a', name: 'Rival', category: 'Snack boxes' }], videos: [], deals: [{ id: 'd', company_id: 'a', stage: 'Won', publish_date: '2027-01-10', exclusivity_until: '2027-03-01' }] };
  const ids = (b) => autoChecks(state, b, '2026-12-29').map((a) => a.id);
  assert.ok(ids({ name: 'New', category: 'Snack boxes' }).includes('exclusive'));
  assert.ok(!ids({ name: 'New', category: 'Japan travel' }).includes('exclusive'));
  assert.ok(ids({ name: 'New', notes: 'Crypto wallets for travelers' }).includes('avoid'));
  assert.equal(suggestVerdict({ flat_fee: 'no', niche: 'yes', use_it: 'yes', track: 'yes', trusted: 'yes' }).verdict, 'pass');
  assert.equal(suggestVerdict({ flat_fee: 'yes', niche: 'yes', use_it: 'yes', track: 'yes' }).verdict, 'keep');
  assert.equal(suggestVerdict({ flat_fee: 'yes' }).verdict, null);
  assert.equal(brandKey('日本 Books!'), brandKey('日本books'));
  assert.deepEqual(tonight({ review: 40, turns: [{ note: 'x' }], toInvoice: ['d'], video: { title: 'v', step: 'Film' }, unvetted: 9 }).map((j) => j.id), ['bank', 'phone', 'desk']);
  assert.deepEqual(tonight({}), []);
});

test('selfies come from days the desk holds, each once, and only his own can go', async () => {
  const w = await start(); assert.deepEqual((await w.game()).shots, []);
  const company = await w.add('companies', { name: 'Sample Tea' });
  const deal = await w.add('deals', { company_id: company, title: 'Sample', stage: 'paid', quoted: 600, final: 600 });
  await w.add('payments', { company_id: company, deal_id: deal, amount: 600, paid_on: addDays(today, -400) });
  await w.add('payments', { company_id: company, deal_id: deal, amount: 500, paid_on: today });
  const shots = (await w.game()).shots; const at = (key) => shots.find((x) => x.key === key);
  assert.equal(at('pay:first').on, addDays(today, -400)); assert.equal(at('earned:500').on, addDays(today, -400)); assert.equal(at('earned:1000').on, today);
  assert.match(at('pay:first:1').label, /^One year since/); assert.equal(at('pay:first:2'), undefined);
  assert.deepEqual((await w.game()).shots, shots);                                  // looking again takes none twice
  const mine = (await w.api('POST', 'game/selfie', {})).body; assert.equal(mine.on, today); assert.equal((await w.game()).shots.length, shots.length + 1);
  assert.equal((await w.api('POST', 'game/selfie-drop', { key: 'pay:first' })).status, 400);
  assert.equal((await w.api('POST', 'game/selfie-drop', { key: mine.key })).status, 200); assert.equal((await w.game()).shots.length, shots.length);
});
