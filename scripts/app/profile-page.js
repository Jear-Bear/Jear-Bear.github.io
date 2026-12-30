// profile-page.js — /tools/profile/: someone's profile (?id=…), or your own (no id): making it,
// turning it on and off, customizing it (profile-edit.js), and who you follow. Nothing here needs
// the leaderboards. Server: workers/sponsor-crm/src/profile-site.js.
import { signedIn, onAccount, refresh, boardCall, pictureUrl } from '../crossword/account.js?v=12';
import { heard, share } from './board.js?v=4';
import { ready } from './sync.js?v=6';
import { TOOLS, nf } from './board-tools.js?v=2';
import { h, card, sealsOf, numbers, wear, backdrop } from './profile-card.js?v=3';

const $ = (id) => document.getElementById(id);
const box = $('pf'), line = $('pf-say');      // the message sits right under the card, so it's on screen on a phone
const say = (...t) => line.replaceChildren(...t);
const failed = (e) => (e.status ? e.message : 'Couldn’t do that. Check your connection.');
const link = (href, ...t) => h('a', { class: 'inline-link', href }, ...t);
const SIGN_IN = '../../account/';
// The arrow at the top goes back to the leaderboard if that's where they came from
if (/\/tools\/leaderboard\//.test(document.referrer)) { const a = document.querySelector('.app-bar a'); if (a) { a.href = '../leaderboard/'; a.setAttribute('aria-label', 'Leaderboard'); } }

async function send(p) {
  const url = `${location.origin}/tools/profile/?id=${p.id}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: `${p.name} on jareddesu.com`, url }); } catch { /* closed */ } return; }
  try { await navigator.clipboard.writeText(url); say('Link copied.'); } catch { say(url); }
}
// Your own profile sits at the address you'd share, so copying it from the address bar works. While
// it's off (or gone) that address shows other people nothing, so it goes back to the plain one.
let mine = false;
const address = (m) => { const at = m && m.on && !m.hidden ? `?id=${m.id}` : ''; if (location.search !== at) history.replaceState(history.state, '', at || location.pathname); };
function gone(title, text, ...more) {
  wear(null); backdrop(null);
  $('pf-people').hidden = true;
  box.replaceChildren(h('div', { class: 'pf-gone' }, h('h1', {}, title), h('p', {}, text), ...more), line);
}

// --- someone else's --------------------------------------------------------------------------------
function show(p) {
  document.title = `${p.name} · Japanese study profile`;
  const btn = h('button', { type: 'button', class: `btn ${p.following ? 'is-on' : ''} pf-follow`, 'aria-pressed': String(p.following) }, p.following ? 'Following' : 'Follow');
  btn.addEventListener('click', async () => {
    if (!signedIn()) { say(link(SIGN_IN, 'Sign in'), ' to follow people.'); return; }
    btn.disabled = true;
    try {
      p.following = (await boardCall('follow', { id: p.id, on: !p.following })).following;
      btn.textContent = p.following ? 'Following' : 'Follow'; btn.classList.toggle('is-on', p.following); btn.setAttribute('aria-pressed', String(p.following));
      say(p.following ? `You’re following ${p.name}. They can see your name in their followers.` : `You’re no longer following ${p.name}.`);
    } catch (e) { if (e.status === 403 && /Make your profile/.test(e.message)) say(link('./', 'Make your profile'), ' first, so they can see who’s following them.'); else say(failed(e)); }
    btn.disabled = false;
  });
  box.replaceChildren(...[
    card(p, { actions: h('div', { class: 'pf-do' }, btn, h('button', { type: 'button', class: 'btn-link', onclick: () => send(p) }, 'Share')) }),
    line, sealsOf(p), numbers(p),
    h('p', { class: 'pf-foot' }, h('button', { type: 'button', class: 'btn-link', onclick: () => reportSheet(p) }, 'Report this profile'))].filter(Boolean));
}
function sheet(title, ...kids) {
  const d = h('dialog', { class: 'pf-sheet', 'aria-label': title }, h('h2', {}, title), ...kids);
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
  return d;
}
function reportSheet(p) {
  if (!signedIn()) { say(link(SIGN_IN, 'Sign in'), ' to report a profile.'); line.scrollIntoView({ block: 'center' }); return; }
  const note = h('p', { role: 'status' }, 'I’ll take a look. They won’t know it was you.');
  const d = sheet(`Report ${p.name}?`, note, h('div', { class: 'pf-choices' }, [['picture', 'A picture'], ['words', 'Something written'], ['pretending', 'Pretending to be someone'], ['other', 'Something else']].map(([id, name]) => h('button', { type: 'button', class: 'pf-choice', onclick: async () => {
    try { await boardCall('report', { id: p.id, reason: id }); d.querySelector('.pf-choices').remove(); note.textContent = 'Thanks. I’ll look at it.'; d.querySelector('.btn-link').textContent = 'Close'; } catch (e) { note.textContent = failed(e); }
  } }, name))), h('button', { type: 'button', class: 'btn-link', onclick: () => d.close() }, 'Cancel'));
}

// --- your own ----------------------------------------------------------------------------------------
async function save(change) { const r = await boardCall('me', change); if (r.share) heard(r.share); return r; }

function make(name, inn) {
  const pitch = 'Set up your profile and connect with friends.';
  if (!inn) { gone('Make your profile', pitch, h('a', { class: 'btn pf-big', href: SIGN_IN }, 'Sign in to start')); return; }
  const input = h('input', { type: 'text', id: 'pf-name', maxlength: '20', autocomplete: 'nickname', spellcheck: 'false', value: name || '', placeholder: '2 to 20 characters', required: true });
  const go = h('button', { type: 'submit', class: 'btn pf-big' }, 'Create my profile');
  gone('Make your profile', pitch, h('form', { class: 'pf-make', onsubmit: async (e) => {
    e.preventDefault(); go.disabled = true; say('');
    try {
      await save({ name: input.value.trim(), show: TOOLS.map((t) => t[0]), on: true });
      go.textContent = 'Creating…';
      await ready; await share({ now: true });          // so it opens with today's numbers
      const m = await boardCall('me', null, 'GET');
      own(m); scrollTo({ top: 0, behavior: 'instant' }); say('Your profile is on. Tap Customize to make it yours.');
    } catch (err) { say(failed(err)); go.disabled = false; go.textContent = 'Create my profile'; }
  } }, h('label', { class: 'pf-field' }, h('span', {}, 'Your name'), input), go),
  h('p', { class: 'pf-small' }, 'Anyone can find it by your name and see your study numbers. Your email never shows. You can choose what’s on it, or turn it off, whenever you like.'));
}

function own(m) {
  document.title = 'Your profile · jareddesu.com';
  mine = true; address(m);
  document.body.classList.remove('is-editing');
  wear(m.look); backdrop(m, true);
  const words = () => (m.hidden ? 'Hidden by Jared for now' : m.on ? (m.findable ? 'Anyone can find it and see it' : 'Anyone with the link can see it') : 'Only you can see it');
  const state = h('small', { id: 'pf-state' }, words());
  const sw = h('input', { type: 'checkbox', role: 'switch', id: 'pf-on', checked: m.on, onchange: async () => {
    const on = sw.checked; sw.disabled = true;
    try { m = { ...m, ...(await save({ on })) }; state.textContent = words(); shareBtn.hidden = !m.on; address(m); say(on ? 'Your profile is on.' : 'Your profile is off. Everything’s kept for when you turn it back on.'); } catch (e) { sw.checked = !on; say(failed(e)); }
    sw.disabled = false;
  } });
  const shareBtn = h('button', { type: 'button', class: 'btn-link', hidden: !m.on, onclick: () => send(m) }, 'Share');
  box.replaceChildren(...[
    h('label', { class: 'pf-switch' }, h('span', {}, h('b', {}, 'Public profile'), state), sw),
    card(m, { own: true, actions: h('div', { class: 'pf-do' }, h('button', { type: 'button', class: 'btn pf-edit-go', onclick: () => edit(m) }, 'Customize'), shareBtn, h('button', { type: 'button', class: 'btn-link', onclick: () => { const i = $('pf-find'); if (i) { i.closest('.pf-panel').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); i.focus({ preventScroll: true }); } } }, 'Find people')) }),
    line,
    m.held ? h('p', { class: 'pf-held' }, 'Your pictures are hidden from others until I’ve had a look, because a few people reported them.') : null,
    sealsOf(m, true), numbers(m, true)].filter(Boolean));
  people(m, (findable) => { m.findable = findable; state.textContent = words(); });
}
async function edit(m) {
  const { editor } = await import('./profile-edit.js?v=3');
  $('pf-people').hidden = true; say('');
  document.body.classList.add('is-editing');
  scrollTo({ top: 0, behavior: 'instant' });
  editor(box, m, { save, done: async (next, shown) => {
    own(next || m); scrollTo({ top: 0, behavior: 'instant' }); say(next ? 'Saved.' : ''); $('pf').querySelector('.pf-edit-go').focus({ preventScroll: true });
    if (shown) { await share({ now: true }); const f = await boardCall('me', null, 'GET').catch(() => null); if (f && f.made && !document.body.classList.contains('is-editing')) own(f); }
  } });
}

// --- who you follow, and who follows you ---------------------------------------------------------------
function person(x, action) {
  const name = [h('span', { class: 'pf-mini', 'aria-hidden': 'true' }, [...x.name][0].toUpperCase(), x.pic ? h('img', { src: pictureUrl(x.pic, true), alt: '', loading: 'lazy' }) : null), h('span', {}, x.name, x.tag ? h('small', { class: 'pf-tag' }, x.tag) : null)];
  return h('li', {}, x.open ? h('a', { href: `?id=${x.id}` }, name) : h('span', {}, name), action);
}
let jump = location.hash === '#find';
async function people(m, onFindable) {
  const at = $('pf-people');
  const lists = h('div', { class: 'pf-lists' });
  if (!(await fillLists(lists)) || document.body.classList.contains('is-editing')) return;
  const search = finder(m, onFindable, () => fillLists(lists));
  at.hidden = false;
  at.replaceChildren(search, lists, h('p', { class: 'pf-foot' }, h('button', { type: 'button', class: 'btn-link', onclick: async () => {
    if (!confirm(`Delete your profile? Your pictures, bio and colors${m.onBoards ? '' : ', name'} and followers are gone for good. Your study progress stays${m.onBoards ? ', and so does your place on the leaderboards' : ''}.\n\nTo hide it for a while, turn it off instead.`)) return;
    try { await save({ remove: true }); address(null); await open(); scrollTo({ top: 0, behavior: 'instant' }); say('Your profile is deleted.'); } catch (e) { say(failed(e)); line.scrollIntoView({ block: 'center' }); }
  } }, 'Delete my profile')));
  if (jump) { jump = false; search.scrollIntoView({ behavior: 'instant' }); }
}
// Friends: you follow each other
async function fillLists(lists) {
  let r;
  try { r = await boardCall('follows', null, 'GET'); } catch { r = { following: [], followers: [] }; }
  const mine = new Set(r.following.map((x) => x.id)), theirs = new Set(r.followers.map((x) => x.id));
  r.following.forEach((x) => { if (theirs.has(x.id)) x.tag = 'Friends'; });
  r.followers.forEach((x) => { if (mine.has(x.id)) x.tag = 'Friends'; });
  const unfollow = (x) => { const b = h('button', { type: 'button', class: 'btn-link', onclick: async () => { b.disabled = true; try { await boardCall('follow', { id: x.id, on: false }); fillLists(lists); } catch { b.disabled = false; } } }, 'Unfollow'); return b; };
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
  const list = (title, rows, act, none) => h('div', { class: 'pf-panel' }, h('h2', {}, title, rows.length ? h('small', {}, nf.format(rows.length)) : null), rows.length ? h('ul', { class: 'pf-list' }, rows.map((x) => person(x, act(x)))) : h('p', { class: 'pf-none' }, none));
  lists.replaceChildren(list('Following', r.following, unfollow, 'Nobody yet. Find someone by name, or tap a name on the leaderboard.'),
    list('Followers', r.followers, remove, 'Nobody yet. Share your profile to get some.'));
  return true;
}

// --- finding people by name -----------------------------------------------------------------------------
function finder(m, onFindable, changed) {
  const out = h('div', { class: 'pf-found' }), note = h('p', { class: 'pf-none', role: 'status' });
  const input = h('input', { type: 'search', id: 'pf-find', maxlength: '20', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search', placeholder: 'Search by name' });
  let asked = 0, wait = 0, typing = false;
  const follow = (x) => {
    const b = h('button', { type: 'button', class: `btn pf-add ${x.following ? 'is-on' : ''}`, 'aria-pressed': String(x.following) }, x.following ? 'Following' : 'Follow');
    b.addEventListener('click', async () => {
      b.disabled = true; note.textContent = '';
      try {
        x.following = (await boardCall('follow', { id: x.id, on: !x.following })).following;
        b.textContent = x.following ? 'Following' : 'Follow'; b.classList.toggle('is-on', x.following); b.setAttribute('aria-pressed', String(x.following)); changed();
      } catch (e) { note.textContent = failed(e); }
      b.disabled = false;
    });
    return b;
  };
  async function look() {
    const q = input.value.trim(), n = ++asked;
    if ([...q].length < (/^[\x20-\x7e]*$/.test(q) ? 2 : 1)) { out.replaceChildren(); note.textContent = ''; return; }
    let r;
    try { r = await boardCall(`find?q=${encodeURIComponent(q)}`, null, 'GET'); } catch (e) { if (n === asked) { out.replaceChildren(); note.textContent = failed(e); } return; }
    if (n !== asked) return;
    note.textContent = r.people.length ? (r.people.length === 20 ? 'Showing the first 20. Type more of the name to narrow it down.' : '') : `Nobody called “${q}”. They may have search turned off; ask them for their link.`;
    out.replaceChildren(...(r.people.length ? [h('ul', { class: 'pf-list' }, r.people.map((x) => { x.tag = x.follows ? 'Follows you' : x.jlpt; return person(x, follow(x)); }))] : []));
  }
  const soon = () => { clearTimeout(wait); if (!typing) wait = setTimeout(look, 300); };
  input.addEventListener('compositionstart', () => { typing = true; });
  input.addEventListener('compositionend', () => { typing = false; soon(); });
  input.addEventListener('input', soon);
  const own = h('input', { type: 'checkbox', role: 'switch', checked: m.findable, onchange: async () => {
    const on = own.checked; own.disabled = true;
    try { await save({ findable: on }); onFindable(on); } catch (e) { own.checked = !on; note.textContent = failed(e); }
    own.disabled = false;
  } });
  return h('div', { class: 'pf-panel pf-search' }, h('h2', {}, h('label', { for: 'pf-find' }, 'Find people')),
    h('form', { class: 'pf-field', role: 'search', onsubmit: (e) => { e.preventDefault(); clearTimeout(wait); look(); } }, input), note, out,
    h('label', { class: 'pf-switch' }, h('span', {}, h('b', {}, 'Let people find me by name'), h('small', {}, 'While your profile is on')), own));
}

async function open() {
  if (mine && !signedIn()) address(null);          // signed out while looking at yours
  mine = false;
  const id = new URLSearchParams(location.search).get('id');
  $('pf-people').hidden = true;
  try {
    if (id) {
      const p = await boardCall(`person?id=${encodeURIComponent(id)}`, null, 'GET');
      if (!p.me) { wear(p.look); backdrop(p); show(p); return; }
    } else if (!signedIn()) { make('', false); return; }
    const m = await boardCall('me', null, 'GET');
    if (m.made) own(m); else make(m.name, true);
  } catch (e) {
    if (e.status === 401) { make('', false); return; }
    if (e.status === 404) gone('No profile here', 'It may have been turned off.', h('p', {}, link('./', 'See yours')));
    else gone('Couldn’t load that', e.status ? 'Try again in a bit.' : 'Check your connection.', h('p', {}, h('button', { type: 'button', class: 'btn-link', onclick: open }, 'Try again')));
  }
}
open();
let was = signedIn();
onAccount(() => { if (signedIn() !== was) { was = signedIn(); open(); } });
if (was) refresh();
