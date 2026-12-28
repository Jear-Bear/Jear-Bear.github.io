// leaderboard-page.js — /tools/leaderboard/: the boards, and joining them.
import { signedIn, onAccount, refresh, boardCall, pictureUrl } from '../crossword/account.js?v=12';
import { heard, share } from './board.js?v=4';
import { TOOLS, nf } from './board-tools.js?v=2';
import { ready } from './sync.js?v=6';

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
// The top of a banzuke, the sumo ranking sheet
const RANKS = [['横綱', 'yokozuna'], ['大関', 'ōzeki'], ['関脇', 'sekiwake']];

const q = new URLSearchParams(location.search), jump = location.hash === '#lb-join';      // link() drops the hash
let tool = TOOLS.find(([id]) => id === q.get('tool')) || TOOLS[0];
let by = tool[4].find(([id]) => id === q.get('by')) || tool[4][0];
let who = q.get('who') === 'following' ? 'following' : 'all';
const link = () => history.replaceState(null, '', `?tool=${tool[0]}&by=${by[0]}${who === 'following' ? '&who=following' : ''}`);

// --- picking a board ------------------------------------------------------------------------
function radios(root, list, on, pick, draw) {
  root.replaceChildren(...list.map((x) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(x === on), tabindex: x === on ? '0' : '-1', onclick: () => pick(x) }, draw(x))));
  root.onkeydown = (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    pick(list[(list.indexOf(on) + d + list.length) % list.length]);
    root.querySelector('[aria-checked="true"]').focus();
  };
  const cur = root.querySelector('[aria-checked="true"]');
  if (root.scrollWidth > root.clientWidth) root.scrollTo({ left: cur.offsetLeft - root.clientWidth / 2 + cur.offsetWidth / 2 });
}
function pickers() {
  $('lb').style.setProperty('--page-color', tool[3]);
  radios($('lb-tools'), TOOLS, tool, (x) => { tool = x; by = x[4].find(([id]) => id === by[0]) || x[4][0]; pickers(); board(); }, (x) => [h('span', { lang: 'ja', 'aria-hidden': 'true' }, x[2]), x[1]]);
  radios($('lb-by'), tool[4], by, (x) => { by = x; pickers(); board(); }, (x) => x[1]);
  radios($('lb-who'), ['all', 'following'], who, (x) => { who = x; pickers(); board(); }, (x) => (x === 'all' ? 'Everyone' : 'Following'));
  link();
}

// --- the board ------------------------------------------------------------------------------
let asked = 0;
async function board() {
  const n = ++asked, box = $('lb-board'), [id] = tool, how = by, mates = who === 'following';
  if (mates && !signedIn()) { box.removeAttribute('aria-busy'); $('lb-what').textContent = how[3]; box.replaceChildren(h('p', { class: 'lb-empty' }, h('a', { class: 'inline-link', href: '../../account/' }, 'Sign in'), ' to see how you compare with people you follow.')); return; }
  box.setAttribute('aria-busy', 'true');
  let r = null, err = null;
  try { r = await boardCall(`top?game=${id}&by=${how[0]}${mates ? '&who=following' : ''}`, null, 'GET'); } catch (e) { err = e; }
  if (n !== asked) return;
  box.removeAttribute('aria-busy');
  $('lb-what').textContent = how[3];
  if (!r) {
    box.replaceChildren(h('p', { class: 'lb-empty' }, err.status === 404 ? 'The leaderboards aren’t open yet. Check back soon.' : 'Couldn’t load this board. Check your connection.', ' ', err.status === 404 ? null : h('button', { type: 'button', class: 'btn-link', onclick: board }, 'Try again')));
    return;
  }
  if (mates && !r.following) { box.replaceChildren(h('p', { class: 'lb-empty' }, 'You’re not following anyone yet. ', h('a', { class: 'inline-link', href: '../profile/#find' }, 'Find people by name'), ', or tap an underlined name on the Everyone board.')); return; }
  if (!r.rows.length && mates) { box.replaceChildren(h('p', { class: 'lb-empty' }, `Nobody you follow has anything on this board yet.`)); return; }
  if (!r.rows.length) { box.replaceChildren(h('p', { class: 'lb-empty' }, 'Nobody’s here yet...')); return; }
  const most = r.rows[0].v;
  const row = (x, i, apart) => {
    const [v, unit] = how[2](x.v), rank = RANKS[x.rank - 1];
    const el = h('li', { class: `lb-row${x.me ? ' is-me' : ''}${rank && !apart ? ' is-top' : ''}${apart ? ' is-apart' : ''}` },
      h('span', { class: 'lb-rank' }, nf.format(x.rank)),
      h('span', { class: 'lb-name' }, x.pic ? h('img', { class: 'lb-pic', src: pictureUrl(x.pic, true), alt: '', width: '32', height: '32', loading: 'lazy' }) : null, x.id ? h('a', { href: `../profile/?id=${x.id}` }, x.name) : x.name, x.me ? h('small', {}, 'you') : null, rank ? h('small', { class: 'lb-title', lang: 'ja', title: rank[1] }, rank[0]) : null),
      h('span', { class: 'lb-v' }, h('b', {}, v), ' ', h('small', {}, unit)),
      h('span', { class: 'lb-bar', 'aria-hidden': 'true' }));
    el.style.setProperty('--w', Math.max(0.01, x.v / most));
    el.style.setProperty('--i', Math.min(i, 14));
    return el;
  };
  box.replaceChildren(h('ol', { class: 'lb-list' }, r.rows.map((x, i) => row(x, i)), r.me && !r.rows.some((x) => x.me) ? row({ ...r.me, me: true }, 14, true) : null),
    h('p', { class: 'lb-count' }, mates ? 'You and the people you follow.' : `${nf.format(r.players)} ${r.players === 1 ? 'person' : 'people'} on this board. Updated about every ${!r.every || r.every < 2 ? 'minute' : r.every < 90 ? `${r.every} minutes` : `${Math.round(r.every / 60)} hours`}.`));
}

// --- joining --------------------------------------------------------------------------------
let mine = null, editing = false, said = '';
async function load() {
  mine = null;
  if (signedIn()) { try { mine = await boardCall('site', null, 'GET'); heard(mine); } catch (e) { mine = { off: e.status === 404 }; } }
  join();
}
function join() {
  $('lb-jump').textContent = mine && mine.games && mine.games.length ? 'You’re on it. Change what you share' : 'Join the leaderboards';
  const box = $('lb-join'), msg = h('p', { class: 'lb-msg', role: 'status' }, said);
  said = '';
  if (!signedIn()) { box.replaceChildren(h('h2', {}, 'Want to be on it?'), h('p', {}, h('a', { class: 'inline-link', href: '../../account/' }, 'Sign in'), ' first, then pick a name and what to share. It’s free.')); return; }
  if (!mine || mine.off || !mine.games) { box.replaceChildren(h('p', {}, mine ? 'Joining isn’t possible right now. Try again in a bit.' : 'Loading…')); return; }
  if (mine.games.length && !editing) {
    box.replaceChildren(h('h2', {}, 'You’re on the board'),
      h('p', {}, 'As ', h('strong', {}, mine.name), `, sharing ${TOOLS.filter(([id]) => mine.games.includes(id)).map((t) => t[1]).join(', ')}.`),
      h('div', { class: 'lb-do' }, h('button', { type: 'button', class: 'btn-link', onclick: () => { editing = true; join(); $('lb-name').focus(); } }, 'Change'),
        h('button', { type: 'button', class: 'btn-link', onclick: () => { if (confirm('Leave the leaderboards? Your name and numbers come off right away. Your progress stays, and so does your profile if you have one.')) save([], '', msg); } }, 'Leave')), msg);
    return;
  }
  const name = h('input', { type: 'text', id: 'lb-name', maxlength: '20', autocomplete: 'nickname', spellcheck: 'false', value: mine.name || '', placeholder: '2 to 20 characters' });
  const picks = TOOLS.map(([id, label, , , , what]) => h('label', { class: 'lb-pick' }, h('input', { type: 'checkbox', value: id, checked: mine.games.length ? mine.games.includes(id) : id === tool[0] }), h('span', {}, h('b', {}, label), h('small', {}, what))));
  const go = h('button', { type: 'submit', class: 'btn btn-primary' }, mine.games.length ? 'Save' : 'Join');
  box.replaceChildren(h('h2', {}, mine.games.length ? 'Change what you share' : 'Join the leaderboards'),
    h('p', {}, 'Anyone who visits can see the name you pick and the numbers you tick. Your email never shows, and you can leave whenever you like.'),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const games = picks.map((p) => p.querySelector('input')).filter((i) => i.checked).map((i) => i.value);
      if (!games.length) { msg.textContent = mine.games.length ? 'Tick at least one, or choose Cancel and then Leave.' : 'Tick at least one.'; return; }
      go.disabled = true; msg.textContent = 'Saving…';
      await save(games, name.value.trim(), msg);
      go.disabled = false;
    } },
    h('label', { class: 'lb-namefield' }, h('span', {}, mine.made ? 'Name (your profile uses it too)' : 'Name'), name),
    h('fieldset', {}, h('legend', {}, 'What to share'), picks),
    h('div', { class: 'lb-do' }, go, mine.games.length ? h('button', { type: 'button', class: 'btn-link', onclick: () => { editing = false; join(); } }, 'Cancel') : null), msg));
}
async function save(games, name, msg) {
  try {
    mine = await boardCall('site', { games, name });
    heard(mine); editing = false;
    if (games.length) { await ready; await share({ now: true }); }
    said = games.length ? 'Saved. Your numbers update as you study.' : 'You’re off the leaderboards.';
    join(); board();
  } catch (e) { msg.textContent = e.status ? e.message : 'Couldn’t save that. Check your connection.'; }
}

pickers();
// A link to joining (#lb-join) scrolls there once the board above it has its full height
let moved = false;
['touchstart', 'wheel', 'keydown'].forEach((t) => addEventListener(t, () => { moved = true; }, { once: true, passive: true }));
Promise.all([board(), load()]).then(() => { if (jump && !moved) $('lb-join').scrollIntoView({ behavior: 'instant' }); });
let was = signedIn();
onAccount(() => { if (signedIn() !== was) { was = signedIn(); load(); board(); } });
if (was) refresh();
