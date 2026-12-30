// hub.js — every tool in one Discord Activity (activity/hub/, docs/discord-activity.md): a menu,
// then the tool that's picked, in the same frame.
//
// Discord connects to one page per Activity, once, so a tool can't be a link to its page, and this
// page is never reloaded. A tool gets a frame of its own in here: its page is fetched, and its
// <main>, dialogs and tabs are written into the frame with its own styles and scripts (tool.js).
// The site's header, footer, web fonts and analytics are left behind. The page on the site is the
// only copy: a change there shows up here by itself. The frame has this page's address, so
// storage and Discord's proxy work the same in it.

import { startHub, openTool, closeTool, presenceOn, setPresence, cardShown, setCard } from './activity.js?v=10';
import { TOOL } from './presence.js?v=3';

// The games open their Activity page (no Crossword+, archive or ads there); the trainers, the site's
const SITE = '/.proxy/site';
export const TOOLS = {
  wordle: `${SITE}/activity/wordle/`,
  crossword: `${SITE}/activity/crossword/`,
  kanjicross: `${SITE}/activity/kanji/`,
  kana: `${SITE}/tools/kana/`,
  kanji: `${SITE}/tools/kanji/`,
  nandoku: `${SITE}/tools/nandoku/`,
  scores: `${SITE}/tools/leaderboard/`,
};
const LEAVE = 'script, noscript, [data-staging], .skip-link, .app-bar, .masthead, .menu-sheet, .site-tabs, .colophon, .act-outside';
const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The tool's page as it goes in the frame
async function pageOf(id) {
  const res = await fetch(TOOLS[id]);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const page = new DOMParser().parseFromString(await res.text(), 'text/html');
  const given = page.querySelector('base');
  const base = new URL(given ? given.getAttribute('href') : TOOLS[id], location.origin).href;
  const at = (el, name) => new URL(el.getAttribute(name), base).href;
  const ours = (url) => url.startsWith(`${location.origin}/`);          // nothing from other sites
  const styles = [...[...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href), ...[...page.querySelectorAll('link[rel="stylesheet"]')].map((l) => at(l, 'href'))].filter(ours);
  const scripts = [...page.querySelectorAll('script[src]')].map((s) => ({ src: at(s, 'src'), module: s.type === 'module' })).filter((s) => ours(s.src));
  const app = scripts.find((s) => s.module), shell = scripts.find((s) => /\/scripts\/app\/shell\.js/.test(s.src));
  page.querySelectorAll(LEAVE).forEach((n) => n.remove());
  const add = (tag, attrs) => { const n = page.createElement(tag); Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v)); page.head.append(n); };
  page.head.replaceChildren();
  add('meta', { charset: 'UTF-8' });
  add('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1.0, viewport-fit=cover' });
  add('base', { href: base });
  [...new Set(styles)].forEach((href) => add('link', { rel: 'stylesheet', href }));
  // A game's script is its Activity's own (wordle.js…), which calls startActivity() itself. A trainer
  // gets that from tool.js, and shell.js: the Study / Progress / Settings tabs, and sync
  add('script', { type: 'module', src: new URL(`${SITE}/scripts/activity/tool.js?v=2`, location.origin).href });
  const root = page.documentElement;
  Object.assign(root.dataset, { theme: 'dark', surface: 'activity', tab: 'study', inhub: '', app: app.src });
  if (!TOOLS[id].includes('/activity/')) root.dataset.shell = shell ? shell.src : '';
  root.classList.add('js');
  // The room Discord keeps at the edges of a phone, except the top, where this page's bar is
  const edge = getComputedStyle(document.documentElement);
  ['right', 'bottom', 'left'].forEach((side) => { const v = edge.getPropertyValue(`--discord-safe-area-inset-${side}`); if (v) root.style.setProperty(`--discord-safe-area-inset-${side}`, v); });
  root.style.setProperty('--discord-safe-area-inset-top', '0px');
  return `<!DOCTYPE html>${root.outerHTML}`;
}

let frame = null, settle = null;       // the open tool's frame; its answer while it's opening
const drop = () => { if (frame) frame.remove(); frame = null; settle = null; };
export async function open(id) {
  if (frame || !TOOLS[id]) return;
  const status = $('act-status'), before = status.textContent;
  status.textContent = `Opening ${TOOL[id].name}…`;
  frame = document.createElement('iframe');
  frame.id = 'act-tool'; frame.className = 'act-tool is-opening'; frame.title = TOOL[id].name;
  try {
    // Signed in first if it's quick, so the tool opens with the player's own progress
    const [html] = await Promise.all([pageOf(id), Promise.race([signedIn, wait(6000)])]);
    document.body.append(frame);
    const loaded = new Promise((yes, no) => { settle = { yes, no }; });
    const doc = frame.contentDocument;
    doc.open(); doc.write(html); doc.close();
    await Promise.race([loaded, wait(25000).then(() => { throw new Error('it took too long'); })]);
    menuAt = window.scrollY;
    $('main').hidden = true;
    $('act-title').textContent = TOOL[id].name;
    $('act-top').hidden = false;
    document.body.classList.add('has-tool');
    frame.classList.remove('is-opening');
    status.textContent = before.startsWith('Opening') || before.startsWith('Couldn’t open') ? '' : before;
    openTool(id, frame.contentWindow);
    frame.contentWindow.focus();        // a keyboard types into the tool straight away
  } catch (e) {
    drop();
    status.textContent = `Couldn’t open it (${e.message || e}). Try again.`;
  }
}

let menuAt = 0;
$('act-back').addEventListener('click', async () => {
  if (!frame) return;
  $('act-back').disabled = true;
  // What a page does as it's closed: the tools save. Trainers save every answer; the last ones get a
  // moment to reach the account too
  const win = frame.contentWindow;
  try {
    win.dispatchEvent(new win.Event('pagehide'));
    if (win.jdSave) await Promise.race([win.jdSave(), wait(2500)]);
  } catch { /* the menu matters more */ }
  drop();
  closeTool();
  document.body.classList.remove('has-tool');
  $('act-top').hidden = true;
  $('main').hidden = false;
  $('act-back').disabled = false;
  window.scrollTo(0, menuAt);
  dispatchEvent(new Event('pageshow'));      // what's waiting in each tool has changed (app/hub.js)
});

const hub = startHub({ opened: () => settle && settle.yes(), failed: (e) => settle && settle.no(e) });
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
  // Opened by a command like /wordle, or from a link to one tool (Discord's custom_id)
  signedIn.then(() => { const id = hub.asked(); if (id && TOOLS[id]) open(id); });
}
