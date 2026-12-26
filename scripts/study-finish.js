// study-finish.js — the two rewards around a session, shared by the Kana,
// Kanji and Nandoku trainers:
//   finish()  the end-of-session card: XP counts up, the rank bar fills, and a
//             new level is stamped with a seal
//   dayBar()  today's queue on the dashboard, which glides to its new place
//             after you leave a session
import { rankOf } from './study-progress.js?v=4';

const nf = new Intl.NumberFormat('en');
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

function el(tag, cls, ...kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  kids.flat().forEach((k) => { if (k != null) n.append(k instanceof Node ? k : document.createTextNode(String(k))); });
  return n;
}

// Runs fn(0..1) over ms. Finishes on time even if the tab is in the background.
function tween(ms, fn, alive) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let done = false;
    const end = () => { if (done) return; done = true; if (alive()) fn(1); resolve(); };
    const step = (now) => {
      if (done) return;
      const t = Math.min(1, (now - t0) / ms);
      if (t >= 1 || !alive()) { end(); return; }
      fn(easeInOut(Math.max(0, t)));
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    setTimeout(end, ms + 120);
  });
}

// from/to: total XP before and after. parts: [[label, xp]] shown underneath.
export function finish({ from, to, parts = [], title }) {
  const gain = Math.max(0, to - from);
  const a = rankOf(from), b = rankOf(to);
  const n = el('span', 'sf-n', calm() ? `+${nf.format(gain)}` : '+0');
  const lv = el('span', 'sf-lv', a.level);
  const fill = el('span');
  const meta = el('p', 'sf-meta');
  const stamp = el('span', 'sf-stamp', el('span', 'sf-stamp-ja', '昇級'), el('span', 'sf-stamp-n', `Lv ${b.level}`));
  stamp.setAttribute('aria-hidden', 'true');
  stamp.querySelector('.sf-stamp-ja').lang = 'ja';
  const badge = el('span', 'sf-badge', el('small', null, 'Lv'), lv);
  const root = el('div', 'sf',
    el('p', 'sf-xp', n, ' XP'),
    el('div', 'sf-rank', badge, el('div', 'sf-body', el('p', 'sf-title', title), el('div', 'sf-bar', fill), meta)),
    parts.filter(([, x]) => x > 0).length > 1 ? el('ul', 'sf-parts', parts.filter(([, x]) => x > 0).map(([l, x]) => el('li', null, el('span', null, l), el('span', null, `+${nf.format(x)}`)))) : null,
    stamp);
  n.parentNode.setAttribute('aria-hidden', 'true');
  const said = el('p', 'visually-hidden', `${gain} XP earned.${b.level > a.level ? ` Level up! ${title} is now level ${b.level}.` : ''}`);
  said.setAttribute('role', 'status');
  root.append(said);

  const paint = (xp) => {
    const r = rankOf(xp);
    fill.style.transform = `scaleX(${r.pct})`;
    lv.textContent = r.level;
    meta.textContent = `${nf.format(Math.ceil(r.need - r.into))} XP to Lv ${r.level + 1}`;
  };
  const alive = () => root.isConnected;

  async function play() {
    if (calm() || !gain) { paint(to); n.textContent = `+${nf.format(gain)}`; if (b.level > a.level) root.classList.add('is-up'); return; }
    paint(from);
    await wait(420);                                  // let the sheet arrive first
    if (!alive()) return;
    let shown = 0;
    // One smooth fill per level crossed (the last few, if there are many)
    const stops = [];
    let xp = from;
    for (let r = a; r.level < b.level; r = rankOf(xp)) { xp += r.need - r.into; stops.push(xp); }
    const jump = stops.length > 3 ? stops[stops.length - 4] : from;
    if (jump > from) { stops.splice(0, stops.length - 3); paint(jump); }
    let at = jump;
    for (const stop of [...stops, to]) {
      const levelEnds = stops.includes(stop);
      if (stop > at || !levelEnds) {
        const start = at, level = rankOf(start);
        const full = levelEnds;
        const got0 = shown, got1 = stop - from;
        await tween(full ? 850 : 1050, (t) => {
          const v = start + (stop - start) * t;
          shown = got0 + (got1 - got0) * t;
          n.textContent = `+${nf.format(Math.round(shown))}`;
          if (full) {                                 // stay on this level until the bar is really full
            fill.style.transform = `scaleX(${Math.min(1, (level.into + (v - start)) / level.need)})`;
            meta.textContent = `${nf.format(Math.max(0, Math.ceil(level.need - level.into - (v - start))))} XP to Lv ${level.level + 1}`;
          } else paint(v);
        }, alive);
        if (!alive()) return;
      }
      at = stop;
      if (levelEnds) {
        badge.classList.remove('is-pop'); void badge.offsetWidth;
        fill.classList.add('is-full');
        lv.textContent = rankOf(stop).level;
        badge.classList.add('is-pop');
        if (stop === stops[stops.length - 1]) {
          root.classList.add('is-up');
          const sheet = root.closest('.kj-sheet, .kt-summary');
          if (sheet && sheet.animate) sheet.animate([{ translate: '0 0' }, { translate: '0 5px' }, { translate: '0 -2px' }, { translate: '0 0' }], { duration: 260, delay: 170, easing: 'ease-out' });
          if (navigator.vibrate) setTimeout(() => { try { navigator.vibrate(28); } catch { /* not allowed */ } }, 180);
        }
        await wait(620);
        if (!alive()) return;
        fill.classList.remove('is-full');
        paint(stop);                                  // empties for the new level
      }
    }
  }
  return { el: root, play };
}

// Today's queue. Call it on every dashboard render; when the number changes it
// waits a beat, then glides (the CSS transition), so you see what you did.
export function dayBar(box, { done, left }) {
  const total = done + left;
  box.hidden = !done;
  if (!done) { delete box.dataset.pct; return; }
  if (!box.firstChild) {
    const track = el('div', 'sd-bar', el('span'));
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', 'Today\'s queue');
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    const seal = el('span', 'sd-seal', '済');
    seal.lang = 'ja';
    seal.setAttribute('aria-hidden', 'true');
    box.append(el('p', 'sd-head', el('span', 'sd-label', 'Today'), el('span', 'sd-count')), track, seal);
  }
  const pct = total ? Math.round((done / total) * 1000) / 10 : 0;
  const fill = box.querySelector('.sd-bar > span');
  const count = box.querySelector('.sd-count');
  const first = box.dataset.pct === undefined;
  const before = Number(box.dataset.pct || 0), beforeDone = Number(box.dataset.done || 0);
  box.dataset.pct = pct;
  box.dataset.done = done;
  box.querySelector('.sd-bar').setAttribute('aria-valuenow', String(Math.round(pct)));
  const say = (d) => { count.textContent = left ? `${nf.format(d)} done · ${nf.format(left)} left` : `${nf.format(d)} done`; };
  const settle = () => { fill.style.transform = `scaleX(${pct / 100})`; box.classList.toggle('is-done', !left); };
  const fromSession = window.sessionJustEnded;
  window.sessionJustEnded = false;
  if (calm() || (first && !fromSession) || before === pct) { fill.style.transition = 'none'; say(done); settle(); void fill.offsetWidth; fill.style.transition = ''; return; }
  fill.style.transition = 'none';
  fill.style.transform = `scaleX(${before / 100})`;
  box.classList.remove('is-done');
  say(beforeDone);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    fill.style.transition = '';
    settle();
    wait(450).then(() => tween(1100, (t) => { if (Number(box.dataset.done) === done) say(Math.round(beforeDone + (done - beforeDone) * t)); }, () => box.isConnected));
  }));
}
export const markSessionEnd = () => { window.sessionJustEnded = true; };
