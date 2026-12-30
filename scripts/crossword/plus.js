// plus.js — the crossword page's two quiet mentions of supporting the site (/support/).
//
// Every puzzle is free for everyone, so these never stand in front of anything:
//   - the solved screen (お見事) has one line under the result, which "Not now" hides for 30 days:
//     signed out, a free account (to keep a streak); signed in, chipping in;
//   - the page has one small card, at the very bottom.
// Neither shows until support is open (Sponsor desk → Connect Stripe), and never to a supporter,
// who gets a thank-you in the card instead. (The file's name is from Crossword+, which this replaced.)

import { lang } from '../games/i18n.js?v=1';
import { info, onAccount, currentUser, signedIn } from './account.js?v=12';
import { adsOn } from './ads.js?v=11';

const KEY = 'jareddesu.crossword.plus';
const HIDE_DAYS = 30;
const HREF = '../../support/';

const T = {
  en: {
    title: 'Every puzzle here is free.', body: 'If you enjoy them and want to help keep the site running, you can chip in. It’s completely optional.', cta: 'Support the site',
    thanks: 'You’re a supporter. Thank you!', thanksBody: 'You help keep every puzzle here free for everyone.',
    account: 'Keep your streak and progress on every device with a free account.', accountCta: 'Make an account',
    nudge: 'Enjoying these? You can help keep them free.', nudgeAds: 'Enjoying these? You can help keep them free, and turn off the ads.', notNow: 'Not now',
  },
  ja: {
    title: 'ここのパズルは全部無料です。', body: '気に入ったら、サイトの運営を応援してもらえると嬉しいです。もちろん任意です。', cta: 'サイトを応援する',
    thanks: '応援ありがとうございます！', thanksBody: 'みんなが無料で遊べるのは、あなたのおかげです。',
    account: '無料のアカウントで、連続記録と進み具合をどの端末でも続けられます。', accountCta: 'アカウントを作る',
    nudge: '楽しんでもらえましたか？サイトを応援できます。', nudgeAds: '楽しんでもらえましたか？サイトを応援すると、広告も消えます。', notNow: '今はいい',
  },
};
const t = (k) => (T[lang()] || T.en)[k];

function read() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } }
function write(v) { try { localStorage.setItem(KEY, JSON.stringify({ ...read(), ...v })); } catch { /* private mode */ } }

function h(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (v == null || v === false) return;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  });
  kids.flat().forEach((c) => { if (c != null && c !== '') n.append(c instanceof Node ? c : document.createTextNode(String(c))); });
  return n;
}

let open = null;
const supporter = () => Boolean(currentUser() && currentUser().member);

// The solved screen's one quiet line (never a box, never in the way of the next puzzle), or null
export function supportNudge() {
  const s = read();
  if (!(open && open.open) || supporter() || (s.hideUntil && Date.now() < s.hideUntil)) return null;
  const account = !signedIn();
  const line = h('p', { class: 'cw-done-nudge' },
    h('span', {}, t(account ? 'account' : adsOn() ? 'nudgeAds' : 'nudge')), ' ',
    account ? h('button', { type: 'button', class: 'btn-link cw-nudge-go', onclick: () => { document.getElementById('done').hidden = true; document.dispatchEvent(new CustomEvent('crossword:signin')); } }, t('accountCta'))
      : h('a', { class: 'btn-link cw-nudge-go', href: HREF }, t('cta')), ' ',
    h('button', { type: 'button', class: 'btn-link cw-nudge-not', onclick: () => { write({ hideUntil: Date.now() + HIDE_DAYS * 86400000 }); line.remove(); } }, t('notNow')));
  return line;
}

// The card at the bottom of the page
export function mountSupport() {
  const slot = document.getElementById('support-card');
  if (!slot) return;
  const fill = () => {
    slot.hidden = !(open && open.open) && !supporter();
    slot.replaceChildren(h('div', { class: 'cw-support' }, h('p', { class: 'cw-support-title' }, t(supporter() ? 'thanks' : 'title')), h('p', {}, t(supporter() ? 'thanksBody' : 'body')),
      supporter() ? null : h('a', { class: 'btn', href: HREF }, t('cta'))));
  };
  fill();
  refill = fill;             // called again when the language changes; one account listener is enough
  if (listening) return;
  listening = true;
  info().then((i) => { open = i; refill(); });
  onAccount(() => refill());
}
let refill = () => {};
let listening = false;
