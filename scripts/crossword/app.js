// app.js — Japanese Crossword player.
//
// Three modes:
//   かな   puzzles from data/crossword/puzzles/DATE.json (built by cli.mjs).
//          Answers are hiragana, small kana full size, ー allowed. Type romaji
//          or kana, or use the on-screen kana keys.
//   漢字   the same files (mode: "kanji"): answers in kanji, one per square,
//          typed with a Japanese IME or picked from tiles under the grid.
//   More   puzzles made from the player's own Anki deck, in this browser, and
//          the bonus puzzles (deck.js).
// Every day's puzzles are open to everyone. Days written far ahead are sealed in the
// repo until they're close (open.js asks the Worker for one that still is).
// Progress, times and streaks are kept in this browser (localStorage), and for a
// signed-in person also on their account, so they follow them between devices (sync.js).
// Everything from data is inserted as text.

import { toHiragana } from '../kanji/romaji.js?v=1';
import { gridKana, cycleDakuten, romaji } from './kana.js?v=1';
import { translator, lang, setLang, dateLocale } from '../games/i18n.js?v=1';
import { supportNudge, mountSupport } from './plus.js?v=30';
import { mountAds } from './ads.js?v=11';
import { mountDeck } from './deck.js?v=32';
import { openBrowse } from './browse.js?v=3';
import { initSync, schedulePush, flush } from './sync.js?v=11';
import { opened } from './open.js?v=1';
import { handleReturn, refresh, onAccount, currentUser, signedIn, logout, track, info as plusInfo } from './account.js?v=12';
import { rng } from './construct.mjs?v=2';
import { drawing } from './pictures.js?v=1';
import { dailyStreak, addDays } from './streak.js?v=1';
import { mountBoardSettings, boardInvite, sendResult } from '../games/board.js?v=9';

const $ = (id) => document.getElementById(id);
// Set by the Discord Activity's page before it loads this one (scripts/activity/crossword.js):
// { name, mode, finished(result) }. Inside it, only the daily puzzles in that mode, today's and past ones: no
// deck, no mention of supporting the site, no ads, no counts. Null on the website.
const ACTIVITY = window.jdActivity || null;
// The Activity has no deck: this stands in for deck.js's controller
const NO_DECK = { show() {}, relabel() {}, openSignIn() {}, message() {}, current: () => null };
const trackSite = (e) => { if (!ACTIVITY) track(e); };
// replaceChildren() would print null/false as text
const fill = (el, ...kids) => el.replaceChildren(...kids.filter((k) => k != null && k !== false));
const KEY = 'jareddesu.crossword.v1';
const DATA = '../../data/crossword';

// ---------------------------------------------------------------- interface text
const t = translator({
  en: {
    'size.mini': 'Mini', 'size.daily': 'Daily',
    'level.beginner': 'Beginner', 'level.intermediate': 'Intermediate', 'level.advanced': 'Advanced', 'level.mixed': 'Mixed',
    'opt.beginner': 'Beginner · N5–N4', 'opt.intermediate': 'Intermediate · N3–N2', 'opt.advanced': 'Advanced · N1+', 'opt.mixed': 'Mixed · all levels, Japanese clues',
    'empty.level': 'There’s no {level} puzzle for this day yet. Try another level or day.',
    'ime.kanji': 'Only kana fit in the squares. Press Enter instead of converting to kanji.',
    'ime.convert': 'Convert to kanji before pressing Enter, or tap a tile.',
    'kanji.type': 'Type with a Japanese keyboard (IME) and convert to kanji, or tap the tiles under the grid.',
    modeGroup: 'Mode', 'mode.kana': 'Kana', 'mode.kanji': 'Kanji', 'mode.deck': 'More',
    'acct.signIn': 'Sign in', 'acct.as': 'Signed in as {email}', 'acct.out': 'Sign out',
    supporter: 'Supporter',
    tiles: 'Kanji tiles', 'empty.deck': '',
    level: 'Level', bar: 'Puzzle options', sizeGroup: 'Size', prev: 'Previous puzzle', next: 'Next puzzle', settings: 'Settings',
    today: 'Today · {date}',
    themeToday: 'Today’s theme', themeDay: 'Theme',
    check: 'Check', reveal: 'Reveal', square: 'Square', word: 'Word', puzzle: 'Puzzle', autocheck: 'Autocheck', clear: 'Clear puzzle',
    pause: 'Pause', paused: 'Paused', resume: 'Resume', prevClue: 'Previous clue', nextClue: 'Next clue',
    grid: 'Crossword grid', keys: 'Kana keyboard', ime: 'Type answers (romaji or kana)',
    'key.daku': 'Add dakuten or handakuten', 'key.del': 'Delete', 'key.next': 'Next clue',
    clueId: ({ num, dir }) => `${num}${dir === 'across' ? 'A' : 'D'}`,
    cell: ({ num, r, c }) => `${num ? `${num}, ` : ''}row ${r}, column ${c}`,
    keyword: 'Keyword ', kwLine: 'Keyword: ',
    twist: 'Twist',
    'twist.pictures': 'Picture clues', 'twist.pictures.d': 'Each picture is the clue for both words that cross in its square, and the two answers are different.',
    'twist.same': 'Same kana', 'twist.same.d': 'Every ★ hides the same kana. Work it out and the rest fill in.', 'twist.same.d2': 'Every ★ hides the same kana, and so does every ◆. Work one out and the rest fill in.',
    'pic.words': 'Clue in words', 'pic.of': 'Picture of {what}: ',
    'cell.★': ', star square', 'cell.◆': ', diamond square', 'cell.pic': ', picture of {what}',
    'empty.soon': 'Today’s puzzle is on its way. Check back soon.',
    'empty.fail': 'Couldn’t load this puzzle. Try again in a moment.',
    'toast.newDay': 'A new day, a new puzzle.',
    'toast.out': 'Today’s puzzle is out. Use › to go to it.',
    'toast.off': 'Not quite. Something’s off, so try Check.',
    'confirm.clear': 'Clear this puzzle and start over? Your time resets too.',
    copied: 'Copied.',
    stats: ({ level, size, solved, best, streak, longest }) => `${level} ${size}: ${solved} solved · best ${best} · daily streak ${streak} (longest ${longest}).`,
    streak: '🔥 {n}-day streak', streakRisk: 'Solve yesterday’s puzzle before midnight to keep your {n}-day streak.', playYesterday: 'Play yesterday’s →',
    doneStreak: '🔥 {n}-day streak!', doneStreak1: '🔥 Day 1 of your streak. See you tomorrow!', streakTitle: 'Solve a daily puzzle every day. Each day’s puzzles count until midnight the next day.',
    withReveals: ' · with reveals',
    listed: 'Every answer, with its kanji and meaning, is listed under the puzzle.',
    nextIn: 'Next puzzle in {time} (your midnight)',
    'meta.title': 'Free Daily Japanese Crossword (Kana and Kanji, JLPT N5 to N1) · jareddesu.com',
    'meta.desc': 'A free Japanese crossword every day. Kana mode: English clues, hiragana answers. Kanji mode: write the word in kanji. A mini and a 9×9 daily at JLPT N5–N4, N3–N2 or N1 level, plus a mixed puzzle with Japanese clues. Type in romaji, no account needed.',
    solved: 'solved', share: 'Copy result', shareBtn: 'Share', doneClose: 'Keep looking', pastTitle: 'Past puzzles', close: 'Close',
    'th.word': 'Word', 'th.reading': 'Reading', 'th.meaning': 'Meaning', 'th.clue': 'Clue',
    shareHead: ({ mode, size, level, date }) => `Japanese Crossword · ${mode ? `${mode} · ` : ''}${level} ${size} · ${date}`,
    shareTime: '⏱️ {time}', shareStreak: '🔥 {n}',
    deckLine: ({ name }) => `From your deck: ${name}`,
    'set.title': 'Settings', 'set.lang': 'Language',
    'set.romaji': 'Show romaji', 'set.romaji.d': 'under the kana keys.',
    'set.assist': 'Hide Check and Reveal', 'set.assist.d': 'for a solve with no help.',
    'set.words': 'Show answers and meanings', 'set.words.d': 'under the puzzle after you solve it.',
    'set.display': 'Display', 'set.clues': 'Clues', 'set.clueLang': 'Clue language', 'set.clueLang.auto': 'Auto (English; Japanese for Mixed)', 'set.clueLang.en': 'English', 'set.clueLang.ja': 'Japanese',
    'set.clueStyle': 'Clue style', 'set.clueStyle.fun': 'Fun hints, like a real crossword', 'set.clueStyle.def': 'Plain definitions',
    'set.typing': 'Typing', 'set.arrows': 'After an arrow key changes direction', 'set.arrows.stay': 'Stay in the same square', 'set.arrows.move': 'Move in the arrow’s direction',
    'set.space': 'The spacebar should', 'set.space.toggle': 'Switch between Across and Down', 'set.space.clear': 'Clear the square and move on',
    'set.backInto': 'Backspace into the previous word', 'set.backInto.d': 'from the first square of a word.',
    'set.skip': 'Skip over filled squares', 'set.skip.d': 'inside a word.',
    'set.jumpBack': 'At the end of a word, jump back', 'set.jumpBack.d': 'to its first empty square.',
    'set.nextClue': 'At the end of a word, go to the next clue', 'set.nextClue.d': '(when not jumping back).',
    'set.timer': 'Show the timer', 'set.timer.d': '(it keeps counting either way).',
    'set.readings': 'Show readings in kanji clues', 'set.readings.d': 'an easier kanji puzzle (Mixed always shows them).',
  },
  ja: {
    'size.mini': 'ミニ', 'size.daily': 'デイリー',
    'level.beginner': '初級', 'level.intermediate': '中級', 'level.advanced': '上級', 'level.mixed': '一般',
    'opt.beginner': '初級 · N5–N4', 'opt.intermediate': '中級 · N3–N2', 'opt.advanced': '上級 · N1+', 'opt.mixed': '一般 · 全レベル・日本語のカギ',
    'empty.level': 'この日の{level}パズルはまだありません。別のレベルか日付を選んでください。',
    'ime.kanji': 'マスに入るのはかなだけです。漢字に変換せず、そのまま確定してください。',
    'ime.convert': '漢字に変換してから確定するか、タイルをタップしてください。',
    'kanji.type': '日本語入力（IME）で漢字に変換して入力するか、盤面の下のタイルをタップしてください。',
    modeGroup: 'モード', 'mode.kana': 'かな', 'mode.kanji': '漢字', 'mode.deck': 'もっと',
    'acct.signIn': 'ログイン', 'acct.as': '{email} でログイン中', 'acct.out': 'ログアウト',
    supporter: 'サポーター',
    tiles: '漢字タイル', 'empty.deck': '',
    level: 'レベル', bar: 'パズルの設定', sizeGroup: 'サイズ', prev: '前のパズル', next: '次のパズル', settings: '設定',
    today: '今日 · {date}',
    themeToday: '今日のテーマ', themeDay: 'テーマ',
    check: 'チェック', reveal: '答えを見る', square: 'マス', word: '単語', puzzle: '全体', autocheck: '自動チェック', clear: '最初からやり直す',
    pause: '一時停止', paused: '一時停止中', resume: '再開', prevClue: '前のカギ', nextClue: '次のカギ',
    grid: 'クロスワードの盤面', keys: 'かなキーボード', ime: '答えを入力（ローマ字・かな）',
    'key.daku': '濁点・半濁点をつける', 'key.del': '消す', 'key.next': '次のカギ',
    clueId: ({ num, dir }) => `${dir === 'across' ? 'ヨコ' : 'タテ'}${num}`,
    cell: ({ num, r, c }) => `${num ? `${num}番、` : ''}${r}行${c}列`,
    keyword: 'キーワード', kwLine: 'キーワード：',
    twist: 'しかけ',
    'twist.pictures': '絵のカギ', 'twist.pictures.d': '絵は、そのマスで交わる二つの言葉のカギです。答えはヨコとタテで違います。',
    'twist.same': 'おなじかな', 'twist.same.d': '★のマスには、どれも同じかなが入ります。一つわかれば、残りも埋まります。', 'twist.same.d2': '★どうし、◆どうしには、それぞれ同じかなが入ります。一つわかれば、残りも埋まります。',
    'pic.words': '言葉のカギを見る', 'pic.of': '絵（{what}）：',
    'cell.★': '、星のマス', 'cell.◆': '、ひし形のマス', 'cell.pic': '、絵：{what}',
    'empty.soon': '今日のパズルは準備中です。少し後でまた来てね。',
    'empty.fail': 'パズルを読み込めませんでした。少し待ってから試してください。',
    'toast.newDay': '日付が変わりました。新しいパズルです。',
    'toast.out': '今日のパズルが出ました。› で移動できます。',
    'toast.off': '惜しい！どこかが違います。チェックを使ってみて。',
    'confirm.clear': 'このパズルを最初からやり直しますか？タイムもリセットされます。',
    copied: 'コピーしました。',
    stats: ({ level, size, solved, best, streak, longest }) => `${level}${size}：${solved}回クリア · ベスト ${best} · 毎日の連続 ${streak}日（最長 ${longest}日）`,
    streak: '🔥 {n}日連続', streakRisk: '今夜0時までに昨日のパズルを解くと、{n}日連続をキープできます。', playYesterday: '昨日のパズルへ →',
    doneStreak: '🔥 {n}日連続！', doneStreak1: '🔥 連続1日目。また明日！', streakTitle: '毎日どれか一つ解くと続きます。各日のパズルは翌日の0時まで有効です。',
    withReveals: ' · 答えを見て',
    listed: '答えの漢字と意味は、パズルの下に並んでいます。',
    nextIn: '次のパズルまで {time}（あなたの時間で0時）',
    'meta.title': '無料の日本語クロスワード（毎日更新・かなと漢字・JLPT N5〜N1）· jareddesu.com',
    'meta.desc': '毎日新しい日本語クロスワードが無料で遊べます。かなモードは英語のカギでひらがなを、漢字モードは漢字で答えます。JLPT N5〜N4・N3〜N2・N1のミニと9×9のデイリー、日本語のカギの一般も。ローマ字で入力でき、アカウントは不要です。',
    solved: 'クリア', share: '結果をコピー', shareBtn: 'シェア', doneClose: '閉じる', pastTitle: '過去のパズル', close: '閉じる',
    'th.word': '単語', 'th.reading': '読み', 'th.meaning': '意味', 'th.clue': 'カギ',
    shareHead: ({ mode, size, level, date }) => `日本語クロスワード · ${mode ? `${mode} · ` : ''}${level} ${size} · ${date}`,
    shareTime: '⏱️ {time}', shareStreak: '🔥 {n}日',
    deckLine: ({ name }) => `マイデッキ：${name}`,
    'set.title': '設定', 'set.lang': '表示言語',
    'set.romaji': 'ローマ字を表示', 'set.romaji.d': '（かなキーの下に）',
    'set.assist': 'チェックと答えを隠す', 'set.assist.d': '（ヒントなしで解きたい人に）',
    'set.words': '答えと意味を表示', 'set.words.d': '（解いた後、パズルの下に）',
    'set.display': '表示', 'set.clues': 'カギ', 'set.clueLang': 'カギの言語', 'set.clueLang.auto': '自動（英語。一般は日本語）', 'set.clueLang.en': '英語', 'set.clueLang.ja': '日本語',
    'set.clueStyle': 'カギのスタイル', 'set.clueStyle.fun': 'クロスワードらしい遊び心のあるヒント', 'set.clueStyle.def': 'ふつうの意味（定義）',
    'set.typing': '入力', 'set.arrows': '矢印キーで向きが変わったとき', 'set.arrows.stay': '同じマスにとどまる', 'set.arrows.move': '矢印の方向へ進む',
    'set.space': 'スペースキーで', 'set.space.toggle': 'ヨコとタテを切り替え', 'set.space.clear': 'マスを消して次へ',
    'set.backInto': 'バックスペースで前の言葉に戻る', 'set.backInto.d': '（言葉の最初のマスから）',
    'set.skip': '入力済みのマスを飛ばす', 'set.skip.d': '（言葉の中で）',
    'set.jumpBack': '言葉の最後で、空いているマスに戻る', 'set.jumpBack.d': '（最初の空きマスへ）',
    'set.nextClue': '言葉の最後で、次のカギへ', 'set.nextClue.d': '（戻らないとき）',
    'set.timer': 'タイマーを表示', 'set.timer.d': '（非表示でも計測は続きます）',
    'set.readings': '漢字のカギに読みを表示', 'set.readings.d': '（やさしくなります。一般はいつも表示）',
  },
});
const LEVEL_NAME = (l) => t(`level.${l}`);
const SIZE_NAME = (s) => t(`size.${s}`);
const LETTERS = 'ABCDEFGHIJ';
const coarse = window.matchMedia('(pointer: coarse)').matches;

// ---------------------------------------------------------------- storage
function load() {
  try { return { settings: {}, progress: {}, stats: {}, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { settings: {}, progress: {}, stats: {} }; }
}
const store = load();
let saveTimer = null;
function save(now = false) {
  const write = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* private mode */ } };
  clearTimeout(saveTimer);
  if (now) write(); else saveTimer = setTimeout(write, 400);
  schedulePush();
}
window.addEventListener('pagehide', () => { stopClock(); save(true); });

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

// ---------------------------------------------------------------- dates
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtDate = (iso, year = true) => new Date(`${iso}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric', year: year ? 'numeric' : undefined });
const fmtTime = (s) => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`; };

let dates = [];
let date = null;
let day = null;            // { date, puzzles }
let pz = null;             // the puzzle being played (with decoded key)
let st = null;             // its progress record
let cur = { r: 0, c: 0, dir: 'across' };
let romajiTail = '';

function decodeKey(s) {
  const bin = atob(String(s).split('').reverse().join(''));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
}

async function getJson(path) {
  const res = await fetch(`${DATA}/${path}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

// ---------------------------------------------------------------- setup
const settings = store.settings;
settings.size = settings.size || 'mini';
settings.level = settings.level || 'beginner';
settings.mode = ['kana', 'kanji', 'deck'].includes(settings.mode) ? settings.mode : 'kana';
const MODES = ['kana', 'kanji', 'deck'];
const SIZE_SUB = { kana: { mini: '5×5', daily: '9×9' }, kanji: { mini: '5×5', daily: '8×8' } };
let deck = null;              // deck.js controller (My deck)
if (settings.words == null) settings.words = true;
// Typing options (like the NYT's). Defaults keep how the page has always behaved.
const TYPING_DEFAULTS = { clueLang: 'auto', clueStyle: 'fun', arrowMove: false, spaceClear: false, backInto: false, skipFilled: true, jumpBack: true, nextClue: true, showTimer: true };
Object.entries(TYPING_DEFAULTS).forEach(([k, v]) => { if (settings[k] == null) settings[k] = v; });

async function init() {
  try { dates = (await getJson('index.json')).dates || []; } catch { dates = []; }
  const today = localDate();
  const asked = new URLSearchParams(location.search).get('date');
  const pastOrToday = dates.filter((d) => d <= today);
  // Future puzzles are published early (so every time zone gets one at its midnight) but stay hidden
  date = asked && pastOrToday.includes(asked) ? asked : (pastOrToday[pastOrToday.length - 1] || null);
  t.apply();
  setMeta();
  trackSite('visit');
  // Each crossword Activity is one mode (Kana Crossword, Kanji Crossword), and never My deck
  if (ACTIVITY) settings.mode = ACTIVITY.mode || (settings.mode === 'deck' ? 'kana' : settings.mode);
  deck = ACTIVITY ? NO_DECK : mountDeck({ root: $('deck'), play: (p) => { settings.mode = 'deck'; save(); openPuzzle(p); $('play').scrollIntoView({ block: 'start', behavior: 'smooth' }); } });
  // Signed in: progress, stats and deck puzzles follow the account between devices (sync.js)
  initSync({
    get: () => ({ progress: store.progress, stats: store.stats }),
    set: ({ progress, stats }) => {
      const before = pz && store.progress[pz.id];
      store.progress = progress;
      store.stats = stats;
      save(true);
      if (pz && pz.deck && !signedIn()) openPuzzle();          // signed out: their deck puzzle goes too
      else if (pz && !pz.deck && progress[pz.id] !== before) openPuzzle(); else if (pz) renderStats();
      deck.relabel();
    },
  });
  // Back from an email sign-in link: say so
  const back = await handleReturn();
  if (!back) await refresh();
  // A popup, on whatever tab they're on
  document.addEventListener('crossword:signin', () => { if (!ACTIVITY) deck.openSignIn(); });
  onAccount(renderAccount);
  renderAccount();
  wireControls();
  wireSettings();
  buildKeys();
  await openDay();
  if (back) deck.message(back.kind, back.message);
  watchMidnight();
}

// A new puzzle at local midnight: if you're on today's puzzle when the date
// changes, move to the new day (your progress on the old one is saved)
function watchMidnight() {
  let day = localDate();
  setInterval(async () => {
    const now = localDate();
    if (now === day) return;
    const wasToday = date === day;
    day = now;
    try { dates = (await getJson('index.json')).dates || dates; } catch { /* keep the list */ }
    renderBar();
    if (wasToday && dates.includes(now) && !(st && !st.done && Object.keys(st.cells).length)) {
      date = now;
      history.replaceState(null, '', location.pathname);
      await openDay();
      toast(t('toast.newDay'));
    } else if (dates.includes(now)) toast(t('toast.out'));
  }, 30000);
}

const untilMidnight = () => {
  const now = new Date();
  const s = Math.max(0, Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now) / 1000));
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

async function openDay() {
  if (settings.mode === 'deck') { openPuzzle(); return; }
  if (!date) { showEmpty(t('empty.soon')); return; }
  const want = date;
  day = null;
  let d;
  try {
    d = await opened(await getJson(`puzzles/${want}.json`), 'day', want);
  } catch { if (date === want) showEmpty(t('empty.fail')); return; }
  if (date !== want) return;                 // they moved to another day meanwhile
  day = d;
  openPuzzle();
}

function showEmpty(msg) {
  stopClock();
  $('play').hidden = true;
  if ($('twist')) $('twist').hidden = true;
  $('empty').hidden = false;
  $('empty').textContent = msg;
}

// Show the puzzle for the current mode, size, level and date. A deck puzzle
// (from deck.js) is passed in; deck mode with none shows just the deck panel.
function openPuzzle(deckPuzzle = null) {
  stopClock();
  document.body.dataset.mode = settings.mode;
  deck.show(settings.mode === 'deck');
  let p;
  if (settings.mode === 'deck') {
    p = deckPuzzle || deck.current();
    if (!p) { renderBar(); pz = null; renderTwist(); $('play').hidden = true; $('empty').hidden = true; $('words-sec').hidden = true; $('stats').textContent = ''; return; }
  } else {
    if (!day || !day.puzzles) { renderBar(); if (date) openDay(); else showEmpty(t('empty.soon')); return; }
    p = day.puzzles.find((x) => x.size === settings.size && x.level === settings.level && (x.mode || 'kana') === settings.mode);
    if (!p) { renderBar(); showEmpty(t('empty.level', { level: LEVEL_NAME(settings.level) })); return; }
  }
  const key = p.keyObj || decodeKey(p.key);
  pz = { ...p, key, cells: [], mode: p.mode || 'kana' };
  // Cells: answer letter, number, the entries through it, keyword label
  for (let r = 0; r < p.height; r++) {
    for (let c = 0; c < p.width; c++) pz.cells.push({ r, c, black: p.grid[r][c] === '#', answer: key.rows[r][c], num: null, across: null, down: null, kw: null });
  }
  pz.entries = p.clues.map((cl) => {
    const k = key.entries.find((e) => e.num === cl.num && e.dir === cl.dir) || {};
    const cells = Array.from({ length: cl.len }, (_, i) => (cl.dir === 'across' ? [cl.row, cl.col + i] : [cl.row + i, cl.col]));
    return { ...cl, ...k, clue: cl.clue, cells, id: `${cl.num}${cl.dir[0]}` };
  });
  pz.entries.forEach((e) => {
    cell(e.row, e.col).num = e.num;
    e.cells.forEach(([r, c]) => { cell(r, c)[e.dir] = e; });
  });
  if (p.keyword) p.keyword.cells.forEach(([r, c], i) => { cell(r, c).kw = LETTERS[i]; });
  setTwist(p.twist);
  pz.tilePool = tilePool();

  st = store.progress[p.id] = store.progress[p.id] || { cells: {}, wrong: {}, revealed: {}, time: 0, done: false };
  st.cells = st.cells || {}; st.wrong = st.wrong || {}; st.revealed = st.revealed || {}; st.fixed = st.fixed || {}; st.words = st.words || {};
  const first = pz.entries.find((e) => e.dir === 'across') || pz.entries[0];
  cur = { r: first.row, c: first.col, dir: first.dir };
  romajiTail = '';

  $('play').hidden = false;
  $('empty').hidden = true;
  document.body.dataset.size = p.size;
  document.body.dataset.level = p.level;
  renderBar();
  renderTwist();
  buildKeys();
  renderGrid();
  renderClues();
  renderWords();
  renderStats();
  select(cur.r, cur.c, cur.dir);
  if (!st.done) startClock();
  else $('timer').textContent = fmtTime(st.time);
  if (!coarse) $('ime').focus({ preventScroll: true });
}

const cell = (r, c) => pz.cells[r * pz.width + c];

// ---------------------------------------------------------------- twists (docs/crossword.md, "Twists")
// pictures: x.pic on a square, e.pic on the two entries through it. same: x.mark, and x.mates, the
// squares that hold the same kana, itself included
function setTwist(tw) {
  if (!tw) return;
  if (tw.kind === 'pictures') {
    tw.squares.forEach(({ at: [r, c] }) => { const x = cell(r, c); const e = [x.across, x.down].find((y) => y && y.pic); if (e) x.pic = e.pic.id; });
  } else if (tw.kind === 'same') {
    Object.entries(tw.marks).forEach(([mark, cells]) => {
      const mates = cells.map(([r, c]) => cell(r, c));
      mates.forEach((x) => { x.mark = mark; x.mates = mates; });
    });
  }
}
const matesOf = (x) => x.mates || [x];
// What a picture shows, for screen readers
let picNames = null;
const picName = (id) => { const n = picNames && picNames[id]; return n ? n[lang() === 'ja' ? 'ja' : 'en'] : ''; };
function renderTwist() {
  let el = $('twist');
  if (!el) { el = h('p', { class: 'cw-twist', id: 'twist' }); $('theme').after(el); }
  const tw = pz && settings.mode !== 'deck' ? pz.twist : null;
  el.hidden = !tw || !['pictures', 'same'].includes(tw.kind);
  if (el.hidden) return;
  const d = tw.kind === 'same' ? (Object.keys(tw.marks).length > 1 ? 'twist.same.d2' : 'twist.same.d') : 'twist.pictures.d';
  fill(el, h('strong', {}, `${t('twist')} · ${t(`twist.${tw.kind}`)}`), ' ', h('span', {}, t(d)));
  if (tw.kind === 'pictures' && !picNames) {
    getJson('pictures.json').then((f) => { picNames = f.pictures; if (pz && pz.twist) { pz.cells.forEach(nameCell); renderClues(); select(cur.r, cur.c, cur.dir); } }).catch(() => { /* the nudges say enough */ });
  }
}
const cellName = (x) => `${t('cell', { num: x.num, r: x.r + 1, c: x.c + 1 })}${x.mark ? t(`cell.${x.mark}`) : x.pic && picName(x.pic) ? t('cell.pic', { what: picName(x.pic) }) : ''}`;
function nameCell(x) { if (x.el) x.el.setAttribute('aria-label', cellName(x)); }

// A clue as it's shown: words, or for a picture clue the drawing with its nudge (and the words, once asked for)
function clueNodes(e) {
  if (!e.pic || !pz.twist) return [clueFor(e)];
  const l = pickLang();
  const words = st.words[e.id] || st.done;
  return [drawing(e.pic.id, 'is-inline'), picName(e.pic.id) ? h('span', { class: 'cw-sr', lang: lang() }, t('pic.of', { what: picName(e.pic.id) })) : null,
    e.pic[l] || e.pic.en, words ? h('span', { class: 'cw-pic-words' }, ` (${clueFor(e)})`) : null].filter(Boolean);
}
// The button under the clue bar that gives a picture clue in words
function renderWordsButton(e) {
  let b = $('clue-words');
  if (!b) {
    b = h('button', { type: 'button', class: 'cw-words-btn', id: 'clue-words', onclick: () => {
      st.words[entryAt(cur.r, cur.c, cur.dir).id] = 1;
      save();
      renderClues();
      select(cur.r, cur.c, cur.dir);
      if (!coarse) $('ime').focus({ preventScroll: true });
    } });
    $('clue-bar').after(b);
  }
  b.textContent = t('pic.words');
  b.hidden = !e.pic || !pz.twist || st.done || Boolean(st.words[e.id]);
}

// Clues: Settings pick the language (auto = the level's own: Japanese for Mixed) and the
// style (fun hint or plain definition). Clues without versions (older days, deck puzzles) show as written.
const levelLang = () => (pz.level === 'mixed' ? 'ja' : 'en');
const pickLang = () => (settings.clueLang === 'en' || settings.clueLang === 'ja' ? settings.clueLang : levelLang());
const clueLang = (e) => (e && e.alt ? pickLang() : levelLang());
const val = (r, c) => st.cells[`${r},${c}`] || '';
const kanjiMode = () => Boolean(pz && pz.mode === 'kanji');
const isKanji = (ch) => /[\u3400-\u9fff\uf900-\ufaff々]/.test(ch);
// What a typed character becomes in a square (null: it doesn't go in one)
const toCell = (ch) => (kanjiMode() ? (isKanji(ch) ? ch : null) : ch === 'ー' ? 'ー' : gridKana(ch));
const statsKey = () => `${pz.mode === 'kanji' ? 'kanji-' : ''}${pz.level}-${pz.size}`;

// ---------------------------------------------------------------- top bar
function renderBar() {
  const deckMode = settings.mode === 'deck';
  document.querySelectorAll('#mode-seg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === settings.mode)));
  document.querySelectorAll('#size-seg button').forEach((b) => {
    b.setAttribute('aria-checked', String(b.dataset.size === settings.size));
    b.querySelector('.cw-seg-sub').textContent = (SIZE_SUB[settings.mode] || SIZE_SUB.kana)[b.dataset.size];
  });
  ['size-seg', 'level-wrap', 'date-nav'].forEach((id) => { $(id).hidden = deckMode; });
  document.querySelector('.cw-bar').hidden = deckMode;
  if (deckMode) { $('theme').hidden = true; $('streak').hidden = true; return; }
  renderStreak();
  $('level').value = settings.level;
  const today = localDate();
  fill($('date-label'), CAL_ICON(), h('span', {}, date ? (date === today ? t('today', { date: fmtDate(date, false) }) : fmtDate(date)) : ''));
  // The day's loose theme (days before Oct 6, 2026 don't have one)
  const th = day && day.date === date ? day.theme : null;
  $('theme').hidden = !th;
  if (th) {
    const ja = lang() === 'ja';
    $('theme-k').textContent = t(date === today ? 'themeToday' : 'themeDay');
    $('theme-name').textContent = ja ? th.ja : th.en;
    $('theme-name').lang = ja ? 'ja' : 'en';
    $('theme-ja').textContent = ja ? th.en : th.ja;
    $('theme-ja').lang = ja ? 'en' : 'ja';
  }
  const i = dates.indexOf(date);
  $('date-prev').disabled = i <= 0;
  $('date-next').disabled = i < 0 || i >= dates.length - 1 || dates[i + 1] > today;
}

function wireControls() {
  document.querySelectorAll('#size-seg button').forEach((b) => b.addEventListener('click', () => { settings.size = b.dataset.size; save(); openPuzzle(); }));
  document.querySelectorAll('#mode-seg button').forEach((b) => b.addEventListener('click', () => {
    if (settings.mode === b.dataset.mode) return;
    settings.mode = b.dataset.mode;
    save();
    if (settings.mode !== 'deck' && !day && date) openDay(); else openPuzzle();
  }));
  $('level').addEventListener('change', (e) => { settings.level = e.target.value; save(); openPuzzle(); });
  // Inside the Activity the address keeps Discord's query (frame_id…), so the day isn't put in it
  const go = (d) => { date = d; if (!ACTIVITY) history.replaceState(null, '', d === localDate() ? location.pathname : `?date=${d}`); openDay(); };
  $('date-prev').addEventListener('click', () => { const i = dates.indexOf(date); if (i > 0) go(dates[i - 1]); });
  $('date-next').addEventListener('click', () => { const i = dates.indexOf(date); if (i < dates.length - 1) go(dates[i + 1]); });
  $('date-label').addEventListener('click', () => openDates(go));
  $('timer').addEventListener('click', () => { if (st && !st.done) pause(); });
  $('resume').addEventListener('click', resume);
  $('clue-prev').addEventListener('click', () => nextEntry(-1));
  $('clue-next').addEventListener('click', () => nextEntry(1));
  $('clue-text').addEventListener('click', () => toggleDir());
  document.querySelectorAll('[data-check]').forEach((b) => b.addEventListener('click', () => { check(b.dataset.check); b.closest('details').open = false; }));
  document.querySelectorAll('[data-reveal]').forEach((b) => b.addEventListener('click', () => { reveal(b.dataset.reveal); b.closest('details').open = false; }));
  $('autocheck').checked = Boolean(settings.autocheck);
  $('autocheck').addEventListener('change', (e) => { settings.autocheck = e.target.checked; save(); if (settings.autocheck) check('puzzle'); });
  document.addEventListener('click', (e) => document.querySelectorAll('.cw-menu[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }));
  $('done-close').addEventListener('click', () => { $('done').hidden = true; });
  $('done-share').addEventListener('click', () => share(true));
  $('done-copy').addEventListener('click', () => share(false));
  // Typing
  const ime = $('ime');
  ime.addEventListener('keydown', onKey);
  // Japanese IME: show the word being composed in the squares, then fill
  // them when it's committed (Enter). Kanji can't go in a square.
  ime.addEventListener('compositionstart', () => { placeIme(); });
  ime.addEventListener('compositionupdate', (e) => showComposition(e.data || ''));
  ime.addEventListener('compositionend', (e) => {
    showComposition('');
    composedAt = Date.now();
    const text = e.data || '';
    if (kanjiMode()) { if (text && ![...text].some(isKanji)) toast(t('ime.convert')); } else if (/[^ぁ-ゖァ-ヺー・\s]/.test(text) && !/^[a-z']+$/i.test(text)) toast(t('ime.kanji'));
    typeText(text);
    ime.value = '';
  });
  ime.addEventListener('input', (e) => {
    if (e.isComposing) return;
    if (Date.now() - composedAt < 80) { ime.value = ''; return; }     // Safari repeats the committed text
    if (ime.value) { typeText(ime.value); ime.value = ''; }
  });
  document.addEventListener('keydown', (e) => {
    if (e.target === ime || e.target.closest('input, select, textarea, details, button') || !pz || $('play').hidden) return;
    if (!$('done').hidden || document.querySelector('.cw-browse') || !$('settings').hidden) return;
    onKey(e);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopClock(); else if (pz && !st.done && $('paused').hidden) startClock(); });
}

// ---------------------------------------------------------------- settings
function wireSettings() {
  const sheet = $('settings');
  const close = () => { sheet.hidden = true; if (pz && !st.done && $('paused').hidden) startClock(); };
  $('btn-settings').addEventListener('click', () => { stopClock(); sheet.hidden = false; });
  $('settings-close').addEventListener('click', close);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) close(); });
  sheet.querySelectorAll('[data-lang-seg] button').forEach((b) => b.addEventListener('click', () => { setLang(b.dataset.lang); relabel(); }));
  [['opt-romaji', 'romaji'], ['opt-noassist', 'noassist'], ['opt-words', 'words'], ['opt-readings', 'readings'], ['opt-backInto', 'backInto'], ['opt-skipFilled', 'skipFilled'], ['opt-jumpBack', 'jumpBack'], ['opt-nextClue', 'nextClue'], ['opt-showTimer', 'showTimer']].forEach(([id, k]) => {
    $(id).checked = Boolean(settings[k]);
    $(id).addEventListener('change', (e) => {
      settings[k] = e.target.checked;
      save();
      if (k === 'romaji') $('keys').classList.toggle('show-romaji', settings.romaji);
      if (k === 'noassist') applyAssist();
      if (k === 'words' && pz) { renderWords(); }
      if (k === 'showTimer') applyTimer();
      if (k === 'readings' && pz) { renderClues(); if (cur) select(cur.r, cur.c, cur.dir); }
    });
  });
  ['arrowMove', 'spaceClear', 'clueLang', 'clueStyle'].forEach((k) => {
    const bool = typeof TYPING_DEFAULTS[k] === 'boolean';
    document.querySelectorAll(`input[name="opt-${k}"]`).forEach((r) => {
      r.checked = r.value === (bool ? (settings[k] ? '1' : '0') : settings[k]);
      r.addEventListener('change', () => {
        settings[k] = bool ? r.value === '1' : r.value;
        save();
        if ((k === 'clueLang' || k === 'clueStyle') && pz) { renderClues(); renderWords(); if (cur) select(cur.r, cur.c, cur.dir); }
      });
    });
  });
  applyAssist();
  applyTimer();
  drawBoard = mountBoardSettings($('board-set'), { head: 'cw-set-head', toggle: 'cw-toggle', button: 'btn' });
}
let drawBoard = null;
function applyAssist() { $('play').classList.toggle('no-assist', Boolean(settings.noassist)); }

// Language switch: redraw everything that has text in it (progress is untouched)
// The tab title and description follow the page language (search engines read the English in the HTML)
function setMeta() {
  document.title = t('meta.title');
  const d = document.querySelector('meta[name="description"]');
  if (d) d.setAttribute('content', t('meta.desc'));
}

function relabel() {
  t.apply();
  setMeta();
  renderAccount();
  buildKeys();
  if (!ACTIVITY) { mountSupport(); mountAds(); }
  if (drawBoard) drawBoard();
  deck.relabel();
  if (!pz) { if (date) renderBar(); return; }
  renderBar();
  renderTwist();
  renderGrid();
  renderClues();
  renderWords();
  renderStats();
  select(cur.r, cur.c, cur.dir);
}

// Who's signed in, on every tab, with Sign out (or a way to sign in)
let canSignIn = false;
plusInfo().then((i) => { canSignIn = Boolean(i && (i.google || i.email)); renderAccount(); }).catch(() => {});
function renderAccount() {
  const bar = $('account-bar');
  if (ACTIVITY) { bar.hidden = false; fill(bar, h('span', { class: 'cw-acct-email' }, ACTIVITY.name)); return; }
  const u = currentUser();
  if (!u && !canSignIn) { bar.hidden = true; return; }
  bar.hidden = false;
  if (!u) {
    fill(bar, h('button', { type: 'button', class: 'btn cw-acct-in', onclick: () => document.dispatchEvent(new CustomEvent('crossword:signin')) }, t('acct.signIn')));
    return;
  }
  fill(bar, h('span', { class: 'cw-acct-email', title: t('acct.as', { email: u.email }) }, u.email),
    u.member ? h('span', { class: 'cw-acct-badge' }, h('span', { lang: 'ja', 'aria-hidden': 'true' }, '援'), ' ', t('supporter')) : null,
    h('button', { type: 'button', class: 'btn-link', onclick: async () => { await flush(); await logout(); renderAccount(); } }, t('acct.out')));
}

// While any popup is open (settings, past puzzles, solved, Stripe's form), the page
// behind it stays put, so a swipe scrolls the popup instead
function syncScrollLock() {
  const open = [...document.querySelectorAll('.cw-overlay')].some((o) => !o.hidden && o.isConnected);
  document.documentElement.classList.toggle('cw-lock', open);
}
new MutationObserver(syncScrollLock).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });

// A small calendar so it's clear the date opens the calendar/list of past puzzles
const CAL_ICON = () => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'cw-cal-icon'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<rect x="3.5" y="5" width="17" height="15.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="7" y="13" width="3" height="3" rx=".5" fill="currentColor"/>';
  return svg;
};

function openDates(go) {
  const today = localDate();
  openBrowse({
    title: t('pastTitle'),
    start: date,
    items: dates.filter((d) => d <= today).map((d) => {
      const done = ['mini', 'daily'].filter((s) => (store.progress[`${d}${settings.mode === 'kanji' ? '-kanji' : ''}-${settings.level}-${s}`] || {}).done);
      return { date: d, label: fmtDate(d), sub: done.map((s) => `${SIZE_NAME(s)} ✓`).join(' · '), done: done.length === 2, some: done.length > 0, current: d === date };
    }),
    onPick: (x) => go(x.date),
  });
}

// ---------------------------------------------------------------- grid
function renderGrid() {
  const g = $('grid');
  g.style.setProperty('--n', pz.width);
  g.classList.toggle('is-free', Boolean(pz.free));
  g.classList.toggle('is-kanji', kanjiMode());
  g.replaceChildren(...pz.cells.map((x) => {
    if (x.black) return h('div', { class: 'cw-cell is-black', 'aria-hidden': 'true' });
    const el = h('div', {
      class: `cw-cell${x.kw ? ' is-kw' : ''}${x.mark || x.pic ? ' is-twist' : ''}`, role: 'gridcell', 'data-r': x.r, 'data-c': x.c,
      'aria-label': cellName(x),
      onclick: () => {
        const same = cur.r === x.r && cur.c === x.c;
        select(x.r, x.c, same ? otherDir(x) : (x[cur.dir] ? cur.dir : otherDir(x)));
        if (!coarse) $('ime').focus({ preventScroll: true });
      },
    },
    x.num ? h('span', { class: 'cw-num' }, x.num) : null,
    x.pic ? drawing(x.pic, 'cw-sym') : x.mark ? h('span', { class: 'cw-sym', 'aria-hidden': 'true' }, x.mark) : null,
    h('span', { class: 'cw-letter', lang: 'ja' }),
    x.kw ? h('span', { class: 'cw-kw' }, x.kw) : null);
    x.el = el;
    return el;
  }));
  pz.cells.forEach((x) => { if (!x.black) paintCell(x); });
}

function paintCell(x) {
  const k = `${x.r},${x.c}`;
  x.el.querySelector('.cw-letter').textContent = st.cells[k] || '';
  x.el.classList.toggle('is-wrong', Boolean(st.wrong[k]));
  x.el.classList.toggle('is-revealed', Boolean(st.revealed[k]));
  x.el.classList.toggle('is-done', st.done);
  if (x.mark || x.pic) x.el.classList.toggle('is-filled', Boolean(st.cells[k]));
}

const otherDir = (x) => (cur.dir === 'across' ? (x.down ? 'down' : 'across') : (x.across ? 'across' : 'down'));
const entryAt = (r, c, dir) => cell(r, c)[dir] || cell(r, c)[dir === 'across' ? 'down' : 'across'];

function select(r, c, dir) {
  const x = cell(r, c);
  if (!x || x.black) return;
  if (!x[dir]) dir = dir === 'across' ? 'down' : 'across';
  cur = { r, c, dir };
  romajiTail = '';
  const e = x[dir];
  const cross = x[dir === 'across' ? 'down' : 'across'];
  pz.cells.forEach((y) => {
    if (y.black) return;
    y.el.classList.toggle('is-cur', y === x);
    y.el.classList.toggle('is-word', y[dir] === e);
    if (y.mates) y.el.classList.toggle('is-mate', y !== x && y.mates === x.mates);
    y.el.querySelector('.cw-letter').dataset.tail = '';
  });
  placeIme();
  if (kanjiMode()) buildTiles(e);
  // Clue bar and list
  $('clue-text').replaceChildren(h('strong', {}, t('clueId', e)), ' ', h('span', { lang: clueLang(e) }, clueNodes(e)), h('span', { class: 'cw-len' }, ` (${e.len})`));
  renderWordsButton(e);
  document.querySelectorAll('.cw-clue-list li').forEach((li) => {
    li.classList.toggle('is-cur', li.dataset.id === e.id);
    li.classList.toggle('is-cross', Boolean(cross) && li.dataset.id === cross.id);
  });
  const li = document.querySelector(`.cw-clue-list li[data-id="${e.id}"]`);
  if (li && !coarse) li.scrollIntoView({ block: 'nearest' });
}

function toggleDir() {
  const x = cell(cur.r, cur.c);
  const d = cur.dir === 'across' ? 'down' : 'across';
  if (x[d]) select(cur.r, cur.c, d);
}

// ---------------------------------------------------------------- clues
function renderClues() {
  for (const dir of ['across', 'down']) {
    $(`clues-${dir}`).replaceChildren(...pz.entries.filter((e) => e.dir === dir).map((e) => h('li', {
      'data-id': e.id, onclick: () => { const [r, c] = firstEmpty(e); select(r, c, dir); if (!coarse) $('ime').focus({ preventScroll: true }); },
    }, h('span', { class: 'cw-clue-num' }, e.num), h('span', { class: 'cw-clue-body', lang: clueLang(e) }, clueNodes(e), h('span', { class: 'cw-len' }, ` (${e.len})`)))));
  }
  markFilledClues();
}

function markFilledClues() {
  pz.entries.forEach((e) => {
    const li = document.querySelector(`.cw-clue-list li[data-id="${e.id}"]`);
    if (li) li.classList.toggle('is-filled', e.cells.every(([r, c]) => val(r, c)));
  });
}

const firstEmpty = (e) => e.cells.find(([r, c]) => !val(r, c)) || e.cells[0];

function nextEntry(step) {
  const list = [...pz.entries.filter((e) => e.dir === 'across'), ...pz.entries.filter((e) => e.dir === 'down')];
  const e = entryAt(cur.r, cur.c, cur.dir);
  let i = list.indexOf(e);
  for (let n = 0; n < list.length; n++) {
    i = (i + step + list.length) % list.length;
    if (st.done || list[i].cells.some(([r, c]) => !val(r, c)) || n === list.length - 1) break;
  }
  const t = list[i];
  const [r, c] = firstEmpty(t);
  select(r, c, t.dir);
}

// Kanji clues are "meaning · reading", and the reading gives most of the answer away,
// so it's hidden unless the player turns it on in Settings. Mixed is the exception:
// there the reading is the whole clue (write it in kanji, like a 書き取り test).
const READING_TAIL = / · [\u3040-\u30ffー・]+$/;
function shownClue(c) {
  if (!pz || pz.mode !== 'kanji' || pz.level === 'mixed' || settings.readings) return c;
  return String(c).replace(READING_TAIL, '');
}
function clueFor(e) {
  const a = e.alt && e.alt[pickLang()];
  const text = a && (a[settings.clueStyle === 'def' ? 'def' : 'fun'] || a.fun || a.def);
  if (!text) return shownClue(e.clue);
  // Kanji: the reading only when asked for (Mixed always has it: there it's the main hint)
  return pz.mode === 'kanji' && e.reading && (settings.readings || pz.level === 'mixed') ? `${text} · ${e.reading}` : text;
}


// ---------------------------------------------------------------- typing
function onKey(e) {
  // keyCode 229: a key the IME is handling (Safari sends the committing Enter this way)
  if (e.isComposing || e.key === 'Process' || e.keyCode === 229) return;
  if (e.key === 'Enter' && Date.now() - composedAt < 80) return;
  const k = e.key;
  const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[k];
  if (move) {
    e.preventDefault();
    const dir = move[0] ? 'down' : 'across';
    if (cur.dir !== dir && cell(cur.r, cur.c)[dir]) { select(cur.r, cur.c, dir); if (!settings.arrowMove) return; }
    step(move[0], move[1]);
    return;
  }
  if (k === 'Tab' || k === 'Enter') { e.preventDefault(); nextEntry(e.shiftKey ? -1 : 1); return; }
  if (k === ' ') { e.preventDefault(); if (settings.spaceClear) { romajiTail = ''; if (!st.done) { setCell(cur.r, cur.c, ''); nextSquare(); } } else toggleDir(); return; }
  if (k === 'Backspace') { e.preventDefault(); if (romajiTail) { romajiTail = romajiTail.slice(0, -1); showTail(); } else backspace(); return; }
  if (k === 'Delete') { e.preventDefault(); setCell(cur.r, cur.c, ''); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (kanjiMode()) {
    // Kanji come from the IME (compositionend) or the tiles; plain letters can't make them
    if (/^[a-z'\-]$/i.test(k)) { e.preventDefault(); if (!pz.typeHint) { pz.typeHint = true; toast(t('kanji.type')); } }
    else if (k.length === 1 && isKanji(k)) { e.preventDefault(); typeText(k); }
    return;
  }
  if (k === '-' || k === 'ー') { e.preventDefault(); romajiTail = ''; put('ー'); return; }
  if (/^[a-z']$/i.test(k)) {
    e.preventDefault();
    const conv = toHiragana(romajiTail + k.toLowerCase());
    const m = conv.match(/^([^a-z']*)([a-z']*)$/);
    romajiTail = m ? m[2] : '';
    if (m && m[1]) typeText(m[1], { keepTail: true });
    showTail();
    return;
  }
  if (k.length === 1 && /[ぁ-ゖァ-ヶー]/.test(k)) { e.preventDefault(); typeText(k); }
}

// The hidden input sits on the current square so the IME's candidate list opens next to it
function placeIme() {
  const x = pz && cell(cur.r, cur.c);
  if (!x || !x.el) return;
  const r = x.el.getBoundingClientRect();
  Object.assign($('ime').style, { left: `${r.left}px`, top: `${r.bottom}px` });
}

let composedAt = 0;
let previewCells = [];
function showComposition(text) {
  previewCells.forEach((x) => { x.el.classList.remove('is-preview'); x.el.querySelector('.cw-letter').dataset.tail = ''; paintCell(x); });
  previewCells = [];
  if (!text || !pz || st.done) { showTail(); return; }
  // Kana so far (each in its own square from the cursor on), then any romaji still being typed
  const m = text.match(/^([^a-z']*)([a-z']*)$/i) || ['', text, ''];
  const kana = [...m[1]].map((ch) => (kanjiMode() ? ch : ch === 'ー' ? 'ー' : gridKana(ch))).filter(Boolean);
  const e = entryAt(cur.r, cur.c, cur.dir);
  const i = e.cells.findIndex(([r, c]) => r === cur.r && c === cur.c);
  const cells = e.cells.slice(i).map(([r, c]) => cell(r, c));
  kana.slice(0, cells.length).forEach((k, j) => {
    const x = cells[j];
    x.el.querySelector('.cw-letter').textContent = k;
    x.el.classList.add('is-preview');
    previewCells.push(x);
  });
  const next = cells[kana.length];
  if (next && m[2]) { next.el.querySelector('.cw-letter').dataset.tail = m[2]; next.el.classList.add('is-preview'); previewCells.push(next); }
}

function showTail() {
  const x = cell(cur.r, cur.c);
  x.el.querySelector('.cw-letter').dataset.tail = romajiTail;
}

function typeText(text, { keepTail = false } = {}) {
  if (!keepTail) romajiTail = '';
  for (const ch of text) {
    const g = toCell(ch);
    if (g) put(g);
  }
  showTail();
}

// Same kana: one square fills its mates, and the cursor hops over them. Someone typing the whole word
// still types the hopped kana, so that letter is let go instead of landing in the next square.
let hopped = null;            // { at: 'r,c' where the cursor landed, kana: [the ones passed] }
function put(ch) {
  if (st.done) return;
  const here = `${cur.r},${cur.c}`;
  if (hopped && hopped.at === here && hopped.kana[0] === ch && !cell(cur.r, cur.c).mark) { hopped.kana.shift(); return; }
  const from = cell(cur.r, cur.c), e = entryAt(cur.r, cur.c, cur.dir);
  setCell(cur.r, cur.c, ch);
  if (st.done) return;
  advance();
  hopped = null;
  if (pz.twist && pz.twist.kind === 'same') {
    const i = e.cells.findIndex(([r, c]) => r === from.r && c === from.c);
    const j = e.cells.findIndex(([r, c]) => r === cur.r && c === cur.c);
    const passed = e.cells.slice(i + 1, j > i ? j : undefined).map(([r, c]) => cell(r, c));
    const kana = [];
    for (const x of passed) { if (!x.mark || !val(x.r, x.c)) break; kana.push(val(x.r, x.c)); }
    if (kana.length) hopped = { at: `${cur.r},${cur.c}`, kana };
  }
}

function setCell(r, c, ch) {
  if (st.revealed[`${r},${c}`] && st.done) return;
  // (on a same-kana puzzle, every square with this mark)
  matesOf(cell(r, c)).forEach((x) => {
    const k = `${x.r},${x.c}`;
    if (ch) st.cells[k] = ch; else delete st.cells[k];
    delete st.wrong[k];
    if (settings.autocheck && ch && ch !== x.answer) { st.wrong[k] = 1; st.fixed[k] = 1; }
    paintCell(x);
  });
  markFilledClues();
  save();
  checkSolved();
}

function advance() {
  const e = entryAt(cur.r, cur.c, cur.dir);
  const i = e.cells.findIndex(([r, c]) => r === cur.r && c === cur.c);
  const rest = e.cells.slice(i + 1);
  const empty = ([r, c]) => !val(r, c);
  if (rest.length) {
    if (!settings.skipFilled) { moveTo(rest[0][0], rest[0][1]); return; }
    const nextEmpty = rest.find(empty);
    if (nextEmpty) { moveTo(nextEmpty[0], nextEmpty[1]); return; }
  }
  // End of the word (or nothing empty after this square)
  const earlier = settings.jumpBack && e.cells.find(empty);
  if (earlier) { moveTo(earlier[0], earlier[1]); return; }
  if (settings.nextClue && !st.done && !rest.length) { nextEntry(1); return; }
  if (rest.length) moveTo(rest[0][0], rest[0][1]);
}

// One square on in the word, whatever is in it (spacebar "clear and move on")
function nextSquare() {
  const e = entryAt(cur.r, cur.c, cur.dir);
  const i = e.cells.findIndex(([r, c]) => r === cur.r && c === cur.c);
  const n = e.cells[i + 1];
  if (n) moveTo(n[0], n[1]);
}

function moveTo(r, c) {
  cur.r = r; cur.c = c;
  select(r, c, cur.dir);
}

function step(dr, dc) {
  let r = cur.r + dr, c = cur.c + dc;
  while (r >= 0 && c >= 0 && r < pz.height && c < pz.width) {
    if (!cell(r, c).black) { select(r, c, cur.dir); return; }
    r += dr; c += dc;
  }
}

function backspace() {
  if (val(cur.r, cur.c)) { setCell(cur.r, cur.c, ''); return; }
  const e = entryAt(cur.r, cur.c, cur.dir);
  const i = e.cells.findIndex(([r, c]) => r === cur.r && c === cur.c);
  if (i > 0) { const [r, c] = e.cells[i - 1]; moveTo(r, c); setCell(r, c, ''); return; }
  if (!settings.backInto) return;
  // From the first square: the end of the previous word, in clue order
  const list = [...pz.entries.filter((x) => x.dir === 'across'), ...pz.entries.filter((x) => x.dir === 'down')];
  const prev = list[(list.indexOf(e) - 1 + list.length) % list.length];
  const [r, c] = prev.cells[prev.cells.length - 1];
  select(r, c, prev.dir);
  setCell(r, c, '');
}


// Dakuten key: changes this square, or the one just typed
function dakuten() {
  let { r, c } = cur;
  if (!val(r, c)) {
    const e = entryAt(r, c, cur.dir);
    const i = e.cells.findIndex(([y, x]) => y === r && x === c);
    if (i > 0) [r, c] = e.cells[i - 1];
  }
  const v = val(r, c);
  if (!v) return;
  const n = cycleDakuten(v);
  if (n !== v) setCell(r, c, n);
}

// ---------------------------------------------------------------- on-screen keys
const KEY_ROWS = [
  'あかさたなはまやらわ',
  'いきしちにひみゆりを',
  'うくすつぬふむよるん',
  'えけせてねへめーれ゛',
  'おこそとのほも⌫ろ↵',
];
function buildKeys() {
  const keys = $('keys');
  keys.classList.remove('is-tiles');
  keys.setAttribute('aria-label', t('keys'));
  if (kanjiMode()) { if (pz.entries) buildTiles(entryAt(cur.r, cur.c, cur.dir)); return; }
  keys.replaceChildren(...KEY_ROWS.flatMap((row) => [...row].map((k) => h('button', {
    type: 'button', class: `cw-key${'゛⌫↵'.includes(k) ? ' is-fn' : ''}`, lang: 'ja',
    'aria-label': { '゛': t('key.daku'), '⌫': t('key.del'), '↵': t('key.next') }[k] || k,
    onpointerdown: (e) => { e.preventDefault(); },
    onclick: () => {
      if (!pz || st.done && k !== '↵') return;
      if (k === '⌫') backspace();
      else if (k === '↵') nextEntry(1);
      else if (k === '゛') dakuten();
      else put(k);
    },
  }, k === '゛' ? '゛゜' : k, '゛⌫↵ー'.includes(k) ? null : h('span', { class: 'cw-key-r' }, romaji(k))))));
  keys.classList.toggle('show-romaji', Boolean(settings.romaji));
}

// Kanji tiles: the current word's kanji mixed with a few others from the
// puzzle (and the day's other kanji puzzles), so a phone needs no IME
function tilePool() {
  const pool = new Set();
  const add = (s) => [...String(s)].forEach((ch) => { if (isKanji(ch)) pool.add(ch); });
  pz.key.entries.forEach((e) => add(e.answer));
  if (pz.mode === 'kanji' && day && !pz.deck) day.puzzles.filter((x) => x.mode === 'kanji' && x.id !== pz.id).forEach((x) => { try { decodeKey(x.key).entries.forEach((e) => add(e.answer)); } catch { /* skip */ } });
  return [...pool];
}

function buildTiles(e) {
  const keys = $('keys');
  if (!e) return;
  const rand = rng(`${pz.id}:${e.id}`);
  const answer = [...new Set(e.answer || pz.key.entries.find((x) => x.num === e.num && x.dir === e.dir).answer)];
  const others = pz.tilePool.filter((ch) => !answer.includes(ch));
  const want = Math.max(8, answer.length + 5) - answer.length;
  const picks = [];
  while (picks.length < want && others.length) picks.push(others.splice(Math.floor(rand() * others.length), 1)[0]);
  const tiles = [...answer, ...picks].map((ch) => ({ ch, k: rand() })).sort((a, b) => a.k - b.k).map((x) => x.ch);
  keys.classList.add('is-tiles');
  keys.setAttribute('aria-label', t('tiles'));
  keys.replaceChildren(
    ...tiles.map((ch) => h('button', { type: 'button', class: 'cw-key cw-tile', lang: 'ja', onpointerdown: (ev) => ev.preventDefault(), onclick: () => { if (pz && !st.done) put(ch); } }, ch)),
    h('button', { type: 'button', class: 'cw-key is-fn', 'aria-label': t('key.del'), onpointerdown: (ev) => ev.preventDefault(), onclick: () => { if (pz && !st.done) backspace(); } }, '⌫'),
    h('button', { type: 'button', class: 'cw-key is-fn', 'aria-label': t('key.next'), onpointerdown: (ev) => ev.preventDefault(), onclick: () => { if (pz) nextEntry(1); } }, '↵'));
}

// ---------------------------------------------------------------- check / reveal
function scope(what) {
  // A marked square brings its mates along: they hold the same kana
  const withMates = (cells) => [...new Set(cells.flatMap(([r, c]) => matesOf(cell(r, c))))].map((x) => [x.r, x.c]);
  if (what === 'cell') return withMates([[cur.r, cur.c]]);
  if (what === 'word') return withMates(entryAt(cur.r, cur.c, cur.dir).cells);
  return pz.cells.filter((x) => !x.black).map((x) => [x.r, x.c]);
}

// Wrong squares turn red; no message (like the NYT)
function check(what) {
  let wrong = 0;
  scope(what).forEach(([r, c]) => {
    const v = val(r, c);
    const k = `${r},${c}`;
    if (v && v !== cell(r, c).answer) { st.wrong[k] = 1; st.fixed[k] = 1; wrong++; } else delete st.wrong[k];
    paintCell(cell(r, c));
  });
  st.checked = true;
  save();
}

function reveal(what) {
  if (what === 'clear') {
    if (!confirm(t('confirm.clear'))) return;
    store.progress[pz.id] = { cells: {}, wrong: {}, revealed: {}, time: 0, done: false };
    save(true);
    openPuzzle();
    return;
  }
  scope(what).forEach(([r, c]) => {
    const k = `${r},${c}`;
    if (val(r, c) !== cell(r, c).answer) { st.cells[k] = cell(r, c).answer; st.revealed[k] = 1; }
    delete st.wrong[k];
    paintCell(cell(r, c));
  });
  markFilledClues();
  save();
  checkSolved();
}

function checkSolved() {
  if (st.done) return;
  const open = pz.cells.filter((x) => !x.black);
  if (!open.every((x) => val(x.r, x.c))) return;
  if (!open.every((x) => val(x.r, x.c) === x.answer)) { toast(t('toast.off')); return; }
  st.done = true;
  st.solvedAt = Date.now();
  trackSite('solve');
  stopClock();
  const assisted = Object.keys(st.revealed).length > 0;
  recordStats(assisted);
  save(true);
  pz.cells.forEach((x) => { if (!x.black) paintCell(x); });
  if (pz.twist) { renderClues(); renderWordsButton(entryAt(cur.r, cur.c, cur.dir)); }
  renderWords();
  renderStats();
  celebrate(assisted);
  reportBoard();
}

// The Discord leaderboard: a finished daily goes to it once, while the account has it on
// (scripts/games/board.js). Only inside the puzzle's 48 hours, the same as the streak.
// Inside the Discord Activity it also goes to the voice channel's list (ACTIVITY.finished).
function reportBoard() {
  const m = /^(\d{4}-\d{2}-\d{2})-/.exec(pz.id);
  if (pz.deck || !m) return;
  if (localDate(new Date(st.solvedAt)) > addDays(m[1], 1)) return;
  const result = { game: 'crossword', puzzleId: pz.id, seconds: Math.round(st.time), revealed: Object.keys(st.revealed).length, checked: Object.keys(st.fixed || {}).length };
  if (ACTIVITY) ACTIVITY.finished(result);
  if (st.board || !signedIn()) return;
  const done = st;
  sendResult(result).then((r) => { if (r && r.ok) { done.board = 1; save(); } });
}

function applyTimer() { $('timer').classList.toggle('is-hidden', !settings.showTimer); }

// ---------------------------------------------------------------- clock
let clock = null;
let tickFrom = 0;
function startClock() {
  stopClock();
  tickFrom = Date.now();
  clock = setInterval(() => {
    const now = Date.now();
    st.time += (now - tickFrom) / 1000;
    tickFrom = now;
    $('timer').textContent = fmtTime(st.time);
    save();
  }, 1000);
  $('timer').textContent = fmtTime(st.time);
}
function stopClock() {
  if (!clock) return;
  clearInterval(clock);
  clock = null;
  if (st) st.time += (Date.now() - tickFrom) / 1000;
}
function pause() {
  stopClock();
  $('paused').hidden = false;
  $('grid').classList.add('is-hidden');
  save();
}
function resume() {
  $('paused').hidden = true;
  $('grid').classList.remove('is-hidden');
  startClock();
  if (!coarse) $('ime').focus({ preventScroll: true });
}

// ---------------------------------------------------------------- results
function recordStats(assisted) {
  if (pz.deck) return;                       // deck puzzles aren't dated, so no streaks
  const k = statsKey();
  const s = store.stats[k] = store.stats[k] || { solved: 0, clean: 0, best: null, streak: 0, longest: 0, last: null };
  s.solved++;
  if (!assisted) {
    s.clean++;
    s.best = s.best == null ? st.time : Math.min(s.best, st.time);
  }
  // Streak: solving each day's puzzle in a row (by puzzle date)
  const prev = dates[dates.indexOf(date) - 1];
  s.streak = s.last && (s.last === prev || s.last === date) ? (s.last === date ? s.streak : s.streak + 1) : 1;
  s.last = date > (s.last || '') ? date : s.last;
  s.longest = Math.max(s.longest, s.streak);
}

function renderStats() {
  const s = pz.deck ? null : store.stats[statsKey()];
  const ds = dailyStreak(store.progress);
  $('stats').textContent = s
    ? t('stats', { level: LEVEL_NAME(pz.level), size: SIZE_NAME(pz.size), solved: s.solved, best: s.best != null ? fmtTime(s.best) : '—', streak: ds.current, longest: ds.longest })
    : '';
  renderStreak();
}

// The daily streak above the puzzle, and a nudge when yesterday's puzzle is what keeps it going
function renderStreak() {
  const el = $('streak');
  const ds = dailyStreak(store.progress);
  const yesterday = addDays(localDate(), -1);
  const canYesterday = ds.atRisk && dates.includes(yesterday) && date !== yesterday;
  if (settings.mode === 'deck' || (!ds.current && !ds.atRisk)) { el.hidden = true; return; }
  el.hidden = false;
  el.title = t('streakTitle');
  fill(el, h('strong', {}, t('streak', { n: ds.current })),
    ds.atRisk ? h('span', { class: 'cw-streak-risk' }, ' ', t('streakRisk', { n: ds.riding })) : null,
    canYesterday ? h('button', { type: 'button', class: 'btn-link', onclick: () => { date = yesterday; history.replaceState(null, '', `?date=${yesterday}`); openDay(); } }, t('playYesterday')) : null);
}

let nextTimer = null;
function celebrate(assisted) {
  const kw = pz.key.keyword;
  fill($('done-body'), 
    h('p', { class: 'cw-done-time' }, fmtTime(st.time), assisted ? h('span', { class: 'cw-muted' }, t('withReveals')) : null),
    pz.deck ? h('p', {}, `${pz.deck.line || t('deckLine', { name: pz.deck.name })} · ${SIZE_NAME(pz.size)}`)
      : h('p', {}, `${pz.mode === 'kanji' ? `${t('mode.kanji')} · ` : ''}${LEVEL_NAME(pz.level)} ${SIZE_NAME(pz.size)} · ${fmtDate(date)}`),
    kw ? h('p', { class: 'cw-done-kw' }, t('kwLine'), h('strong', { lang: 'ja' }, kw.word), ` (${kw.reading})`, settings.words ? h('span', { lang: 'en' }, ` · ${kw.meaning}`) : null) : null,
    settings.words ? h('p', { class: 'cw-muted' }, t('listed')) : null,
    !pz.deck && date === localDate() ? h('p', { class: 'cw-next', id: 'cw-next' }, t('nextIn', { time: untilMidnight() })) : null,
    !pz.deck && /^\d{4}-\d{2}-\d{2}-/.test(pz.id) ? (() => { const ds = dailyStreak(store.progress); return ds.current ? h('p', { class: 'cw-done-streak' }, ds.current === 1 ? t('doneStreak1') : t('doneStreak', { n: ds.current })) : null; })() : null);
  // One quiet line about an account or supporting the site; see plus.js for when it shows
  fill($('done-plus'), ACTIVITY ? null : supportNudge(),
    !pz.deck && /^\d{4}-\d{2}-\d{2}-/.test(pz.id) ? boardInvite({ cls: { line: 'cw-done-nudge', link: 'btn-link cw-nudge-go' } }) : null);
  clearInterval(nextTimer);
  nextTimer = setInterval(() => { const el = $('cw-next'); if (!el || $('done').hidden) { clearInterval(nextTimer); return; } el.textContent = t('nextIn', { time: untilMidnight() }); }, 1000);
  $('done').hidden = false;
  $('done-share').focus();
}

// The result as a small grid of squares, like Wordle's: how it went, never the answers.
// 🟩 right first time, 🟧 right after Check marked it wrong, 🟨 revealed, ⬛ black square
// (⬜ for the empty squares of kanji and deck puzzles, which have no black squares).
function shareText() {
  const free = pz.mode === 'kanji' || pz.deck;
  const rows = [];
  for (let r = 0; r < pz.height; r++) {
    let row = '';
    for (let c = 0; c < pz.width; c++) {
      const k = `${r},${c}`;
      row += cell(r, c).black ? (free ? '⬜' : '⬛') : st.revealed[k] ? '🟨' : st.fixed[k] ? '🟧' : '🟩';
    }
    rows.push(row);
  }
  const ds = !pz.deck && /^\d{4}-\d{2}-\d{2}-/.test(pz.id) ? dailyStreak(store.progress) : null;
  const head = t('shareHead', { mode: pz.deck ? '' : pz.mode === 'kanji' ? t('mode.kanji') : '', size: SIZE_NAME(pz.size), level: pz.deck ? pz.deck.name : LEVEL_NAME(pz.level), date: fmtDate(pz.deck ? localDate() : date) });
  const stats = [t('shareTime', { time: fmtTime(st.time) }), ds && ds.current > 1 ? t('shareStreak', { n: ds.current }) : null].filter(Boolean).join('  ');
  return `${head}\n${stats}\n${rows.join('\n')}\nhttps://www.jareddesu.com/tools/crossword/`;
}

// Share: the phone's share sheet where there is one, otherwise (and for Copy result) the clipboard
function share(sheet) {
  const text = shareText();
  const copy = () => (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(t('copied')), () => toast(text));
  if (sheet && navigator.share) {
    navigator.share({ text }).catch((e) => { if (!e || e.name !== 'AbortError') copy(); });
    return;
  }
  copy();
}

function renderWords() {
  const sec = $('words-sec');
  if (!st.done || !settings.words) { sec.hidden = true; return; }
  sec.hidden = false;
  const rows = pz.entries.slice().sort((a, b) => a.num - b.num || (a.dir === 'across' ? -1 : 1));
  $('words').replaceChildren(h('table', { class: 'cw-words' },
    h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, t('th.word')), h('th', {}, t('th.reading')), h('th', {}, t('th.meaning')), h('th', {}, t('th.clue')))),
    h('tbody', {}, rows.map((e) => h('tr', {},
      h('td', { class: 'cw-muted' }, t('clueId', e)),
      h('td', { lang: 'ja', class: 'cw-word' }, e.word),
      h('td', { lang: 'ja' }, e.reading),
      h('td', { lang: 'en' }, e.meaning),
      h('td', { class: 'cw-muted', lang: clueLang(e) }, clueFor(e)))))));
}

// ---------------------------------------------------------------- toast
let toastTimer = null;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

if (!ACTIVITY) { mountSupport(); mountAds(); }
init();
