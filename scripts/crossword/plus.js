// plus.js — the quiet Crossword+ mentions on the crossword page.
//
// The daily puzzles stay free. These only point at Crossword+ (past puzzles, unlimited deck
// puzzles, bonus puzzles), and are kept from being pushy:
//   - the solved screen (お見事) has one line under the result, which "Not now" hides for 30 days;
//   - nothing covers the grid or interrupts a puzzle;
//   - the page section (always there, below How to play) never pops up.
// While the free week (no card) is open to someone, they offer that first: "Try it free for a week".

import { lang } from '../games/i18n.js?v=1';
import { info, isMember, onAccount, currentUser, signedIn, track } from './account.js?v=12';
import { adsOn } from './ads.js?v=10';

const KEY = 'jareddesu.crossword.plus';
const SUPPORT_URL = 'https://www.youtube.com/@jareddesu/join';
export const SUPPORT_EMAIL = 'support@jareddesu.com';
const HIDE_DAYS = 30;

const T = {
  en: {
    openCta: 'See Crossword+',
    badge: 'Crossword+',
    sectionTitle: 'Want more puzzles?',
    'perk.archive': 'Every past puzzle', 'perk.archive.sub': 'The whole archive, kana and kanji',
    'perk.deck': 'Unlimited deck puzzles', 'perk.deck.sub': 'From your own Anki deck (1 free to try, signed in)',
    'perk.bonus': 'Bonus puzzles', 'perk.bonus.sub': 'New ones every week', 'perk.bonus.n': '{n} waiting, more every week',
    'perk.adfree': 'No ads', 'perk.adfree.sub': 'No ads or sponsor cards on the page',
    price: '<b>{month}/month</b> or {year}/year · cancel anytime',
    priceTrial: '<b>{days} days free</b>, then {month}/month or {year}/year · cancel anytime',
    priceWeek: '<b>Free for a week</b>, no card needed · then {month}/month or {year}/year if you want to keep it',
    weekCta: 'Try it free for a week',
    nudgeAccount: 'Keep your streak and progress on every device with a free account.', nudgeAccountCta: 'Make an account',
    nudgePlus: 'Crossword+ keeps these puzzles free.', nudgePlusAds: 'Crossword+ keeps these puzzles free and removes ads.', notNow: 'Not now',
    memberWeek: 'Your free week of Crossword+ runs until {date}. Enjoy!',
    free: 'Today’s puzzles are always free, no account needed.',
    member: 'You’re a Crossword+ member. Thank you!',
    memberCta: 'Open Crossword+',
    help: 'Questions or problems? {email}',
    thanksYT: 'Just want to say thanks? {link} helps too.', thanksYTLink: 'Joining the channel on YouTube',
  },
  ja: {
    openCta: 'クロスワード＋を見る',
    badge: 'クロスワード＋',
    sectionTitle: 'もっと解きたい？',
    'perk.archive': '過去のパズル全部', 'perk.archive.sub': 'かなも漢字も、全部の日',
    'perk.deck': 'デッキパズル作り放題', 'perk.deck.sub': '自分のAnkiデッキから（ログインで1つ無料）',
    'perk.bonus': 'ボーナスパズル', 'perk.bonus.sub': '毎週追加', 'perk.bonus.n': '今{n}個、毎週追加',
    'perk.adfree': '広告なし', 'perk.adfree.sub': '広告もスポンサー枠も表示しません',
    price: '<b>月{month}</b>または年{year}・いつでも解約OK',
    priceTrial: '<b>{days}日間無料</b>、その後は月{month}または年{year}・いつでも解約OK',
    priceWeek: '<b>1週間無料</b>・カード不要。続けたい場合は月{month}または年{year}',
    weekCta: '1週間無料で試す',
    nudgeAccount: '無料のアカウントで、連続記録と進み具合をどの端末でも続けられます。', nudgeAccountCta: 'アカウントを作る',
    nudgePlus: 'クロスワード＋が、このパズルを無料で続ける支えになります。', nudgePlusAds: 'クロスワード＋が、このパズルを無料で続ける支えになります。広告も消えます。', notNow: '今はいい',
    memberWeek: 'クロスワード＋の無料期間は{date}までです。楽しんでください！',
    free: '今日のパズルはいつでも無料。登録も不要です。',
    member: 'クロスワード＋のメンバーです。いつもありがとう！',
    memberCta: 'クロスワード＋を開く',
    help: 'ご質問・不具合は {email} へ',
    thanksYT: '応援したい方は、{link}も励みになります。', thanksYTLink: 'YouTubeのメンバーシップ',
  },
};
const t = (k, vars = {}) => String((T[lang()] || T.en)[k] || T.en[k]).replace(/\{(\w+)\}/g, (_, x) => vars[x] ?? '');

// A string with a few <b> marks and {slots} filled by nodes (no innerHTML)
function rich(k, nodes = {}, vars = {}) {
  const out = [];
  t(k, { ...vars, ...Object.fromEntries(Object.keys(nodes).map((x) => [x, `{${x}}`])) }).split(/(<b>.*?<\/b>|\{\w+\})/).forEach((part) => {
    if (!part) return;
    const b = part.match(/^<b>(.*)<\/b>$/);
    const slot = part.match(/^\{(\w+)\}$/);
    if (b) out.push(h('strong', {}, b[1]));
    else if (slot && nodes[slot[1]]) out.push(nodes[slot[1]]);
    else out.push(part);
  });
  return out;
}

// The selling points, as tiles readable at a glance; shared by the page section,
// the solved screen and My deck. order: which comes first; bonusN: how many are waiting.
// "No ads" joins them only while the page shows ads (ads.js), so it's never an empty promise.
export function plusPerks({ order = ['archive', 'deck', 'bonus'], bonusN = 0 } = {}) {
  const keys = adsOn() && !order.includes('adfree') ? [...order, 'adfree'] : order;
  return h('ul', { class: 'cw-perks' }, keys.map((k) => h('li', {},
    h('strong', {}, t(`perk.${k}`)),
    h('span', {}, k === 'bonus' && bonusN ? t('perk.bonus.n', { n: bonusN }) : t(`perk.${k}.sub`)))));
}
// Draw the eye to a Crossword+ box that's already on screen
export function nudge(el) {
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.remove('is-nudge');
  void el.offsetWidth;
  el.classList.add('is-nudge');
}
// days: the card trial (info().trialDays), shown unless this account has had one.
// The free week (no card) comes first when it's open to them.
export function plusPrice(prices, days = 0) {
  const u = currentUser();
  const trial = days && !(u && u.trialOk === false);
  return h('p', { class: 'cw-plus-price' }, rich(weekOffered() ? 'priceWeek' : trial ? 'priceTrial' : 'price', {}, { ...prices, days }));
}
// Is the free week open to this person? Signed out: yes (a new account gets it at sign-in;
// an older one is told on signing in if it's had it). Signed in: the Worker says.
export function weekOffered() {
  if (!(open && open.open && open.freeWeekDays)) return false;
  const u = currentUser();
  return u ? Boolean(u.freeWeekOk) : true;
}
// The Crossword+ button: "Try it free for a week" (starts it, or signs in first, without
// leaving the page) when that's open to them, else "See Crossword+" (the Crossword+ tab)
export function plusCta() {
  const week = weekOffered();
  return h('button', { type: 'button', class: 'btn btn-plus', onclick: () => document.dispatchEvent(new CustomEvent('crossword:plus', { detail: week ? { week: true } : {} })) }, t(week ? 'weekCta' : 'openCta'));
}
const fmtDay = (iso) => new Date(iso).toLocaleDateString(lang() === 'ja' ? 'ja-JP' : 'en-US', { month: 'long', day: 'numeric' });
export function plusBadge() { return h('span', { class: 'cw-plus-badge' }, t('badge')); }
export function supportLine() {
  return h('p', { class: 'cw-plus-help' }, rich('help', { email: h('a', { href: `mailto:${SUPPORT_EMAIL}` }, SUPPORT_EMAIL) }));
}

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

// What's on sale (account.js). The page opens the Crossword+ panel on this event (app.js).
let open = null;
info().then((i) => { open = i; });
const openPanel = () => document.dispatchEvent(new CustomEvent('crossword:plus'));

// Should the solved screen mention it?
export function plusEligible() {
  const s = read();
  if (isMember()) return false;                  // already a member
  return !(s.hideUntil && Date.now() < s.hideUntil);
}

// The solved screen's one quiet line (never a box, never in the way of the next puzzle):
// signed out, a free account; signed in without Crossword+, Crossword+ (and, while the
// page shows ads, that it removes them). "Not now" hides it for 30 days.
export function plusNudge() {
  if (!(open && open.open) || isMember()) return null;
  const close = () => { document.getElementById('done').hidden = true; };
  const account = !signedIn();
  if (!account) track('offer');
  const week = !account && weekOffered();
  const line = h('p', { class: 'cw-done-nudge' },
    h('span', {}, t(account ? 'nudgeAccount' : adsOn() ? 'nudgePlusAds' : 'nudgePlus')), ' ',
    h('button', { type: 'button', class: 'btn-link cw-nudge-go', onclick: () => { close(); document.dispatchEvent(new CustomEvent('crossword:plus', { detail: account ? { signIn: true } : week ? { week: true } : {} })); } },
      t(account ? 'nudgeAccountCta' : week ? 'weekCta' : 'openCta')), ' ',
    h('button', { type: 'button', class: 'btn-link cw-nudge-not', onclick: () => { write({ hideUntil: Date.now() + HIDE_DAYS * 86400000 }); line.remove(); } }, t('notNow')));
  return line;
}

// The page section (#plus-sec): the Crossword+ card. Without the prices (still loading, or the
// Worker can't be reached) it's only what Crossword+ is
export function mountPlusSection() {
  const slot = document.getElementById('plus-form');
  const thanks = () => h('p', { class: 'cw-plus-fine' }, rich('thanksYT', { link: h('a', { href: SUPPORT_URL, target: '_blank', rel: 'noopener' }, t('thanksYTLink')) }));
  const fill = () => {
    if (!slot) return;
    let kids;
    const u = currentUser();
    if (isMember()) {
      const week = u && u.freeWeek && !u.paid && !u.granted;
      kids = [plusBadge(), h('p', { class: 'cw-plus-title' }, week ? t('memberWeek', { date: fmtDay(u.freeWeek) }) : t('member')),
        h('p', {}, h('button', { type: 'button', class: 'btn btn-plus', onclick: () => { openPanel(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, t('memberCta')))];
    } else if (open && open.open) {
      kids = [plusBadge(), h('p', { class: 'cw-plus-title' }, t('sectionTitle')), plusPerks(), plusPrice(open.prices, open.trialDays),
        h('p', {}, weekOffered() ? plusCta() : h('button', { type: 'button', class: 'btn btn-plus', onclick: () => { openPanel(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, t('openCta'))),
        h('p', { class: 'cw-plus-fine' }, t('free'))];
    } else {
      kids = [plusBadge(), h('p', { class: 'cw-plus-title' }, t('sectionTitle')), plusPerks(), h('p', { class: 'cw-plus-fine' }, t('free'))];
    }
    slot.replaceChildren(h('div', { class: 'cw-plus is-section' }, ...kids, supportLine(), isMember() ? null : thanks()));
  };
  fill();
  info().then((i) => { open = i; fill(); });
  // Called again when the language changes; one account listener is enough
  refill = fill;
  if (!listening) { listening = true; onAccount(() => refill()); }
}
let refill = () => {};
let listening = false;
