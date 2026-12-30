// stripe.js — supporting the site with Stripe: once or every month, any amount from $3. The
// site is free either way. Checkout takes the payment, the Customer Portal has receipts and
// stops a monthly one, and webhooks keep accounts in sync.
//
// People sign in first (plus.js), so what they get (no ads, and profile looks while it's
// monthly) follows them to every device: each account gets one Stripe customer, made with its
// email, and its payments and subscription belong to that.
//
//   POST /public/plus/checkout { plan: { kind: 'once' | 'month', amount } }   amount in cents → { url } or
//                                              { clientSecret } for Stripe's form on the page, signed in
//   POST /public/plus/sync { session_id }     → { user }   back from Checkout: update right away
//   POST /public/plus/portal {}               → { url }    receipts, card, stop (Stripe's page), signed in
//   POST /public/stripe/webhook                            Stripe → here (signed)
//   POST /api/plus/stripe-setup                            Sponsor desk: "Connect Stripe"
//   POST /api/plus/stripe-sync { offset }                  Sponsor desk: "Update from Stripe"
//   POST /api/plus/retire { go }                           Sponsor desk: stop the old Crossword+ renewals
//
// The only secret is STRIPE_SECRET_KEY (a GitHub secret, pushed to the Worker on deploy).
// "Connect Stripe" makes the product, the portal settings and the webhook (safe to run again),
// and keeps the webhook's signing secret in D1 (stripe_config), never in the repo.
// Card details never touch this Worker: Stripe's own pages take them.
//
// Crossword+ was a subscription until everything became free. Nobody can start one any more, but
// one that's still running is still read here, and counts as supporting monthly.

import { HttpError } from './data.js';
import { text } from './public.js';
import { sessionUser, publicUser, siteFor, sendThanks, funnel } from './plus.js';

const API_VERSION = '2024-06-20';                 // pinned: subscription.current_period_end lives on the subscription
export const MIN = 300, MAX = 50000;              // cents
const EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'charge.refunded', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'];
const TAG = 'site_support', OLD_TAG = 'crossword_plus';
const ours = (o) => Boolean(o && o.metadata && [TAG, OLD_TAG].includes(o.metadata.product));
const LIVE = ['active', 'trialing', 'past_due'];
const SITE = 'https://www.jareddesu.com';

export const stripeMode = (env) => (/^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY || '') ? 'live' : 'test');

// Stripe's form encoding: a[b]=1, list[0]=x, list[0][k]=y
function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v == null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => (x && typeof x === 'object' ? form(x, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(x))));
    else if (typeof v === 'object') form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function stripe(env, method, path, params = {}) {
  if (!env.STRIPE_SECRET_KEY) throw new HttpError(503, 'Payments aren’t set up yet');
  const base = `${env.STRIPE_API_BASE || 'https://api.stripe.com'}/v1/${path}`;
  const body = form(params);
  const noBody = method === 'GET' || method === 'DELETE';
  const res = await fetch(noBody ? `${base}${body.toString() ? `?${body}` : ''}` : base, {
    method,
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': API_VERSION },
    body: noBody ? undefined : body,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('Stripe', method, path, res.status, json.error && json.error.message);
    throw new HttpError(res.status >= 500 ? 502 : 400, `Stripe: ${(json.error && json.error.message) || res.status}`);
  }
  return json;
}

async function loadConfig(db, mode) {
  const r = await db.prepare('SELECT value FROM stripe_config WHERE mode = ?').bind(mode).first();
  try { return r ? JSON.parse(r.value) : null; } catch { return null; }
}
const saveConfig = (db, mode, value) => db.prepare('INSERT INTO stripe_config (mode, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (mode) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
  .bind(mode, JSON.stringify(value), new Date().toISOString()).run();

// --- Sponsor desk: Connect Stripe ------------------------------------------------------------
export async function stripeSetup(env, db, workerOrigin) {
  const mode = stripeMode(env);
  const cfg = (await loadConfig(db, mode)) || {};
  if (!cfg.support_product) {
    const made = await stripe(env, 'POST', 'products', { name: 'Support jareddesu.com', description: 'Helps keep the site running. Every tool stays free either way.', metadata: { product: TAG } });
    cfg.support_product = made.id;
    await saveConfig(db, mode, cfg);              // so trying again after a failure below doesn't make another
  }
  // The Customer Portal: stop at the end of the period, update the card, receipts. The amount can't be
  // changed there; stopping and starting again does that
  const profile = { headline: 'Supporting jareddesu.com', privacy_policy_url: `${SITE}/privacy/`, terms_of_service_url: `${SITE}/terms/` };
  const features = {
    invoice_history: { enabled: 'true' }, payment_method_update: { enabled: 'true' },
    subscription_cancel: { enabled: 'true', mode: 'at_period_end' }, subscription_update: { enabled: 'false' },
  };
  const portal = { business_profile: profile, default_return_url: `${SITE}/account/`, features };
  cfg.portal = (await stripe(env, 'POST', `billing_portal/configurations${cfg.portal ? `/${cfg.portal}` : ''}`, portal)).id;
  // The webhook (its signing secret is only shown when it's made, so remake it if we don't have it)
  const url = `${workerOrigin}/public/stripe/webhook`;
  if (!cfg.webhook_secret || cfg.webhook_url !== url) {
    const list = await stripe(env, 'GET', 'webhook_endpoints', { limit: 100 });
    for (const w of list.data || []) if (w.url === url) await stripe(env, 'DELETE', `webhook_endpoints/${w.id}`);
    const w = await stripe(env, 'POST', 'webhook_endpoints', { url, enabled_events: EVENTS, api_version: API_VERSION, description: 'Supporting jareddesu.com (sponsor Worker)' });
    cfg.webhook_id = w.id; cfg.webhook_secret = w.secret; cfg.webhook_url = url;
  } else if (cfg.webhook_id) {
    // Pressing Connect Stripe again keeps the webhook's events current (same secret)
    await stripe(env, 'POST', `webhook_endpoints/${cfg.webhook_id}`, { enabled_events: EVENTS });
  }
  await saveConfig(db, mode, cfg);
  // Going live: test-mode payments were never real, so those accounts start fresh
  // (free access given in the desk stays). Their test thank-you doesn't count either.
  let cleared = 0;
  if (mode === 'live') {
    await db.prepare("DELETE FROM support_payments WHERE mode <> 'live'").run();
    const r = await db.prepare("UPDATE plus_users SET stripe_customer = NULL, stripe_subscription = NULL, status = NULL, plan = NULL, period_end = NULL, stripe_mode = NULL, sub_kind = NULL, sub_amount = NULL, sub_ends = 0, supporter_since = NULL, thanked_at = CASE WHEN granted = 1 THEN thanked_at ELSE NULL END WHERE COALESCE(stripe_mode, 'test') <> 'live' AND (stripe_customer IS NOT NULL OR stripe_subscription IS NOT NULL OR status IS NOT NULL)").run();
    cleared = (r.meta && r.meta.changes) || 0;
  }
  return { mode, product: cfg.support_product, portal: cfg.portal, webhook: cfg.webhook_url, cleared_test_accounts: cleared };
}

export async function stripeStatus(env, db) {
  if (!env.STRIPE_SECRET_KEY) return { connected: false, key: false };
  const mode = stripeMode(env);
  const cfg = await loadConfig(db, mode);
  return { connected: Boolean(cfg && cfg.webhook_secret && cfg.support_product), key: true, mode };
}

// What the page needs to know before showing sign-in and the amounts
export async function plusInfo(env) {
  const st = await stripeStatus(env, env.DB);
  return {
    open: st.connected, test: st.connected && st.mode === 'test', min: MIN, max: MAX,
    google: env.GOOGLE_CLIENT_ID || null, email: Boolean(env.RESEND_API_KEY), embedded: Boolean(env.STRIPE_PUBLISHABLE_KEY),
  };
}

// --- payments → accounts -----------------------------------------------------------------------
const iso = (unix) => (unix ? new Date(unix * 1000).toISOString() : null);
const idOf = (x) => (typeof x === 'string' ? x : x && x.id) || null;
const priceOf = (sub) => { const it = sub && sub.items && sub.items.data && sub.items.data[0]; return (it && it.price) || {}; };

async function applySubscription(env, db, sub) {
  if (!sub || typeof sub !== 'object' || !sub.customer) return;
  const u = await db.prepare('SELECT id, stripe_subscription, status FROM plus_users WHERE stripe_customer = ?').bind(idOf(sub.customer)).first();
  if (!u) return;
  // An account has one subscription; a newer live one wins over an ended old one
  const live = LIVE.includes(sub.status), wasLive = LIVE.includes(u.status);
  if (u.stripe_subscription && u.stripe_subscription !== sub.id && !live && wasLive) return;
  const price = priceOf(sub), support = sub.metadata && sub.metadata.product === TAG;
  // Paid for a month: a supporter from then on, also after it stops
  const since = support && sub.status === 'active' ? new Date().toISOString() : null;
  await db.prepare('UPDATE plus_users SET stripe_subscription = ?, status = ?, plan = ?, period_end = ?, sub_kind = ?, sub_amount = ?, sub_ends = ?, supporter_since = COALESCE(supporter_since, ?) WHERE id = ?')
    .bind(sub.id, sub.status, (price.recurring && price.recurring.interval) || null, iso(sub.current_period_end), support ? 'support' : null, price.unit_amount || null, sub.cancel_at_period_end || sub.cancel_at ? 1 : 0, since, u.id).run();
  if (support && sub.status === 'active' && u.status !== 'active' && u.status !== 'past_due') await funnel(db, 'paid');
  if (support && sub.status === 'active') await sendThanks(env, db, u.id, 'month');
}

// A finished Checkout for a one-time amount. The payment's ID is the row, so the page and the
// webhook can both report it
async function applyPayment(env, db, s) {
  const pay = idOf(s.payment_intent), customer = idOf(s.customer);
  if (s.mode !== 'payment' || s.payment_status !== 'paid' || !pay || !customer) return;
  const u = await db.prepare('SELECT id FROM plus_users WHERE stripe_customer = ?').bind(customer).first();
  if (!u) return;
  const at = new Date().toISOString();
  const r = await db.prepare('INSERT INTO support_payments (id, user_id, amount, mode, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING').bind(pay, u.id, s.amount_total || 0, stripeMode(env), at).run();
  if (!(r.meta && r.meta.changes)) return;
  await db.prepare('UPDATE plus_users SET supporter_since = COALESCE(supporter_since, ?) WHERE id = ?').bind(at, u.id).run();
  await funnel(db, 'paid');
  await sendThanks(env, db, u.id, 'once');
}

// Given back in full: it doesn't count, and with nothing else paid the ads come back too
async function applyRefund(db, charge) {
  const pay = idOf(charge.payment_intent);
  if (!pay || !charge.refunded) return;
  const r = await db.prepare('UPDATE support_payments SET refunded = 1 WHERE id = ? RETURNING user_id').bind(pay).first();
  if (r) await db.prepare('UPDATE plus_users SET supporter_since = NULL WHERE id = ? AND stripe_subscription IS NULL AND NOT EXISTS (SELECT 1 FROM support_payments s WHERE s.user_id = plus_users.id AND s.refunded = 0)').bind(r.user_id).run();
}

// "Update from Stripe" in the desk: read every account's subscription from Stripe again,
// in case a webhook was missed. 40 accounts per call (the Worker's limit on outgoing
// requests); the desk calls again with next until it's null.
export async function stripeResync(env, db, body) {
  if (!env.STRIPE_SECRET_KEY) throw new HttpError(400, 'Stripe isn’t set up');
  const mode = stripeMode(env);
  const offset = Math.max(0, Number(body && body.offset) || 0);
  const { results } = await db.prepare("SELECT id, stripe_customer FROM plus_users WHERE stripe_customer IS NOT NULL AND COALESCE(stripe_mode, 'test') = ? ORDER BY created_at LIMIT 41 OFFSET ?").bind(mode, offset).all();
  const batch = results.slice(0, 40);
  let updated = 0;
  for (const u of batch) {
    const list = await stripe(env, 'GET', 'subscriptions', { customer: u.stripe_customer, status: 'all', limit: 10 });
    const subs = (list.data || []).filter(ours);
    if (!subs.length) continue;
    // The live one if there is one, else the newest
    const sub = subs.find((x) => LIVE.includes(x.status)) || subs.sort((a, b) => b.created - a.created)[0];
    await applySubscription(env, db, sub);
    updated++;
  }
  return { ok: true, checked: batch.length, updated, next: results.length > 40 ? offset + 40 : null };
}

// Stopping Crossword+ now that everything in it is free: each subscription still running ends when
// what's been paid for runs out, so nobody is charged again, and everyone who ever paid for it
// sees no ads from now on. Without go: only counts, nothing changes. Refunds are made in Stripe.
export async function retireOld(env, db, body) {
  const mode = stripeMode(env), old = "sub_kind IS NULL AND stripe_subscription IS NOT NULL AND COALESCE(stripe_mode, 'test') = ?";
  const { results } = await db.prepare(`SELECT id, stripe_subscription, status, plan, period_end, sub_ends FROM plus_users WHERE ${old}`).bind(mode).all();
  const live = results.filter((u) => LIVE.includes(u.status)), renewing = live.filter((u) => !u.sub_ends);
  const counts = { month: live.filter((u) => u.plan === 'month').length, year: live.filter((u) => u.plan === 'year').length, renewing: renewing.length, before: results.length - live.length, last: live.map((u) => u.period_end).filter(Boolean).sort().pop() || null };
  if (!body || body.go !== true) return { ...counts, stopped: 0 };
  let stopped = 0;
  for (const u of renewing.slice(0, 40)) {
    await stripe(env, 'POST', `subscriptions/${u.stripe_subscription}`, { cancel_at_period_end: 'true' });
    await db.prepare('UPDATE plus_users SET sub_ends = 1 WHERE id = ?').bind(u.id).run();
    stopped++;
  }
  await db.prepare(`UPDATE plus_users SET supporter_since = COALESCE(supporter_since, ?) WHERE ${old}`).bind(new Date().toISOString(), mode).run();
  return { ...counts, stopped, left: renewing.length - stopped };
}

// One Stripe customer per account and mode: a test-mode customer doesn't exist in live mode
async function customerFor(env, u) {
  const mode = stripeMode(env);
  if (u.stripe_customer && (u.stripe_mode || 'test') === mode) return u.stripe_customer;
  const c = await stripe(env, 'POST', 'customers', { email: u.email, name: u.name || undefined, metadata: { product: TAG, account: u.id } });
  // Two tabs at once: keep whichever was saved first
  await env.DB.prepare("UPDATE plus_users SET stripe_customer = ?, stripe_mode = ? WHERE id = ? AND (stripe_customer IS NULL OR COALESCE(stripe_mode, 'test') <> ?)")
    .bind(c.id, mode, u.id, mode).run();
  return (await env.DB.prepare('SELECT stripe_customer FROM plus_users WHERE id = ?').bind(u.id).first()).stripe_customer;
}

async function readBody(request) {
  try { return JSON.parse((await request.text()).slice(0, 1000)) || {}; } catch { return {}; }
}

export async function plusCheckout(request, env, origin) {
  const u = await sessionUser(request, env);
  if (!u) throw new HttpError(401, 'Sign in first, so it’s tied to your email');
  const body = await readBody(request);
  const want = body.plan && typeof body.plan === 'object' ? body.plan : null;
  if (!want) throw new HttpError(409, 'Everything is free now. Please reload the page.');      // a page from before
  const monthly = want.kind === 'month', amount = want.amount;
  if (!Number.isInteger(amount) || amount < MIN || amount > MAX) throw new HttpError(400, `Pick an amount from $${MIN / 100} to $${MAX / 100}`);
  const cfg = await loadConfig(env.DB, stripeMode(env));
  if (!env.STRIPE_SECRET_KEY || !cfg || !cfg.support_product) throw new HttpError(503, 'Supporting the site isn’t open yet');
  if (monthly && LIVE.includes(u.status) && !u.sub_ends) throw new HttpError(409, 'You already support the site every month. Thank you! To change the amount, stop that one first, on your account page.');
  const site = siteFor(origin);
  // Embedded Checkout (Stripe's form on our page) needs the publishable key; otherwise Stripe's own page
  const embedded = Boolean(body.embedded && env.STRIPE_PUBLISHABLE_KEY);
  const back = `${site}/support/?plus=success&session_id={CHECKOUT_SESSION_ID}`;
  await funnel(env.DB, 'checkout');
  const meta = { product: TAG, account: u.id };
  const policies = `By paying you agree to the [Terms](${SITE}/terms/), [Refund policy](${SITE}/refunds/) and [Privacy policy](${SITE}/privacy/).`;
  const s = await stripe(env, 'POST', 'checkout/sessions', {
    mode: monthly ? 'subscription' : 'payment',
    ...(embedded ? { ui_mode: 'embedded', return_url: back } : { success_url: back, cancel_url: `${site}/support/?plus=cancel` }),
    customer: await customerFor(env, u),
    client_reference_id: u.id,
    line_items: [{ quantity: 1, price_data: { currency: 'usd', product: cfg.support_product, unit_amount: amount, ...(monthly ? { recurring: { interval: 'month' } } : {}) } }],
    metadata: meta,
    ...(monthly ? { subscription_data: { metadata: meta } } : { payment_intent_data: { metadata: meta, description: 'Support jareddesu.com' } }),
    // Under the Pay button (Stripe shows links written like this as links)
    custom_text: { submit: { message: `${monthly ? 'Renews every month until you stop it, which you can do anytime from your account page.' : 'One payment. It doesn’t renew.'} ${policies}` } },
    ...(env.STRIPE_AUTOMATIC_TAX === 'true' ? { automatic_tax: { enabled: 'true' }, customer_update: { address: 'auto' } } : {}),
  });
  return embedded ? { clientSecret: s.client_secret, publishableKey: env.STRIPE_PUBLISHABLE_KEY } : { url: s.url };
}

// Back from Checkout: read the session from Stripe so it counts
// right away (the webhook does the same, but can take a few seconds)
export async function plusSync(request, env) {
  const u = await sessionUser(request, env);
  if (!u) throw new HttpError(401, 'Please sign in again');
  const body = await readBody(request);
  const id = text(body.session_id, 255);
  if (/^cs_[A-Za-z0-9_]{8,250}$/.test(id)) {
    const s = await stripe(env, 'GET', `checkout/sessions/${id}`, { expand: ['subscription'] });
    if (u.stripe_customer && idOf(s.customer) === u.stripe_customer && s.status === 'complete' && ours(s)) await (s.mode === 'payment' ? applyPayment(env, env.DB, s) : applySubscription(env, env.DB, s.subscription));
  }
  const fresh = await env.DB.prepare('SELECT * FROM plus_users WHERE id = ?').bind(u.id).first();
  return { user: publicUser(env, fresh) };
}

export async function plusPortal(request, env, origin) {
  const u = await sessionUser(request, env);
  if (!u) throw new HttpError(401, 'Please sign in again');
  if (!u.stripe_customer) throw new HttpError(400, 'There are no payments on this account');
  const cfg = await loadConfig(env.DB, stripeMode(env));
  const s = await stripe(env, 'POST', 'billing_portal/sessions', { customer: u.stripe_customer, return_url: `${siteFor(origin)}/account/`, ...(cfg && cfg.portal ? { configuration: cfg.portal } : {}) });
  return { url: s.url };
}

// --- webhook --------------------------------------------------------------------------------
async function verify(secret, header, payload) {
  const items = String(header || '').split(',').map((kv) => kv.trim());
  const t = Number((items.find((kv) => kv.startsWith('t=')) || '').slice(2));
  const sigs = items.filter((kv) => kv.startsWith('v1=')).map((kv) => kv.slice(3));
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return sigs.some((s) => s.length === mac.length && [...s].reduce((d, c, i) => d | (c.charCodeAt(0) ^ mac.charCodeAt(i)), 0) === 0);
}

export async function stripeWebhook(request, env) {
  const payload = await request.text();
  const header = request.headers.get('Stripe-Signature');
  let ok = false;
  for (const mode of ['live', 'test']) {
    const cfg = await loadConfig(env.DB, mode);
    if (cfg && cfg.webhook_secret && (await verify(cfg.webhook_secret, header, payload))) { ok = true; break; }
  }
  if (!ok) return new Response('Bad signature', { status: 400 });
  const ev = JSON.parse(payload);
  const o = ev.data && ev.data.object;
  if (o && ev.type === 'charge.refunded') await applyRefund(env.DB, o);          // only ones recorded here change anything
  else if (ours(o)) {
    if (ev.type.startsWith('customer.subscription.')) await applySubscription(env, env.DB, o);
    else if (ev.type.startsWith('checkout.session.') && o.mode === 'payment') await applyPayment(env, env.DB, o);
    else if (ev.type === 'checkout.session.completed' && o.subscription) await applySubscription(env, env.DB, typeof o.subscription === 'string' ? await stripe(env, 'GET', `subscriptions/${o.subscription}`) : o.subscription);
  }
  return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}
