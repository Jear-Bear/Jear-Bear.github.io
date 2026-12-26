// plus.js — the low-key Crossword+ waitlist.
//
// The daily puzzles stay free. This only asks regular solvers whether they'd
// like optional extras (past puzzles, unlimited deck puzzles, bonus puzzles), and if so, takes an
// email for one note when it's ready. To keep it from being pushy:
//   - the solved screen (お見事) shows a short version on every solve, until you
//     sign up (then just a one-line "you're on the list") or tap "Not for me"
//     (hidden for 30 days);
//   - it never covers the grid or interrupts a puzzle;
//   - the page section (always there, below How to play) never pops up.
// Once sales open, the same places link to the Crossword+ panel instead, and while the
// free week (no card) is open to someone, they offer that first: "Try it free for a week".
// Emails go to the sponsor Worker's private database (waitlist.js), never the repo.

import { lang } from '../games/i18n.js?v=1';
import { info, isMember, onAccount, currentUser, signedIn, track } from './account.js?v=12';
import { adsOn } from './ads.js?v=10';

const API = 'https://sponsor-crm.jared-65b.workers.dev';
const KEY = 'jareddesu.crossword.plus';
const SUPPORT_URL = 'https://www.youtube.com/@jareddesu/join';
export const SUPPORT_EMAIL = 'support@jareddesu.com';
const WANTS = ['archive', 'deck', 'bonus', 'sync', 'print'];
const HIDE_DAYS = 30;

const T = {
  en: {
    title: 'Want more puzzles?',
    body: 'The daily puzzles are free, and they’ll stay that way. I’m working on an optional Crossword+ for people who want more: every past puzzle, unlimited crosswords from your own Anki deck, and a few bonus puzzles each week. Would you use it?',
    short: 'The daily puzzles will always be free. Would you use an optional Crossword+ with every past puzzle, unlimited crosswords from your Anki deck and weekly bonus puzzles?',
    wantsLabel: 'What sounds good? (optional)',
    'want.archive': 'Every past puzzle', 'want.bonus': 'Bonus puzzles', 'want.deck': 'Crosswords from my Anki deck', 'want.sync': 'Streaks on all my devices', 'want.print': 'Printable puzzles',
    email: 'Your email', submit: 'Tell me when it’s ready', not: 'Not for me',
    fine: 'One email when it launches. No newsletter, and you can remove yourself anytime.',
    thanks: 'Thanks! I’ll write once, when it’s ready.', sending: 'Sending…',
    badEmail: 'That email doesn’t look quite right.', failed: 'Couldn’t send that. Please try again in a bit.',
    hidden: 'Got it. I won’t ask for a while.',
    onList: 'You’re on the Crossword+ list. I’ll email once when it’s ready.',
    openTitle: 'Crossword+ is here',
    openShort: 'Every past puzzle, unlimited crosswords from your Anki deck and weekly bonus puzzles, for {price} a month. Today’s puzzles stay free.',
    openBody: 'Every past puzzle, as many crosswords from your own Anki deck as you like, and a few bonus puzzles every week, for {month} a month or {year} a year. Today’s puzzles stay free, and you can cancel anytime.',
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
    title: 'もっと解きたい？',
    body: '毎日のパズルは無料で、これからもずっと無料です。もっと解きたい人向けに、過去のパズル全部、Ankiデッキのクロスワード作り放題、毎週のボーナスパズルが遊べる「クロスワード＋」（任意の有料プラン）を準備しています。使ってみたいですか？',
    short: '毎日のパズルはずっと無料です。過去のパズル全部、Ankiデッキのクロスワード作り放題、毎週のボーナスパズルが遊べる任意の「クロスワード＋」、使ってみたいですか？',
    wantsLabel: '気になるもの（任意）',
    'want.archive': '過去のパズル全部', 'want.bonus': 'ボーナスパズル', 'want.deck': 'Ankiデッキでクロスワード', 'want.sync': '記録をどの端末でも', 'want.print': '印刷できるパズル',
    email: 'メールアドレス', submit: '始まったら教えて', not: '興味なし',
    fine: '始まったときにメールを1通だけ送ります。メルマガはなく、いつでも削除できます。',
    thanks: 'ありがとう！準備ができたら1回だけお知らせします。', sending: '送信中…',
    badEmail: 'メールアドレスを確認してください。', failed: '送信できませんでした。少ししてからもう一度お試しください。',
    hidden: 'わかりました。しばらく聞きません。',
    onList: 'クロスワード＋のリストに登録済みです。準備ができたら1回だけお知らせします。',
    openTitle: 'クロスワード＋が始まりました',
    openShort: '過去のパズル全部、Ankiデッキのクロスワード作り放題、毎週のボーナスパズルが月{price}で。今日のパズルはずっと無料です。',
    openBody: '過去のパズル全部、Ankiデッキのクロスワード作り放題、毎週のボーナスパズルが、月{month}または年{year}で遊べます。今日のパズルはずっと無料で、いつでも解約できます。',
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

// Once Crossword+ is for sale (Stripe connected), the asks become a link to
// the Crossword+ panel instead of the waitlist. The page opens the panel on
// this event (app.js).
let open = null;
info().then((i) => { open = i; });
const openPanel = () => document.dispatchEvent(new CustomEvent('crossword:plus'));

// Should the solved screen mention it? solves = puzzles this browser has solved
export function plusEligible() {
  const s = read();
  if (isMember()) return false;                  // already a member
  return s.joined || !(s.hideUntil && Date.now() < s.hideUntil);
}

// The form. compact: the solved-screen version (with "Not for me")
export function plusForm({ compact = false } = {}) {
  const chosen = new Set();
  const status = h('p', { class: 'cw-plus-status', role: 'status', 'aria-live': 'polite' });
  const email = h('input', { type: 'email', class: 'cw-plus-email', autocomplete: 'email', inputmode: 'email', required: true, placeholder: t('email'), 'aria-label': t('email'), maxlength: '254' });
  // Spam trap only bots fill in. Named so browser autofill and password
  // managers leave it alone (a field called "website" got autofilled, and the
  // server quietly dropped those sign-ups).
  const honey = h('input', { type: 'text', name: 'cw-trap-x9', tabindex: '-1', autocomplete: 'off', 'data-1p-ignore': true, 'data-lpignore': 'true', class: 'cw-plus-hp', 'aria-hidden': 'true' });
  const chips = h('div', { class: 'cw-plus-chips', role: 'group', 'aria-label': t('wantsLabel') },
    WANTS.map((w) => h('button', {
      type: 'button', class: 'cw-plus-chip', 'aria-pressed': 'false',
      onclick: (e) => { const on = !chosen.has(w); on ? chosen.add(w) : chosen.delete(w); e.currentTarget.setAttribute('aria-pressed', String(on)); },
    }, t(`want.${w}`))));
  const submit = h('button', { type: 'submit', class: 'btn cw-plus-submit' }, t('submit'));
  const box = h('div', { class: `cw-plus${compact ? ' is-compact' : ''}` });

  const form = h('form', {
    class: 'cw-plus-form', novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      const v = email.value.trim();
      if (!/^[^\s@<>"]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/.test(v)) { status.textContent = t('badEmail'); email.focus(); return; }
      submit.disabled = true; status.textContent = t('sending');
      try {
        const res = await fetch(`${API}/public/crossword-interest`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: v, wants: [...chosen], lang: lang(), trap: honey.value }),
        });
        if (!res.ok) throw new Error(String(res.status));
        write({ joined: true });
        box.replaceChildren(h('p', { class: 'cw-plus-thanks' }, t('thanks')));
      } catch {
        status.textContent = t('failed');
        submit.disabled = false;
      }
    },
  }, compact ? null : h('span', { class: 'cw-plus-wants' }, t('wantsLabel')), compact ? null : chips,
  h('div', { class: 'cw-plus-row' }, email, submit), honey, status);

  const not = compact ? h('button', {
    type: 'button', class: 'btn-link cw-plus-not',
    onclick: () => { write({ hideUntil: Date.now() + HIDE_DAYS * 86400000 }); box.replaceChildren(h('p', { class: 'cw-plus-thanks' }, t('hidden'))); },
  }, t('not')) : null;

  if (read().joined) box.append(h('p', { class: 'cw-plus-thanks' }, t('thanks')));
  else box.append(h('p', { class: 'cw-plus-title' }, t('title')), h('p', { class: 'cw-plus-body' }, t(compact ? 'short' : 'body')), form, h('p', { class: 'cw-plus-fine' }, t('fine'), not ? ' ' : null, not));
  return box;
}

// For the solved screen: the short form, or "you’re on the list" once signed up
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

// The page section (#plus-sec): the Crossword+ card, or the waitlist before it opens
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
      const form = plusForm();
      form.prepend(plusBadge());
      kids = [form];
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
