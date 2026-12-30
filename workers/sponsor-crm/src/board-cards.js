// board-cards.js — the picture cards for /leaderboard and /mystats in Discord, in the site's
// colors. Drawn with board-image.js's renderer, so anything that posts to Discord can use them:
//
//   leaderboardCard({ title, period, scope, rows: [{ rank, name, avatarUrl?, pts, played }], more })
//   statsCard({ name, avatarUrl?, day, points: [{ label, pts, rank, of }], streaks: [{ label, days }],
//               levels: [{ label, level }], today: [{ label, value, pts, clean? }] })
//   → { png, alt }. alt is the same as text, for people who can't see the picture.
//
// Only what the site keeps. levels are the trainers', which reach the server only for someone who
// shares them on the site's leaderboards or their profile; everyone else gets a card without them.

import { el, txt, clip, face, render } from './board-image.js';

const W = 900;
const C = { bg: '#171512', card: '#211e1a', line: '#37322b', text: '#ece5d8', soft: '#c8bfb0', muted: '#9a9184', red: '#95483f', gold: '#e3b341', silver: '#c0c5ce', bronze: '#c98a5e', green: '#7fa65a' };
const PLACE = [C.gold, C.silver, C.bronze];
const nf = new Intl.NumberFormat('en');
const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

// ま and the red seal, like the site's icon
const mark = () => el('div', { position: 'relative', width: 58, height: 58, borderRadius: 12, background: '#f4efe4', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  txt('ま', { color: '#1f1c18', fontSize: 34, fontWeight: 700, marginTop: -4, marginLeft: -6 }),
  el('div', { position: 'absolute', right: 8, bottom: 8, width: 10, height: 10, background: C.red }));
const head = (title, sub, left) => el('div', { flexDirection: 'row', alignItems: 'center', gap: 20, marginBottom: 24 },
  left || mark(),
  el('div', { flexDirection: 'column' }, txt(title, { color: C.text, fontSize: 34, fontWeight: 700, lineHeight: 1.2 }), txt(sub, { color: C.muted, fontSize: 19, marginTop: 2 })),
  left ? el('div', { marginLeft: 'auto' }, mark()) : null);
const page = (...kids) => el('div', { flexDirection: 'column', width: W, padding: '36px 40px', background: C.bg, fontFamily: 'Noto Sans JP' }, kids);

export async function leaderboardCard({ title, period, scope, rows, more = 0 }) {
  const top = rows.slice(0, 10), most = Math.max(1, ...top.map((r) => r.pts));
  const row = (r, avatars) => el('div', { position: 'relative', flexDirection: 'row', alignItems: 'center', height: 62, borderRadius: 10, background: C.card, marginBottom: 8, padding: '0 22px 0 0', overflow: 'hidden' },
    el('div', { position: 'absolute', left: 0, bottom: 0, height: 4, width: Math.round((W - 80) * (r.pts / most)), background: PLACE[r.rank - 1] || C.line }),
    txt(String(r.rank), { width: 64, justifyContent: 'center', color: PLACE[r.rank - 1] || C.muted, fontSize: 26, fontWeight: 700 }),
    face(r, avatars, 42),
    txt(clip(r.name, 22), { color: C.text, fontSize: 23, fontWeight: 700, marginLeft: 16 }),
    txt(`${r.played} played`, { color: C.muted, fontSize: 17, marginLeft: 'auto' }),
    el('div', { width: 130, justifyContent: 'flex-end', alignItems: 'baseline', gap: 6 }, txt(nf.format(r.pts), { color: C.text, fontSize: 27, fontWeight: 700 }), txt('pts', { color: C.muted, fontSize: 16 })));
  const png = await render((avatars) => page(head(title, `${period} · ${scope}`), top.map((r) => row(r, avatars)), more ? txt(`+${more} more`, { color: C.muted, fontSize: 17, marginTop: 6 }) : null), W, top.map((r) => r.avatarUrl));
  return { png, alt: `${title}, ${period}, ${scope}. ${top.map((r) => `${r.rank}. ${r.name}, ${r.pts} points`).join('. ')}.`.slice(0, 1024) };
}

export async function statsCard({ name, avatarUrl, day, points, streaks, levels = [], today }) {
  const box = (label, value, note, color = C.text) => el('div', { flexDirection: 'column', flexGrow: 1, flexBasis: 0, background: C.card, borderRadius: 10, padding: '16px 20px' },
    txt(label, { color: C.muted, fontSize: 17 }), txt(value, { color, fontSize: 32, fontWeight: 700, lineHeight: 1.3 }), txt(note || ' ', { color: C.soft, fontSize: 16 }));
  const row = (list) => (list.length ? el('div', { flexDirection: 'row', gap: 10, marginBottom: 10 }, list) : null);
  const line = (t) => el('div', { flexDirection: 'row', alignItems: 'center', padding: '10px 0', borderTop: `1px solid ${C.line}` },
    txt(t.label, { color: C.text, fontSize: 20 }), txt(t.value, { color: t.clean ? C.gold : C.soft, fontSize: 20, fontWeight: 700, marginLeft: 'auto' }), txt(`${t.pts} pts`, { width: 90, justifyContent: 'flex-end', color: C.muted, fontSize: 17 }));
  const png = await render((avatars) => page(
    head(clip(name, 20), day, face({ name, avatarUrl }, avatars, 72)),
    row(points.map((p) => box(p.label, `${nf.format(p.pts)} pts`, p.rank ? `${p.rank} of ${p.of}` : 'No points yet'))
      .concat(streaks.map((s) => box(s.label, days(s.days), 'streak', s.days ? C.gold : C.text)))),
    row(levels.map((l) => box(l.label, `Level ${l.level}`, '', C.green))),
    el('div', { flexDirection: 'column', background: C.card, borderRadius: 10, padding: '14px 20px 6px' },
      txt('Today', { color: C.muted, fontSize: 17, marginBottom: 8 }),
      today.length ? today.map(line) : txt('Nothing finished yet today', { color: C.soft, fontSize: 20, padding: '0 0 12px' }))), W, [avatarUrl]);
  const alt = [`${name}, ${day}`, ...points.map((p) => `${p.label}: ${p.pts} points${p.rank ? `, ${p.rank} of ${p.of}` : ''}`), ...streaks.map((s) => `${s.label} streak: ${days(s.days)}`), ...levels.map((l) => `${l.label}: level ${l.level}`), ...today.map((t) => `${t.label}: ${t.value}, ${t.pts} points`)].join('. ');
  return { png, alt: `${alt}.`.slice(0, 1024) };
}
