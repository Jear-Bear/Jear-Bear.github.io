// activity.js — what the Discord Activities share (activity/hub/, activity/wordle/,
// activity/crossword/, activity/kanji/; docs/discord-activity.md): Discord sign-in, the
// profile text (presence.js), the channel's "Today in this channel" list and linking a
// jareddesu.com account. Each game's page script calls startActivity(). The hub (hub.js) opens
// every tool in one Activity, each in a frame of its own inside the hub's page. This file runs in
// both: the hub's copy keeps the one connection to Discord, and a tool's copy goes through it (host).
//
// Discord loads an Activity in its own frame, at https://<that app's client id>.discordsays.com,
// and every request goes through Discord's proxy (each app's URL Mappings in the Developer Portal):
//   /            → www.jareddesu.com/activity/<page>    (hub, or one game's page)
//   /site        → www.jareddesu.com                    (the games' scripts, styles and data)
//   /api         → sponsor-crm.jared-65b.workers.dev     (sign-in, results)
// Each game's page has <base href="/.proxy/site/tools/<game>/">, so the game's own relative
// paths work unchanged, and patchUrlMappings sends account.js's Worker calls (and this file's)
// through /.proxy/api.
//
// The game loads at once. Alongside it: the Embedded App SDK's authorize() (identify, and
// rpc.activities.write for the profile text) → the Worker swaps the code (activity/token) → authenticate(). A Discord account linked to a
// site account plays as that account (dailies sync, the leaderboard counts it); one that isn't
// still plays, and its dailies show in the channel. Nothing else loads here: no ads, no sponsor
// cards, no third-party scripts, no checkout or upgrade prompts, only the game.

import { DiscordSDK, patchUrlMappings } from './discord-sdk.js?v=1';
import { read, sender, startOf } from './presence.js?v=3';

const WORKER = 'sponsor-crm.jared-65b.workers.dev';
const API = `https://${WORKER}/public/board`;
const STORE = 'jareddesu.crossword.account';       // account.js's session (same shape it writes)
const LEVEL = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', mixed: 'Mixed' };
const SIZE = { mini: 'mini', daily: 'daily' };
const SITE = 'https://www.jareddesu.com';
const LINK = `${SITE}/link/?from=discord`;            // where a jareddesu.com account gets linked
const SHOW = 'jareddesu.activity.presence';        // 'off': keep the profile text to the app's name
const KEPT = 'jareddesu.activity.session';         // this frame's sign-in, for when the page is loaded again
const FRAME = new URLSearchParams(location.search).get('frame_id');
const DISCORD = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/;
// The hub's page, when this is a tool inside it. Discord's own window can't be looked into
const host = (() => { try { return (window.parent !== window && window.parent.jdHost) || null; } catch { return null; } })();
let toolWin = null;            // the open tool's window, in the hub
const CARD = 'jareddesu.activity.card';            // 'off': keep the guesses off the live card in the channel
let tool = 'menu';             // what's open: a key of presence.js TOOL
let linked = null;             // null until signed in
const $ = (id) => document.getElementById(id);
// The menu and the open tool can both have the note and the channel's list
const places = (id) => [document, toolWin && toolWin.document].map((d) => d && d.getElementById(id)).filter(Boolean);
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function h(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (v == null || v === false) return;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  });
  kids.flat().forEach((c) => { if (c != null && c !== '') n.append(c instanceof Node ? c : document.createTextNode(String(c))); });
  return n;
}

let sdk = null;
let activityToken = null;
let me = null;
let people = [];               // who's in the Activity now (from the SDK)
let finishes = [];             // { id, game, puzzleId, guesses, hints, won, seconds, revealed } for today, from the Worker

async function call(path, body) {
  const res = await fetch(`${API}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(activityToken ? { Authorization: `Bearer ${activityToken}` } : {}) },
    body: JSON.stringify(body || {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(json.error || `HTTP ${res.status}`); e.status = res.status; throw e; }
  return json;
}

// Discord's avatar, or its default one (the SDK gives these; nothing about them is stored)
function avatar(u) {
  if (u.avatar && /^(a_)?[0-9a-f]{20,40}$/.test(u.avatar)) return `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64`;
  try { return `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(u.id) >> 22n) % 6n)}.png`; } catch { return ''; }
}
const nameOf = (u) => u.global_name || u.username || '?';

// --- who in the channel finished today ------------------------------------------------------
async function loadFinishes() {
  if (!activityToken || !sdk.channelId) return;
  try {
    const r = await call('activity/channel', { channelId: sdk.channelId, day: localDate(), ids: people.map((p) => p.id) });
    const mine = () => finishes.filter((f) => me && f.id === me.id).length, had = mine();
    finishes = r.finishes || [];
    if (!linked && had !== mine()) drawLinkNote();         // with nothing of theirs, there's nothing to remove
  } catch { /* keep the last list */ }
  drawChannel();
}

// "Mixed 4 · 3/8 💡" for Kana Wordle, "Kanji mini · 1:23 ✨" for the crossword (✨ no reveals)
const clock = (s) => { s = Math.max(0, Math.round(s || 0)); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}`; };
function chipText(f) {
  if (f.game === 'crossword') {
    const [, , kanji, level, size] = /^(\d{4}-\d{2}-\d{2})-(?:(kanji)-)?(\w+)-(mini|daily)$/.exec(f.puzzleId) || [];
    return `${kanji ? 'Kanji' : 'Kana'} ${LEVEL[level] ? `${LEVEL[level]} ` : ''}${SIZE[size] || ''} · ${clock(f.seconds)}${f.revealed ? '' : ' ✨'}`;
  }
  const [, , level, len] = /^wordle-(\d{4}-\d{2}-\d{2})-(\w+)-([45])$/.exec(f.puzzleId) || [];
  return `Wordle ${LEVEL[level] || level} ${len} · ${f.won ? f.guesses : 'X'}/8${f.hints ? ' 💡' : ''}`;
}

const drawChannel = () => places('act-channel').forEach(fillChannel);
function fillChannel(box) {
  const list = people.length ? people : (me ? [me] : []);
  const rows = list.map((p) => {
    const mine = finishes.filter((f) => f.id === p.id);
    const chips = mine.map((f) => h('span', { class: `act-chip${f.won ? ' is-won' : ''}` }, chipText(f)));
    return h('li', { class: 'act-person' },
      h('img', { class: 'act-avatar', src: avatar(p), alt: '', width: '28', height: '28', onerror: (e) => { e.target.style.visibility = 'hidden'; } }),
      h('span', { class: 'act-name' }, nameOf(p)),
      chips.length ? h('span', { class: 'act-chips' }, chips) : h('span', { class: 'act-chips act-muted' }, 'not yet'));
  });
  box.replaceChildren(
    h('p', { class: 'act-head' }, 'Today in this channel'),
    rows.length ? h('ul', { class: 'act-list' }, rows) : h('p', { class: 'act-muted' }, 'Nobody here yet.'));
}

// --- the player's Discord profile (presence.js) -----------------------------------------------
let canShow = false;
let wanted = null;             // the tool a command like /wordle asked for (the Worker says)
let opened = Date.now();       // when the tool was opened
let started = null;            // what the profile's timer counts from
const show = sender((activity) => sdk.commands.setActivity({ activity }), { tell: (activity, err) => stamp(err ? `profile refused: ${String(err.message || err.code || err).slice(0, 80)}` : activity ? `profile: ${activity.details}` : 'profile cleared') });
// Staging's tag in the corner says what happened to the last update, to check on a real phone
export const stamp = (text) => document.querySelectorAll('[data-staging]').forEach((el) => { el.textContent = `STAGING · ${text} · ${new Date().toLocaleTimeString()}`; });
const showing = () => { try { return localStorage.getItem(SHOW) !== 'off'; } catch { return true; } };
function present() {
  if (!canShow || !activityToken) return;
  if (!showing()) { show(null); return; }
  const s = toolWin ? read(tool, toolWin.document, toolWin) : read(tool);
  started = startOf(tool, s, opened, started);
  if (s.time && !s.done) delete s.time;     // Discord counts it, so it isn't a change to send
  show({ tool, s, start: started });
}
export const presenceOn = showing;
export function setPresence(on) {
  try { if (on) localStorage.removeItem(SHOW); else localStorage.setItem(SHOW, 'off'); } catch { /* private mode */ }
  present();
}

// --- sign-in -----------------------------------------------------------------------------------
// rpc.activities.write is only for the profile text. Someone who turns it down (or an app that
// can't ask for it) signs in without it, as before.
//
// Discord signs a frame in once. If the page is loaded again in the same frame (a phone short of
// memory does that), Discord ignores a second hello and refuses a second sign-in, but it still
// takes commands from the frame. So the first sign-in is kept for as long as the frame lives.
const kept = () => { try { const k = JSON.parse(sessionStorage.getItem(KEPT)); return k && k.frame === FRAME && DISCORD.test(k.from) ? k : null; } catch { return null; } };
const keep = (k) => { try { sessionStorage.setItem(KEPT, JSON.stringify(k)); } catch { /* private mode */ } };
// A linked account plays as itself (this frame keeps its own storage, apart from the site)
function keepAccount(a) {
  try {
    if (a) localStorage.setItem(STORE, JSON.stringify({ token: a.token, uid: a.user && a.user.email ? a.user.email.toLowerCase() : undefined }));
    else localStorage.removeItem(STORE);
  } catch { /* private mode */ }
  if (a) { const k = kept(); if (k) keep({ ...k, r: { ...k.r, account: a } }); }
}
let again = null;              // the kept sign-in, once it's in use
async function signIn(clientId) {
  const ask = (scope) => sdk.commands.authorize({ client_id: clientId, response_type: 'code', state: '', prompt: 'none', scope });
  let r = again && again.r;
  if (r) canShow = again.canShow;
  else {
    let code;
    try {
      try { ({ code } = await ask(['identify', 'rpc.activities.write'])); canShow = true; } catch { ({ code } = await ask(['identify'])); canShow = false; }
      r = await call('activity/token', { code, clientId });
      await sdk.commands.authenticate({ access_token: r.access_token });
      if (r.open) wanted = r.open;
      const { access_token: _, open: __, ...rest } = r;
      if (DISCORD.test(sdk.sourceOrigin.replace(/\/$/, ''))) keep({ frame: FRAME, from: sdk.sourceOrigin.replace(/\/$/, ''), canShow, r: rest });
    } catch (e) {
      if (activityToken || !kept()) throw e;
      again = kept(); return signIn(clientId);
    }
  }
  activityToken = r.activity;
  me = { id: r.discord.id, username: r.discord.username, avatar: r.discord.avatar };
  activity.name = nameOf(me);
  keepAccount(r.account);
  return r;
}

// tried: what the check button says after it didn't find a link
function drawLinkNote(tried) {
  if (linked != null) places('act-note').forEach((note) => fillNote(note, tried));
}
function fillNote(note, tried) {
  // The hub's menu has a checkbox for this; a game on its own gets a button
  const hide = h('button', { type: 'button', class: 'btn-link', onclick: () => { setPresence(!showing()); drawLinkNote(tried); } }, showing() ? 'Hide the level from my Discord profile' : 'Show the level on my Discord profile');
  const more = hub || !canShow ? [] : [' · ', hide];
  if (linked) { note.replaceChildren(h('span', {}, 'Linked: your progress is the same here and on the site.'), ...more); return; }
  // One line and one button: link, then (while they're away doing it) check. It also checks by itself
  const go = h('button', { type: 'button', class: 'btn-link', onclick: () => { leave(LINK); away = Date.now(); drawLinkNote(); } }, 'Link my account');
  const again = h('button', { type: 'button', class: 'btn-link', onclick: async () => {
    again.disabled = true;
    try { if (!await lookForLink()) drawLinkNote('Not linked yet. Check again'); } catch { drawLinkNote('Linked? Close this Activity and open it again'); }
  } }, tried || 'I’ve linked it');
  const mine = finishes.some((f) => me && f.id === me.id) ? [' · ', h('button', { type: 'button', class: 'btn-link', onclick: async () => { try { await call('activity/forget'); finishes = finishes.filter((f) => f.id !== me.id); drawChannel(); drawLinkNote(); } catch { /* try again */ } } }, 'Remove my results from this channel')] : [];
  note.replaceChildren(h('span', {}, away ? 'Finish in your browser, then come back here. ' : 'Link your account to keep your progress everywhere. '), away ? again : go, ...mine, ...more);
}
// After Link my account: is it linked by now? Asked when they come back, and now and then for a few minutes
let away = 0, looking = null;
function lookForLink() {
  if (!looking) looking = (async () => {
    let r;
    try { r = await call('activity/account'); } catch (e) { if (e.status !== 404) throw e; await account(); return linked; }     // a Worker from before this
    if (!r.account) return false;
    keepAccount(r.account);
    away = 0;
    await use(r.account);
    return true;
  })().finally(() => { looking = null; });
  return looking;
}
const glance = () => { if (away && !linked && activityToken && document.visibilityState === 'visible') { if (Date.now() - away > 10 * 60000) away = 0; else lookForLink().catch(() => {}); } };
addEventListener('focus', glance);
document.addEventListener('visibilitychange', glance);
setInterval(glance, 10000);

// Signs in, and hands a linked account to the tools: account.js for the games, and the site's
// own sync (scripts/app/sync.js, through shell.js) for the trainers
let clientId = null;
const account = async () => use((await within(120000, signIn(clientId), 'Discord sign-in')).account);
async function use(found) {
  linked = Boolean(found);
  const { refresh } = await import('../crossword/account.js?v=12');
  await refresh();
  if (linked) dispatchEvent(new CustomEvent('jd-signed-in'));
  if (toolWin) toolWin.dispatchEvent(new toolWin.CustomEvent('act-signed-in', { detail: { linked } }));
  drawLinkNote();
  dispatchEvent(new CustomEvent('act-account', { detail: { name: nameOf(me), linked } }));
}

// Waits at most ms for a step, so a stuck Discord call can't hold anything up
const within = (ms, p, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what} timed out`)), ms))]);
const say = (text) => { places('act-status').forEach((el) => { el.textContent = text; }); if (text) stamp(text); };

// The game loads at once; Discord sign-in runs alongside it and fills in the name, the account
// and the channel list when it's done. A daily finished before then is sent once it is.
const pending = [];
const activity = {
  name: 'Discord',
  mode: null,
  finished(result) {
    if (!activityToken || !sdk || !sdk.channelId) { pending.push(result); return; }
    call('activity/finish', { ...result, channelId: sdk.channelId }).then(loadFinishes).catch(() => {});
  },
  // Each guess's colors, for the live card in the channel (the Worker's discord-card.js)
  progress(result) {
    guesses = result;
    if (!cardOn() || !activityToken || !sdk || !sdk.channelId) return;
    call('activity/progress', { ...result, channelId: sdk.channelId, instanceId: sdk.instanceId }).catch(() => { /* the live site doesn't have it yet, or it's off */ });
  },
  // Discord's own window for sending something to friends or a channel. open: the tool its link opens
  share(message, open) {
    if (sdk) sdk.commands.shareLink({ message, custom_id: open }).catch(() => {});
  },
};
let guesses = null;            // the last ones, for turning the card back on
const cardOn = () => { try { return localStorage.getItem(CARD) !== 'off'; } catch { return true; } };
export const cardShown = cardOn;
export function setCard(on) {
  try { if (on) localStorage.removeItem(CARD); else localStorage.setItem(CARD, 'off'); } catch { /* private mode */ }
  if (on && guesses) activity.progress(guesses);
  if (!on && activityToken && sdk) call('activity/hide', { channelId: sdk.channelId, instanceId: sdk.instanceId }).catch(() => {});
}

async function connect() {
  say('Connecting to Discord…');
  const cfg = await within(15000, fetch(`${API}/discord/config`).then((r) => r.json()), 'Reaching the server');
  // This Activity's app: the client ID is the first part of Discord's address for it
  const host = /^(\d{5,25})\.discordsays\.com$/.exec(location.hostname);
  clientId = host ? host[1] : cfg.clientId;
  if (!clientId || !(cfg.activities || [cfg.clientId]).includes(clientId)) { say('Discord sign-in isn’t set up for this Activity yet: your results stay on this device.'); return; }
  // The SDK answers to whoever document.referrer names, which after a reload is this page itself
  const before = kept();
  if (before && !DISCORD.test(document.referrer.replace(/\/$/, ''))) Object.defineProperty(document, 'referrer', { value: `${before.from}/`, configurable: true });
  sdk = new DiscordSDK(clientId);
  try { await within(before ? 4000 : 15000, sdk.ready(), 'Discord'); } catch (e) {
    if (!before) throw new Error('Discord didn’t answer. Close this Activity and open it again');
    again = before; sdk.isReady = true;
  }
  say('Signing in with Discord…');
  await account();
  say('');
  present();
  setInterval(present, 1000);     // looks every second; presence.js decides what's worth sending
  pending.splice(0).forEach((x) => activity.finished(x));
  try {
    people = (await within(10000, sdk.commands.getInstanceConnectedParticipants(), 'Participants')).participants || [];
    sdk.subscribe('ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE', (e) => { people = e.participants || []; loadFinishes(); });
  } catch { people = []; }
  loadFinishes();
  setInterval(loadFinishes, 30000);
}

// Links open in the player's browser, through Discord (which asks first). Left alone, one would
// load the site inside the frame and lose the Activity.
const leave = host ? host.leave : (url) => { if (sdk) sdk.commands.openExternalLink({ url }).catch(() => {}); };
function outside(e) {
  const a = e.target.closest && e.target.closest('a[href]');
  if (!a || a.hasAttribute('download')) return;
  const href = a.getAttribute('href');
  e.preventDefault();
  if (href.startsWith('#')) { const to = $(href.slice(1)); if (to) to.scrollIntoView(); return; }
  const u = new URL(href, document.baseURI);
  if (u.origin === location.origin) leave(`${SITE}${u.pathname.replace(/^\/\.proxy\/site/, '')}${u.search}${u.hash}`);
  else if (u.protocol === 'https:') leave(u.href);
}

// Outside Discord (no frame_id) the page only says to open it there → false
let ready = null;
function prepare() {
  if (ready != null) return ready;
  ready = Boolean(host) || new URLSearchParams(location.search).has('frame_id');
  if (!ready) return false;
  document.documentElement.dataset.surface = 'activity';
  patchUrlMappings([{ prefix: '/.proxy/api', target: WORKER }]);
  // The SDK's fetch resolves relative URLs against the frame's root, not <base>: resolve
  // them first, so a tool's own fetches (../../data/…, or /data/…) keep going through /site
  const remapped = window.fetch;
  const through = (url) => {
    const u = new URL(url, document.baseURI);
    return u.origin === location.origin && !u.pathname.startsWith('/.proxy/') ? `${u.origin}/.proxy/site${u.pathname}${u.search}` : u.href;
  };
  window.fetch = (input, init) => remapped(typeof input === 'string' ? through(input) : input, init);
  window.jdActivity = activity;
  document.addEventListener('click', outside);
  return true;
}
const begin = () => connect().catch((e) => say(`Playing without Discord sign-in (${e.message || e}): your results stay on this device.`));

// game: 'wordle' or 'crossword' (none for the trainers); mode: the crossword's ('kana' or
// 'kanji'); load: imports the tool's own app.js (after jdActivity is set)
let hub = false;
export async function startActivity({ game, mode = null, load }) {
  activity.mode = mode;
  if (!hub) tool = game === 'crossword' && mode === 'kanji' ? 'kanjicross' : game;
  if (!prepare()) return;
  const note = $('act-outside');
  if (note) note.hidden = true;
  if (host) {
    Object.defineProperty(activity, 'name', { get: host.name });
    Object.assign(activity, { finished: host.finished, progress: host.progress, share: host.share });
    addEventListener('act-signed-in', async (e) => {
      const { refresh } = await import('../crossword/account.js?v=12');
      await refresh();
      if (e.detail.linked) dispatchEvent(new CustomEvent('jd-signed-in'));
    });
  }
  try { await load(); } catch (e) { if (host) host.failed(e); else say(`Couldn’t start: ${e.message || e}`); return; }
  if (host) host.opened();
  else if (hub) { drawLinkNote(); drawChannel(); present(); }        // the tool is on the hub's own page
  else begin();
}

// --- the hub: one Activity for every tool (hub.js) ---------------------------------------------
// Going back to the menu never reloads the page, because Discord only connects a frame once: the
// tool's frame is taken away instead. on: { hello, wants, opened, failed(error) }, called by the tool's
// frame. If a tool had to go on the hub's own page, going back does reload it, and the kept sign-in
// (signIn) carries on.
// → { signedIn: settles once Discord sign-in worked or gave up } or null outside Discord
const own = (x) => JSON.parse(JSON.stringify(x));        // a copy that outlives the tool's frame
export function startHub(on) {
  hub = true;
  if (!prepare()) return null;
  window.jdHost = { ...on, name: () => activity.name, finished: (r) => activity.finished(own(r)), progress: (r) => activity.progress(own(r)), share: (text, open) => activity.share(text, open), leave };
  return { signedIn: begin(), asked: () => ({ command: wanted, link: sdk && sdk.customId }) };
}
function turnTo(name, win) {
  tool = name; toolWin = win; opened = Date.now(); started = null;
  drawLinkNote(); drawChannel(); present();
}
export const openTool = (name, win) => turnTo(name, win);
export const closeTool = () => turnTo('menu', null);
