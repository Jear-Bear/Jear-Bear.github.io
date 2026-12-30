// hub.js — every tool in one Discord Activity (activity/hub/, docs/discord-activity.md): a menu,
// then the tool that's picked, in the same frame.
//
// Discord connects to one page per Activity, once, so a tool can't be a link to its page, and this
// page isn't reloaded. A tool gets a frame of its own in here (activity/tool/, tool.js), which has the
// same address as this page, so storage and Discord's proxy work the same in it, and it goes through
// this page for Discord. If a frame can't be used, the tool goes on this page itself.

import { startHub, openTool, closeTool, presenceOn, setPresence, cardShown, setCard, stamp } from './activity.js?v=12';
import { TOOL } from './presence.js?v=3';
import { mount, saveNow, TOOLS } from './mount.js?v=2';

const FRAME = '/.proxy/site/activity/tool/';
const $ = (id) => document.getElementById(id);
const NOFRAME = 'jareddesu.activity.noframe';       // this session's frames don't work: don't wait for one again
const noFrame = (on) => { try { if (on) sessionStorage.setItem(NOFRAME, '1'); return sessionStorage.getItem(NOFRAME) === '1'; } catch { return false; } };
// The tool that was open, so that a page Discord loads again opens it again: a phone short of memory
// drops an Activity that's in the background. An Activity that's closed and started again is new
const OPEN = 'jareddesu.activity.open';
const q = new URLSearchParams(location.search), here = { instance: q.get('instance_id'), frame: q.get('frame_id') };
const remember = (tool) => { try { localStorage.setItem(OPEN, JSON.stringify({ ...here, tool })); } catch { /* private mode */ } };
const was = () => { try { return JSON.parse(localStorage.getItem(OPEN)) || {}; } catch { return {}; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const late = (ms, what) => wait(ms).then(() => { throw new Error(what); });

let opening = null, frame = null, asks = null, onPage = false;
const drop = () => { if (frame) frame.remove(); frame = null; asks = null; };

function shown(id) {
  menuAt = window.scrollY;
  $('main').hidden = true;
  $('act-title').textContent = TOOL[id].name;
  $('act-top').hidden = false;
}
async function openFrame(id) {
  frame = document.createElement('iframe');
  frame.id = 'act-tool'; frame.className = 'act-tool is-opening'; frame.title = TOOL[id].name;
  const said = {}, came = new Promise((r) => { said.hello = r; }), loaded = new Promise((yes, no) => { said.opened = yes; said.failed = no; });
  loaded.catch(() => {});
  asks = said;
  frame.src = new URL(FRAME, location.origin).href;
  document.body.append(frame);
  await Promise.race([came, loaded, late(8000, 'the frame didn’t load')]).catch((e) => { noFrame(true); throw e; });
  await Promise.race([loaded, late(25000, 'it took too long')]);
  shown(id);
  document.body.classList.add('has-tool');
  fit();
  frame.classList.remove('is-opening');
  openTool(id, frame.contentWindow);
  frame.contentWindow.focus();          // a keyboard types into the tool straight away
}
async function openHere(id) {
  await mount(id, () => { onPage = true; shown(id); $('main').remove(); window.scrollTo(0, 0); openTool(id, null); });
}

export async function open(id) {
  if (opening || !TOOLS[id]) return;
  opening = id;
  const status = $('act-status'), before = status.textContent;
  status.textContent = `Opening ${TOOL[id].name}…`;
  // Signed in first if it's quick, so the tool opens with the player's own progress
  await Promise.race([signedIn, wait(6000)]);
  try {
    try { if (noFrame()) throw new Error('frames don’t work here'); await openFrame(id); } catch (e) { stamp(`on the menu's page, because ${(e && e.message) || e}`); drop(); await openHere(id); }
    remember(id);
    status.textContent = /^(Opening|Couldn’t open)/.test(before) ? '' : before;
  } catch (e) {
    opening = null;
    if (onPage) $('act-title').textContent = `Couldn’t open it (${e.message || e}). Go back and try again.`;
    else status.textContent = `Couldn’t open it (${e.message || e}). Try again.`;
  }
}

// A phone's keyboard makes the visible part of this page smaller, but a frame in it isn't told. So the
// frame is fitted to what's visible, and the tool in it sees a smaller window
const seen = window.visualViewport;
function fit() {
  const on = seen && document.body.classList.contains('has-tool');
  document.body.style.height = on ? `${Math.round(seen.height)}px` : '';
  document.body.style.top = on ? `${Math.round(seen.offsetTop)}px` : '';
}
if (seen) ['resize', 'scroll'].forEach((e) => seen.addEventListener(e, fit));

let menuAt = 0;
$('act-back').addEventListener('click', async () => {
  $('act-back').disabled = true;
  remember('menu');
  if (onPage) { await Promise.race([Promise.resolve(saveNow()), wait(2500)]); location.reload(); return; }
  // What a page does as it's closed: the tools save
  const win = frame.contentWindow;
  try {
    win.dispatchEvent(new win.Event('pagehide'));
    if (win.jdSave) await Promise.race([win.jdSave(), wait(2500)]);
  } catch { /* the menu matters more */ }
  drop(); opening = null;
  closeTool();
  document.body.classList.remove('has-tool');
  fit();
  $('act-top').hidden = true;
  $('main').hidden = false;
  $('act-back').disabled = false;
  window.scrollTo(0, menuAt);
  dispatchEvent(new Event('pageshow'));      // what's waiting in each tool has changed (app/hub.js)
});

const hub = startHub({ hello: () => asks && asks.hello(), wants: () => opening, opened: () => asks && asks.opened(), failed: (e) => asks && asks.failed(e) });
const signedIn = hub ? hub.signedIn : null;
if (hub) {
  $('act-outside').hidden = true;
  $('act-menu').hidden = false;
  $('act-menu').addEventListener('click', (e) => { const b = e.target.closest('[data-tool]'); if (b) open(b.dataset.tool); });
  const box = $('act-presence');
  box.checked = presenceOn();
  box.addEventListener('change', () => setPresence(box.checked));
  const card = $('act-card');
  card.checked = cardShown();
  card.addEventListener('change', () => setCard(card.checked));
  // What's waiting in each trainer, and again once the account's progress has arrived
  const due = import('../app/hub.js?v=3').catch(() => {});
  addEventListener('jd-synced', () => due.then(() => dispatchEvent(new Event('pageshow'))));
  addEventListener('act-account', (e) => { if (e.detail.linked) import('../app/sync.js?v=6').catch(() => {}); });
  // Opened by a command like /wordle, loaded again, or opened from a link to one tool (Discord's
  // custom_id, which stays in the address when the page is loaded again)
  const last = was();
  signedIn.then(() => {
    const { command, link } = hub.asked();
    const id = command || (last.frame && last.frame === here.frame && last.instance === here.instance ? last.tool : link || (last.instance && last.instance === here.instance ? last.tool : null));
    if (id && TOOLS[id]) open(id);
  });
}
