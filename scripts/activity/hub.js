// hub.js — every tool in one Discord Activity (activity/hub/, docs/discord-activity.md): a menu,
// then the tool that's picked, in the same frame.
//
// Discord talks to one page per Activity, so a tool can't be a link to its page. Its page is
// fetched instead and its <main>, dialogs and tabs are put in here, with its own styles and
// scripts. The site's header, footer, web fonts and analytics are left behind. The page on the
// site is the only copy: a change there shows up here by itself.

import { startHub, startActivity, openTool, home, presenceOn, setPresence } from './activity.js?v=8';
import { TOOL } from './presence.js?v=2';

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
const LEAVE = 'script, noscript, .skip-link, .app-bar, .masthead, .menu-sheet, .site-tabs, .colophon, .act-outside';
const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function style(href) {
  if ([...document.styleSheets].some((s) => s.href === href)) return null;
  const link = document.createElement('link');
  link.rel = 'stylesheet'; link.href = href;
  return new Promise((done) => { link.onload = link.onerror = done; document.head.append(link); });
}

let opening = false;
export async function open(id) {
  if (opening || !TOOLS[id]) return;
  opening = true;
  const status = $('act-status');
  status.textContent = `Opening ${TOOL[id].name}…`;
  try {
    // Signed in first if it's quick, so the tool opens with the player's own progress
    await Promise.race([signedIn, wait(6000)]);
    const res = await fetch(TOOLS[id]);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const page = new DOMParser().parseFromString(await res.text(), 'text/html');
    const given = page.querySelector('base');
    const base = new URL(given ? given.getAttribute('href') : TOOLS[id], location.origin).href;
    const at = (el, name) => new URL(el.getAttribute(name), base).href;
    const ours = (url) => url.startsWith(location.origin);                // nothing from other sites
    const styles = [...page.querySelectorAll('link[rel="stylesheet"]')].map((l) => at(l, 'href')).filter(ours);
    const scripts = [...page.querySelectorAll('script[src]')].map((s) => ({ src: at(s, 'src'), module: s.type === 'module' })).filter((s) => ours(s.src));
    const app = scripts.find((s) => s.module), shell = scripts.find((s) => /\/scripts\/app\/shell\.js/.test(s.src));
    await Promise.race([Promise.all(styles.map(style)), wait(8000)]);

    document.querySelector('base').href = base;
    page.querySelectorAll(LEAVE).forEach((n) => n.remove());
    Object.entries(page.body.dataset).forEach(([k, v]) => { document.body.dataset[k] = v; });
    document.documentElement.classList.add('js');
    document.documentElement.dataset.tab = 'study';
    $('main').remove();
    $('act-title').textContent = TOOL[id].name;
    $('act-top').hidden = false;
    document.body.append(...[...page.body.children].map((n) => document.importNode(n, true)));
    window.scrollTo(0, 0);
    openTool(id);
    // A game's script is its Activity's own (wordle.js…), which calls startActivity() itself
    if (TOOLS[id].includes('/activity/')) { await import(app.src); return; }
    await startActivity({ load: () => import(app.src) });
    if (shell) { const s = document.createElement('script'); s.src = shell.src; document.body.append(s); }   // the Study / Progress / Settings tabs, and sync
  } catch (e) {
    opening = false;
    ($('act-menu') ? status : $('act-title')).textContent = `Couldn’t open it (${e.message || e}). ${$('act-menu') ? 'Try again.' : 'Go back and try again.'}`;
  }
}

$('act-back').addEventListener('click', async () => {
  $('act-back').disabled = true;
  // Trainers save every answer; the last ones get a moment to reach the account too
  const study = window.jdStudy;
  if (study) await Promise.race([import('../app/sync.js?v=6').then((m) => m.sync(study.app, { force: true })).catch(() => {}), wait(2500)]);
  home();
});

const hub = startHub();
const signedIn = hub ? hub.signedIn : null;
if (hub) {
  $('act-outside').hidden = true;
  $('act-menu').hidden = false;
  $('act-menu').addEventListener('click', (e) => { const b = e.target.closest('[data-tool]'); if (b) open(b.dataset.tool); });
  const box = $('act-presence');
  box.checked = presenceOn();
  box.addEventListener('change', () => setPresence(box.checked));
  // What's waiting in each trainer, and again once the account's progress has arrived
  const due = import('../app/hub.js?v=3').catch(() => {});
  addEventListener('jd-synced', () => due.then(() => dispatchEvent(new Event('pageshow'))));
  addEventListener('act-account', (e) => { if (e.detail.linked) import('../app/sync.js?v=6').catch(() => {}); });
  // Opened by a command like /wordle, or from a link to one tool (Discord's custom_id); not again after going back to the menu
  signedIn.then(() => { const id = hub.back ? null : hub.asked(); if (id && TOOLS[id] && $('act-menu')) open(id); });
}
