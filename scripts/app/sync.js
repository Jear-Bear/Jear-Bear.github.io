// sync.js — the trainers, the guide and your theme follow you between devices when you're
// signed in. The crossword and Wordle have their own (scripts/crossword/sync.js, scripts/wordle/sync.js).
//
// Everything still lives in this browser first, so nothing here can stop a study session:
// a copy goes to the account (POST /public/tool/save) a little after each change, and the
// account's copy is merged in (merge.js) when a page opens. Signing out leaves this
// browser's progress where it is. If someone else signs in here, the first person's copy is
// set aside and comes back when they do.
//
// A trainer that's open keeps its progress in memory, so it says how to reach it: window.jdStudy.

import { signedIn, onAccount, accountId, toolLoad, toolSave, refresh } from '../crossword/account.js?v=9';
import { mergeTrainer, mergeGuide, baseOf, isFresh } from './merge.js?v=1';

export const APPS = ['kana', 'kanji', 'nandoku', 'guide'];
const KEY = (app) => `jareddesu.${app}.v1`;
const META = 'jareddesu.sync.v1';
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
export const meta = () => ({ owner: null, at: {}, base: {}, sent: {}, ...(read(META) || {}) });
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
export function sync(app) {
  if (running[app]) return running[app];
  running[app] = one(app).catch((e) => { problem[app] = e.status === 400 ? 'soon' : e.status ? e.message : 'offline'; return false; })
    .then((ok) => { if (ok) delete problem[app]; delete running[app]; dispatchEvent(new CustomEvent('jd-synced')); return ok; });
  return running[app];
}
async function one(app) {
  if (!signedIn() || !accountId()) return false;
  if (open(app) && open(app).busy()) return false;
  const uid = accountId();
  const theirs = await unpack((await toolLoad(app)).data);
  if (accountId() !== uid || meta().owner !== uid) return false;          // signed out or switched meanwhile
  const mine = local(app), base = meta().base[app];
  let next;
  if (app === 'guide') next = mine || theirs ? mergeGuide(mine, theirs, base) : null;
  else next = isFresh(mine) && !(mine && mine.resetAt) && !theirs ? null : mergeTrainer(mine, theirs, base);
  if (!next) { note((m) => { m.at[app] = Date.now(); }); return true; }
  next = JSON.parse(JSON.stringify(next));
  if (canon(next) !== canon(mine) && !put(app, next)) return false;
  const h = hash(canon(next));
  if (!theirs || h !== hash(canon(theirs))) await toolSave(app, await pack(next));
  note((m) => { m.at[app] = Date.now(); m.base[app] = baseOf(app, next); m.sent[app] = h; });
  return true;
}
export const syncAll = async () => { for (const app of APPS) await sync(app); await syncLook(); };

// --- The theme: the most recent choice wins
const lookNow = () => ({ pref: window.jdTheme ? window.jdTheme.get() : 'auto', look: read('jareddesu.look'), own: read('jareddesu.look.own') });
async function syncLook() {
  if (!signedIn() || !window.jdTheme || !window.jdTheme.setLook) return;
  try {
    const d = (await toolLoad('look')).data, mine = lookNow(), m = meta();
    const changed = hash(JSON.stringify(mine)) !== m.sent.look;
    const at = changed ? m.lookAt || 0 : 0;
    if (d && d.at > at) {
      write('jareddesu.look.own', d.own); window.jdTheme.setLook(d.look); window.jdTheme.set(d.pref || 'auto');
      note((x) => { x.sent.look = hash(JSON.stringify(lookNow())); });
      dispatchEvent(new CustomEvent('jd-look', { detail: 'synced' }));
    } else if (changed && (mine.look || mine.own || d)) {
      await toolSave('look', { ...mine, at: at || Date.now() });
      note((x) => { x.sent.look = hash(JSON.stringify(mine)); });
    }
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
  write(META, { owner: id, at: {}, base: {}, sent: {} });
}

// --- When
let timer = null;
const page = () => (window.jdStudy ? window.jdStudy.app : document.body.dataset.chapter || document.body.dataset.hub ? 'guide' : null);
const stale = (app) => Date.now() - (meta().at[app] || 0);
async function onOpen() {
  if (!signedIn()) return;
  document.querySelectorAll('.sync-note').forEach((n) => { const a = n.querySelector('a'); a.textContent = 'your account'; n.replaceChildren('Your progress syncs with ', a, '.'); });
  settle();
  const here = page();
  if (here) await sync(here);
  for (const app of APPS) if (app !== here && stale(app) > 10 * 60000) await sync(app);
  await syncLook();
}
function soon(app) {
  if (!signedIn() || timer) return;
  timer = setTimeout(() => { timer = null; sync(app); }, 12000);
}
addEventListener('jd-saved', (e) => soon(e.detail));
addEventListener('jd-look', (e) => { if (e.detail === 'synced') return; const m = meta(); m.lookAt = Date.now(); write(META, m); clearTimeout(syncLook.t); syncLook.t = setTimeout(syncLook, 4000); });
document.addEventListener('visibilitychange', () => {
  const here = page();
  if (!here || !signedIn()) return;
  if (document.visibilityState === 'hidden' && timer) { clearTimeout(timer); timer = null; sync(here); }
  if (document.visibilityState === 'visible' && stale(here) > 60000) sync(here);
});
onAccount(() => { if (signedIn() && accountId() !== meta().owner) onOpen(); });

export const ready = (async () => { if (signedIn() && !accountId()) await refresh(); await onOpen(); })();
