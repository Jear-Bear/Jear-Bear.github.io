// The pretend account and payment form behind /support/ on staging.jareddesu.com only (staging.yml
// points scripts/support.js here). Staging talks to the live Worker, where payments are real, so
// here nothing is ever charged and no one is signed in. It's kept in this tab.
const KEEP = 'staging.support';
const day = (n) => new Date(Date.now() + n * 864e5).toISOString();
const WHO = {
  out: ['Signed out', null],
  new: ['Signed in', { supporter: false, billing: false }],
  once: ['Supported once', { supporter: true, billing: true }],
  month: ['Supports monthly', { supporter: true, monthly: true, paying: true, amount: 500, renews: day(24), billing: true }],
  old: ['Has an old subscription', { supporter: true, monthly: true, paying: true, old: true, amount: 299, renews: day(12), billing: true }],
};
let who = sessionStorage.getItem(KEEP) || 'out';
if (!WHO[who]) who = 'out';
const listeners = new Set();
const be = (k) => { who = k; sessionStorage.setItem(KEEP, k); draw(); listeners.forEach((f) => f(currentUser())); };

export function h(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => { if (v == null || v === false) return; if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v); });
  kids.flat().forEach((c) => { if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c))); });
  return n;
}
export const info = async () => ({ open: true, test: false, min: 300, max: 50000 });
export const currentUser = () => WHO[who][1] && { email: 'you@example.com', ...WHO[who][1] };
export const signedIn = () => who !== 'out';
export const onAccount = (f) => listeners.add(f);
export const refresh = async () => currentUser();
export const track = () => {};
const paid = new URLSearchParams(location.search).get('pretend');
export const handleReturn = async () => { if (!paid) return null; history.replaceState(null, '', location.pathname); return { kind: 'paid' }; };
export const portal = async () => { throw new Error('On the real site this opens Stripe’s page, with receipts and a cancel button.'); };

export async function checkout({ kind, amount }, { onClose } = {}) {
  const how = `$${(amount / 100).toFixed(2)}${kind === 'month' ? ' every month' : ''}`;
  const done = (ok) => { over.remove(); if (!ok) { if (onClose) onClose(); return; } sessionStorage.setItem(KEEP, kind); location.search = '?pretend=paid'; };
  const over = h('div', { class: 'cw-overlay cw-pay' }, h('div', { class: 'cw-pay-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Support the site' },
    h('button', { type: 'button', class: 'cw-pay-close', 'aria-label': 'Close', onclick: () => done(false) }, '×'),
    h('div', { style: 'padding:32px 24px;color:#1a1a1a' }, h('p', {}, h('b', {}, 'Stripe’s payment form goes here (pretend)')),
      h('p', { style: 'margin:12px 0 20px' }, `Support jareddesu.com: ${how}. Nothing is charged on staging.`),
      h('button', { type: 'button', class: 'btn', onclick: () => done(true) }, `Pay ${how}`))));
  document.body.append(over);
}
export async function signInForm(box, { intro }) {
  box.replaceChildren(intro, h('div', { class: 'ac-form' }, h('button', { type: 'button', class: 'btn', onclick: () => be('new') }, 'Continue with Google (pretend)')),
    h('p', { class: 'ac-fine' }, 'The real page has Google’s own button and an email box, as on the account page.'));
}

const bar = h('p', { style: 'border:1px dashed #c2410c;padding:12px 16px;margin:0 0 48px' });
function draw() {
  bar.replaceChildren(h('b', {}, 'Staging preview, nothing is charged. '), 'See this page as someone who: ', ...Object.entries(WHO).flatMap(([k, [name]]) => [h('button', { type: 'button', class: 'btn-link', style: 'margin-right:12px', 'aria-pressed': String(k === who), onclick: () => be(k) }, k === who ? `${name} ✓` : name)]));
}
draw();
document.querySelector('main').after(h('div', { class: 'container' }, bar));
