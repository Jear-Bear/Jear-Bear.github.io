// profile-page.js — /tools/profile/: someone's public profile (?id=…), or your own and who
// you follow (no id). Server: workers/sponsor-crm/src/board-site.js.
import { signedIn, onAccount, refresh, boardCall } from '../crossword/account.js?v=11';
import { rankOf } from '../study-progress.js?v=4';
import { TOOLS, nf } from './board-tools.js?v=1';

const $ = (id) => document.getElementById(id);
function h(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (v == null || v === false) return;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
  });
  n.append(...kids.flat().filter((c) => c != null && c !== false));
  return n;
}
const say = (t) => { $('pf-say').textContent = t; };
const MONTH = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

// --- Seals: the highest one of each kind, worked out from the numbers shown ------------------
const sum = (g, k) => Object.values(g).reduce((t, x) => t + (x[k] || 0), 0);
const best = (g, k) => Math.max(0, ...Object.values(g).map((x) => x[k] || 0));
const SEALS = [
  { v: (g) => (g.kanji ? g.kanji.mastered : 0), at: [[50, '字'], [200, '字'], [500, '字'], [1000, '千'], [2136, '極']], name: (n) => `${nf.format(n)} kanji mastered` },
  { v: (g) => (g.kana ? g.kana.mastered : 0), at: [[46, '仮'], [104, '仮'], [227, '全']], name: (n) => (n === 227 ? 'Every kana mastered' : `${n} kana mastered`) },
  { v: (g) => (g.nandoku ? g.nandoku.mastered : 0), at: [[50, '難'], [250, '難'], [1000, '難']], name: (n) => `${nf.format(n)} rare-kanji words mastered` },
  { v: (g) => best(g, 'streak'), at: [[7, '週'], [30, '月'], [100, '百'], [365, '年']], name: (n) => `${n}-day streak` },
  { v: (g) => Math.max(...['kanji', 'kana', 'nandoku'].map((k) => (g[k] ? rankOf(g[k].xp).level : 0))), at: [[10, '段'], [25, '段'], [50, '段'], [100, '匠']], name: (n) => `Level ${n}` },
  { v: (g) => Math.floor(sum(g, 'minutes') / 60), at: [[10, '時'], [50, '時'], [100, '時'], [500, '時'], [1000, '時']], name: (n) => `${nf.format(n)} hours studied` },
  { v: (g) => sum(g, 'solves'), at: [[10, '解'], [50, '解'], [100, '解'], [365, '解']], name: (n) => `${n} daily puzzles solved` }];
function seals(g) {
  const got = SEALS.map((s) => { const v = s.v(g), t = s.at.filter(([n]) => v >= n).at(-1); return t && { mark: t[1], name: s.name(t[0]) }; }).filter(Boolean);
  // The nearest one still to earn, for your own page
  const next = SEALS.map((s) => { const v = s.v(g), t = s.at.find(([n]) => v < n); return t && v > 0 ? { name: s.name(t[0]), left: 1 - v / t[0] } : null; }).filter(Boolean).sort((a, b) => a.left - b.left)[0];
  return { got, next };
}

// --- One profile ------------------------------------------------------------------------------
const LINES = {      // [label, value → words], from the same boards the leaderboard has
  level: (g) => (g.xp ? ['Level', String(rankOf(g.xp).level), `${nf.format(g.xp)} XP`] : null),
};
function tool([id, name, mark, color, boards], g) {
  const val = { mastered: g.mastered, week: g.week, streak: g.streak, time: g.minutes, best: g.best, month: g.month, solves: g.solves, total: g.total };
  const cells = boards.map(([by, label, words]) => {
    if (by === 'level') return LINES.level(g);
    if (!val[by]) return null;
    const [n, unit] = words(val[by]);
    return [label, n, unit];
  }).filter(Boolean);
  const el = h('li', { class: 'pf-tool' }, h('h3', {}, h('span', { lang: 'ja', 'aria-hidden': 'true' }, mark), h('a', { href: `../leaderboard/?tool=${id}` }, name)),
    cells.length ? h('dl', {}, cells.map(([l, n, u]) => h('div', {}, h('dt', {}, l), h('dd', {}, h('b', {}, n), ' ', h('small', {}, u))))) : h('p', { class: 'pf-none' }, 'Nothing here yet.'));
  el.style.setProperty('--page-color', color);
  return el;
}
async function share(p) {
  const url = `${location.origin}/tools/profile/?id=${p.id}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: `${p.name} on jareddesu.com`, url }); } catch { /* closed */ } return; }
  try { await navigator.clipboard.writeText(url); say('Link copied.'); } catch { say(url); }
}
function show(p) {
  document.title = `${p.name} · Japanese study profile`;
  const { got, next } = seals(p.games);
  const top = Math.max(0, ...['kanji', 'kana', 'nandoku'].map((k) => (p.games[k] ? rankOf(p.games[k].xp).level : 0)));
  const btn = h('button', { type: 'button', class: `btn ${p.following ? '' : 'btn-primary'} pf-follow`, 'aria-pressed': String(p.following) }, p.following ? 'Following' : 'Follow');
  btn.addEventListener('click', async () => {
    if (!signedIn()) { say(''); $('pf-say').replaceChildren(h('a', { class: 'inline-link', href: '../../account/' }, 'Sign in'), ' to follow people.'); return; }
    btn.disabled = true;
    try { p.following = (await boardCall('follow', { id: p.id, on: !p.following })).following; show(p); say(p.following ? `You’re following ${p.name}. Pick Following on any leaderboard to race them.` : `You’re no longer following ${p.name}.`); $('pf').querySelector('.pf-follow').focus({ preventScroll: true }); } catch (e) {
      btn.disabled = false;
      if (e.status === 403 && /Join/.test(e.message)) $('pf-say').replaceChildren(h('a', { class: 'inline-link', href: '../leaderboard/' }, 'Join the leaderboards'), ' first, so they can see who’s following them.');
      else say(e.status ? e.message : 'Couldn’t do that. Check your connection.');
    }
  });
  $('pf').replaceChildren(
    h('div', { class: 'pf-card' },
      h('div', { class: 'pf-who' }, h('h1', {}, p.name), h('p', {}, [top ? `Level ${top}` : null, p.since ? `on the board since ${MONTH(p.since)}` : null].filter(Boolean).join(' · ') || 'On the leaderboards')),
      h('p', { class: 'pf-ja', lang: 'ja', 'aria-hidden': 'true' }, '名刺'),
      h('div', { class: 'pf-do' }, p.me ? h('a', { class: 'btn', href: '../leaderboard/#lb-join' }, 'Edit') : btn, h('button', { type: 'button', class: 'btn-link', onclick: () => share(p) }, 'Share'))),
    got.length || p.me ? h('section', { 'aria-label': 'Seals' },
      got.length ? h('ul', { class: 'pf-seals' }, got.map((s, i) => { const li = h('li', {}, h('span', { lang: 'ja', 'aria-hidden': 'true' }, s.mark), s.name); li.style.setProperty('--i', i); return li; })) : null,
      p.me && next ? h('p', { class: 'pf-next' }, `Next: ${next.name}.`) : null) : null,
    h('ul', { class: 'pf-tools' }, TOOLS.filter(([id]) => p.shared.includes(id)).map((t) => tool(t, p.games[t[0]] || {}))));
}
const gone = (title, ...text) => $('pf').replaceChildren(h('div', { class: 'pf-gone' }, h('h1', {}, title), h('p', {}, text)));

// --- Yours: who you follow, and who follows you -----------------------------------------------
function person(x, action) { return h('li', {}, x.open ? h('a', { href: `?id=${x.id}` }, x.name) : h('span', {}, x.name), action); }
async function people() {
  const box = $('pf-people');
  let r;
  try { r = await boardCall('follows', null, 'GET'); } catch { box.hidden = true; return; }
  box.hidden = false;
  const unfollow = (x) => { const b = h('button', { type: 'button', class: 'btn-link', onclick: async () => { b.disabled = true; try { await boardCall('follow', { id: x.id, on: false }); b.closest('li').remove(); } catch { b.disabled = false; } } }, 'Unfollow'); return b; };
  const remove = (x) => {
    let off = false;
    const b = h('button', { type: 'button', class: 'btn-link', onclick: async () => {
      if (!off && !confirm(`Remove ${x.name}? They won’t be told, and they can’t follow you again.`)) return;
      b.disabled = true;
      try { await boardCall('follower', { id: x.id, remove: !off }); off = !off; b.textContent = off ? 'Undo' : 'Remove'; b.closest('li').classList.toggle('is-off', off); } catch { /* still there: try again */ }
      b.disabled = false;
    } }, 'Remove');
    return b;
  };
  const list = (title, rows, act, none) => h('section', {}, h('h2', {}, title, rows.length ? h('small', {}, nf.format(rows.length)) : null), rows.length ? h('ul', { class: 'pf-list' }, rows.map((x) => person(x, act(x)))) : h('p', { class: 'pf-none' }, none));
  box.replaceChildren(list('Following', r.following, unfollow, 'Nobody yet. Open someone’s profile from a leaderboard and tap Follow.'),
    list('Followers', r.followers, remove, 'Nobody yet. Share your profile to get some.'));
}

async function open() {
  let id = new URLSearchParams(location.search).get('id'), mine = null;
  $('pf-people').hidden = true;
  if (!id) {
    if (!signedIn()) { gone('Your profile', h('a', { class: 'inline-link', href: '../../account/' }, 'Sign in'), ' to see it, or open someone’s from the ', h('a', { class: 'inline-link', href: '../leaderboard/' }, 'leaderboard'), '.'); return; }
    try { mine = await boardCall('site', null, 'GET'); } catch (e) { gone('Couldn’t load that', e.status ? 'Try again in a bit.' : 'Check your connection, then try again.'); return; }
    if (!mine.games || !mine.games.length) { gone('No profile yet', h('a', { class: 'inline-link', href: '../leaderboard/#lb-join' }, 'Join the leaderboards'), ', then turn on Public profile.'); return; }
    if (!mine.profile) { gone('Your profile is off', h('a', { class: 'inline-link', href: '../leaderboard/#lb-join' }, 'Turn it on'), ' to get a page you can share and people can follow.'); people(); return; }
    id = mine.id;
  }
  let p;
  try { p = await boardCall(`person?id=${encodeURIComponent(id)}`, null, 'GET'); } catch (e) {
    if (e.status === 404) gone('No profile here', 'It may have been turned off. ', h('a', { class: 'inline-link', href: '../leaderboard/' }, 'Back to the leaderboard'));
    else { gone('Couldn’t load that', 'Check your connection. ', h('button', { type: 'button', class: 'btn-link', onclick: open }, 'Try again')); }
    return;
  }
  show(p);
  if (p.me) people();
}
open();
let was = signedIn();
onAccount(() => { if (signedIn() !== was) { was = signedIn(); open(); } });
if (was) refresh();
