// link.js — /link/: linking a Discord account to a jareddesu.com account, or a new one.
//
// Sign in here → say who you are on Discord (Discord's own page, then /discord/) → see both
// accounts and press Link. Which step to show is worked out from what's true each time, so
// leaving for Google, an email or Discord and coming back loses nothing. The address says nothing
// about anyone: sent to someone else, it only lets them link their own accounts. The checks that
// matter are in the Worker (workers/sponsor-crm/src/discord.js).
//
// ?back=/tools/…: where to go after, instead of Discord. ?then=board: they pressed Show me here, so
// the last step also puts them on the Discord leaderboard, and says so first.

import { DISCORD_APP, boardCall, currentUser, handleReturn, logout, onAccount, refresh, signedIn, confirmLink, discordAvatar, discordConfig, finishWith, forgetLink, halfLink, pendingLink, startDiscord, signInForm } from './api.js?v=1';
import { h } from '../app/signin-form.js?v=1';

const box = document.getElementById('ln-box');
const steps = [...document.querySelectorAll('#ln-steps li')];
const q = new URLSearchParams(location.search);
const back = /^\/(account|tools)\/[\w/-]*$/.test(q.get('back') || '') ? q.get('back') : null;
let flash = '', shown = '';
// Kept for the trips away: an email's link opens the page again without ?then
const BOARD = 'jareddesu.link.board';
if (q.get('then') === 'board') { try { localStorage.setItem(BOARD, String(Date.now())); } catch { /* private mode */ } }
const wantsBoard = () => { try { return q.get('then') === 'board' || Date.now() - Number(localStorage.getItem(BOARD) || 0) < 30 * 60000; } catch { return q.get('then') === 'board'; } };
// With a mouse, Discord's page opens by itself once they're signed in. On a phone it waits for a tap,
// because only a tap can open Discord's own app. Once per visit, so coming back never loops
const AUTO = 'jareddesu.link.auto';
const auto = () => { try { if (!matchMedia('(hover: hover) and (pointer: fine)').matches || sessionStorage.getItem(AUTO)) return false; sessionStorage.setItem(AUTO, '1'); return true; } catch { return false; } };

// n: the step they're on (0 to 2; 3 is all done). name: which screen, so its heading takes the
// focus only when the screen changes
function show(name, n, ...kids) {
  steps.forEach((li, i) => { li.classList.toggle('is-done', i < n); if (i === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
  box.replaceChildren(...kids.filter((k) => k != null && k !== ''));
  const head = box.querySelector('h2');
  if (head && shown && shown !== name) { head.tabIndex = -1; head.focus({ preventScroll: true }); }
  shown = name;
}
const status = (text) => h('p', { class: 'ac-msg', role: 'status' }, text || '');
const email = () => (currentUser() ? currentUser().email : '');
const fail = (e) => { flash = e.message || 'That didn’t work. Please try again.'; draw(); };

// A button that does one thing, once
function button(label, busy, run, cls = 'btn') {
  const b = h('button', { type: 'button', class: cls, onclick: async () => { b.disabled = true; if (busy) b.textContent = busy; try { await run(); } catch (e) { fail(e); } } }, label);
  return b;
}
const other = () => button('Use a different account', null, async () => { forgetLink(); await logout(); draw(); }, 'btn-link');
const toDiscord = (label, cls, pick) => button(label, 'Opening Discord…', () => { forgetLink(); return startDiscord('connect', pick); }, cls);

const face = (d) => { const src = discordAvatar(d); return src ? h('img', { src, alt: '', width: 44, height: 44 }) : h('span', { class: 'ln-mark', 'aria-hidden': 'true' }, 'D'); };
const pair = (d) => h('dl', { class: 'ln-pair' },
  h('div', {}, face(d), h('dt', {}, 'Discord'), h('dd', {}, d.username || 'Your Discord account')),
  h('div', {}, h('span', { class: 'ln-mark', lang: 'ja', 'aria-hidden': 'true' }, 'ま'), h('dt', {}, 'jareddesu.com'), h('dd', {}, email())));

let me = null, meFor = null;                 // this account's profile: { discord, opt_in, nickname }
let turn = 0;
async function draw() {
  const t = ++turn, said = flash;
  flash = '';
  const half = halfLink(), pending = pendingLink();
  if (!signedIn()) {
    me = null; meFor = null;
    show('signin', 0, h('h2', {}, half ? 'Sign in here too' : 'Sign in, or make an account'), h('div', { id: 'ln-form' }, h('p', {}, 'Loading…')));
    await signInForm(document.getElementById('ln-form'), {
      page: 'link', said,
      intro: h('p', {}, half
        ? 'Discord brought you back to a different browser. Use the same account as before.'
        : 'Use the Google account or email you already use here. If you’re new, this makes your account. No password.'),
      tell: () => {},
    });
    return;
  }
  if (!currentUser()) await refresh();
  if (t !== turn) return;
  if (!signedIn()) { draw(); return; }
  if (!currentUser()) { show('offline', 0, h('h2', {}, 'Your account can’t be reached'), h('p', {}, 'Check your connection and try again.'), h('div', { class: 'ac-do' }, button('Try again', 'Trying…', async () => { await refresh(); draw(); }))); return; }

  // Came back from Discord in a browser that wasn't signed in here, and now is
  if (half) {
    show('half', 1, h('h2', {}, 'One moment…'));
    forgetLink();
    try { await finishWith(half); } catch (e) { flash = e.message; }
    draw();
    return;
  }
  if (pending && pending.account === email()) { drawPending(pending, said); return; }
  if (pending) forgetLink();                 // it was about another account here

  if (meFor !== email()) {
    show('loading', 1, h('p', {}, 'Loading…'));
    try { const [cfg, p] = await Promise.all([discordConfig(), boardCall('profile', null, 'GET')]); me = { ...p, on: Boolean(cfg.clientId && cfg.connect) }; meFor = email(); } catch (e) {
      if (t !== turn) return;
      show('offline', 1, h('h2', {}, 'Your account can’t be reached'), h('p', {}, e.message), h('div', { class: 'ac-do' }, button('Try again', 'Trying…', draw)));
      return;
    }
    if (t !== turn) return;
  }
  if (me.discord) { drawLinked(me.discord, said, false); return; }
  if (me.on && !said && auto()) {
    show('choose', 1, h('h2', {}, 'Opening Discord…'));
    try { await startDiscord('connect'); } catch (e) { fail(e); }
    return;
  }
  show('choose', 1,
    h('h2', {}, 'Now your Discord account'),
    h('p', {}, me.on ? 'Discord shares your name and picture, nothing else.' : 'Linking isn’t available right now. Please try again in a few minutes.'),
    me.on ? h('div', { class: 'ac-do' }, toDiscord('Continue with Discord')) : '',
    status(said),
    h('p', { class: 'ac-fine' }, `Signed in as ${email()}. `, other()));
}

// Back from Discord: who they are there is known, and nothing is linked yet
function drawPending(p, said) {
  if (p.already) { forgetLink(); me = null; meFor = null; drawLinked(p.discord, said, false); return; }
  if (p.taken) {
    show('taken', 1,
      h('h2', {}, 'That Discord is linked to another account'),
      pair(p.discord),
      h('p', {}, 'It’s linked to ', h('b', {}, p.taken), '. If that’s yours, switch to it. Or unlink it there first, then link it here.'),
      h('div', { class: 'ac-do' },
        button(`Switch to ${p.taken}`, 'Opening Discord…', async () => { forgetLink(); await logout(); await startDiscord('signin'); }),
        toDiscord('Choose another Discord', 'btn-link', true)),
      status(said));
    return;
  }
  const board = wantsBoard() ? h('input', { type: 'checkbox', checked: true }) : null;
  show('confirm', 2,
    h('h2', {}, 'Link these two?'),
    h('p', {}, 'Only link accounts that are yours. This Discord account will open this progress.'),
    pair(p.discord),
    p.replaces ? h('p', { class: 'ln-note' }, 'This replaces ', h('b', {}, p.replaces), ', which is linked now.') : '',
    board ? h('label', { class: 'ln-board' }, board, h('span', {}, h('b', {}, 'Show me on the Discord leaderboard'), h('span', {}, 'Everyone in the server can see your Discord name and daily results.'))) : '',
    h('div', { class: 'ac-do' },
      button('Link them', 'Linking…', async () => {
        const on = Boolean(board && board.checked);
        try { await confirmLink(p.ticket, on); } catch (e) { if (e.status && e.status !== 429) forgetLink(); throw e; }
        forgetLink();
        try { localStorage.removeItem(BOARD); } catch { /* private mode */ }
        me = null; meFor = null;
        drawLinked(p.discord, '', on ? 'You’re on the leaderboard, and /mystats has your results.' : 'Your progress is there now, and /mystats has your results.');
      }),
      toDiscord('Not my Discord', 'btn-link', true)),
    status(said));
}

// fresh: what to say when it was linked just now
function drawLinked(d, said, fresh) {
  show('linked', 3,
    h('h2', {}, fresh ? 'Linked. You can go back to Discord.' : 'Your Discord is linked'),
    h('p', {}, fresh || 'The tools inside Discord open with this account’s progress.'),
    pair(d),
    h('div', { class: 'ac-do' },
      back ? h('a', { class: 'btn', href: back }, 'Go back') : h('a', { class: 'btn', href: DISCORD_APP }, 'Back to Discord'),
      fresh ? null : toDiscord('Link a different Discord', 'btn-link', true),
      fresh ? null : h('a', { class: 'inline-link', href: '../account/#account' }, 'Unlink it on your account page')),
    status(said));
}

handleReturn().then((r) => {
  if (r && r.kind === 'error') flash = r.message;
  let who = signedIn();
  onAccount(() => { if (signedIn() !== who) { who = signedIn(); draw(); } });
  draw();
});
