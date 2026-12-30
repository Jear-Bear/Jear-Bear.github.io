// Supporting the site (stripe.js, plus.js), what it gives (profile-site.js), and puzzles that are
// open to everyone (sealed.js). Stripe here is a pretend one: nothing leaves this file.

import test from 'node:test';
import assert from 'node:assert/strict';
import { world, player } from './helpers.mjs';

const { default: app } = await import('../src/index.js');
const { issue, publicUser, sendThanks } = await import('../src/plus.js');
const { stripeSetup, retireOld, plusInfo } = await import('../src/stripe.js');
const { publicKey, READY } = await import('../src/sealed.js');
const SITE = 'https://www.jareddesu.com';

function shop() {
  const w = world(), { env } = w, asked = [], mails = [], subs = {}, sessions = {};
  Object.assign(env, { ALLOWED_ORIGINS: SITE, STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_API_BASE: 'https://stripe.test', RESEND_API_KEY: 'r', RESEND_API_BASE: 'https://mail.test' });
  const site = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url), method = init.method || 'GET';
    if (u.hostname === 'mail.test') { mails.push(JSON.parse(init.body)); return Response.json({ id: 'm' }); }
    if (u.hostname !== 'stripe.test') return site(url, init);
    const path = u.pathname.replace('/v1/', ''), body = Object.fromEntries(new URLSearchParams(init.body || u.search));
    asked.push({ method, path, body });
    if (path === 'webhook_endpoints' && method === 'GET') return Response.json({ data: [] });
    if (path === 'webhook_endpoints') return Response.json({ id: 'we_1', secret: 'whsec_1' });
    if (path === 'checkout/sessions') return Response.json({ id: 'cs_1', url: 'https://checkout.test/1' });
    if (path.startsWith('checkout/sessions/')) return Response.json(sessions[path.split('/')[2]]);
    if (method === 'POST' && path.startsWith('subscriptions/')) { const s = subs[path.split('/')[1]]; s.cancel_at_period_end = body.cancel_at_period_end === 'true'; return Response.json(s); }
    if (path.startsWith('subscriptions/')) return Response.json(subs[path.split('/')[1]]);
    return Response.json({ id: `${path.split('/')[0]}_${++n}`, url: 'https://billing.test' });
  };
  const call = async (method, path, { token, body, origin = SITE } = {}) => {
    const r = await app.fetch(new Request(`https://worker.test${path}`, { method, headers: { Origin: origin, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const hook = async (type, object) => {
    const payload = JSON.stringify({ type, data: { object } }), t = Math.floor(Date.now() / 1000);
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('whsec_1'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`))).toString('hex');
    return (await app.fetch(new Request('https://worker.test/public/stripe/webhook', { method: 'POST', headers: { 'Stripe-Signature': `t=${t},v1=${mac}` }, body: payload }), env, { waitUntil() {} })).status;
  };
  const row = (id) => env.DB.raw.prepare('SELECT * FROM plus_users WHERE id = ?').get(id);
  const me = (id) => publicUser(env, row(id));
  const person = async (name = 'Mika') => { const id = player(env, { name }); return { id, token: await issue(env, row(id)) }; };
  return { ...w, asked, mails, subs, sessions, call, hook, row, me, person };
}
const paid = (cus, pay, amount = 500, x = {}) => ({ id: 'cs_live', mode: 'payment', status: 'complete', payment_status: 'paid', customer: cus, payment_intent: pay, amount_total: amount, metadata: { product: 'site_support' }, ...x });
const month = (cus, id, x = {}) => ({ id, customer: cus, status: 'active', metadata: { product: 'site_support' }, current_period_end: Math.floor(Date.now() / 1000) + 86400 * 30, items: { data: [{ price: { unit_amount: 500, recurring: { interval: 'month' } } }] }, ...x });

test('it isn’t open until Stripe is connected in the desk, and connecting twice makes one product', async () => {
  const s = shop();
  assert.equal((await plusInfo(s.env)).open, false);
  const p = await s.person();
  assert.equal((await s.call('POST', '/public/plus/checkout', { token: p.token, body: { plan: { kind: 'once', amount: 500 } } })).status, 503);
  await stripeSetup(s.env, s.env.DB, 'https://worker.test'); await stripeSetup(s.env, s.env.DB, 'https://worker.test');
  assert.equal(s.asked.filter((a) => a.path === 'products').length, 1);
  assert.deepEqual(await plusInfo(s.env).then((i) => [i.open, i.test, i.min]), [true, true, 300]);
});

test('any amount from $3 to $500, once or monthly, only when signed in', async () => {
  const s = shop(); await stripeSetup(s.env, s.env.DB, 'https://worker.test');
  const p = await s.person(), pay = (plan, token = p.token) => s.call('POST', '/public/plus/checkout', { token, body: { plan } });
  assert.equal((await pay({ kind: 'once', amount: 500 }, null)).status, 401);
  for (const amount of [299, 0, -500, 300.5, '500', 50001, null]) assert.equal((await pay({ kind: 'once', amount })).status, 400, String(amount));
  assert.equal((await pay('month')).status, 409, 'a page from when plans were sold');
  assert.equal((await pay({ kind: 'once', amount: 300 })).status, 200);
  const one = s.asked.filter((a) => a.path === 'checkout/sessions').at(-1).body;
  assert.deepEqual([one.mode, one['line_items[0][price_data][unit_amount]'], one['line_items[0][price_data][recurring][interval]']], ['payment', '300', undefined]);
  await pay({ kind: 'month', amount: 700 });
  const two = s.asked.filter((a) => a.path === 'checkout/sessions').at(-1).body;
  assert.deepEqual([two.mode, two['line_items[0][price_data][unit_amount]'], two['line_items[0][price_data][recurring][interval]'], two['subscription_data[metadata][product]']], ['subscription', '700', 'month', 'site_support']);
  assert.equal(two.customer, one.customer, 'one Stripe customer for each account');
});

async function ready() {
  const s = shop(); await stripeSetup(s.env, s.env.DB, 'https://worker.test');
  const p = await s.person(); s.env.DB.raw.prepare("UPDATE plus_users SET stripe_customer = 'cus_1', stripe_mode = 'test' WHERE id = ?").run(p.id);
  return { s, p };
}

test('one payment turns ads off for good; told twice, it counts once and thanks once', async () => {
  const { s, p } = await ready();
  assert.equal(s.me(p.id).supporter, false);
  assert.equal(await s.hook('checkout.session.completed', paid('cus_1', 'pi_1')), 200);
  await s.hook('checkout.session.completed', paid('cus_1', 'pi_1'));
  s.sessions.cs_123456789 = paid('cus_1', 'pi_1');
  const back = await s.call('POST', '/public/plus/sync', { token: p.token, body: { session_id: 'cs_123456789' } });
  assert.deepEqual([back.body.user.supporter, back.body.user.monthly, back.body.user.member], [true, false, true]);
  assert.equal(s.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM support_payments').get().n, 1);
  assert.equal(s.env.DB.raw.prepare("SELECT n FROM plus_funnel WHERE event = 'paid'").get().n, 1);
  assert.equal(s.mails.length, 1);
  assert.match(s.mails[0].text, /Ads are off for you from now on/);
});

test('an unpaid checkout, someone else’s, or another product changes nothing', async () => {
  const { s, p } = await ready();
  await s.hook('checkout.session.completed', paid('cus_1', 'pi_1', 500, { payment_status: 'unpaid' }));
  await s.hook('checkout.session.completed', paid('cus_2', 'pi_2'));
  await s.hook('checkout.session.completed', paid('cus_1', 'pi_3', 500, { metadata: {} }));
  s.sessions.cs_999999999 = paid('cus_2', 'pi_4');
  await s.call('POST', '/public/plus/sync', { token: p.token, body: { session_id: 'cs_999999999' } });
  assert.equal(s.me(p.id).supporter, false);
  await s.hook('checkout.session.async_payment_succeeded', paid('cus_1', 'pi_1'));
  assert.equal(s.me(p.id).supporter, true, 'a slow payment counts once it goes through');
});

test('a full refund takes it back, unless something else was paid', async () => {
  const { s, p } = await ready();
  await s.hook('checkout.session.completed', paid('cus_1', 'pi_1')); await s.hook('checkout.session.completed', paid('cus_1', 'pi_2'));
  await s.hook('charge.refunded', { payment_intent: 'pi_1', refunded: false });
  await s.hook('charge.refunded', { payment_intent: 'pi_1', refunded: true });
  assert.equal(s.me(p.id).supporter, true);
  await s.hook('charge.refunded', { payment_intent: 'pi_2', refunded: true });
  assert.equal(s.me(p.id).supporter, false);
});

test('monthly: the profile extras last while it does, no ads lasts after', async () => {
  const { s, p } = await ready();
  await s.hook('customer.subscription.created', month('cus_1', 'sub_1', { status: 'incomplete' }));
  assert.equal(s.me(p.id).supporter, false, 'the card hasn’t been charged yet');
  await s.hook('customer.subscription.updated', month('cus_1', 'sub_1'));
  assert.deepEqual([s.me(p.id).monthly, s.me(p.id).amount, s.me(p.id).ends], [true, 500, false]);
  assert.equal((await s.call('POST', '/public/plus/checkout', { token: p.token, body: { plan: { kind: 'month', amount: 900 } } })).status, 409, 'never two at once');
  assert.equal((await s.call('POST', '/public/plus/checkout', { token: p.token, body: { plan: { kind: 'once', amount: 900 } } })).status, 200);
  const board = (body) => s.call('POST', '/public/board/me', { token: p.token, body });
  await board({ name: 'Mika', on: true, show: [] });
  const mine = (await board({ frame: 'take', banner: 'p:sakura' })).body;
  assert.deepEqual([mine.frame, mine.banner, mine.looks, mine.seal], ['take', 'p:sakura', true, false]);
  const seen = async () => (await s.call('GET', `/public/board/person?id=${mine.id}`)).body;
  assert.deepEqual(await seen().then((v) => [v.frame, v.banner, 'supporter' in v, 'looks' in v]), ['take', 'p:sakura', false, false], 'visitors aren’t told who pays');
  await s.hook('customer.subscription.updated', month('cus_1', 'sub_1', { cancel_at_period_end: true }));
  assert.equal(s.me(p.id).ends, true);
  await s.hook('customer.subscription.deleted', month('cus_1', 'sub_1', { status: 'canceled' }));
  assert.deepEqual([s.me(p.id).monthly, s.me(p.id).supporter], [false, true]);
  assert.deepEqual(await seen().then((v) => [v.frame, v.banner]), ['', null]);
  await s.hook('customer.subscription.created', month('cus_1', 'sub_2'));
  assert.equal((await seen()).frame, 'take', 'it comes back with a new one');
  assert.equal(s.mails.length, 1);
});

test('extras and the seal need the support they’re a thank-you for, and the seal is a choice', async () => {
  const { s, p } = await ready(), board = async (body) => (await s.call('POST', '/public/board/me', { token: p.token, body })).body;
  await board({ name: 'Mika', on: true, show: [] });
  assert.deepEqual(await board({ frame: 'take', seal: true, backdrop: 'p:uroko', banner: 'p:shippo' }).then((v) => [v.frame, v.seal, v.backdrop, v.banner]), ['', false, null, 'p:shippo']);
  await s.hook('checkout.session.completed', paid('cus_1', 'pi_1'));
  assert.equal((await board({ bio: 'hi' })).seal, false);
  assert.deepEqual(await board({ frame: 'take', seal: true }).then((v) => [v.frame, v.seal, v.supporter]), ['', true, true]);
});

test('stopping Crossword+: it only counts until told to go, then nobody renews and they stay ad-free', async () => {
  const s = shop(), db = s.env.DB.raw, ids = [];
  for (const [sub, status, plan, ends] of [['s1', 'active', 'month', 0], ['s2', 'active', 'year', 0], ['s3', 'active', 'month', 1], ['s4', 'canceled', 'month', 0]]) {
    const id = player(s.env, { name: sub }); ids.push(id); s.subs[sub] = { id: sub };
    db.prepare("UPDATE plus_users SET stripe_customer = ?, stripe_subscription = ?, status = ?, plan = ?, sub_ends = ?, period_end = '2027-01-22T00:00:00Z', stripe_mode = 'test' WHERE id = ?").run(`c_${sub}`, sub, status, plan, ends, id);
  }
  const look = await retireOld(s.env, s.env.DB, {});
  assert.deepEqual([look.month, look.year, look.renewing, look.before, look.stopped], [2, 1, 2, 1, 0]);
  assert.ok(!JSON.stringify(look).includes('@'));
  assert.equal(s.asked.length, 0);
  assert.equal(s.me(ids[3]).supporter, false);
  const done = await retireOld(s.env, s.env.DB, { go: true });
  assert.deepEqual([done.stopped, done.left], [2, 0]);
  assert.deepEqual(s.asked.map((a) => [a.method, a.path, a.body.cancel_at_period_end]), [['POST', 'subscriptions/s1', 'true'], ['POST', 'subscriptions/s2', 'true']]);
  assert.deepEqual(ids.map((id) => s.me(id).supporter), [true, true, true, true]);
  assert.equal(s.mails.length, 0, 'no emails');
  assert.equal((await retireOld(s.env, s.env.DB, { go: true })).stopped, 0);
});

test('the desk routes need Jared’s session', async () => {
  const s = shop();
  for (const path of ['/api/plus/retire', '/api/plus/stripe-setup']) assert.equal((await s.call('POST', path, { body: { go: true } })).status, 401);
});

test('a thank-you goes out once, whatever they paid', async () => {
  const s = shop(), p = await s.person();
  assert.equal(await sendThanks(s.env, s.env.DB, p.id, 'granted'), true);
  assert.equal(await sendThanks(s.env, s.env.DB, p.id, 'once'), false);
  assert.equal(s.mails.length, 1);
});

test('anyone can read a sealed day once it’s close, and nobody before that', async () => {
  const s = shop(), pub = await publicKey(s.env.DB), day = (n) => new Date(Date.now() + 14 * 3600000 + n * 86400000).toISOString().slice(0, 10);
  const seal = async (v) => {
    const raw = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12)), b64 = (b) => Buffer.from(b).toString('base64');
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt']), new TextEncoder().encode(JSON.stringify(v)));
    const ek = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, await crypto.subtle.importKey('jwk', pub.jwk, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']), raw);
    return { v: 1, kid: pub.kid, alg: pub.alg, ek: b64(ek), iv: b64(iv), ct: b64(ct) };
  };
  const files = { [`/data/crossword/puzzles/${day(-40)}.json`]: await seal({ date: 'old' }), [`/data/crossword/puzzles/${day(READY)}.json`]: await seal({ date: 'soon' }), [`/data/crossword/puzzles/${day(READY + 1)}.json`]: await seal({ date: 'far' }), [`/data/crossword/puzzles/${day(0)}.json`]: { date: 'plain' }, '/data/crossword/bonus/bonus-001.json': await seal({ id: 'bonus-001' }) };
  const was = globalThis.fetch;
  globalThis.fetch = async (url, init) => { const f = files[new URL(url).pathname]; return f ? Response.json(f) : was(url, init); };
  const get = (q) => s.call('GET', `/public/crossword/${q}`);
  assert.equal((await get(`day?date=${day(-40)}`)).body.date, 'old');
  assert.equal((await get(`day?date=${day(READY)}`)).body.date, 'soon');
  assert.equal((await get(`day?date=${day(0)}`)).body.date, 'plain');
  assert.equal((await get('bonus?id=bonus-001')).body.id, 'bonus-001');
  for (const q of [`day?date=${day(READY + 1)}`, 'day?date=2020-01-01', 'bonus?id=bonus-999']) assert.equal((await get(q)).status, 404, q);
  for (const q of ['day?date=../../x', 'day', 'bonus?id=../puzzles/x']) assert.equal((await get(q)).status, 400, q);
});

test('My deck has no limit, also for a page from before', async () => {
  const s = shop(), p = await s.person();
  assert.deepEqual((await s.call('POST', '/public/plus/deck-use', { token: p.token, body: {} })).body, { ok: true, unlimited: true });
});
