// support.js — /support/: chipping in once or every month, any amount from $3 (optional: every tool is
// free either way). Paying is Stripe's own form, tied to the account's email (crossword/account.js,
// workers/sponsor-crm/src/stripe.js).
import { info, checkout, portal, handleReturn, refresh, currentUser, signedIn, onAccount, track } from './crossword/account.js?v=12';
import { h, signInForm } from './app/signin-form.js?v=1';
import { FRAMES, frame } from './app/frames.js?v=1';
import { EXTRAS } from './app/patterns.js?v=2';
import { paint } from './app/profile-card.js?v=3';
import { adsLive } from './crossword/ads.js?v=11';

const box = document.getElementById('sp');
const AMOUNTS = [3, 5, 10, 25], KEEP = 'jareddesu.support';
const HOW = { once: 'One time', month: 'Every month' };
// What was picked is kept while they sign in (the email's link can open another tab)
const pick = { kind: 'once', amount: 5, other: false };
try { const k = JSON.parse(localStorage.getItem(KEEP) || '{}'); if (HOW[k.kind] && k.amount >= 3) Object.assign(pick, k); } catch { /* private mode */ }
const keep = (v) => { try { if (v) localStorage.setItem(KEEP, JSON.stringify(v)); else localStorage.removeItem(KEEP); } catch { /* private mode */ } };
export const money = (n) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const day = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

let cfg = null, note = '', bad = false, asking = false, thanked = false;
const say = (t, isBad = false) => { note = t; bad = isBad; const m = box.querySelector('.sp-msg'); if (m) { m.textContent = t; m.classList.toggle('is-error', isBad); } };

// Already supporting: what they have, and where to change it
function status(u) {
  if (!u || !(u.supporter || u.paying)) return null;
  const line = u.old ? (u.ends ? `Your old Crossword+ subscription ends on ${day(u.renews)}. Everything in it is free now.` : 'You still have a Crossword+ subscription from before. Everything in it is free now, so you can cancel it.')
    : u.paying ? (u.ends ? `Your monthly support ends on ${day(u.renews)}. Ads stay off after that.` : `${money((u.amount || 0) / 100)} a month. The next payment is on ${day(u.renews)}.`)
      : 'Ads are off for you, on every device where you’re signed in.';
  const open = h('button', { type: 'button', class: 'btn-link', onclick: async () => { open.disabled = true; try { await portal(); } catch (e) { say(e.message, true); open.disabled = false; } } }, 'Receipts and monthly support');
  return h('div', { class: 'sp-status' }, h('span', { class: 'sp-seal', lang: 'ja', 'aria-hidden': 'true' }, '援'),
    h('div', {}, h('p', { class: 'sp-status-t' }, u.supporter ? 'You’re a supporter. Thank you!' : 'Your subscription'), h('p', {}, line), u.billing ? open : null));
}

function form(u) {
  const f = h('form', { class: 'sp-give', novalidate: true });
  const group = (label, opts, cls) => h('div', { class: cls, role: 'group', 'aria-label': label }, opts);
  const other = h('input', { type: 'text', inputmode: 'decimal', maxlength: 6, 'aria-label': 'Another amount in dollars', placeholder: '3 or more', value: pick.other ? String(pick.amount) : '' });
  const read = () => Math.round(Number(other.value.replace(/[$,\s]/g, '')) * 100) / 100;
  const go = h('button', { type: 'submit', class: 'btn sp-go' });
  const small = h('p', { class: 'ac-fine' });
  const box2 = h('label', { class: 'sp-other' }, h('span', { 'aria-hidden': 'true' }, '$'), other);
  const amount = () => (pick.other ? read() : pick.amount);
  const draw = () => {
    f.querySelectorAll('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === pick.kind)));
    f.querySelectorAll('[data-amount]').forEach((b) => b.setAttribute('aria-pressed', String(!pick.other && Number(b.dataset.amount) === pick.amount)));
    box2.classList.toggle('is-on', pick.other);
    const a = amount(), ok = a >= cfg.min / 100 && a <= cfg.max / 100;
    go.textContent = ok ? `Support with ${money(a)}${pick.kind === 'month' ? ' a month' : ''}` : 'Support the site';
    small.textContent = pick.kind === 'month' ? 'Renews every month until you stop it, which you can do anytime.' : 'One payment. It doesn’t renew.';
  };
  const set = (v) => { Object.assign(pick, v); say(''); draw(); track('plan'); };
  other.addEventListener('focus', () => set({ other: true }));
  other.addEventListener('input', draw);
  f.append(
    group('How often', Object.entries(HOW).map(([k, name]) => h('button', { type: 'button', 'data-kind': k, onclick: () => set({ kind: k }) }, name)), 'sp-kind'),
    group('Amount', [...AMOUNTS.map((n) => h('button', { type: 'button', 'data-amount': n, onclick: () => set({ amount: n, other: false }) }, `$${n}`)), box2], 'sp-amounts'),
    go, small);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const a = amount();
    if (!(a >= cfg.min / 100 && a <= cfg.max / 100)) { say(`Pick an amount from $${cfg.min / 100} to $${cfg.max / 100}.`, true); if (pick.other) other.focus(); return; }
    pick.amount = a; keep(pick);
    if (!signedIn()) { asking = true; draw2(); return; }
    go.disabled = true; say('Opening the payment form…');
    try { await checkout({ kind: pick.kind, amount: Math.round(a * 100) }, { onClose: () => say('Nothing was charged.') }); if (note.startsWith('Opening')) say(''); } catch (err) { say(err.message, true); }
    go.disabled = false;
  });
  draw();
  if (u && u.paying && !u.ends && !u.old) { f.querySelector('.sp-kind').remove(); pick.kind = 'once'; draw(); }      // one monthly at a time
  return f;
}

const msg = () => h('p', { class: `ac-msg sp-msg${bad ? ' is-error' : ''}`, role: 'status' }, note);
function draw2() {
  if (!cfg) return;
  const u = signedIn() ? currentUser() : null;
  if (thanked) {
    box.replaceChildren(h('div', { class: 'sp-thanks' }, h('p', { class: 'sp-thanks-ja', lang: 'ja' }, 'ありがとう！'), h('p', { class: 'sp-thanks-t' }, 'Thank you so much. It really helps.'),
      h('p', {}, u && u.monthly ? 'Ads are off for you, and the frames and extra patterns for your profile are open.' : 'Ads are off for you, on every device where you’re signed in.'),
      h('div', { class: 'ac-do' }, h('a', { class: 'btn', href: '../tools/profile/' }, 'Dress up your profile'), h('a', { class: 'btn-link', href: '../tools/' }, 'Back to the tools'))), msg());
    return;
  }
  if (!cfg.open) { box.replaceChildren(...[status(u), h('p', { class: 'sp-soon' }, 'This isn’t open yet. Everything on the site is free in the meantime, so enjoy it.'), msg()].filter(Boolean)); return; }
  if (asking && !signedIn()) {
    const say2 = h('div', {});
    box.replaceChildren(say2, h('p', { class: 'sp-back' }, h('button', { type: 'button', class: 'btn-link', onclick: () => { asking = false; draw2(); } }, 'Change the amount')));
    signInForm(say2, { page: 'support', tell: (t) => { note = t; bad = false; }, intro: h('p', {}, h('b', {}, `${money(pick.amount)}${pick.kind === 'month' ? ' a month' : ', one time'}. `), 'Sign in first, so it follows you to every device. There’s no password.') });
    return;
  }
  box.replaceChildren(...[cfg.test ? h('p', { class: 'sp-test' }, 'Test mode: no real money moves.') : null, status(u), form(u), msg()].filter(Boolean));
}

// What the extra looks look like, on a made-up profile
function show() {
  const el = document.getElementById('sp-show');
  el.replaceChildren(...FRAMES.map(([id], i) => { const n = h('span', { class: 'sp-frame', 'data-pattern': EXTRAS[i % EXTRAS.length][0] }, frame(id)); return n; }));
  const all = () => el.querySelectorAll('[data-pattern]').forEach(paint);
  all();
  new MutationObserver(all).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-look'] });
}
show();
document.getElementById('sp-ads').textContent = adsLive() ? 'On every device where you’re signed in.' : 'There aren’t any right now. When there are, you won’t see them.';

// Signing in here goes straight back to the amount they picked
onAccount(() => { if (signedIn() && asking) { asking = false; if (!note) note = 'You’re signed in.'; } draw2(); });
(async () => {
  cfg = await info();
  const r = await handleReturn();
  if (r && r.kind === 'paid') { thanked = true; keep(null); note = ''; } else if (r) { note = r.kind === 'signedIn' ? 'You’re signed in. You can carry on.' : r.kind === 'cancelled' ? 'Nothing was charged.' : r.message || ''; bad = r.kind === 'error'; }
  draw2();
  if (signedIn() && !currentUser()) await refresh();
  if (cfg.open) track('offer');
})();
