// sync.js — the trainers, the guide and your theme follow you between devices when you're
// signed in. The crossword and Wordle have their own (scripts/crossword/sync.js, scripts/wordle/sync.js).
//
// Everything still lives in this browser first, so nothing here can stop a study session:
// a copy goes to the account (POST /public/tool/save) right after signing in, importing,
// resetting or finishing a session, before signing out, and every 45 seconds while studying.
// The account's copy is merged in (merge.js) when a page opens or comes back to the front.
// Each page first asks what changed (tool/versions), so usually that's one small request. Signing out leaves this
// browser's progress where it is. If someone else signs in here, the first person's copy is
// set aside and comes back when they do.
//
// A trainer that's open keeps its progress in memory, so it says how to reach it: window.jdStudy.

import { signedIn, onAccount, accountId, toolLoad, toolSave, toolVersions, beforeLogout, refresh } from '../crossword/account.js?v=11';
import { share } from './board.js?v=3';
import { mergeTrainer, mergeGuide, baseOf, isFresh, addBackup } from './merge.js?v=3';

export const APPS = ['kana', 'kanji', 'nandoku', 'guide'];
const KEY = (app) => `jareddesu.${app}.v1`;
const META = 'jareddesu.sync.v1';
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
export const meta = () => ({ owner: null, at: {}, base: {}, sent: {}, v: {}, ...(read(META) || {}) });
const note = (f) => { const m = meta(); f(m); write(META, m); dispatchEvent(new CustomEvent('jd-synced')); };
export const problem = {};                       // app -> why its last sync didn't work

// --- Smaller on the way: progress is very repetitive, so it packs down to about a tenth
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
async function pack(data) {
  const json = JSON.stringify(data);
  if (!window.CompressionStream) return { v: 1, json: data };
  const buf = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  return { v: 1, gz: b64(new Uint8Array(buf)) };
}
async function unpack(d) {
  if (!d) return null;
  if (!d.gz) return d.json || null;
  const bytes = Uint8Array.from(atob(d.gz), (c) => c.charCodeAt(0));
  return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
}
// Compared by content, whatever order the keys come in
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((n) => [n, x[n]])) : x));
const hash = (s) => { let x = 5381; for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0; return `${s.length}.${x}`; };

// --- This browser's copy
const open = (app) => (window.jdStudy && window.jdStudy.app === app ? window.jdStudy : null);
const local = (app) => { const o = open(app); return o ? o.get() : read(KEY(app)); };
// false: a session is on, so wait for it to end
function put(app, data) {
  const o = open(app);
  if (o) { if (o.busy()) return false; o.set(data); return true; }
  return write(KEY(app), data);
}

const running = {};
const again = {};
const waiting = new Set();                       // saved to the account, but still to be shown here once the session ends
const tell = () => dispatchEvent(new CustomEvent('jd-synced'));
const failed = (app, e) => { problem[app] = e.status === 400 || e.status === 404 ? 'soon' : e.status ? e.message : 'offline'; return false; };
const known = async () => { try { return await toolVersions(); } catch { return null; } };   // no answer: load each one, and say what's wrong there

// force: look even if nothing seems to have changed. Asked for while it's running, it goes once more.
export function sync(app, { force = false, versions } = {}) {
  if (running[app]) { again[app] = true; return running[app]; }
  running[app] = (async () => {
    let ok, v = versions;
    do { again[app] = false; try { ok = await one(app, force ? null : v || await known()); v = null; if (ok) delete problem[app]; } catch (e) { ok = failed(app, e); } } while (again[app] && ok);
    delete running[app];
    tell();
    return ok;
  })();
  tell();
  return running[app];
}
async function one(app, versions) {
  const uid = accountId();
  if (!signedIn() || !uid || meta().owner !== uid) return false;
  const m0 = meta();
  const same = versions && app in m0.v && (versions[app] || null) === m0.v[app];
  if (same && !waiting.has(app) && hash(canon(local(app) || null)) === m0.sent[app]) { note((m) => { m.at[app] = Date.now(); }); return true; }
  for (let tries = 0; ; tries++) {
    const got = await toolLoad(app), theirs = await unpack(got.data), was = got.updated_at || null;
    if (accountId() !== uid || meta().owner !== uid) return false;        // signed out or switched meanwhile
    const mine = local(app), base = meta().base[app];
    let next;
    if (app === 'guide') next = mine || theirs ? mergeGuide(mine, theirs, base) : null;
    else next = isFresh(mine) && !(mine && mine.resetAt) && !theirs ? null : mergeTrainer(mine, theirs, base);
    if (!next) { note((m) => { m.at[app] = Date.now(); m.v[app] = was; m.sent[app] = hash(canon(mine || null)); }); return true; }
    next = JSON.parse(JSON.stringify(next));
    // In the middle of a session the account still gets a copy; what came from it is shown afterwards
    const shown = canon(next) === canon(mine) || put(app, next);
    let v = was;
    if (!theirs || canon(next) !== canon(theirs)) {
      try { v = (await toolSave(app, await pack(next), was)).updated_at; } catch (e) { if (e.status === 409 && tries < 4) continue; throw e; }
    }
    if (accountId() !== uid) return false;
    if (shown) waiting.delete(app); else { waiting.add(app); if (!watch) watch = setInterval(() => { if (!busy()) now(app); }, 800); }
    const h = hash(canon(next));
    note((m) => { m.at[app] = Date.now(); if (shown) { m.v[app] = v; m.base[app] = baseOf(app, next); m.sent[app] = h; } });
    return true;
  }
}
export async function syncAll({ force = true } = {}) {
  const v = await known();
  const oks = [];
  for (const app of APPS) oks.push(await sync(app, { force: force && !v, versions: v }));
  await syncLook(v);
  share();
  return oks.every(Boolean);
}

// --- The theme: the most recent choice wins
const lookNow = () => ({ pref: window.jdTheme ? window.jdTheme.get() : 'auto', look: read('jareddesu.look'), own: read('jareddesu.look.own') });
async function syncLook(versions) {
  if (!signedIn() || !window.jdTheme || !window.jdTheme.setLook) return;
  try {
    const mine = lookNow(), m = meta(), changed = hash(JSON.stringify(mine)) !== m.sent.look;
    if (!changed && versions && 'look' in m.v && (versions.look || null) === m.v.look) return;
    const got = await toolLoad('look'), d = got.data;
    note((x) => { x.v.look = got.updated_at || null; });
    const at = changed ? m.lookAt || 0 : 0;
    if (d && d.at > at) {
      write('jareddesu.look.own', d.own); window.jdTheme.setLook(d.look); window.jdTheme.set(d.pref || 'auto');
      note((x) => { x.sent.look = hash(JSON.stringify(lookNow())); });
      dispatchEvent(new CustomEvent('jd-look', { detail: 'synced' }));
    } else if (changed && (mine.look || mine.own || d)) {
      const r = await toolSave('look', { ...mine, at: at || Date.now() });
      note((x) => { x.v.look = r.updated_at; x.sent.look = hash(JSON.stringify(mine)); });
    } else if (changed) note((x) => { x.sent.look = hash(JSON.stringify(mine)); });
  } catch { /* next time */ }
}

// --- Whose progress is in this browser
function settle() {
  const id = accountId(), m = meta();
  if (!id || m.owner === id) return;
  if (m.owner) {
    const set = {}, back = read(`jareddesu.stash.${id}`) || {};
    APPS.forEach((app) => { set[app] = read(KEY(app)); });
    if (!write(`jareddesu.stash.${m.owner}`, set)) return;                 // no room to set it aside: don't touch it
    APPS.forEach((app) => { const o = open(app); if (o && back[app]) o.set(back[app]); else if (o) o.reset(); write(KEY(app), back[app] || null); });
    write(`jareddesu.stash.${id}`, null);
  }
  write(META, { owner: id, at: {}, base: {}, sent: {}, v: {} });
}

// --- When
const here = () => (window.jdStudy ? window.jdStudy.app : null);
const busy = () => Boolean(window.jdStudy && window.jdStudy.busy());
let timer = null, watch = null, looked = 0;
function now(app) { clearTimeout(timer); timer = null; clearInterval(watch); watch = null; return signedIn() ? sync(app, { force: true }) : false; }

// An answer or a change: a moment later, or every 45 seconds during a session and once more as it ends
function soon(app) {
  if (!signedIn()) return;
  if (busy()) {
    if (!timer) timer = setTimeout(() => { timer = null; sync(app, { force: true }); }, 45000);
    if (!watch) watch = setInterval(() => { if (!busy()) now(app); }, 800);
  } else { clearTimeout(timer); timer = setTimeout(() => now(app), 1200); }
}
addEventListener('jd-saved', (e) => soon(e.detail));
addEventListener('jd-sync-now', (e) => now(e.detail));                    // a backup was imported, or progress reset
addEventListener('jd-look', (e) => { if (e.detail === 'synced') return; const m = meta(); m.lookAt = Date.now(); write(META, m); clearTimeout(syncLook.t); syncLook.t = setTimeout(syncLook, 1500); });
addEventListener('online', () => { if (signedIn()) syncAll({ force: false }); });
document.addEventListener('visibilitychange', () => {
  if (!signedIn()) return;
  if (document.visibilityState === 'hidden') { if (timer && here()) { clearTimeout(timer); timer = null; sync(here(), { force: true }); } } else if (Date.now() - looked > 15000) { looked = Date.now(); syncAll({ force: false }); }
});
addEventListener('jd-synced', () => { if (here() && !running[here()] && !busy()) share(); });         // the leaderboards, if you're on them
beforeLogout(() => (meta().owner === accountId() ? syncAll({ force: false }) : null));

async function onOpen() {
  if (!signedIn()) return;
  document.querySelectorAll('.sync-note').forEach((n) => { const a = n.querySelector('a'); if (!a) return; a.textContent = 'your account'; n.replaceChildren('Your progress syncs with ', a, '.'); });
  looked = Date.now();
  settle();
  await syncAll({ force: false });
}

// --- The line under Start (data-sync): when it last synced, and a button to do it now
const TURN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 10a8 8 0 0 1 14.2-2.8M19.5 14a8 8 0 0 1-14.2 2.8M19 3v4.5h-4.5M5 21v-4.5h4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>';
export const ago = (t) => { const m = Math.floor((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
let pressed = 0;
function lines() {
  document.querySelectorAll('[data-sync]').forEach((box) => {
    if (!box.dataset.out) box.dataset.out = box.innerHTML;
    if (!signedIn()) { if (box.querySelector('.sync-now')) box.innerHTML = box.dataset.out; return; }
    let b = box.querySelector('.sync-now');
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'sync-now';
      b.innerHTML = `${TURN}<strong>Sync</strong><span role="status"></span>`;
      b.addEventListener('click', async () => { if (pressed) return; pressed = Date.now(); lines(); await Promise.all([syncAll(), new Promise((r) => setTimeout(r, 600))]); pressed = 0; lines(); });
      box.replaceChildren(b);
    }
    const apps = here() ? [here()] : APPS, bad = apps.find((a) => problem[a]), at = Math.min(...apps.map((a) => meta().at[a] || 0));
    const on = pressed || apps.some((a) => running[a]);
    const text = on ? 'Syncing…' : bad ? (problem[bad] === 'offline' ? 'No connection. Saved on this device.' : 'Couldn’t sync. Tap to try again.') : at ? `Synced ${ago(at)}` : 'Not synced yet';
    b.classList.toggle('is-on', Boolean(on)); b.classList.toggle('is-bad', Boolean(bad && !on));
    const s = b.querySelector('span'); if (s.textContent !== text) s.textContent = text;
  });
}
addEventListener('jd-synced', lines);
setInterval(() => { if (!document.hidden) lines(); }, 30000);

// --- Signing in and out, here or in another tab
let was = signedIn() ? accountId() : null;
function changed() {
  const id = signedIn() ? accountId() : null;
  window.jdSync = signedIn() ? { add: addBackup } : null;
  if (id && id !== was) { was = id; onOpen(); } else if (!id) was = null;
  lines();
}
onAccount(changed);
addEventListener('storage', (e) => { if (e.key === 'jareddesu.crossword.account') changed(); });

export const ready = (async () => { changed(); if (signedIn() && !accountId()) await refresh(); else await onOpen(); })();
