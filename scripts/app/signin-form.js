// signin-form.js — signing in on /account/ and /link/: Google, or an email with a code and a link.
// A new email makes a new account. The games have their own popup (scripts/games/signin.js).

import { info, googleButton, sendEmailLink, verifyCode, signedIn } from '../crossword/account.js?v=12';

export function h(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => { if (v == null || v === false) return; if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v); });
  kids.flat().forEach((c) => { if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c))); });
  return n;
}

// page: where the email's link brings them back ('account' or 'link'). intro: what it's for. said: a
// message to start with. tell: gets the message for
// the page to show once a code has signed them in (account.js redraws it), and '' if it didn't
export async function signInForm(box, { page, intro, said = '', tell = () => {} }) {
  const cfg = await info();
  if (signedIn()) return;
  const msg = h('p', { class: 'ac-msg', role: 'status' }, said);
  const say = (t, bad) => { msg.textContent = t; msg.classList.toggle('is-error', Boolean(bad)); };
  const google = h('div', { class: 'ac-google' });
  const email = h('input', { type: 'email', autocomplete: 'email', inputmode: 'email', placeholder: 'you@example.com', 'aria-label': 'Email', maxlength: 254, required: true });
  const send = h('button', { type: 'submit', class: 'btn' }, 'Email me');
  const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 7, 'aria-label': 'Six-digit code', placeholder: '000000' });
  const go = h('button', { type: 'submit', class: 'btn' }, 'Sign in');
  const codeForm = h('form', { class: 'ac-row ac-code', hidden: true, onsubmit: async (e) => {
    e.preventDefault(); go.disabled = true; say('Checking…');
    try { tell('You’re signed in.'); await verifyCode(email.value.trim(), code.value); } catch (err) { tell(''); say(err.message, true); code.select(); }
    go.disabled = false;
  } }, code, go);
  code.addEventListener('input', () => { if (code.value.replace(/\D/g, '').length === 6 && !go.disabled) codeForm.requestSubmit(); });
  const mailForm = h('form', { class: 'ac-row', onsubmit: async (e) => {
    e.preventDefault(); send.disabled = true; say('Sending…');
    try {
      const r = await sendEmailLink(email.value.trim(), page);
      if (r.code) { codeForm.hidden = false; code.value = ''; code.focus(); say('Check your email for a six-digit code. The link in it works too.'); } else say('Check your email for a sign-in link.');
      send.textContent = 'Send again';
    } catch (err) { say(err.message, true); }
    send.disabled = false;
  } }, email, send);
  box.replaceChildren(
    intro || h('p', {}, 'Sign in to study on your phone and carry on from your computer. It’s the same account as the crossword and Wordle, and there’s no password.'),
    cfg.google || cfg.email ? h('div', { class: 'ac-form' }, google, cfg.email ? mailForm : null, codeForm) : h('p', { class: 'ac-msg' }, 'Sign-in can’t be reached right now. Check your connection and try again.'),
    msg,
    h('p', { class: 'ac-fine' }, 'By signing in you agree to the ', h('a', { class: 'inline-link', href: '../terms/' }, 'terms'), ' and ', h('a', { class: 'inline-link', href: '../privacy/' }, 'privacy policy'), '.'));
  if (cfg.google) googleButton(google, { page: 'account', onError: (e) => say(e.message, true) });
}
