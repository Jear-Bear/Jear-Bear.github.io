// mount.js — puts a tool into the page this runs in: its page is fetched, and its <main>, dialogs and
// tabs are added here with its own styles and scripts. The site's header, footer, web fonts and
// analytics are left behind. The page on the site is the only copy, so a change there shows up by itself.
// tool.js uses it in the hub's frame; hub.js on its own page if that frame can't be used.
//
// Built piece by piece on purpose: Discord blocks document.open(), write() and writeln() in Activities.

import { startActivity } from './activity.js?v=12';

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

function style(href) {
  if ([...document.styleSheets].some((s) => s.href === href)) return null;
  const link = document.createElement('link');
  link.rel = 'stylesheet'; link.href = href;
  return new Promise((done) => { link.onload = link.onerror = done; document.head.append(link); });
}

// ready: called once everything is here, just before the tool goes on the page
export async function mount(id, ready = () => {}) {
  const res = await fetch(new URL(TOOLS[id], location.origin).href);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const page = new DOMParser().parseFromString(await res.text(), 'text/html');
  const given = page.querySelector('base');
  const base = new URL(given ? given.getAttribute('href') : TOOLS[id], location.origin).href;
  const at = (el, name) => new URL(el.getAttribute(name), base).href;
  const ours = (url) => url.startsWith(`${location.origin}/`);          // nothing from other sites
  const styles = [...page.querySelectorAll('link[rel="stylesheet"]')].map((l) => at(l, 'href')).filter(ours);
  const scripts = [...page.querySelectorAll('script[src]')].map((s) => ({ src: at(s, 'src'), module: s.type === 'module' })).filter((s) => ours(s.src));
  const app = scripts.find((s) => s.module), shell = scripts.find((s) => /\/scripts\/app\/shell\.js/.test(s.src));
  await Promise.race([Promise.all(styles.map(style)), new Promise((r) => setTimeout(r, 8000))]);
  ready();
  document.querySelector('base').href = base;
  page.querySelectorAll(LEAVE).forEach((n) => n.remove());
  Object.entries(page.body.dataset).forEach(([k, v]) => { document.body.dataset[k] = v; });
  document.documentElement.classList.add('js');
  document.documentElement.dataset.tab = 'study';
  document.body.append(...[...page.body.children].map((n) => document.importNode(n, true)));
  // A game's script is its Activity's own (wordle.js…), which calls startActivity() itself
  if (TOOLS[id].includes('/activity/')) { await import(app.src); return; }
  await startActivity({ load: () => import(app.src) });
  if (shell) { const s = document.createElement('script'); s.src = shell.src; document.body.append(s); }   // the Study / Progress / Settings tabs, and sync
}

// Trainers save every answer; the last ones get a moment to reach the account too
export const saveNow = () => window.jdStudy && import('../app/sync.js?v=6').then((m) => m.sync(window.jdStudy.app, { force: true })).catch(() => {});
