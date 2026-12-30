// The pretend server behind /link/ on staging.jareddesu.com only (staging.yml puts this over
// scripts/link/api.js). Staging talks to the live Worker, which doesn't have the linking a pull
// request adds until it's merged, so here every step can be clicked through with made-up accounts.
// Nothing is sent anywhere: no email, no Google, no Discord. It's kept in this tab.
import { h } from '../app/signin-form.js?v=1';
import { ME, PEOPLE, load, save, presses } from './pretend-state.js?v=1';

let s = load();
const keep = () => save(s);
const wait = (ms = 400) => new Promise((r) => setTimeout(r, ms));
const listeners = new Set();
const emit = () => { keep(); listeners.forEach((f) => f(s.user)); };
const main = document.querySelector('#main .container');

export const DISCORD_APP = '/try/';
export const signedIn = () => Boolean(s.user);
export const currentUser = () => s.user;
export const onAccount = (f) => listeners.add(f);
export const refresh = async () => s.user;
export const handleReturn = async () => null;
export async function logout() { s.user = null; s.pending = null; emit(); }
export async function boardCall() { await wait(); return { opt_in: s.on, nickname: null, discord: s.discord, site: [] }; }

export const discordAvatar = (d) => `https://cdn.discordapp.com/embed/avatars/${Number(d.id.slice(-1)) % 6}.png`;
export const discordConfig = async () => ({ clientId: 'preview', connect: true });
export const pendingLink = () => s.pending;
export const halfLink = () => null;
export const finishWith = async () => {};
export const forgetLink = () => { s.pending = null; keep(); };
export async function startDiscord(mode, pick) {
  await wait(600);
  if (!s.ok || pick) await new Promise((yes) => {
    main.replaceChildren(h('div', { style: 'max-width:26rem;margin:40px auto;padding:24px;border-radius:8px;background:#2b2d31;color:#fff' },
      h('p', {}, h('b', {}, 'Discord’s page (pretend)')), h('p', {}, 'まだまだ日本語 wants to see your username and picture.'),
      h('button', { type: 'button', class: 'btn', style: 'margin-top:16px;background:#5865f2;border-color:#5865f2;color:#fff', onclick: yes }, 'Authorize')));
  });
  s.ok = true;
  if (mode === 'signin') { s.user = { email: 'other@example.com' }; s.discord = ME; keep(); location.reload(); return; }
  const p = { discord: ME, account: s.user.email };
  if (PEOPLE[s.kind].taken && !(s.discord && s.discord.id === ME.id)) p.taken = 'o•••@example.com';
  else if (s.discord && s.discord.id === ME.id) p.already = true;
  else { p.ticket = 'preview'; p.replaces = s.discord ? s.discord.username : null; }
  s.pending = p; keep();
  location.reload();
  await new Promise(() => {});
}
export async function confirmLink(_, show) { await wait(); s.discord = s.pending.discord; s.on = Boolean(show); keep(); return { ok: true }; }

export async function signInForm(box, { intro, said }) {
  const go = () => { s.user = { email: s.kind === 'new' ? 'new@example.com' : 'you@example.com' }; emit(); };
  box.replaceChildren(
    intro,
    h('div', { class: 'ac-form' }, h('button', { type: 'button', class: 'btn', onclick: go }, 'Continue with Google (pretend)')),
    h('p', { class: 'ac-msg', role: 'status' }, said || ''),
    h('p', { class: 'ac-fine' }, 'The real page has Google’s own button, which also asks which Google account, and an email box, as on the account page.'));
}

const count = h('span', { role: 'status' }, presses(s));
main.after(h('div', { class: 'container' }, h('p', { style: 'border:1px dashed #c2410c;padding:12px 16px;margin:0 0 48px' }, h('b', {}, 'Staging preview, made-up accounts. '), count, '. ', h('a', { class: 'inline-link', href: '/try/' }, 'Back to the pretend Discord'))));
document.addEventListener('click', (e) => { if (e.target.closest('#main .container:first-child :is(button, a, input)')) { s.presses += 1; keep(); count.textContent = presses(s); } }, true);
