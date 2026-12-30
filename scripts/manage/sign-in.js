// sign-in.js — /desk/sign-in/: Google's button, and back to the desk (or to Claude's connector page).
// It's a page of its own so that Google's script never runs where the data is. The Worker decides who
// gets in (workers/sponsor-crm/src/owner.js); this only carries the answer from Google.
//
//   #why=ended|out|everywhere   what to say
//   #back=/bot                  the tab to go back to
//   #connect=…                  connecting Claude (authorize.js): the approval goes there instead
//   #app=…                      signing in the desktop app: a pass goes back to it through its own link
// Inside the app (window.studioApp) there's no Google button, since Google doesn't allow one there:
// it opens this page in the normal browser with #app, and waits for the pass.

import { h, $ } from './dom.js';
import { request, saveSession, hasSession, API_BASE } from './api.js';

const WHY = { ended: 'Your session ended. Sign in again.', out: 'Signed out.', everywhere: 'Signed out on every device.' };
const FRESH_MS = 8 * 60 * 1000;            // the Worker's sign-in is good for 10 minutes: get a new one before that
const q = new URLSearchParams(location.hash.slice(1));
const connect = q.get('connect');
const forApp = q.get('app');
const inApp = window.studioApp || null;
const back = /^\/[a-z]+(\?[\w=&%.-]*)?$/.test(q.get('back') || '') ? `#${q.get('back')}` : '';
const goDesk = () => location.replace(`../${back}`);

const main = $('#main');
const button = h('div', { class: 'crm-google' });
const say = h('p', { class: 'crm-login-error', role: 'alert' });
const note = h('p', { class: 'crm-note is-muted', role: 'status' }, connect ? 'Sign in to connect Claude to your desk.' : forApp ? 'Sign in to open the studio app.' : WHY[q.get('why')] || '');
const more = h('div', {});
let started = null, at = 0;                // what the Worker gave for this sign-in, and when

function loadGoogle() {
  return new Promise((resolve, reject) => {
    if (window.google && window.google.accounts) { resolve(window.google); return; }
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve(window.google);
    s.onerror = () => { s.remove(); reject(new Error('Couldn’t load Google’s button. If something blocks accounts.google.com, allow it and try again.')); };
    document.head.append(s);
  });
}

async function done(credential) {
  say.textContent = '';
  note.textContent = 'Checking…';
  try {
    const r = await request('POST', 'login/google', { credential, state: started.state, ...(connect ? { connect } : {}), ...(forApp ? { app: forApp } : {}) });
    if (connect) { location.replace(`${API_BASE}/authorize/google?grant=${encodeURIComponent(r.grant)}`); return; }
    if (forApp) {
      const to = `jareddesu-studio://signed-in?pass=${encodeURIComponent(r.pass)}`;
      note.textContent = 'You’re in. The studio app takes it from here.';
      button.replaceChildren(h('a', { class: 'crm-btn is-primary', href: to }, 'Open the app'));
      location.href = to;
      return;
    }
    enter(r);
  } catch (err) {
    note.textContent = '';
    say.textContent = err.message;
    await prepare().catch(() => {});       // each sign-in works once, so the next try needs a new one
  }
}
function enter(session) {
  if (saveSession(session)) goDesk();
  else say.textContent = 'This browser is blocking storage for the site, and the desk needs it to stay signed in.';
}

function draw() {
  if (!window.google || !started) return;
  button.replaceChildren();
  window.google.accounts.id.renderButton(button, {
    theme: window.deskTheme.now() === 'dark' ? 'filled_black' : 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', locale: 'en',
    width: Math.min(340, button.clientWidth || 340),
  });
}

async function prepare() {
  started = await request('GET', 'login');
  at = Date.now();
  if (started.google) {
    const google = await loadGoogle();
    google.accounts.id.initialize({ client_id: started.google, nonce: started.nonce, ux_mode: 'popup', callback: (r) => done(r.credential) });
    draw();
  } else say.textContent = 'Google sign-in isn’t set up on the server.';
  return started;
}

// The old way in, until the first Google sign-in turns it off
function passwordForm() {
  const pw = h('input', { type: 'password', id: 'crm-pw', autocomplete: 'current-password', required: true });
  const submit = h('button', { type: 'submit', class: 'crm-btn' }, 'Sign in');
  return h('details', { class: 'crm-login-old' }, h('summary', {}, 'Use the password instead'),
    h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        if (!pw.value) return;
        submit.disabled = true;
        say.textContent = '';
        try { enter(await request('POST', 'login', { password: pw.value })); pw.value = ''; } catch (err) { say.textContent = err.message; pw.select(); } finally { submit.disabled = false; }
      },
    }, h('label', { for: 'crm-pw' }, 'Password'), pw, submit,
    h('p', { class: 'crm-note is-muted' }, 'The password stops working once you’ve signed in with Google.')));
}

async function begin() {
  main.replaceChildren(h('div', { class: 'crm-login' },
    h('p', { class: 'crm-login-mark', lang: 'ja' }, '営業'), h('h1', {}, 'Sponsor desk'), note, button, say, more));
  try {
    const s = await prepare();
    // Claude's page has its own password box, so this one only opens the desk
    if (s.password && !connect) more.replaceChildren(passwordForm());
  } catch (err) {
    say.textContent = err.message;
    more.replaceChildren(h('button', { type: 'button', class: 'crm-btn', onclick: () => { say.textContent = ''; begin(); } }, 'Try again'),
      started && started.password && !connect ? passwordForm() : '');
  }
}

// Inside the app: a secret for this sign-in stays here, its hash goes to the browser
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let verifier = null;
function beginInApp() {
  const go = h('button', { type: 'button', class: 'crm-btn is-primary', onclick: async () => {
    say.textContent = '';
    verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    inApp.signIn(b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    note.textContent = 'Finish in your browser, then come back here.';
    go.textContent = 'Open the browser again';
  } }, 'Sign in with your browser');
  inApp.onPass(async (pass) => {
    if (!verifier) return;
    note.textContent = 'Checking…';
    try { enter(await request('POST', 'login/app', { pass, verifier })); } catch (err) { note.textContent = ''; say.textContent = err.message; } finally { verifier = null; }
  });
  main.replaceChildren(h('div', { class: 'crm-login' }, h('p', { class: 'crm-login-mark', lang: 'ja' }, '営業'), h('h1', {}, 'Sponsor desk'), note, go, say));
}

// Refuse to run inside a frame (GitHub Pages can't send frame-ancestors)
if (window.top !== window.self) document.documentElement.hidden = true;
else if (!connect && !forApp && hasSession()) goDesk();
else if (inApp) beginInApp();
else {
  window.addEventListener('desk-theme', draw);
  const refresh = () => { if (started && !document.hidden && Date.now() - at > FRESH_MS) prepare().catch(() => {}); };
  setInterval(refresh, 30 * 1000);
  document.addEventListener('visibilitychange', refresh);
  begin();
}
