// profile-card.js — draws a profile (/tools/profile/), the same for visitors, for its owner and as
// the live preview while editing. p is what the server sends (workers/sponsor-crm/src/profile-site.js);
// a picture is an id, 'p:' and a pattern, or { url } for one just picked.
import { pictureUrl, ownPicture } from '../crossword/account.js?v=12';
import { rankOf } from '../study-progress.js?v=4';
import { TOOLS, nf } from './board-tools.js?v=2';
import { dress } from './look.js?v=2';
import { pattern } from './patterns.js?v=2';
import { frame } from './frames.js?v=1';

export function h(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (v == null || v === false) return;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'style') n.style.cssText = v; else n.setAttribute(k, v === true ? '' : v);
  });
  n.append(...kids.flat().filter((c) => c != null && c !== false));
  return n;
}
const MONTH = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// --- the page in their colors ------------------------------------------------------------------
const root = document.documentElement, T = window.jdTheme, dark = matchMedia('(prefers-color-scheme: dark)');
let worn = null, put = [];
const watch = new MutationObserver(() => wear(worn));
export function wear(look) {
  watch.disconnect();
  put.forEach((k) => root.style.removeProperty(k)); put = [];
  if (T) T.set(T.get());                    // the visitor's own theme, as it was
  worn = look && look.id ? look : null;
  if (worn) {
    const { mode, vars } = dress(worn, worn.mode === 'auto' && T && T.get() !== 'auto' ? T.get() === 'dark' : dark.matches);
    root.dataset.theme = mode;
    Object.entries(vars).forEach(([k, v]) => { root.style.setProperty(k, v); put.push(k); });
    watch.observe(root, { attributes: true, attributeFilter: ['data-theme-pref', 'data-look'] });      // changed from the menu: stay in their colors
  }
  document.querySelectorAll('[data-pattern]').forEach(paint);
}
// Patterns are pictures, so they take real colors: worked out from the page's, again after a change
const colorOf = (v) => { const e = h('i', { style: `color:${v};display:none` }); document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; };
export function paint(n) {
  const soft = n.dataset.soft != null;
  const ground = colorOf(soft ? 'var(--paper)' : 'color-mix(in srgb, var(--page-color) 86%, var(--ink))');
  n.style.backgroundColor = ground;
  n.style.backgroundImage = pattern(n.dataset.pattern, colorOf(soft ? 'color-mix(in srgb, var(--page-ink) 26%, var(--paper))' : 'color-mix(in srgb, var(--page-color) 45%, #fff)'), ground);
}

// --- pictures --------------------------------------------------------------------------------------
const mine = new Map();
export function picture(v, { still = false, own = false, cls = '' } = {}) {
  const img = h('img', { class: cls, alt: '', decoding: 'async' });
  if (v && v.url) img.src = v.url;
  else if (own) {                           // may not be public: ask for it as yourself
    if (!mine.has(v)) mine.set(v, ownPicture(v));
    mine.get(v).then((u) => { img.src = u; }, () => { mine.delete(v); img.remove(); });
  } else { img.src = pictureUrl(v, still || calm()); img.addEventListener('error', () => img.remove(), { once: true }); }
  return img;
}
const isPattern = (v) => typeof v === 'string' && v.startsWith('p:');
export function banner(p, own) {
  if (p.banner && !isPattern(p.banner)) return h('div', { class: 'pf-banner' }, picture(p.banner, { own }));
  return h('div', { class: 'pf-banner', 'data-pattern': p.banner ? p.banner.slice(2) : 'seigaiha' });
}
export function avatar(p, own) {
  return h('div', { class: 'pf-avatar' }, h('span', { lang: 'ja', 'aria-hidden': 'true' }, [...(p.name || '？')][0].toUpperCase()), p.avatar ? picture(p.avatar, { own }) : null, p.frame ? frame(p.frame) : null);
}
// Behind the whole page
export function backdrop(p, own) {
  document.querySelectorAll('.pf-back').forEach((n) => n.remove());
  document.body.classList.toggle('has-back', Boolean(p && p.backdrop));
  if (!p || !p.backdrop) return;
  const n = isPattern(p.backdrop) ? h('div', { class: 'pf-back', 'aria-hidden': 'true', 'data-pattern': p.backdrop.slice(2), 'data-soft': '' }) : h('div', { class: 'pf-back', 'aria-hidden': 'true' }, picture(p.backdrop, { own }));
  document.body.prepend(n);
  if (n.dataset.pattern) paint(n);
}

// --- the favorite kanji, written stroke by stroke ----------------------------------------------------
// The strokes are what stays, so nothing swaps to a font when it's done.
let strokes = null;
export async function writeKanji(box, k) {
  const W = await (strokes ||= Promise.all([import('../kanji/data.js?v=2'), import('../kanji/writing.js?v=2')]));
  const [D, { strokeAnimation }] = W, { s } = await D.detail(k);
  if (box.dataset.kanji !== k) return;
  const at = box.querySelector('.pf-strokes');
  if (s && s.length) strokeAnimation(at, s, { strokeMs: 300, gapMs: 60, numbers: false }); else at.replaceChildren(h('span', { lang: 'ja' }, k));
  const svg = at.querySelector('svg'); if (svg) svg.setAttribute('aria-label', k);
  try { await D.loadMeta(); await D.ensureChars([k]); const i = D.info(k); if (i && box.dataset.kanji === k) box.querySelector('small').textContent = i.meaning.split(/[,;、]/)[0].trim(); } catch { /* just the kanji, then */ }
}
function kanjiBox(k) { return h('div', { class: 'pf-kanji', 'data-kanji': k }, h('div', { class: 'pf-strokes' }), h('small', {})); }

// --- seals: the highest one of each kind, worked out from the numbers shown -----------------------------
const sum = (g, k) => Object.values(g).reduce((t, x) => t + (x[k] || 0), 0);
const best = (g, k) => Math.max(0, ...Object.values(g).map((x) => x[k] || 0));
const levelOf = (g) => Math.max(0, ...['kanji', 'kana', 'nandoku'].map((k) => (g[k] && g[k].xp ? rankOf(g[k].xp).level : 0)));
const SEALS = [
  { v: (g) => (g.kanji ? g.kanji.mastered : 0), at: [[50, '字'], [200, '字'], [500, '字'], [1000, '千'], [2136, '極']], name: (n) => `${nf.format(n)} kanji mastered` },
  { v: (g) => (g.kana ? g.kana.mastered : 0), at: [[46, '仮'], [104, '仮'], [227, '全']], name: (n) => (n === 227 ? 'Every kana mastered' : `${n} kana mastered`) },
  { v: (g) => (g.nandoku ? g.nandoku.mastered : 0), at: [[50, '難'], [250, '難'], [1000, '難']], name: (n) => `${nf.format(n)} rare-kanji words mastered` },
  { v: (g) => best(g, 'streak'), at: [[7, '週'], [30, '月'], [100, '百'], [365, '年']], name: (n) => `${n}-day streak` },
  { v: levelOf, at: [[10, '段'], [25, '段'], [50, '段'], [100, '匠']], name: (n) => `Level ${n}` },
  { v: (g) => Math.floor(sum(g, 'minutes') / 60), at: [[10, '時'], [50, '時'], [100, '時'], [500, '時'], [1000, '時']], name: (n) => `${nf.format(n)} hours studied` },
  { v: (g) => sum(g, 'solves'), at: [[10, '解'], [50, '解'], [100, '解'], [365, '解']], name: (n) => `${n} daily puzzles solved` }];
function seals(g) {
  const got = SEALS.map((s) => { const v = s.v(g), t = s.at.filter(([n]) => v >= n).at(-1); return t && { mark: t[1], name: s.name(t[0]) }; }).filter(Boolean);
  const next = SEALS.map((s) => { const v = s.v(g), t = s.at.find(([n]) => v < n); return t && v > 0 ? { name: s.name(t[0]), left: 1 - v / t[0] } : null; }).filter(Boolean).sort((a, b) => a.left - b.left)[0];
  return { got, next };
}
export function sealsOf(p, own) {
  const { got, next } = seals(p.games);
  if (p.seal) got.push({ mark: '援', name: 'Supporter' });      // theirs to show or not
  if (!got.length && !(own && next)) return null;
  return h('div', { role: 'region', class: 'pf-panel pf-sealbox', 'aria-label': 'Seals' },
    got.length ? h('ul', { class: 'pf-seals' }, got.map((s, i) => h('li', { style: `--i:${i}` }, h('span', { lang: 'ja', 'aria-hidden': 'true' }, s.mark), s.name))) : null,
    own && next ? h('p', { class: 'pf-next' }, `Next: ${next.name}.`) : null);
}

// --- numbers -------------------------------------------------------------------------------------------
function tool([id, name, mark, color, boards], g) {
  const val = { mastered: g.mastered, week: g.week, streak: g.streak, time: g.minutes, best: g.best, month: g.month, solves: g.solves, total: g.total };
  const cells = boards.map(([by, label, say]) => {
    if (by === 'level') return g.xp ? ['Level', String(rankOf(g.xp).level), `${nf.format(g.xp)} XP`] : null;
    if (!val[by]) return null;
    const [n, unit] = say(val[by]);
    return [label, n, unit];
  }).filter(Boolean);
  return cells.length ? h('li', { class: 'pf-tool', style: `--page-color:${color}` }, h('h3', {}, h('span', { lang: 'ja', 'aria-hidden': 'true' }, mark), name),
    h('dl', {}, cells.map(([l, n, u]) => h('div', {}, h('dt', {}, l), h('dd', {}, h('b', {}, n), ' ', h('small', {}, u)))))) : null;
}
export function numbers(p, own) {
  const rows = TOOLS.filter(([id]) => p.shared.includes(id)).map((t) => tool(t, p.games[t[0]] || {})).filter(Boolean);
  if (rows.length) return h('ul', { class: 'pf-tools pf-panel' }, rows);
  return own && p.shared.length ? h('p', { class: 'pf-none pf-panel' }, 'Your numbers show up here as you study: ', h('a', { class: 'inline-link', href: '../kanji/' }, 'kanji'), ', ', h('a', { class: 'inline-link', href: '../kana/' }, 'kana'), ' or a daily puzzle.') : null;
}

// --- the card ------------------------------------------------------------------------------------------
// keep: parts of the card already on the page to use again, so typing doesn't restart a GIF or rewrite the kanji
export function card(p, { own = false, actions = null, keep = {} } = {}) {
  const top = levelOf(p.games || {});
  const line = [top ? `Level ${top}` : null, p.jlpt || null, p.since ? `since ${MONTH(p.since)}` : null].filter(Boolean).join(' · ').replace(/^since/, 'Here since');
  const n = h('div', { class: 'pf-card' }, keep.banner || banner(p, own),
    h('div', { class: 'pf-body' }, keep.avatar || avatar(p, own),
      h('div', { class: 'pf-who' }, h('h1', {}, p.name || 'Your name'), h('p', { class: 'pf-line' }, line)),
      p.kanji ? keep.kanji || kanjiBox(p.kanji) : null,
      p.bio ? h('p', { class: 'pf-bio' }, p.bio) : null,
      p.now ? h('p', { class: 'pf-now' }, h('b', {}, 'Right now'), ' ', p.now) : null,
      actions));
  n.querySelectorAll('[data-pattern]').forEach(paint);
  const k = n.querySelector('.pf-kanji');
  if (k && k !== keep.kanji) writeKanji(k, p.kanji).catch(() => { k.querySelector('.pf-strokes').replaceChildren(h('span', { lang: 'ja' }, p.kanji)); });
  return n;
}
