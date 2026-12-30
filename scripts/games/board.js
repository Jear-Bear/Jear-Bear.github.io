// board.js — the Discord leaderboard on the game pages (crossword, Wordle).
//
// Opt-in, for signed-in players only: a nickname and a switch in Settings, kept on the
// account (so one switch covers every game), and a finished daily sent once to the sponsor
// Worker (workers/sponsor-crm/src/board.js), which posts the day's results to Discord.
// Signed-out players see none of this. The page passes its own CSS classes so the
// Settings section looks like the rest of its Settings. Discord can be unlinked here too, and linked on /link/
// (discord.js): then the leaderboard shows the Discord name and avatar instead of the nickname.

import { translator } from './i18n.js?v=1';
import { signedIn, onAccount, accountId, boardCall } from '../crossword/account.js?v=12';
import { discordConfig, unlinkDiscord, discordAvatar } from './discord.js?v=6';

const DISCORD = 'https://discord.gg/SqeuUd39sJ';
const INVITED = 'jareddesu.board.invited';      // accounts this browser has shown the invite to

const t = translator({
  en: {
    title: 'Discord leaderboard',
    about: 'Your daily results in Jared’s Discord: the morning post and /leaderboard.',
    aboutLinked: 'Your daily results in Jared’s Discord, under your Discord name: the morning post and /leaderboard.',
    toggle: 'Show my results', toggleSub: 'on the Discord leaderboard',
    nick: 'Nickname', nickHint: '2–20 letters or numbers', save: 'Save', saving: 'Saving…', saved: 'Saved.',
    site: 'There’s also a leaderboard on the site.', siteGo: 'See it',
    off: 'Turning it off removes your results from the leaderboard.', noLink: 'Use a nickname without Discord', join: 'Join the Discord',
    needNick: 'Pick a nickname first.', failed: 'Couldn’t save that. Please try again.',
    invite: 'Show your daily results in Jared’s Discord? Everyone there can see them.', inviteGo: 'Show me there', inviteOn: 'You’re on the Discord leaderboard. You can turn it off in Settings.',
    dTitle: 'Discord account', dAbout: 'One progress here and in Discord.',
    dLink: 'Link Discord', dLinked: 'Linked as {name}', dUnlink: 'Unlink', dUnlinked: 'Discord unlinked, and its data deleted.',
    dOff: 'The leaderboard is off until you pick a nickname.',
    nickOptional: 'Optional: your Discord name shows instead',
  },
  ja: {
    title: 'Discordのランキング',
    about: 'JaredのDiscordの毎朝の投稿と/leaderboardに、毎日の結果が載ります。',
    aboutLinked: 'JaredのDiscordの毎朝の投稿と/leaderboardに、Discordの名前で毎日の結果が載ります。',
    toggle: '自分の結果を載せる', toggleSub: 'Discordのランキングに',
    nick: 'ニックネーム', nickHint: '2〜20文字の文字や数字', save: '保存', saving: '保存中…', saved: '保存しました。',
    site: 'サイトのランキングもあります。', siteGo: '見る',
    off: 'オフにすると、ランキングから結果が削除されます。', noLink: 'Discordなしでニックネームを使う', join: 'Discordに参加',
    needNick: '先にニックネームを決めてください。', failed: '保存できませんでした。もう一度お試しください。',
    invite: 'JaredのDiscordに毎日の結果を載せますか？サーバーの全員が見られます。', inviteGo: '載せる', inviteOn: 'Discordのランキングに載りました。設定でオフにできます。',
    dTitle: 'Discordアカウント', dAbout: 'ここでもDiscordでも、同じ進み具合で続けられます。',
    dLink: 'Discordを連携', dLinked: '{name} と連携中', dUnlink: '連携を解除', dUnlinked: 'Discordの連携を解除し、そのデータを削除しました。',
    dOff: 'ニックネームを決めるまで、ランキングはオフになります。',
    nickOptional: '任意：代わりにDiscordの名前が表示されます',
  },
});

let profile = null;          // { opt_in, nickname, discord } for the signed-in account, once loaded
let loading = null;
let loadedFor = null;
const listeners = new Set();
const emit = () => listeners.forEach((f) => { try { f(profile); } catch { /* keep going */ } });

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v != null && v !== false) el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}

const shape = (p) => ({ opt_in: Boolean(p.opt_in), nickname: p.nickname || '', discord: p.discord || null, site: p.site || [] });

export function loadProfile() {
  if (!signedIn()) { profile = null; loadedFor = null; return Promise.resolve(null); }
  if (loadedFor === accountId() && profile) return Promise.resolve(profile);
  if (!loading) {
    loading = boardCall('profile', null, 'GET')
      .then((p) => { profile = shape(p); loadedFor = accountId(); emit(); return profile; })
      .catch(() => null)
      .finally(() => { loading = null; });
  }
  return loading;
}
onAccount(() => { if (loadedFor !== accountId()) { profile = null; loadedFor = null; emit(); } loadProfile(); });
export const onProfile = (f) => { listeners.add(f); return () => listeners.delete(f); };

// A finished daily: { game, puzzleId, ... }. Sent while on this leaderboard or the site's
// (/tools/leaderboard/), or with Discord linked (for /mystats, which only they see); resolves to the
// Worker's answer ({ ok, points } or { ok, duplicate }) or null if it wasn't sent.
export async function sendResult(result) {
  if (!signedIn()) return null;
  const p = await loadProfile();
  if (!p || !(p.opt_in || p.discord || p.site.includes(result.game))) return null;
  try { return await boardCall('result', result); } catch (e) { return { ok: false, error: e.message, status: e.status }; }
}

// To the linking page and back here. board: and put them on the leaderboard once they say so there
const linkPage = (board) => `/link/?back=${encodeURIComponent(location.pathname)}${board ? '&then=board' : ''}`;

// The Settings section: { head, toggle, ... } are the page's classes. Hidden while signed out.
export function mountBoardSettings(el, cls = {}) {
  if (!el) return;
  let nick = false;     // they chose a nickname over linking
  let said = '';        // the last save's message, kept across the redraw the save causes
  const draw = () => {
    if (!signedIn()) { el.hidden = true; el.replaceChildren(); return; }
    el.hidden = false;
    const p = profile || { opt_in: false, nickname: '', discord: null };
    const status = h('p', { class: 'board-status', role: 'status', 'aria-live': 'polite' }, said);
    said = '';
    const input = h('input', { type: 'text', class: 'board-nick-input', maxlength: '20', autocomplete: 'nickname', spellcheck: 'false', value: p.nickname || '', placeholder: t(p.discord ? 'nickOptional' : 'nickHint'), 'aria-label': t('nick') });
    const box = h('input', { type: 'checkbox', checked: p.opt_in });
    const save = async (optIn) => {
      const nickname = input.value.trim();
      if (optIn && !nickname && !p.discord) { status.textContent = t('needNick'); box.checked = false; input.focus(); return; }
      status.textContent = t('saving');
      try {
        const r = await boardCall('profile', { opt_in: optIn, nickname });
        profile = { ...shape(r), nickname: r.nickname || nickname };
        loadedFor = accountId();
        box.checked = profile.opt_in;
        said = t('saved');
        emit();
      } catch (e) { box.checked = Boolean(profile && profile.opt_in); status.textContent = e.status === 400 ? e.message : t('failed'); }
    };
    box.addEventListener('change', () => save(box.checked));
    // Not linked: linking is the way on, with the leaderboard ticked there. A nickname is for people
    // who already have one, or who'd rather not use Discord
    if (!p.discord && !p.opt_in && !p.nickname && !nick) {
      discordConfig().then((c) => { if (!c.clientId) { nick = true; draw(); } });
      el.replaceChildren(
        h('h3', { class: cls.head || '' }, t('title')),
        h('p', { class: 'board-about' }, t('about')),
        h('p', {}, h('a', { class: cls.button || 'btn', href: linkPage(true) }, t('dLink'))),
        h('p', {}, h('button', { type: 'button', class: 'btn-link', onclick: () => { nick = true; draw(); } }, t('noLink'))), status);
      return;
    }
    el.replaceChildren(...[
      h('h3', { class: cls.head || '' }, t('title')),
      h('p', { class: 'board-about' }, t(p.discord ? 'aboutLinked' : 'about'), ' ', h('a', { href: DISCORD, target: '_blank', rel: 'noopener' }, t('join'), ' ↗')),
      h('label', { class: cls.toggle || '' }, box, ' ', h('span', {}, h('strong', {}, t('toggle')), ' ', h('span', {}, t('toggleSub')))),
      p.discord ? null : h('div', { class: 'board-nick' },
        h('label', {}, h('span', { class: 'board-nick-label' }, t('nick')), input),
        h('button', { type: 'button', class: cls.button || 'btn', onclick: () => save(true) }, t('save'))),
      p.opt_in ? h('p', { class: 'board-note' }, t('off')) : null,
      status,
      document.documentElement.dataset.surface === 'activity' ? null : h('p', { class: 'board-about' }, t('site'), ' ', h('a', { href: '/tools/leaderboard/' }, t('siteGo'))),
      discordRow].filter(Boolean));
    drawDiscord(p);
  };
  // Discord: linked (name, avatar, Unlink) or a Link button, once the Worker says it's set up
  const discordRow = h('div', { class: 'board-discord' });
  let dSaid = '';
  const drawDiscord = (p) => {
    discordConfig().then((c) => {
      // Not inside the Discord Activity: Discord already signed them in there, and linking leaves the page
      if ((!c.clientId && !p.discord) || document.documentElement.dataset.surface === 'activity') { discordRow.replaceChildren(); return; }
      const note = h('p', { class: 'board-status', role: 'status', 'aria-live': 'polite' }, dSaid);
      dSaid = '';
      const go = h('a', { class: cls.button || 'btn', href: linkPage(false) }, t('dLink'));
      const linked = p.discord ? h('p', { class: 'board-discord-linked' },
        h('img', { class: 'board-discord-avatar', src: discordAvatar(p.discord), alt: '', width: '24', height: '24', referrerpolicy: 'no-referrer', onerror: (e) => { e.target.style.visibility = 'hidden'; } }), ' ',
        t('dLinked', { name: p.discord.username || '?' }), ' ',
        h('button', { type: 'button', class: 'btn-link', onclick: async () => {
          note.textContent = t('saving');
          try { const r = await unlinkDiscord(); profile = { ...profile, discord: null, opt_in: r.leaderboardOff ? false : profile.opt_in }; dSaid = t('dUnlinked') + (r.leaderboardOff ? ` ${t('dOff')}` : ''); emit(); } catch (e) { note.textContent = e.message || t('failed'); }
        } }, t('dUnlink'))) : null;
      discordRow.replaceChildren(h('h3', { class: cls.head || '' }, t('dTitle')), h('p', { class: 'board-about' }, t('dAbout')), linked || go, note);
    });
  };
  draw();
  onProfile(draw);
  onAccount(draw);
  return draw;        // call again when the page language changes
}

// The solved screen's one-line invite: signed in, leaderboard off, and not shown to this
// account in this browser before (it marks itself shown). One press turns it on, or goes to link
// Discord first and turns it on there.
export function boardInvite({ cls = {} } = {}) {
  if (document.documentElement.dataset.surface === 'activity') return null;      // not inside the Discord Activity
  if (!signedIn() || !profile || profile.opt_in) return null;
  const id = accountId();
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem(INVITED) || '[]'); } catch { return null; }   // no storage: can't keep it to once, so skip
  if (!id || seen.includes(id)) return null;
  try { localStorage.setItem(INVITED, JSON.stringify([...seen, id].slice(-20))); } catch { return null; }
  const look = cls.link || 'btn-link';
  const line = h('p', { class: cls.line || 'board-invite', role: 'status' }, t('invite'), ' ', profile.discord || profile.nickname
    ? h('button', { type: 'button', class: look, onclick: async (e) => {
      e.target.disabled = true;
      try { profile = shape(await boardCall('profile', { opt_in: true, nickname: profile.nickname })); line.textContent = t('inviteOn'); emit(); } catch (err) { e.target.disabled = false; line.append(' ', err.message || t('failed')); }
    } }, t('inviteGo'))
    : h('a', { class: look, href: linkPage(true) }, t('inviteGo')));
  return line;
}
