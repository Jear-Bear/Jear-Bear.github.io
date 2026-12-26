// study-stats.js — the stats page of the Kana, Kanji and Nandoku trainers.
// Four questions: am I keeping up, what's coming, is it sticking, how solid is
// it. Built from the trainer's own saved data; text only, never HTML.
import { dayKey, dailyLoad, RETENTION } from './fsrs.js?v=1';

const DAY = 86400000;
const WEEKS = 18;
const AHEAD = 14;
const nf = new Intl.NumberFormat('en');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => { if (v == null || v === false) return; if (k === 'class') n.className = v; else n.setAttribute(k, v === true ? '' : v); });
  kids.flat().forEach((k) => { if (k != null && k !== '') n.append(k instanceof Node ? k : document.createTextNode(String(k))); });
  return n;
}
const noon = (t = Date.now()) => { const d = new Date(t); d.setHours(12, 0, 0, 0); return d; };
const shift = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const nice = (d) => `${WD[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
const times = (n, w) => `${nf.format(n)} ${w}${n === 1 ? '' : 's'}`;

function block([title, where], ...kids) { return el('section', { class: 'ss-block' }, el('h3', { class: 'ss-title' }, title, where ? el('small', null, where) : null), kids); }

// Point at, tap or arrow through the marks; the line under the chart says what each is
function readout(marks, line, rest) {
  const show = (m) => { marks.forEach((x) => x.classList.toggle('is-on', x === m)); line.textContent = m ? m.dataset.say : rest; };
  const box = marks[0] && marks[0].closest('.ss-plot');
  if (!box) return;
  const at = (e) => { const m = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-say]'); if (m && box.contains(m)) show(m); };
  box.addEventListener('pointermove', at);
  box.addEventListener('pointerdown', at);
  box.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') show(null); });
  box.tabIndex = 0;
  let i = marks.length;
  box.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    i = Math.max(0, Math.min(marks.length - 1, i + d));
    show(marks[i]);
  });
  box.addEventListener('blur', () => show(null));
  line.textContent = rest;
}

function heatmap(counts) {
  const today = noon();
  const start = shift(today, -((WEEKS - 1) * 7 + today.getDay()));
  const days = [];
  for (let d = start; d <= today; d = shift(d, 1)) days.push({ d, n: counts[dayKey(d.getTime())] || 0 });
  // Steps follow your own days: quarter, half and three quarters of a busy one
  const active = days.map((x) => x.n).filter(Boolean).sort((a, b) => a - b);
  const busy = active.length ? active[Math.floor((active.length - 1) * 0.9)] : 1;
  const step = (n) => (!n ? 0 : n >= busy * 0.75 ? 4 : n >= busy * 0.5 ? 3 : n >= busy * 0.25 ? 2 : 1);
  const months = el('div', { class: 'ss-months', 'aria-hidden': 'true' });
  let last = -1, lastCol = -3;
  for (let w = 0; w < WEEKS; w++) {
    const m = shift(start, w * 7).getMonth();
    if (m !== last && w - lastCol >= 3 && w < WEEKS - 1) { const s = el('span', null, MONTHS[m]); s.style.gridColumn = `${w + 1} / span 3`; months.append(s); lastCol = w; }
    last = m;
  }
  const cells = days.map(({ d, n }) => el('i', { class: `h${step(n)}`, 'data-say': `${nice(d)}: ${n ? times(n, 'answer') : 'no study'}` }));
  const total = active.reduce((a, b) => a + b, 0);
  const line = el('p', { class: 'ss-read', 'aria-live': 'polite' });
  const plot = el('div', { class: 'ss-plot ss-heat', role: 'group', 'aria-label': `Study calendar, last ${WEEKS} weeks. ${times(active.length, 'day')} studied.` }, cells);
  const legend = el('p', { class: 'ss-legend', 'aria-hidden': 'true' }, 'Less', [0, 1, 2, 3, 4].map((k) => el('i', { class: `h${k}` })), 'More');
  const box = el('div', null, months, plot, el('div', { class: 'ss-foot' }, line, legend));
  readout(cells, line, `${times(active.length, 'day')} studied, ${times(total, 'answer')}`);
  return box;
}

function forecast(items, noun) {
  const today = noon();
  const bins = Array.from({ length: AHEAD }, () => 0);
  const base = new Date(today); base.setHours(0, 0, 0, 0);
  items.forEach(({ due }) => { const i = Math.max(0, Math.floor((due - base.getTime()) / DAY + 1e-6)); if (i < AHEAD) bins[i]++; });
  const max = Math.max(1, ...bins);
  const peak = bins.indexOf(Math.max(...bins));
  const sum = bins.reduce((a, b) => a + b, 0);
  if (!sum) return el('p', { class: 'ss-empty' }, `No ${noun} due in the next two weeks. New ones will show up here once you start them.`);
  const cols = bins.map((n, i) => {
    const d = shift(today, i);
    const bar = el('b');
    bar.style.height = n ? `max(3px, ${(n / max) * 100}%)` : '0';
    return el('span', { class: `ss-col${i === 0 ? ' is-today' : ''}`, 'data-say': `${i ? nice(d) : 'Today'}: ${nf.format(n)} due` },
      el('span', { class: 'ss-colbox' }, i === 0 || (i === peak && peak > 1) ? el('em', null, nf.format(n)) : null, bar),
      el('small', null, i === 0 ? 'Today' : i % 2 ? '' : d.getDate()));
  });
  const line = el('p', { class: 'ss-read', 'aria-live': 'polite' });
  const plot = el('div', { class: 'ss-plot ss-fore', role: 'group', 'aria-label': `Reviews due over the next ${AHEAD} days, ${sum} in all.` }, cols);
  readout(cols, line, `${nf.format(sum)} over the next two weeks, about ${nf.format(Math.round(sum / AHEAD))} a day, not counting new ${noun}`);
  return el('div', null, plot, line);
}

const ENOUGH = 20;
function retention(ret, goal) {
  let ok = 0, all = 0;
  for (let i = 0; i < 30; i++) { const r = (ret || {})[dayKey(Date.now() - i * DAY)]; if (r) { ok += r[0]; all += r[1]; } }
  if (all < ENOUGH) {
    return el('p', { class: 'ss-empty' }, `Collecting data: ${all} of ${ENOUGH} answers so far. Only things you last saw on an earlier day count, because that's what tests memory.`);
  }
  const pct = Math.round((ok / all) * 100);
  const track = el('div', { class: 'ss-meter', role: 'img', 'aria-label': `${pct}% remembered${goal ? `, target ${goal}%` : ''}` }, el('span'), goal ? el('i') : null);
  track.firstChild.style.width = `${pct}%`;
  if (goal) track.lastChild.style.left = `${goal}%`;
  const gap = pct - goal;
  const note = !goal ? '' : gap > 3 ? 'Above your target. A lower target would mean fewer reviews.'
    : gap < -3 ? 'Below your target. A higher target brings things back sooner.' : 'Right on target.';
  return el('div', null,
    el('p', { class: 'ss-big' }, `${pct}%`, el('small', null, `remembered${goal ? ` · target ${goal}%` : ''}`)),
    track, el('p', { class: 'ss-read' }, `${note} From ${times(all, 'answer')} in the last 30 days.`.trim()));
}

const BANDS = [['Under a week', 7], ['1–4 weeks', 28], ['1–3 months', 90], ['3 months or more', Infinity]];
function strength(items) {
  if (!items.length) return el('p', { class: 'ss-empty' }, 'Nothing learned yet. Do a first session and it starts filling in.');
  const n = BANDS.map(() => 0);
  items.forEach(({ s }) => { n[BANDS.findIndex(([, max]) => s < max)]++; });
  const bar = el('div', { class: 'ss-stack', role: 'img', 'aria-label': BANDS.map(([l], i) => `${l}: ${n[i]}`).join(', ') },
    n.map((x, i) => { if (!x) return null; const s = el('span', { class: `h${i + 1}` }); s.style.flexGrow = x; return s; }));
  return el('div', null, bar, el('ul', { class: 'ss-keys' }, BANDS.map(([l], i) => el('li', null, el('i', { class: `h${i + 1}` }), l, el('b', null, nf.format(n[i]))))));
}

// where: which decks items covers; whole: what to call everything (the calendar and
// retention logs aren't kept per deck).
// items: every started question, { s: memory strength in days, due }
export function renderStats(root, { global, items, goal, head, totals, noun, unit, where, whole }) {
  root.className = 'ss';
  root.replaceChildren(
    el('dl', { class: 'ss-head' }, head.map(([v, l]) => el('div', null, el('dt', null, l), el('dd', null, v)))),
    block(['Are you keeping up?', whole], heatmap(global.dailyCounts || {})),
    block(['What’s coming?', where], forecast(items, noun)),
    block(['Is it sticking?', whole], retention(global.ret, goal)),
    block(['How long would it last?', where], strength(items), items.length ? el('p', { class: 'ss-read' }, `How long each ${unit} should stay in memory without a review.`) : null),
    el('p', { class: 'ss-totals' }, totals));
}

// --- Target retention setting ---------------------------------------------------------------
export const cleanRetention = (v) => Math.max(RETENTION.min, Math.min(RETENTION.max, Math.round(Number(v)) || RETENTION.default));
export function retentionNote(goal, items, noun) {
  const base = goal >= 93 ? 'You’ll forget very little, for a lot more reviews.' : goal <= 84 ? 'Far fewer reviews, and you’ll miss more of them.' : 'A good balance for most people.';
  const load = dailyLoad(items.map((x) => x.s), goal / 100);
  return load >= 1 ? `${base} At ${goal}%, the ${noun} you’ve started need about ${nf.format(Math.round(load))} reviews a day right now.` : base;
}
