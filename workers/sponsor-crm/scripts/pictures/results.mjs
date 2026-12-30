// results.mjs — the results card for the daily post, from the data src/board-results.js puts together.

import { draw, box, mincho, gothic, picture, clip, undrawable, C } from './draw.mjs';

const W = 1200;
const PLACE = ['#b98a1e', '#7b7f88', '#a8683d'];
const SQUARE = { c: '#5b8c3a', p: '#d9a62e', n: '#4c6cb3', a: '#d8cfbe' };
const CIRCLES = ['#b0584d', '#5b7cc7', '#6a8f3c', '#a8688c', '#b98a1e', '#8e7cc3', '#45818e', '#a8683d', '#5f9a96', '#7b7f88'];
const color = (name) => CIRCLES[[...name].reduce((h, ch) => (h * 31 + ch.codePointAt(0)) >>> 0, 0) % CIRCLES.length];

// Discord's avatars, and nothing else
async function avatars(card) {
  const urls = new Set([card.mini, card.daily].flatMap((x) => x?.rows || []).concat(card.wordle?.tiles || []).map((r) => r.avatarUrl).filter((u) => u && u.startsWith('https://cdn.discordapp.com/avatars/')));
  const out = new Map();
  await Promise.all([...urls].map(async (u) => {
    try {
      const res = await fetch(u.replace(/size=\d+/, 'size=128'));
      if (res.ok) out.set(u, `data:${res.headers.get('content-type') || 'image/png'};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`);
    } catch { /* the initial instead */ }
  }));
  return out;
}

export async function resultsPicture(card) {
  const pics = await avatars(card), known = undrawable.size;
  const png = await drawn(card, pics);
  return undrawable.size > known ? drawn(card, pics) : png;      // again, without the letters that had no font
}

async function drawn(card, pics) {
  const face = (r) => (pics.has(r.avatarUrl) ? picture(pics.get(r.avatarUrl), 72, { borderRadius: 72, flexShrink: 0 })
    : box({ width: 72, height: 72, borderRadius: 72, flexShrink: 0, background: color(r.name), alignItems: 'center', justifyContent: 'center' }, gothic([...clip(r.name, 999, 1)][0].toUpperCase(), 36, '#fff')));
  const head = (title, note) => box({ alignItems: 'baseline', justifyContent: 'space-between', borderBottom: `4px solid ${C.ink}`, paddingBottom: 10, marginTop: 44 }, mincho(title, 50, C.ink), note ? gothic(note, 34, C.muted, { fontWeight: 500 }) : null);
  const more = (n) => (n ? gothic(`+${n} more`, 34, C.muted, { fontWeight: 500, marginTop: 18 }) : null);

  const times = (title, x, note) => (x ? [head(title, note), x.rows.map((r, i) => box({ alignItems: 'center', padding: '16px 0', borderBottom: `2px solid ${C.rule}` },
    mincho(i + 1, 50, PLACE[i], { width: 60 }), face(r),
    box({ flexDirection: 'column', marginLeft: 24 }, gothic(clip(r.name, 580, 42), 42, C.ink, { lineHeight: 1.2 }), gothic(r.puzzle, 34, C.muted, { fontWeight: 500, lineHeight: 1.2 })),
    gothic(`${r.time}${r.clean ? ' ★' : ''}`, 52, r.clean ? C.gold : C.soft, { marginLeft: 'auto' }))), more(x.more)] : null);

  const squares = (rows) => { const n = Math.max(4, ...rows.map((r) => r.length)), size = n > 4 ? 26 : 29; return box({ flexDirection: 'column', gap: 5, marginTop: 14 }, rows.map((r) => box({ gap: 5 }, [...r].map((c) => box({ width: size, height: size, background: SQUARE[c] || SQUARE.a }))))); };
  const words = card.wordle && [head('Kana Wordle', 'fewest guesses first'),
    box({ flexWrap: 'wrap', gap: 20, marginTop: 26 }, card.wordle.tiles.map((r) => box({ flexDirection: 'column', alignItems: 'center', width: 250, background: C.light, border: `2px solid ${C.rule}`, padding: '22px 0 26px' },
      face(r), gothic(clip(r.name, 222, 36), 36, C.ink, { marginTop: 8 }), gothic(r.score, 36, C.blue), r.pattern.length ? squares(r.pattern) : null))), more(card.wordle.more)];

  const both = card.mini && card.daily, star = [card.mini, card.daily].some((x) => x?.rows.some((r) => r.clean)) ? '★ no reveals' : null;
  return draw(box({ width: W, flexDirection: 'column', background: C.paper, padding: '54px 70px 60px' },
    box({ alignItems: 'center', justifyContent: 'space-between' },
      box({ flexDirection: 'column' }, gothic(card.label, 44, C.blue), mincho('昨日の結果', 104, C.ink, { lineHeight: 1.2 })),
      box({ flexDirection: 'column', alignItems: 'flex-end' }, gothic(`${card.players} ${card.players === 1 ? 'player' : 'players'}`, 44, C.ink), card.streak > 1 ? gothic(`${card.streak}-day group streak`, 38, C.red, { fontWeight: 500 }) : null)),
    times(both ? 'Fastest minis' : 'Fastest crosswords', card.mini, star), times(both ? 'Fastest full crosswords' : 'Fastest crosswords', card.daily, both ? null : star), words || null), W);
}
