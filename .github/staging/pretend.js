// The pretend Discord on staging (discord.html, at /try/). What's made up is kept in this tab, and shared
// with /link/ (link-api.js): who "you" are, what's linked, how many presses it took.
import { PEOPLE, fresh, load, save, presses } from './pretend-state.js?v=1';

const $ = (id) => document.getElementById(id);
const h = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v != null) n.setAttribute(k, v); } n.append(...kids.flat().filter((k) => k != null)); return n; };
const replies = await (await fetch('replies.json')).json();
let s = load();
const NAME = { bot: 'まだまだたん', tools: 'まだまだ日本語' };

// Discord's own marks: **bold**, a small -# line, and \ before a character that isn't one
function words(text) {
  return String(text || '').split('\n').map((l) => {
    const small = l.startsWith('-# '), out = h(small ? 'small' : 'p');
    l.replace(/^-# /, '').split(/\*\*(.+?)\*\*/).forEach((x, i) => { const t = x.replace(/\\(.)/g, '$1'); out.append(i % 2 ? h('strong', {}, t) : t); });
    return out;
  });
}
const linked = () => Boolean(s.discord);
function key(what) {
  if (what === 'mystats') return `mystats:${!linked() ? 'unlinked' : !s.played ? 'linked' : s.on ? 'on' : 'played'}`;
  if (what === 'leaderboard') return `leaderboard:${linked() && s.on && s.played ? 'on' : 'off'}`;
  return `${what}:${linked() ? 'linked' : 'unlinked'}`;
}
const press = () => { s.presses += 1; save(s); count(); };
const count = () => { $('count').textContent = presses(s); };

function button(b, msg) {
  if (b.url) {
    const u = new URL(b.url), page = u.pathname === '/link/';
    return h(page ? 'a' : 'button', { class: 'b', ...(page ? { href: `..${u.pathname}${u.search}`, onclick: press } : { type: 'button', onclick: play }) }, `${b.label} ↗`);
  }
  return h('button', { type: 'button', class: b.style === 1 ? 's1' : '', onclick: () => {
    if (b.custom_id === 'open:crossword') { play(); return; }
    if (b.custom_id.startsWith('open:')) { press(); add('sys', [h('p', {}, 'This opens the leaderboards in the Activity.')]); return; }
    press();
    const id = b.custom_id.slice(6), r = replies[s.bot][key(id)];
    if (linked()) { s.on = id === 'join'; save(s); }
    if (r.type === 7) msg.replaceWith(message(r)); else say(r);
  } }, b.label);
}
function play() { press(); s.played = true; save(s); add('sys', [h('p', {}, 'Pretend you finished today’s beginner mini in 1:35. Try /mystats again.')]); }
function message(r) {
  const m = h('div', { class: 'm' }, h('img', { src: '../images/app/icon-192.png', alt: '' }));
  m.append(h('div', {}, h('span', { class: 'who' }, NAME[s.bot]), ...words(r.content),
    (r.embeds || []).map((e) => h('div', { class: 'e' }, h('b', {}, e.title || ''), e.description ? h('div', { class: 'f' }, words(e.description)) : null, (e.fields || []).map((f) => h('div', { class: 'f' }, h('b', {}, words(f.name).map((x) => x.textContent).join('')), words(f.value))))),
    (r.components || []).map((row) => h('div', { class: 'r' }, row.components.map((b) => button(b, m)))),
    r.flags === 64 ? h('small', {}, 'Only you can see this') : null));
  return m;
}
const add = (_, kids) => { $('chat').append(h('div', {}, kids)); $('chat').lastChild.scrollIntoView({ block: 'nearest' }); };
const say = (r) => { const m = message(r); $('chat').append(m); m.scrollIntoView({ block: 'nearest' }); };

for (const [k, p] of Object.entries(PEOPLE)) $('person').append(h('option', { value: k }, p.name));
$('person').value = s.kind; $('bot').value = s.bot;
$('person').addEventListener('change', () => { s = { ...fresh($('person').value), bot: s.bot }; save(s); location.replace('./'); });
$('bot').addEventListener('change', () => { s.bot = $('bot').value; save(s); $('chat').replaceChildren(); });
for (const c of ['mystats', 'leaderboard']) $('cmd').append(h('button', { type: 'button', onclick: () => { add('', [h('small', {}, `You used /${c}`)]); say(replies[s.bot][key(c)]); } }, `/${c}`));
$('cmd').append(h('button', { type: 'button', onclick: () => { s = { ...fresh(s.kind), bot: s.bot }; save(s); $('chat').replaceChildren(); count(); } }, 'Start over'));
count();
