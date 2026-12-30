// ads.js — ad space on the site, for people who haven't supported it (/support/).
//
// The rules (keep these):
//   - An ad never gets in the way: on the crossword and Kana Wordle, one slot under the puzzle, never
//     in or over the grid, never in a popup, never on the solved screen; in the guide, one at the end
//     of a chapter. None in the trainers, on profiles or in Discord.
//   - Anyone who has ever supported the site sees no ads (html.no-ads hides .cw-ad), and their
//     browser never downloads the ad script. Sponsor cards ([data-partner], scripts/partner.js) stay.
//   - Each slot says it's an ad, with "Remove ads" under it.
//
// Off by default: until ADSENSE_CLIENT and ADSENSE_SLOT are filled in, nothing loads and
// nothing changes on the live site. Add ?ads=preview to a page's address to see its empty
// slot (labelled "preview") without turning anything on.
//
// A page needs <aside class="cw-ad" data-ad-slot hidden>, styles/ads.css, and either mountAds()
// or this file loaded on its own as <script type="module" src="…/ads.js?v=11" data-mount>.
// Turning it on (after AdSense has approved the site): see docs/supporting.md, "Ads".

import { lang } from '../games/i18n.js?v=1';
import { isMember, onAccount, signedIn, refresh, currentUser } from './account.js?v=12';

// Google AdSense. Neither is a secret (both end up in the page anyway).
export const ADSENSE_CLIENT = 'ca-pub-4446275728713316';   // your publisher ID: 'ca-pub-' and 16 digits
export const ADSENSE_SLOT = '';   // off until AdSense approves the site; then '1311550305' (the display ad unit made for this slot)

const SCRIPT = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';
const preview = (() => { try { return new URLSearchParams(location.search).get('ads') === 'preview'; } catch { return false; } })();
export const adsLive = () => /^ca-pub-\d{16}$/.test(ADSENSE_CLIENT) && /^\d+$/.test(ADSENSE_SLOT);
export const adsOn = () => adsLive() || preview;

const T = {
  en: { label: 'Ad', remove: 'Remove ads by supporting the site', preview: 'Ad space (preview). Nothing is loaded here yet.' },
  ja: { label: '広告', remove: 'サイトを応援して広告をなくす', preview: '広告枠（プレビュー）。まだ何も読み込んでいません。' },
};
const t = (k) => (T[lang()] || T.en)[k] || T.en[k];

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  el.append(...kids.flat().filter((x) => x != null));
  return el;
}

// Whether someone is a supporter is only known once the account server has answered, so a
// signed-in browser waits for that before anything loads (a supporter never gets the script).
let known = !signedIn();
let scriptAdded = false;
function loadScript() {
  if (scriptAdded) return;
  scriptAdded = true;
  document.head.append(h('script', { async: '', src: `${SCRIPT}?client=${ADSENSE_CLIENT}`, crossorigin: 'anonymous' }));
}

// The label and the link are redrawn on a language change; the ad itself is
// made once per slot and kept, so switching language doesn't load a new ad.
function draw(slot) {
  let space = slot.querySelector('.cw-ad-space');
  if (!space) {
    space = h('div', { class: 'cw-ad-space' });
    if (adsLive()) {
      // A fixed-size box (styles/ads.css): without a set height, responsive ads take
      // half a phone screen. No data-ad-format, so AdSense fits an ad to the box.
      space.append(h('ins', { class: 'adsbygoogle cw-ad-unit', style: 'display:block', 'data-ad-client': ADSENSE_CLIENT, 'data-ad-slot': ADSENSE_SLOT }));
      loadScript();
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    }
  }
  if (!adsLive()) space.replaceChildren(h('p', { class: 'cw-ad-preview' }, t('preview')));
  slot.replaceChildren(h('p', { class: 'cw-ad-label' }, t('label')), space, h('p', { class: 'cw-ad-foot' }, h('a', { href: new URL('../../support/', import.meta.url).pathname }, t('remove'))));
}

function update() {
  const free = isMember();
  document.documentElement.classList.toggle('no-ads', free);
  document.querySelectorAll('aside[data-ad-slot]').forEach((slot) => {
    const show = known && !free;
    if (show) draw(slot);
    slot.hidden = !show;
  });
}

// Called once on load and again when the language changes (the labels are redrawn)
export function mountAds() {
  if (adsOn()) update();
}
if (adsOn()) onAccount(() => { known = !signedIn() || Boolean(currentUser()); update(); });
// On a page with no account code of its own (the guide)
if (adsOn() && document.querySelector('script[data-mount][src*="crossword/ads.js"]')) { update(); if (signedIn()) refresh(); }
