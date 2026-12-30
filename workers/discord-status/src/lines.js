// lines.js — what まだまだたん says under its name, one line a day (Chicago's day, like the rest
// of the site). A few dates have their own line. On every other day it's picked at random from the
// eighth of the list that has waited longest, new lines first, so with 64 lines the same one is
// never back within 57 days, and the order still changes.
//
// Nothing is saved from day to day: the days are played through again from `start`, so any day,
// past or coming, always gives the same answer. Changing the lines or the dates on the dashboard
// saves when each line was last shown and starts again from there (change()).
//
// These are the lines and dates it starts with. Change them on the dashboard, not here: a change
// here moves every day since START.

export const MAX_LENGTH = 128;                       // Discord's limit for a custom status

export const LINES = [
  'ヨコのカギをなくした',
  '「あと1話だけ」3時間目',
  '字幕を消したら迷子になった',
  '今日の復習：848枚。助けて',
  '積読は順調です',
  'まだまだ、まだまだです',
  '「は」と「が」の間で揺れている',
  '敬語モード起動中でございます',
  'カタカナ語の元の英語を推理中',
  '辞書を引いたら、その説明でまた辞書を引いた',
  'ツとシとソとンに囲まれた',
  '助詞に裏切られた',
  '漢字は書けない。でも読める。たぶん',
  '新しい単語を10個覚えて、12個忘れた',
  '復習をサボった罪で復習中',
  '五月雨を「ごがつあめ」と読んだ',
  '「生」の読み方を数えている',
  '三日坊主、本日四日目！',
  '聞き取れた！と思ったら店名だった',
  '「大丈夫です」の意味を考えて3分経過',
  '冬眠したい。でもデイリーがある',
  '独り言も日本語にしてみた',
  '「ひき」か「びき」か「ぴき」か会議中',
  '一冊だけ買うつもりで本屋に入った',
  '電子辞書に話しかけている',
  '夢の中でも字幕が欲しい',
  '推しの早口についていけない',
  'タテのカギを解いたらヨコが壊れた',
  '残り1マスが埋まらない',
  '「ぬ」と「め」は別人です',
  '「わかりました」と言ったが、わかっていない',
  '読めない漢字はとりあえず「こう」と読む',
  '麦茶を飲みながら多読中',
  '小説の1ページ目、5回目',
  '「ペラペラ」だけはペラペラ言える',
  '音読みか訓読みか、それが問題だ',
  '聞き流し中（本当に流れていった）',
  '「ちょっと…」の続きを待っている',
  '単語帳を枕にすれば覚えられる説',
  '昨日の単語さん、どちら様ですか',
  'ドラマのセリフで会話しようとして失敗',
  '自動詞が勝手に動いた',
  '「とりあえず」で一日が終わった',
  '方言が出てきて詰んだ',
  '「日本語上手ですね」と言われて落ち込み中',
  '趣味の欄に「復習」と書いた',
  '「一応」の守備範囲が広すぎる',
  '濁点を落としました。見かけた方はご連絡ください',
  '吾輩はBotである。実力はまだ無い',
  '春はあけぼの。今は復習',
  '猫の手も借りたい。漢字は書けなくていい',
  'コーヒー3杯目、単語3個目',
  '既読スルーではなく、読解中です',
  '「すみません」だけで一日乗り切った',
  '書き順は見なかったことにしてください',
  'レベル：まだまだ　経験値：+1',
  'ふりがなを振ってくれる人が好きです',
  '漢字テスト0点。のびしろ100点',
  '「曖昧」が読めた。書けるとは言っていない',
  'ひらがなで書けば画数は少ない',
  '1ページに辞書7回。新記録です',
  'かなワードル、6回目に賭けている',
  '早口言葉の1文字目で噛んだ',
  '「行けたら行く」を信じて待っている',
];

// when: 'MM-DD', 'jlpt' (the first Sunday of July and December) or 'jlpt-eve' (the day before)
export const DATES = [
  { when: 'jlpt-eve', text: 'JLPTは明日。今夜は寝よう' },
  { when: 'jlpt', text: '鉛筆よし、受験票よし、実力まだまだ' },
  { when: '01-01', text: '今年もまだまだよろしくお願いします' },
  { when: '02-03', text: '豆の数より復習の数が多い' },
  { when: '02-14', text: '本命は辞書です' },
  { when: '02-22', text: '猫の日なので、復習はしにゃい' },
  { when: '03-03', text: 'ひな祭り。ひなあられ片手に多読中' },
  { when: '04-01', text: 'N1、満点でした（4月1日）' },
  { when: '07-07', text: '短冊に「復習が0になりますように」と書いた' },
  { when: '10-31', text: '仮装のテーマは「敬語が完璧な人」' },
  { when: '12-25', text: 'サンタさんへ。語彙力をください' },
  { when: '12-31', text: '年越しそばと年越し復習' },
];
// What was shown before the first day picked this way
const START = '2026-12-31';
const SEEN = { '今日の復習：848枚。助けて': '2026-12-29', 'かなワードル、6回目に賭けている': '2026-12-30' };

const DAY = 86400000;
export const plus = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const isJlpt = (day) => { const d = new Date(`${day}T00:00:00Z`); return d.getUTCDay() === 0 && d.getUTCDate() <= 7 && [6, 11].includes(d.getUTCMonth()); };
function special(day, dates) {
  const on = (when) => dates.find((x) => x.when === when && x.on !== false)?.text;
  return (isJlpt(day) && on('jlpt')) || (isJlpt(plus(day, 1)) && on('jlpt-eve')) || on(day.slice(5)) || null;
}
// 0 to 1, always the same for the same day
function random(day) {
  let t = (Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY) * 2654435761) >>> 0;
  t = Math.imul(t ^ (t >>> 15), 1 | t); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const choice = (length) => Math.max(1, Math.floor(length / 8));
// The fewest days before the same line can come back
export const soonest = (length) => length - choice(length) + 1;

// Lines someone typed, as they can be used: no blanks, no doubles, short enough for Discord
export function cleanLines(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map((x) => (typeof x === 'string' ? x.replace(/\s+/gu, (w) => (w.includes('　') ? '　' : ' ')).trim() : '')).filter((x) => x && [...x].length <= MAX_LENGTH))];
}

export const validDate = (when) => when === 'jlpt' || when === 'jlpt-eve' || (/^\d\d-\d\d$/.test(when) && !Number.isNaN(Date.parse(`2028-${when}T00:00:00Z`)) && plus(`2028-${when}`, 0).slice(5) === when);
// Special dates someone set: one line each, first one wins
export function cleanDates(list) {
  const seen = new Set(), out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const [text] = cleanLines([x?.text]);
    if (!text || !validDate(String(x.when)) || seen.has(x.when)) continue;
    seen.add(x.when);
    out.push({ when: x.when, text, ...(x.on === false ? { on: false } : {}) });
  }
  return out;
}

// What's saved, filled in. { lines, dates }: his own, if any; { start, seen }: from change()
function full(set) {
  const mine = cleanLines(set?.lines);
  return {
    lines: mine.length ? mine : LINES, dates: Array.isArray(set?.dates) ? cleanDates(set.dates) : DATES,
    ...(set?.start && set.seen ? { start: set.start, seen: set.seen } : { start: START, seen: SEEN }),
  };
}

// Every day from the first one picked up to `last`: { day, text, special }
function play({ lines, dates, start, seen }, last) {
  const waiting = [...lines].sort((a, b) => (seen[a] || '').localeCompare(seen[b] || '')), days = [], n = choice(lines.length);      // waited longest first
  for (let day = start; day <= last; day = plus(day, 1)) {
    const own = special(day, dates);
    if (own) { days.push({ day, text: own, special: true }); continue; }
    const [text] = waiting.splice(Math.floor(random(day) * n), 1);
    waiting.push(text);
    days.push({ day, text, special: false });
  }
  return days;
}

// The lines for `count` days from `day` ('YYYY-MM-DD'), with what's saved as the row 'status'
export function linesFrom(day, count, set) {
  const s = full(set), days = play(s, plus(day, count - 1));
  return Array.from({ length: count }, (_, i) => {
    const d = plus(day, i);
    if (d >= s.start) return days.find((x) => x.day === d);
    const own = special(d, s.dates);
    return { day: d, text: own || s.lines.find((l) => s.seen[l] === d) || s.lines[0], special: Boolean(own) };
  });
}
export const lineFor = (day, set) => linesFrom(day, 1, set)[0].text;

// How alike two lines are, 0 to 1, by the pairs of characters they share
function alike(a, b) {
  const pairs = (s) => { const c = [...s]; return c.slice(1).map((x, i) => c[i] + x); };
  const x = pairs(a), y = pairs(b), n = x.length + y.length;
  return n ? (2 * x.filter((p) => { const i = y.indexOf(p); if (i >= 0) y.splice(i, 1); return i >= 0; }).length) / n : 0;
}

// New lines or dates, saved on `day`: what to keep so that nothing shown lately comes back. A line
// that was only reworded keeps its place, and today's line stays unless it was taken off
export function change(set, { lines, dates }, day) {
  const was = full(set), now = full({ lines: lines ?? set?.lines, dates: dates ?? set?.dates });
  const seen = { ...was.seen };
  for (const x of play(was, day)) if (!x.special) seen[x.text] = x.day;
  const gone = was.lines.filter((l) => !now.lines.includes(l));
  for (const l of now.lines) {
    if (was.lines.includes(l) || seen[l]) continue;
    const from = gone.map((g) => [alike(g, l), g]).sort((a, b) => b[0] - a[0])[0];
    if (from && from[0] >= 0.6) { gone.splice(gone.indexOf(from[1]), 1); if (seen[from[1]]) seen[l] = seen[from[1]]; }
  }
  const here = new Set(now.lines), kept = Object.entries(seen).sort((a, b) => b[1].localeCompare(a[1])).filter(([l], i) => here.has(l) || i < 400);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return {
    ...(same(now.lines, LINES) ? {} : { lines: now.lines }), ...(same(now.dates, DATES) ? {} : { dates: now.dates }),
    start: special(day, now.dates) || now.lines.some((l) => seen[l] === day) ? plus(day, 1) : day,
    seen: Object.fromEntries(kept),
  };
}
