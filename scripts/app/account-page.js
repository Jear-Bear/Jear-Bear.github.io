// account-page.js — /account/: signing in and what's synced, themes, offline downloads.
import { boardCall, info, googleButton, sendEmailLink, verifyCode, handleReturn, refresh, currentUser, signedIn, onAccount, logout, deleteAccount } from '../crossword/account.js?v=12';
import { APPS, meta, problem, syncAll, ready, ago } from './sync.js?v=6';
import { lookPanel, canLook } from './look.js?v=2';
import { sharing } from './board.js?v=4';
import * as O from './offline.js?v=1';
import { discordConfig, startDiscord, unlinkDiscord } from '../games/discord.js?v=5';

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

// ------------------------------------------------------------------ the account
const box = $('ac-account');
let flash = '';
const NAMES = { kana: 'Kana Trainer', kanji: 'Kanji Trainer', nandoku: 'Nandoku Trainer', guide: 'The guide' };

// Linking Discord, so the tools inside Discord (activity/) open with this account's progress.
// A Discord Activity sends people here with ?link=discord
const wantsDiscord = new URLSearchParams(location.search).get('link') === 'discord';
let discord = null;                              // { on, user: { username } | null } once it's loaded
let discordFor = null;
async function loadDiscord() {
  const id = currentUser() ? currentUser().email : null;
  if (!id || discordFor === id) return;
  discordFor = id;
  try { const [cfg, p] = await Promise.all([discordConfig(), boardCall('profile', null, 'GET')]); discord = { on: Boolean(cfg.clientId), user: p.discord || null }; } catch { discordFor = null; return; }
  drawAccount();
}
function discordLine() {
  if (!discord || !(discord.on || discord.user)) return null;
  const say = (e) => { flash = e.message || 'That didn’t work. Please try again.'; drawAccount(); };
  const link = h('button', { type: 'button', class: wantsDiscord ? 'btn' : 'btn-link', onclick: () => { link.disabled = true; startDiscord('link').catch(say); } }, 'Link Discord');
  const unlink = h('button', { type: 'button', class: 'btn-link', onclick: async () => {
    if (!confirm('Unlink Discord? Your progress stays in this account, but the tools inside Discord won’t have it anymore.')) return;
    unlink.disabled = true;
    try { const r = await unlinkDiscord(); discord.user = null; flash = r.leaderboardOff ? 'Discord unlinked. The Discord leaderboard is off too, because it was showing your Discord name.' : 'Discord unlinked.'; drawAccount(); } catch (e) { say(e); }
  } }, 'Unlink');
  return h('li', {}, h('b', {}, 'Discord'), h('span', {}, discord.user ? [`${discord.user.username || 'Linked'} `, unlink] : link));
}

async function drawSignIn() {
  const cfg = await info();
  if (signedIn()) return;
  const msg = h('p', { class: 'ac-msg', role: 'status' }, flash); flash = '';
  const say = (t, bad) => { msg.textContent = t; msg.classList.toggle('is-error', Boolean(bad)); };
  const google = h('div', { class: 'ac-google' });
  const email = h('input', { type: 'email', autocomplete: 'email', inputmode: 'email', placeholder: 'you@example.com', 'aria-label': 'Email', maxlength: 254, required: true });
  const send = h('button', { type: 'submit', class: 'btn' }, 'Email me');
  const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 7, 'aria-label': 'Six-digit code', placeholder: '000000' });
  const go = h('button', { type: 'submit', class: 'btn' }, 'Sign in');
  const codeForm = h('form', { class: 'ac-row ac-code', hidden: true, onsubmit: async (e) => {
    e.preventDefault(); go.disabled = true; say('Checking…');
    try { flash = 'You’re signed in.'; await verifyCode(email.value.trim(), code.value); } catch (err) { flash = ''; say(err.message, true); code.select(); }
    go.disabled = false;
  } }, code, go);
  code.addEventListener('input', () => { if (code.value.replace(/\D/g, '').length === 6 && !go.disabled) codeForm.requestSubmit(); });
  const mailForm = h('form', { class: 'ac-row', onsubmit: async (e) => {
    e.preventDefault(); send.disabled = true; say('Sending…');
    try {
      const r = await sendEmailLink(email.value.trim(), 'account');
      if (r.code) { codeForm.hidden = false; code.value = ''; code.focus(); say('Check your email for a six-digit code. The link in it works too.'); } else say('Check your email for a sign-in link.');
      send.textContent = 'Send again';
    } catch (err) { say(err.message, true); }
    send.disabled = false;
  } }, email, send);
  box.replaceChildren(
    wantsDiscord ? h('p', {}, h('b', {}, 'To link your Discord, sign in first.')) : '',
    h('p', {}, 'Sign in to study on your phone and carry on from your computer. It’s the same account as the crossword and Wordle, and there’s no password.'),
    cfg.google || cfg.email ? h('div', { class: 'ac-form' }, google, cfg.email ? mailForm : null, codeForm) : h('p', { class: 'ac-msg' }, 'Sign-in can’t be reached right now. Check your connection and try again.'),
    msg,
    h('p', { class: 'ac-fine' }, 'By signing in you agree to the ', h('a', { class: 'inline-link', href: '../terms/' }, 'terms'), ' and ', h('a', { class: 'inline-link', href: '../privacy/' }, 'privacy policy'), '.'));
  if (cfg.google) googleButton(google, { page: 'account', onError: (e) => say(e.message, true) });
}

function drawAccount() {
  const u = currentUser(), m = meta(), bad = Object.keys(problem);
  const why = bad.length ? (problem[bad[0]] === 'offline' ? 'Couldn’t reach the account. It tries again as soon as you’re back online.' : problem[bad[0]] === 'soon' ? 'Sync isn’t available right now. Your progress is safe in this browser.' : problem[bad[0]]) : '';
  const msg = h('p', { class: 'ac-msg', role: 'status' }, flash || why);
  const again = h('button', { type: 'button', class: 'btn', onclick: async () => { again.disabled = true; again.textContent = 'Syncing…'; await syncAll(); drawAccount(); } }, 'Sync now');
  const plan = u && u.member ? (u.freeWeek ? 'Crossword+ free week' : 'Crossword+ member') : null;
  box.replaceChildren(
    h('p', { class: 'ac-who' }, (u && u.email) || m.owner || 'Signed in'),
    plan ? h('p', {}, plan) : '',
    h('ul', { class: 'ac-list' },
      APPS.map((a) => h('li', {}, h('b', {}, NAMES[a]), h('span', {}, problem[a] ? 'Not synced' : m.at[a] ? `Synced ${ago(m.at[a])}` : 'Not synced yet'))),
      h('li', {}, h('b', {}, 'Crossword and Wordle'), h('span', {}, 'Sync when you open them')),
      h('li', {}, h('b', {}, 'Leaderboards'), h('span', {}, h('a', { class: 'inline-link', href: '../tools/leaderboard/' }, sharing().length ? 'You’re on them' : 'Join'))),
      h('li', {}, h('b', {}, 'Your profile'), h('span', {}, h('a', { class: 'inline-link', href: '../tools/profile/' }, 'Open'))),
      discordLine()),
    wantsDiscord && discord ? h('p', {}, discord.user ? 'Your Discord is linked. Go back to Discord and press “I’ve linked it”.' : 'Link your Discord here, and the tools inside Discord open with this progress.') : '',
    msg,
    h('div', { class: 'ac-do' }, again,
      h('button', { type: 'button', class: 'btn-link', onclick: async () => { if (confirm('Sign out on all your devices? Trainer and guide progress stays in this browser. Crossword and Wordle progress is cleared here, and comes back when you sign in.')) { msg.textContent = 'Saving your latest progress, then signing out…'; flash = 'You’re signed out.'; await logout(); } } }, 'Sign out everywhere'),
      h('button', { type: 'button', class: 'btn-link', onclick: async () => {
        if (!confirm('Delete your account and everything saved in it, including crossword and Wordle progress? This can’t be undone. Progress in this browser’s trainers stays.')) return;
        try { flash = 'Your account is deleted.'; await deleteAccount(); localStorage.removeItem('jareddesu.sync.v1'); } catch (e) { flash = ''; msg.textContent = e.message; msg.classList.add('is-error'); }
      } }, 'Delete my account')));
}
const draw = () => { if (!signedIn()) { discord = null; discordFor = null; return drawSignIn(); } loadDiscord(); return drawAccount(); };
onAccount(draw);
addEventListener('jd-synced', () => { if (signedIn()) drawAccount(); });
handleReturn().then((r) => { if (r) { flash = r.kind === 'signedIn' ? 'You’re signed in.' : r.message || ''; draw(); } else { draw(); if (signedIn()) refresh(); } });
ready.then(() => { if (signedIn()) drawAccount(); });

// ------------------------------------------------------------------ themes
if (canLook) $('ac-look').append(lookPanel({ mode: true })); else $('colors').hidden = true;

// ------------------------------------------------------------------ offline
const packs = $('ac-offline');
let running = null, note = {};
const mb = (b) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB` : `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0)} MB`);
async function drawPacks() {
  if (!O.supported) { packs.replaceChildren(h('p', {}, 'This browser can’t save sites for offline use. Safari, Chrome, Edge and Firefox can, outside private windows.')); return; }
  const sizes = await O.lists().catch(() => null), s = O.state();
  packs.replaceChildren(h('ul', { class: 'ac-list ac-packs' }, Object.entries(O.PACKS).map(([id, p]) => {
    const have = s[id], on = running === id;
    const bar = h('span', { class: 'ac-bar', hidden: !on });
    const status = h('small', { role: 'status' }, on ? 'Downloading…' : note[id] || (have ? `Saved ${ago(have.at)} · ${mb(have.bytes)}` : sizes ? `About ${mb(sizes[id].bytes + (id === 'games' ? 1.4e6 : 6e5))}` : 'Connect to download'));
    const get = async () => {
      running = id; note[id] = ''; await drawPacks();
      const live = packs.querySelector(`[data-pack="${id}"]`), b = live.querySelector('.ac-bar'), t = live.querySelector('[role="status"]');
      try { await O.download(id, { onStep: (x) => { b.style.transform = `scaleX(${x})`; t.textContent = `Downloading… ${Math.round(x * 100)}%`; } }); } catch (e) { note[id] = e.name === 'AbortError' ? 'Stopped.' : e.message; }
      running = null; drawPacks();
    };
    return h('li', { 'data-pack': id }, h('span', {}, h('b', {}, p.name), h('small', {}, p.what), status),
      h('div', { class: 'ac-pack-do' }, on ? h('button', { type: 'button', class: 'btn-link', onclick: () => O.cancel() }, 'Stop')
        : have ? [h('button', { type: 'button', class: 'btn-link', disabled: Boolean(running), onclick: get }, 'Update'), h('button', { type: 'button', class: 'btn-link', disabled: Boolean(running), onclick: async () => { await O.remove(id); drawPacks(); } }, 'Remove')]
          : h('button', { type: 'button', class: 'btn', disabled: Boolean(running) || !sizes, 'aria-label': `Download ${p.name}`, onclick: get }, 'Download')), bar);
  })));
}
drawPacks();
