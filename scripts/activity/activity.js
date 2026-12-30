// activity.js — what the Discord Activities share (activity/hub/, activity/wordle/,
// activity/crossword/, activity/kanji/; docs/discord-activity.md): Discord sign-in, the
// profile text (presence.js), the channel's "Today in this channel" list and linking a
// jareddesu.com account. Each game's page script calls startActivity(). The hub (hub.js) opens
// every tool in one Activity: it calls startHub() first, and then the tool goes through the same.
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
import { read, sender, startOf } from './presence.js?v=2';

const WORKER = 'sponsor-crm.jared-65b.workers.dev';
const API = `https://${WORKER}/public/board`;
const STORE = 'jareddesu.crossword.account';       // account.js's session (same shape it writes)
const LEVEL = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', mixed: 'Mixed' };
const SIZE = { mini: 'mini', daily: 'daily' };
const SITE = 'https://www.jareddesu.com';
const LINK = `${SITE}/account/?link=discord`;     // where a jareddesu.com account gets linked
const SHOW = 'jareddesu.activity.presence';        // 'off': keep the profile text to the app's name
const HOME = `${location.pathname}${location.search}`;   // the frame's own address (a game may tidy it away)
let tool = 'menu';             // what's open: a key of presence.js TOOL
let linked = null;             // null until signed in
const $ = (id) => document.getElementById(id);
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
    finishes = r.finishes || [];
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

function drawChannel() {
  const box = $('act-channel');
  if (!box) return;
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
const show = sender((activity) => sdk.commands.setActivity({ activity }));
const showing = () => { try { return localStorage.getItem(SHOW) !== 'off'; } catch { return true; } };
function present() {
  if (!canShow || !activityToken) return;
  if (!showing()) { show(null); return; }
  const s = read(tool);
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
async function signIn(clientId) {
  const ask = (scope) => sdk.commands.authorize({ client_id: clientId, response_type: 'code', state: '', prompt: 'none', scope });
  let code;
  try { ({ code } = await ask(['identify', 'rpc.activities.write'])); canShow = true; } catch { ({ code } = await ask(['identify'])); canShow = false; }
  const r = await call('activity/token', { code, clientId });
  await sdk.commands.authenticate({ access_token: r.access_token });
  activityToken = r.activity;
  if (r.open) wanted = r.open;
  me = { id: r.discord.id, username: r.discord.username, avatar: r.discord.avatar };
  try {
    // A linked account plays as itself (this frame keeps its own storage, apart from the site)
    if (r.account) localStorage.setItem(STORE, JSON.stringify({ token: r.account.token, uid: r.account.user && r.account.user.email ? r.account.user.email.toLowerCase() : undefined }));
    else localStorage.removeItem(STORE);
  } catch { /* private mode */ }
  return r;
}

// tried: what the check button says after it didn't find a link
function drawLinkNote(tried) {
  const note = $('act-note');
  if (!note || linked == null) return;
  // The hub's menu has a checkbox for this; a game on its own gets a button
  const hide = h('button', { type: 'button', class: 'btn-link', onclick: () => { setPresence(!showing()); drawLinkNote(tried); } }, showing() ? 'Hide the level from my Discord profile' : 'Show the level on my Discord profile');
  const more = hub || !canShow ? [] : [' · ', hide];
  if (linked) { note.replaceChildren(h('span', {}, 'Your jareddesu.com account is linked: progress here and on the site is the same.'), ...more); return; }
  const again = h('button', { type: 'button', class: 'btn-link', onclick: async () => {
    again.disabled = true;
    try { await account('Not linked yet. Check again'); } catch { drawLinkNote('Couldn’t check. Try again'); }
  } }, tried || 'I’ve linked it');
  note.replaceChildren(
    h('span', {}, 'Playing without a jareddesu.com account: your progress stays in this app. Link one to keep it everywhere and join the leaderboard. '),
    h('button', { type: 'button', class: 'btn-link', onclick: () => leave(LINK) }, 'Link my account'), ' · ', again, ' · ',
    h('button', { type: 'button', class: 'btn-link', onclick: async () => { try { await call('activity/forget'); finishes = finishes.filter((f) => f.id !== me.id); drawChannel(); } catch { /* try again */ } } }, 'Remove my results from this channel'), ...more);
}

// Signs in, and hands a linked account to the tools: account.js for the games, and the site's
// own sync (scripts/app/sync.js, through shell.js) for the trainers
let clientId = null;
async function account(tried) {
  const r = await within(120000, signIn(clientId), 'Discord sign-in');
  linked = Boolean(r.account);
  const { refresh } = await import('../crossword/account.js?v=12');
  await refresh();
  if (linked) dispatchEvent(new CustomEvent('jd-signed-in'));
  drawLinkNote(tried);
  dispatchEvent(new CustomEvent('act-account', { detail: { name: nameOf(me), linked } }));
}

// Waits at most ms for a step, so a stuck Discord call can't hold anything up
const within = (ms, p, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what} timed out`)), ms))]);
const say = (text) => { const el = $('act-status'); if (el) el.textContent = text; };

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
};

async function connect() {
  say('Connecting to Discord…');
  const cfg = await within(15000, fetch(`${API}/discord/config`).then((r) => r.json()), 'Reaching the server');
  // This Activity's app: the client ID is the first part of Discord's address for it
  const host = /^(\d{5,25})\.discordsays\.com$/.exec(location.hostname);
  clientId = host ? host[1] : cfg.clientId;
  if (!clientId || !(cfg.activities || [cfg.clientId]).includes(clientId)) { say('Discord sign-in isn’t set up for this Activity yet: your results stay on this device.'); return; }
  sdk = new DiscordSDK(clientId);
  await within(15000, sdk.ready(), 'Discord');
  say('Signing in with Discord…');
  await account();
  say('');
  activity.name = nameOf(me);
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
const leave = (url) => { if (sdk) sdk.commands.openExternalLink({ url }).catch(() => {}); };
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
  ready = new URLSearchParams(location.search).has('frame_id');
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
  try { await load(); } catch (e) { say(`Couldn’t start: ${e.message || e}`); return; }
  if (!hub) begin(); else { drawLinkNote(); drawChannel(); present(); }
}

// --- the hub: one Activity for every tool (hub.js) ---------------------------------------------
// → { signedIn: settles once Discord sign-in worked or gave up } or null outside Discord
export function startHub() {
  hub = true;
  if (!prepare()) return null;
  let back = false;
  try { back = sessionStorage.getItem(MENU) === '1'; sessionStorage.removeItem(MENU); } catch { /* private mode */ }
  return { signedIn: begin(), asked: () => wanted || (sdk && sdk.customId), back };
}
export function openTool(name) { tool = name; opened = Date.now(); started = null; present(); }
// Back to the menu. A fresh start, because the tools don't know how to put themselves away; it has
// to be a reload of this exact address, which is how Discord recognizes the frame
const MENU = 'jareddesu.activity.menu';
export function home() {
  try { sessionStorage.setItem(MENU, '1'); } catch { /* private mode */ }
  history.replaceState(null, '', HOME);
  location.reload();
}
