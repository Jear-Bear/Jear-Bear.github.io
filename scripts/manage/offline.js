// offline.js: the desk without a connection. It keeps what the desk showed last, answers from that, and saves
// every press. Back online, the server checks each one against how things are now (offline-rules.js, the
// Worker's offline.js), does the ones that still hold, once each, and the rest wait in the studio's Outbox.
//
// What's kept on the device: the presses always, until they're done. The desk itself (deals, contacts, the
// emails that wait on him) only in the desktop app, or in a browser where he said so. It's encrypted; the app's
// key is held by the computer itself (Keychain, Windows), a browser's sits in the same browser profile.
// Payment details from Settings are never kept. Signing out clears all of it.

import { request, setLayer, hasSession, ApiError, API_BASE } from './api.js';
import { toItem, fold, overlay, recordOf } from './offline-rules.js';

const app = window.studioApp || null;
const KEEP = /^(state|game|review|mail|claude|drafts|insights|uploads|mail\/thread\/[\w-]+|calendar\?.+|activities\?.+)$/;
const DAYS = app ? 30 : 7;                                            // a copy nobody has opened online for this long is thrown away
const PROBE_MS = 15000, SLOW_MS = 15000, CHUNK = 20;

export const net = { off: false, items: [], report: null, working: false, back: false, keep: false, asked: false, at: 0 };
const copies = new Map(); const listeners = new Set(); let probing = null; let ready = null;
export const whenNet = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = (what) => listeners.forEach((fn) => fn(what));
export const clearReport = () => { net.report = null; };
export const waitingItems = () => net.items.filter((i) => i.status !== 'held'); export const heldItems = () => net.items.filter((i) => i.status === 'held');

// --- On the device: one small encrypted store -------------------------------------------------------------------
const PLACE = `desk-offline${/\/sample\/$/.test(location.pathname) ? '-sample' : ''}`;      // staging's sample desk keeps apart
let opened = null; let key = null;
const idb = () => opened || (opened = new Promise((resolve, reject) => {
  const r = indexedDB.open(PLACE, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); r.onblocked = () => reject(new Error('blocked'));
}));
async function store(mode, fn) {
  const db = await idb();
  return new Promise((resolve, reject) => { const t = db.transaction('kv', mode); const r = fn(t.objectStore('kv')); t.oncomplete = () => resolve(r && r.result); t.onerror = t.onabort = () => reject(t.error); });
}
async function secret() {
  if (key) return key;
  const own = app && app.offlineKey && app.offlineKey();
  if (own) { key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(own), (c) => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt', 'decrypt']); return key; }
  key = await store('readonly', (s) => s.get('key'));
  if (!key) { key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); await store('readwrite', (s) => s.put(key, 'key')); }
  return key;
}
async function save(name, value) {
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12)); const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await secret(), new TextEncoder().encode(JSON.stringify(value)));
    await store('readwrite', (s) => s.put({ iv, data }, name)); return true;
  } catch { return false; }                                            // storage off or full: it still works until the page closes
}
async function read(name) {
  try { const x = await store('readonly', (s) => s.get(name)); return x ? JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: x.iv }, await secret(), x.data))) : null; } catch { return null; }
}
const names = async () => { try { return (await store('readonly', (s) => s.getAllKeys())).map(String); } catch { return []; } };
const drop = (list) => store('readwrite', (s) => { list.forEach((n) => s.delete(n)); }).catch(() => {});
let writing = Promise.resolve();
const saveItems = () => { const now = net.items; writing = writing.then(() => save('items', now)); return writing; };
const meta = () => save('meta', { keep: net.keep, asked: net.asked, at: net.at });
const kept = (path, data) => (path === 'state' && data.settings && data.settings.invoicing ? { ...data, settings: { ...data.settings, invoicing: { ...data.settings.invoicing, payment: null, address: null } } } : data);

// --- Starting up ------------------------------------------------------------------------------------------------------
export function begin() {
  return ready || (ready = (async () => {
    const m = (await read('meta')) || {}; net.keep = Boolean(app) ? m.keep !== false : Boolean(m.keep); net.asked = Boolean(app || m.asked); net.at = m.at || 0;
    net.items = (await read('items')) || [];
    if (net.at && Date.now() - net.at > DAYS * 86400000) await forgetCopies();
    else if (net.keep) for (const n of await names()) if (n.startsWith('c:')) { const v = await read(n); if (v) copies.set(n.slice(2), v); }
    setLayer(layer);
    window.addEventListener('offline', () => lost()); window.addEventListener('online', () => setTimeout(probe, 400));
    window.addEventListener('focus', () => { if (net.off) probe(); });
    if (navigator.onLine === false) lost();
  })().catch(() => setLayer(layer)));
}
export const hasCopy = () => copies.has('state');
async function forgetCopies() { copies.clear(); await drop((await names()).filter((n) => n.startsWith('c:'))); }
export async function keepHere(on) { net.keep = on; net.asked = true; await meta(); if (on) { for (const [p, v] of copies) await save(`c:${p}`, kept(p, v)); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } else await drop((await names()).filter((n) => n.startsWith('c:'))); emit('keep'); }
// Signing out: nothing stays on the device
export async function forget() { copies.clear(); net.items = []; net.report = null; net.keep = Boolean(app); net.asked = Boolean(app); await writing; key = null; await drop([...(await names())]); }

// --- Between the page and the server (api.js) ----------------------------------------------------------------------------
const view = () => {
  const get = (p) => overlay(p, copies.get(p), net.items); const cals = () => [...copies].filter(([p]) => p.startsWith('calendar?')).map(([p]) => get(p));
  return {
    state: get('state'), game: get('game'), review: copies.get('review'), mail: copies.get('mail'), thread: (id) => copies.get(`mail/thread/${id}`) || ((copies.get('mail') || {}).threads || []).find((t) => t.id === id) || null,
    calItem: (id) => { for (const c of cals()) { const r = c.items.find((x) => x.id === id); if (r) return r; } return ((copies.get('review') || {}).suggestions || []).find((x) => x.id === id) || null; },
    occurrence: (id, date) => { for (const c of cals()) { const r = c.items.find((x) => x.series_id === id && x.original_date === date); if (r) return r; } return null; },
  };
};
// Something was really done: the copies say so too, even if the connection goes before they're read again
function apply(i) {
  for (const [p, v] of copies) {
    if (p === 'claude' || p === 'insights' || p === 'uploads' || p === 'drafts') continue;
    const now = overlay(p, v, [{ ...i, status: 'waiting' }]); if (p.startsWith('mail')) [...(now.threads || []), ...(now.messages || [])].forEach((x) => { delete x.queued; });
    copies.set(p, now); if (net.keep) save(`c:${p}`, kept(p, now));
  }
}
const layer = {
  slow: SLOW_MS,
  off: () => net.off,
  // Every answer worth having later. A thread or a week that's no longer looked at makes room for new ones
  saw(method, path, data, body) {
    if (method !== 'GET') { if (hasCopy()) try { (toItem(method, path, body, view(), { key: (data && data.id) || crypto.randomUUID(), at: Date.now() }) || []).forEach(apply); } catch { /* the next read has it */ } return data; }
    if (!KEEP.test(path)) return data;
    copies.delete(path); copies.set(path, data); net.at = Date.now();
    for (const [start, most] of [['mail/thread/', 40], ['calendar?', 6], ['activities?', 60]]) { const mine = [...copies.keys()].filter((p) => p.startsWith(start)); mine.slice(0, Math.max(0, mine.length - most)).forEach((p) => { copies.delete(p); if (net.keep) drop([`c:${p}`]); }); }
    if (net.keep) { save(`c:${path}`, kept(path, data)); if (path === 'state') meta(); }
    return overlay(path, data, net.items);
  },
  // The request got nowhere. Is there enough here to carry on?
  lost: () => (net.off ? true : lost()),
  async instead(method, path, body) {
    if (method === 'GET') {
      if (path === 'claude') return { ...(copies.get(path) || { level: 'best', limit: 0, voice: '', used: 0, uses: 0 }), on: false, away: true };
      if (copies.has(path)) return overlay(path, JSON.parse(JSON.stringify(copies.get(path))), net.items);
      if (path === 'drafts') return [];
      if (path.startsWith('activities?')) return overlay(path, [], net.items);
      if (path.startsWith('calendar?')) { const c = nearest(path); if (c) return c; }
      throw new ApiError(0, 'You’re offline, and this part needs a connection.');
    }
    const undo = method === 'DELETE' && /^cal-series\/([\w-]+)\/occurrences\/([\d-]+)$/.exec(path); const saved = undo && net.items.find((i) => i.kind === 'occurrence' && i.id === undo[1] && i.date === undo[2]);
    if (saved) { await takeBack(saved.key); return {}; }
    let items; try { items = toItem(method, path, body, view(), { key: crypto.randomUUID(), at: Date.now() }); } catch (err) { throw new ApiError(err.status || 400, err.message, err.details); }
    if (!items) throw new ApiError(0, 'You’re offline, and that needs a connection. Try it again when you’re back.');
    items.forEach((i) => { net.items = fold(net.items, { ...i, status: 'waiting' }); });
    net.report = null; await saveItems(); emit('saved');
    const i = items[0]; const again = (p, list, id) => { const d = view()[p]; return d && d[list] && d[list].find((x) => x.id === id); };
    if (path === 'proposals/pass-batch') return { results: items.map((x) => ({ id: x.id })) };
    if (i.kind === 'new') return { ...(i.type === 'cal-items' || i.type === 'activities' ? i.data : recordOf(i)), id: i.id };
    if (['edit', 'archive'].includes(i.kind) && i.type !== 'cal-items') return again('state', i.type, i.id) || { id: i.id, ...i.data };
    return { queued: true, points: 0 };
  },
  // Signed out from somewhere else while this one was still good: the copy goes, his presses stay
  ended: () => { forgetCopies(); },
};
// A week he hasn't opened: any saved range that covers it
function nearest(path) { const q = new URLSearchParams(path.split('?')[1]); for (const p of copies.keys()) { if (!p.startsWith('calendar?')) continue; const r = new URLSearchParams(p.split('?')[1]); if (r.get('from') <= q.get('from') && r.get('to') >= q.get('to')) return overlay(p, copies.get(p), net.items); } return null; }

export async function takeBack(k) { net.items = net.items.filter((i) => i.key !== k); await saveItems(); emit('saved'); }

// --- Going off and coming back -------------------------------------------------------------------------------------------------
export function lost() {
  if (!copies.has('state')) return false;
  if (!net.off) { net.off = true; net.report = null; emit('off'); }
  if (!probing) probing = setInterval(probe, PROBE_MS);
  return true;
}
export async function reachable() {
  try { const c = new AbortController(); const t = setTimeout(() => c.abort(), 6000); const r = await fetch(`${API_BASE}/api/health`, { cache: 'no-store', credentials: 'omit', signal: c.signal }).finally(() => clearTimeout(t)); return r.ok; } catch { return false; }
}
let asking = false;
async function probe() {
  if (!net.off || asking) return; asking = true;
  const up = await reachable(); asking = false; if (!up || !net.off) return;
  // Signed out in the meantime: carry on here until he signs in, so nothing he's writing is lost
  if (!hasSession()) { if (!net.back) { net.back = true; emit('back'); } return; }
  net.off = false; net.back = false; clearInterval(probing); probing = null;
  emit('back'); await sync(); emit('fresh');
}

// One page at a time: with two open, the second finds nothing left to do
export function sync() {
  if (net.off || !waitingItems().length || !hasSession()) return Promise.resolve();
  const run = navigator.locks ? (fn) => navigator.locks.request(PLACE, { ifAvailable: true }, (l) => (l ? fn() : null)) : (fn) => fn();
  if (net.working) return Promise.resolve(); net.working = true; emit('work');
  return run(work).catch(() => {}).finally(() => { net.working = false; emit('done'); });
}
async function work() {
  const report = { done: [], notes: [], held: 0, emails: 0, claude: { on: false, read: 0, failed: null }, stopped: false }; const straight = { direct: true };
  const hold = (i, r) => { net.items = net.items.map((x) => (x.key === i.key ? { ...x, status: 'held', why: r.why, can: r.can || 'drop', fresh: r.base, saw: r.saw || null, by: r.by || null } : x)); report.held += 1; };
  const gone = (i) => { net.items = net.items.filter((x) => x.key !== i.key); };
  const line = (i) => ({ what: i.what, about: i.about, mail: i.kind === 'mail' });
  const settle = (i, r) => {
    if (r.state === 'done' || r.state === 'already') { gone(i); apply(i); report.done.push(line(i)); } else if (r.state === 'skip') { gone(i); if (r.why) report.notes.push(`${i.about || i.what}: ${r.why}`); } else hold(i, r);
  };
  const seen = new Set();
  for (;;) {
    const list = waitingItems().filter((i) => !seen.has(i.key)).slice(0, CHUNK); if (!list.length) break;
    list.forEach((i) => seen.add(i.key));
    const strip = ({ status, why, can, fresh, saw, by, ...i }) => i;
    let checked;
    try { checked = await request('POST', 'offline/check', { items: list.map(strip) }, straight); } catch (err) { report.stopped = true; if (err.status === 0) lost(); break; }
    if (checked.claude) { report.claude.on = report.claude.on || checked.claude.on; report.claude.read += checked.claude.read; report.claude.failed = checked.claude.failed || report.claude.failed; }
    report.emails += list.filter((i) => ['mail', 'gmail'].includes(i.kind)).length;
    for (const i of list) {
      const r = checked.results.find((x) => x.key === i.key) || { state: 'changed', why: 'The desk didn’t answer about this one.', can: 'accept' };
      if (r.state !== 'ok') { settle(i, r); await saveItems(); continue; }
      // Something this one builds on is still waiting for him, like a new company
      if (heldItems().some((x) => x.kind === 'new' && JSON.stringify(strip(i)).includes(x.id))) { hold(i, { why: 'It belongs to something new that’s still waiting for you.', can: 'accept' }); await saveItems(); continue; }
      try { settle(i, await request('POST', 'offline/do', { item: strip(i) }, straight)); } catch (err) {
        if (err.status === 0) { report.stopped = true; lost(); await saveItems(); break; }       // it may have gone through: asking again is safe, each one happens once
        if (err.status === 401) { report.stopped = true; break; }
        hold(i, { why: err.message, can: 'accept' });
      }
      await saveItems();
    }
    if (report.stopped) break;
  }
  net.report = report;
}
// He looked at what changed: go ahead with it as it is, against how things are now
export async function goAhead(k) {
  net.items = net.items.map((i) => (i.key === k ? { ...i, status: 'waiting', at: Date.now(), sure: true, base: i.fresh !== undefined ? i.fresh : i.base, why: null } : i));
  await saveItems(); await sync(); emit('fresh');
}

// So there's something to read when the connection goes: the emails that wait on him, and the weeks around this one
export async function warm(calendar) {
  if (net.off || !hasSession()) return;
  const mail = copies.get('mail'); const need = ((mail && mail.threads) || []).filter((t) => t.turn === 'you' && (copies.get(`mail/thread/${t.id}`) || {}).last !== t.last).slice(0, 10).map((t) => `mail/thread/${t.id}`);
  if (calendar && ![...copies.keys()].some((p) => p.startsWith('calendar?'))) need.push(calendar);
  if (!copies.has('insights')) need.push('insights');
  for (const p of need) { if (net.off) return; try { await request('GET', p); } catch { return; } }
}
