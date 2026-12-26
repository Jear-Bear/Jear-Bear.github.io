// leaderboard-page.js — /tools/leaderboard/: the boards, and joining them.
import { signedIn, onAccount, refresh, boardCall } from '../crossword/account.js?v=11';
import { heard, share } from './board.js?v=3';
import { rankOf } from '../study-progress.js?v=4';
import { ready } from './sync.js?v=5';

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
const nf = new Intl.NumberFormat('en');
const plural = (n, w) => [nf.format(n), n === 1 ? w : `${w}s`];
const time = (m) => (m >= 60 ? plural(Math.floor(m / 60), 'hour') : plural(m, 'minute'));
const MASTERED = (what) => ['mastered', 'Mastered', (n) => [nf.format(n), what], `Everything you’d remember for ${what === 'kana' ? 'three weeks' : 'two months'} or more.`];
const LEVEL = ['level', 'Level', (n) => [`Lv ${rankOf(n).level}`, `${nf.format(n)} XP`], 'Your rank in the trainer, from XP.'];
const HABITS = [
  ['week', 'This week', (n) => plural(n, 'answer'), 'Answers since Monday.'],
  ['streak', 'Streak', (n) => plural(n, 'day'), 'Days in a row, still going.'],
  ['time', 'Study time', time, 'Time spent in sessions, all in all.']];
const POINTS = [
  ['week', 'This week', (n) => plural(n, 'point'), 'Points from daily puzzles since Monday.'],
  ['month', 'This month', (n) => plural(n, 'point'), 'Points from this month’s daily puzzles.'],
  ['solves', 'All time', (n) => plural(n, 'solve'), 'Daily puzzles solved since joining.']];
const TOOLS = [
  ['kanji', 'Kanji', '漢', '#42602d', [MASTERED('kanji'), LEVEL, ...HABITS], 'kanji mastered, level, streak, answers this week, study time'],
  ['kana', 'Kana', 'あ', '#5b5bd6', [MASTERED('kana'), LEVEL, ...HABITS], 'kana mastered, level, streak, answers this week, study time'],
  ['nandoku', 'Nandoku', '難', '#165e83', [MASTERED('words'), LEVEL, ...HABITS, ['best', 'Best run', (n) => plural(n, 'word'), 'Longest challenge run.']], 'words mastered, level, streak, answers this week, study time, best challenge run'],
  ['crossword', 'Crossword', '十', '#4c6cb3', POINTS, 'points and solves from the daily puzzles'],
  ['wordle', 'Wordle', '語', '#5d8a3a', POINTS, 'points and solves from the daily words'],
  ['jis', 'JIS typing', 'ぬ', '#e4332b', [['best', 'Best streak', (n) => plural(n, 'key'), 'Most right keys in a row.'], ['total', 'Total', (n) => plural(n, 'key'), 'Right keys, all in all.']], 'best streak and total right keys']];
// The top of a banzuke, the sumo ranking sheet
const RANKS = [['横綱', 'yokozuna'], ['大関', 'ōzeki'], ['関脇', 'sekiwake']];

const q = new URLSearchParams(location.search);
let tool = TOOLS.find(([id]) => id === q.get('tool')) || TOOLS[0];
let by = tool[4].find(([id]) => id === q.get('by')) || tool[4][0];
const link = () => history.replaceState(null, '', `?tool=${tool[0]}&by=${by[0]}`);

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
  link();
}

// --- the board ------------------------------------------------------------------------------
let asked = 0;
async function board() {
  const n = ++asked, box = $('lb-board'), [id, , , , , ] = tool, how = by;
  box.setAttribute('aria-busy', 'true');
  let r = null, err = null;
  try { r = await boardCall(`top?game=${id}&by=${how[0]}`, null, 'GET'); } catch (e) { err = e; }
  if (n !== asked) return;
  box.removeAttribute('aria-busy');
  $('lb-what').textContent = how[3];
  if (!r) {
    box.replaceChildren(h('p', { class: 'lb-empty' }, err.status === 404 ? 'The leaderboards aren’t open yet. Check back soon.' : 'Couldn’t load this board. Check your connection.', ' ', err.status === 404 ? null : h('button', { type: 'button', class: 'btn-link', onclick: board }, 'Try again')));
    return;
  }
  if (!r.rows.length) { box.replaceChildren(h('p', { class: 'lb-empty' }, 'Nobody’s here yet. Join and the top spot is yours.')); return; }
  const most = r.rows[0].v;
  const row = (x, i, apart) => {
    const [v, unit] = how[2](x.v), rank = RANKS[x.rank - 1];
    const el = h('li', { class: `lb-row${x.me ? ' is-me' : ''}${rank && !apart ? ' is-top' : ''}${apart ? ' is-apart' : ''}` },
      h('span', { class: 'lb-rank' }, nf.format(x.rank)),
      h('span', { class: 'lb-name' }, x.name, x.me ? h('small', {}, 'you') : null, rank ? h('small', { class: 'lb-title', lang: 'ja', title: rank[1] }, rank[0]) : null),
      h('span', { class: 'lb-v' }, h('b', {}, v), ' ', h('small', {}, unit)),
      h('span', { class: 'lb-bar', 'aria-hidden': 'true' }));
    el.style.setProperty('--w', Math.max(0.01, x.v / most));
    el.style.setProperty('--i', Math.min(i, 14));
    return el;
  };
  box.replaceChildren(h('ol', { class: 'lb-list' }, r.rows.map((x, i) => row(x, i)), r.me && !r.rows.some((x) => x.me) ? row({ ...r.me, me: true }, 14, true) : null),
    h('p', { class: 'lb-count' }, `${nf.format(r.players)} ${r.players === 1 ? 'person' : 'people'} on this board. Updated about every minute.`));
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
        h('button', { type: 'button', class: 'btn-link', onclick: () => { if (confirm('Leave the leaderboards? Your name and numbers are removed from them right away. Your progress stays.')) save([], '', msg); } }, 'Leave')), msg);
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
    h('label', { class: 'lb-namefield' }, h('span', {}, 'Name'), name),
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
board();
load();
let was = signedIn();
onAccount(() => { if (signedIn() !== was) { was = signedIn(); load(); board(); } });
if (was) refresh();
