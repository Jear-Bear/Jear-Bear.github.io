// lines.js — what まだまだたん says under its name, one line a day (Chicago's day, like the rest
// of the site). Each line comes up once before any repeats. A few dates have their own.
//
// The dashboard can replace this list; these are the ones it starts with.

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

const DATES = {
  '01-01': '今年もまだまだよろしくお願いします',
  '02-03': '豆の数より復習の数が多い',
  '02-14': '本命は辞書です',
  '02-22': '猫の日なので、復習はしにゃい',
  '03-03': 'ひな祭り。ひなあられ片手に多読中',
  '04-01': 'N1、満点でした（4月1日）',
  '07-07': '短冊に「復習が0になりますように」と書いた',
  '10-31': '仮装のテーマは「敬語が完璧な人」',
  '12-25': 'サンタさんへ。語彙力をください',
  '12-31': '年越しそばと年越し復習',
};
// The JLPT is on the first Sunday of July and December
function jlpt(day) {
  const d = new Date(`${day}T12:00:00Z`), m = d.getUTCMonth() + 1;
  if (d.getUTCDay() === 0 && d.getUTCDate() <= 7 && (m === 7 || m === 12)) return '鉛筆よし、受験票よし、実力まだまだ';
  const next = new Date(d.getTime() + 86400000);
  if (next.getUTCDay() === 0 && next.getUTCDate() <= 7 && [6, 11].includes(next.getUTCMonth())) return 'JLPTは明日。今夜は寝よう';
  return null;
}

// The same shuffle every time for the same round, so nothing has to be remembered
function shuffled(length, round) {
  let s = (round + 1) * 2654435761 >>> 0;
  const rand = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const a = Array.from({ length }, (_, i) => i);
  for (let i = length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Lines someone typed, as they can be used: no blanks, no doubles, short enough for Discord
export function cleanLines(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map((x) => (typeof x === 'string' ? x.replace(/\s+/gu, (w) => (w.includes('　') ? '　' : ' ')).trim() : '')).filter((x) => x && [...x].length <= MAX_LENGTH))];
}

// day: 'YYYY-MM-DD'. With his own list, only that list is used
export function lineFor(day, own) {
  const mine = cleanLines(own);
  if (!mine.length) { const special = jlpt(day) || DATES[day.slice(5)]; if (special) return special; }
  const list = mine.length ? mine : LINES;
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86400000), round = Math.floor(n / list.length), at = n % list.length;
  if (list.length < 3) return list[at];
  const order = shuffled(list.length, round);
  if (order[0] === shuffled(list.length, round - 1).at(-1)) [order[0], order[1]] = [order[1], order[0]];      // not the same line two days running
  return list[order[at]];
}
