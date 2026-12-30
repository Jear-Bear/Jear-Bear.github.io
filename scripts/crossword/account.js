// account.js — the site's accounts, and paying to support it. (Loaded as ?v=12 all over the site:
// keep every export, since a cached page may still use it.)
//
// Sign in (optional for everyone, needed for supporting the site) with Google or with a
// link sent to your email; both land on the same account if the email is the
// same. Paying goes through Stripe Checkout, tied to the account's email.
// The session token from the sponsor Worker (workers/sponsor-crm/src/plus.js)
// is kept in this browser and sent as an Authorization header.

import { lang } from '../games/i18n.js?v=1';

const ROOT = 'https://sponsor-crm.jared-65b.workers.dev/public';
const API = `${ROOT}/plus`;
const STORE = 'jareddesu.crossword.account';
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function read() { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } }
function write(v) { try { localStorage.setItem(STORE, JSON.stringify(v)); } catch { /* private mode */ } }

let user = null;           // the signed-in account (from /me), or null
let infoCache = null;
const listeners = new Set();
const emit = () => listeners.forEach((f) => { try { f(user); } catch { /* keep going */ } });
export const onAccount = (f) => { listeners.add(f); return () => listeners.delete(f); };
export const currentUser = () => user;
export const signedIn = () => Boolean(read().token);
export const isMember = () => Boolean(user && user.member);
// Which account is signed in (its email), kept with the token so it's known before /me answers.
// Things saved in this browser for an account (the deck) are kept under it.
export const accountId = () => read().uid || null;
export const deckKeyFor = (id) => `jareddesu.crossword.deck.${id}`;
export const deckKey = () => (accountId() ? deckKeyFor(accountId()) : null);

async function call(path, body = {}, { method = 'POST', base = API } = {}) {
  const token = read().token;
  const res = await fetch(`${base}/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: method === 'GET' ? undefined : JSON.stringify({ day: localDate(), lang: lang(), ...body }),
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && token) { write({}); user = null; emit(); }
  if (!res.ok) { const e = new Error(json.error || `HTTP ${res.status}`); e.status = res.status; throw e; }
  return json;
}

function signIn(r) {
  write({ token: r.token, uid: r.user && r.user.email ? r.user.email.toLowerCase() : undefined });
  user = r.user;
  emit();
  window.dispatchEvent(new CustomEvent('jd-signed-in'));      // scripts/app/shell.js starts the sync
  return user;
}

// What's set up: { open, test, google (client ID), email, prices, trialDays, freeWeekDays }
export async function info() {
  if (!infoCache) infoCache = fetch(`${API}/info`).then((r) => (r.ok ? r.json() : { open: false })).catch(() => ({ open: false }));
  return infoCache;
}

export async function refresh() {
  if (!read().token) { user = null; emit(); return null; }
  try { user = (await call('me')).user; } catch (e) { if (e.status === 401) user = null; }
  if (user && user.email && read().uid !== user.email.toLowerCase()) write({ ...read(), uid: user.email.toLowerCase() });
  emit();
  return user;
}

// page: where the link brings them back ('crossword', the default, 'wordle' or 'account').
// From 'account' the email also has a six-digit code, for the app on an iPhone's Home Screen.
export const sendEmailLink = (email, page) => call('login/email', { email, page });
export const verifyCode = async (email, code) => signIn(await call('login/verify', { email, code, page: 'account' }));
export async function deleteAccount() { await call('delete', { confirm: true }); write({}); user = null; emit(); }
// The free week (no card, once per account): { ok, user }; ok is false if it can't start
export async function startWeek() {
  const r = await call('week');
  if (r.user) { user = r.user; emit(); }
  return r;
}
// Anything not yet saved to the account goes up before signing out (scripts/app/sync.js)
const leaving = new Set();
export const beforeLogout = (f) => leaving.add(f);
export async function logout() {
  if (leaving.size) await Promise.race([Promise.allSettled([...leaving].map((f) => f())), new Promise((r) => setTimeout(r, 8000))]);
  try { await call('logout'); } catch { /* signed out here either way */ }
  write({});
  user = null;
  emit();
}

// Paying: Stripe's form in a window on this page (Embedded Checkout) when the Worker has
// the publishable key, else Stripe's own checkout page. Either way Stripe brings the
// person back to ?plus=success, which handleReturn picks up. onClose: they closed
// Stripe's form without paying.
export async function checkout(plan, { onClose } = {}) {
  const i = await info();
  const r = await call('checkout', { plan, embedded: Boolean(i.embedded) });
  if (r.clientSecret) return openEmbedded(r, onClose);
  location.href = r.url;
  return null;
}

let stripeJs = null;
const loadStripe = () => stripeJs || (stripeJs = new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = 'https://js.stripe.com/v3/';
  s.onload = () => ok(window.Stripe);
  s.onerror = () => { stripeJs = null; no(new Error('Couldn’t load Stripe. Please try again.')); };
  document.head.append(s);
}));
let embedded = null;
async function openEmbedded({ clientSecret, publishableKey }, onClose) {
  const Stripe = await loadStripe();
  if (embedded) { embedded.destroy(); embedded = null; }
  document.querySelector('.cw-pay')?.remove();
  const mount = document.createElement('div');
  mount.className = 'cw-pay-mount';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'cw-pay-close';
  close.setAttribute('aria-label', 'Close');
  close.textContent = '×';
  const sheet = document.createElement('div');
  sheet.className = 'cw-pay-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', 'Support the site');
  sheet.append(close, mount);
  const overlay = document.createElement('div');
  overlay.className = 'cw-overlay cw-pay';
  overlay.append(sheet);
  const shut = () => { if (embedded) { embedded.destroy(); embedded = null; } overlay.remove(); };
  const cancel = () => { shut(); if (onClose) onClose(); };
  close.addEventListener('click', cancel);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) cancel(); });
  (document.querySelector('.cw') || document.body).append(overlay);
  embedded = await Stripe(publishableKey).initEmbeddedCheckout({ fetchClientSecret: async () => clientSecret });
  embedded.mount(mount);
  return shut;
}
export async function portal() {
  const r = await call('portal');
  location.href = r.url;
}
export const bonusPuzzle = (id) => call('bonus', { id });
// My deck's free puzzle (one per account, ever) and progress synced between devices
export const deckUse = (peek = false) => call('deck-use', { peek });
export const loadSave = () => call('load');
export const putSave = (data) => call('save', { data });
export const archiveDay = (date) => call('day', { date });
// The Discord leaderboard (scripts/games/board.js): same account, its own endpoints
export const boardCall = (path, body, method = 'POST') => call(path, body, { method, base: `${ROOT}/board` });
// A profile's pictures: the file itself going up, and where one is shown from
export async function sendPicture(query, blob) {
  const res = await fetch(`${ROOT}/board/pic?${query}`, { method: 'POST', headers: { 'Content-Type': blob.type, Authorization: `Bearer ${read().token}` }, body: blob });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(json.error || `HTTP ${res.status}`); e.status = res.status; throw e; }
  return json;
}
export const pictureUrl = (id, still) => `${ROOT}/board/pic/${id}${still ? '?s=1' : ''}`;
// Your own, while nobody else can see it
export async function ownPicture(id) {
  const res = await fetch(pictureUrl(id), { headers: { Authorization: `Bearer ${read().token}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return URL.createObjectURL(await res.blob());
}
// Another game's progress synced between devices (Kana Wordle: scripts/wordle/sync.js)
export const toolLoad = (game) => call('load', { game }, { base: `${ROOT}/tool` });
// was: the updated_at that data was merged with (409 if another device saved since); leave out to just save
export const toolSave = (game, data, was) => call('save', { game, data, was }, { base: `${ROOT}/tool` });
export const toolVersions = async () => {
  const r = await call('versions', {}, { base: `${ROOT}/tool` });
  if (r.board) window.dispatchEvent(new CustomEvent('jd-board', { detail: r.board }));      // what's shared on the leaderboards (scripts/app/board.js)
  return r.versions;
};

// The Supporting funnel in the Sponsor desk: a count of visit / solve / offer / plan, at most once
// per step per browser per day. Just the step's name is sent: nothing about the person.
const SENT = 'jareddesu.crossword.funnel';
export function track(e) {
  try {
    const day = localDate();
    const s = JSON.parse(localStorage.getItem(SENT) || '{}');
    const done = s.day === day ? s.e || [] : [];
    if (done.includes(e)) return;
    localStorage.setItem(SENT, JSON.stringify({ day, e: [...done, e] }));
  } catch { return; }          // no storage (private mode): can't tell repeats apart, so don't count
  fetch(`${API}/event`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ e }), keepalive: true }).catch(() => {});
}

// "Sign in with Google": Google's own button, from Google's script
let gis = null;
function loadGoogle() {
  if (!gis) {
    gis = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve(window.google);
      s.onerror = () => reject(new Error('Couldn’t load Google sign-in'));
      document.head.append(s);
    });
  }
  return gis;
}
export async function googleButton(el, { onError, page } = {}) {
  const i = await info();
  if (!i.google) return false;
  try {
    const google = await loadGoogle();
    google.accounts.id.initialize({
      client_id: i.google,
      callback: async (resp) => { try { signIn(await call('login/google', { credential: resp.credential, page })); } catch (e) { if (onError) onError(e); } },
      ux_mode: 'popup',
    });
    google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', locale: lang() === 'ja' ? 'ja' : 'en', width: Math.min(320, el.clientWidth || 320) });
    return true;
  } catch (e) { if (onError) onError(e); return false; }
}

// Coming back to the page: from an email sign-in link (?login=…) or from
// Stripe Checkout (?plus=success|cancel). Returns what happened, for a message.
export async function handleReturn() {
  const q = new URLSearchParams(location.search);
  const clean = () => { ['login', 'plus', 'session_id'].forEach((k) => q.delete(k)); history.replaceState(null, '', `${location.pathname}${q.toString() ? `?${q}` : ''}${location.hash}`); };
  if (q.get('login')) {
    const token = q.get('login');
    clean();
    try { signIn(await call('login/verify', { token, ...(/^\/account\//.test(location.pathname) ? { page: 'account' } : {}) })); return { kind: 'signedIn' }; } catch (e) { return { kind: 'error', message: e.message }; }
  }
  if (q.get('plus') === 'success') {
    const id = q.get('session_id') || '';
    clean();
    try { user = (await call('sync', { session_id: id })).user; emit(); return { kind: 'paid' }; } catch (e) { return { kind: 'error', message: e.message }; }
  }
  if (q.get('plus') === 'cancel') { clean(); return { kind: 'cancelled' }; }
  return null;
}
