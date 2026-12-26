// study-progress.js — XP, trainer rank and "time left" estimates shared by
// the Kanji, Kana and Nandoku trainers. Pure numbers plus two small DOM
// builders (text only, never HTML).
//
// XP: every item is worth 25 XP per mastery step (new 0 · learning 25 ·
// familiar 50 · strong 75 · mastered 100), so a level's bar is its share of
// the XP it can give.
//
// Time left comes from your last 28 days (new items a day, answers a day and
// accuracy), so it moves with how you actually study.

export const XP_STEP = 25;
export const PACE_DAYS = 28;
const DAY = 86400000;

export function tally(levels) {
  const counts = [0, 0, 0, 0, 0];
  levels.forEach((l) => { counts[l]++; });
  const total = levels.length;
  const xp = levels.reduce((s, l) => s + l * XP_STEP, 0);
  const max = total * 4 * XP_STEP;
  return { counts, total, xp, max, pct: max ? xp / max : 0 };
}

// Trainer rank: level L needs 100 + 50·L more XP to reach L + 1
const needFor = (L) => 100 + 50 * L;
export function rankOf(xp) {
  let level = 1;
  let floor = 0;
  while (xp >= floor + needFor(level)) { floor += needFor(level); level++; }
  const need = needFor(level);
  return { level, into: xp - floor, need, pct: (xp - floor) / need };
}

const iso = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Recent pace from the daily logs. Null until there are 3 days of history.
export function pace(global, { now = Date.now() } = {}) {
  const logged = [...Object.keys(global.dailyCounts || {}), ...Object.keys(global.newByDay || {})].sort();
  if (!logged.length) return null;
  const start = new Date(`${logged[0]}T00:00:00`).getTime();
  const span = Math.min(PACE_DAYS, Math.floor((now - start) / DAY) + 1);
  if (span < 3) return null;
  let answers = 0, fresh = 0, active = 0;
  for (let i = 0; i < span; i++) {
    const d = iso(now - i * DAY);
    const n = (global.dailyCounts || {})[d] || 0;
    answers += n;
    fresh += (global.newByDay || {})[d] || 0;
    if (n) active++;
  }
  const accuracy = global.reviewCount ? global.totalCorrect / global.reviewCount : 0.85;
  return { span, active, answersPerDay: answers / span, newPerDay: fresh / span, accuracy };
}

// --- Spaced repetition (Kanji, Nandoku) ------------------------------------------------
// Days from an item's first answer to reach each box when every answer is
// right (boxes 1–9 wait 10 min, 1, 3, 7, 14, 30… days). Box 7 = mastered.
const REACH = [0, 0, 0, 1, 4, 11, 25, 55];
const reach = (box) => {
  if (box >= 7) return 55;
  const lo = Math.floor(box);
  return REACH[lo] + (REACH[lo + 1] - REACH[lo]) * (box - lo);
};
const missFactor = (p) => 1 / Math.max(0.6, Math.min(1, p.accuracy)) ** 2;

// How many new items a day to count on: your own recent pace, or the New per
// day setting until there's a pace to go by.
export function plan(global, cap) {
  const p = pace(global);
  const own = Boolean(p && p.newPerDay > 0);
  return { pace: p, own, rate: own ? Math.min(p.newPerDay, cap) : cap, accuracy: p ? p.accuracy : 0.85 };
}
const perDay = (n) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);
export const rateText = (pl) => (pl.own ? `at your pace, ${perDay(pl.rate)} a day` : `at ${pl.rate} a day`);

// boxes: average box of each started, not-yet-mastered item. left: how many are
// still new. queued: where the last of those sits in your queue (left if omitted).
// Returns days until the last new one, and until everything is mastered; null = can't say.
export function outlook({ boxes, left, queued = left, plan: pl }) {
  const f = missFactor(pl);
  const wait = boxes.map((b) => (55 - reach(b)) * f).sort((a, b) => a - b);
  const started = wait.length ? wait[Math.min(wait.length - 1, Math.floor(wait.length * 0.9))] : 0;
  if (!left) return { newDays: 0, doneDays: started };
  if (pl.rate <= 0) return { newDays: null, doneDays: null };
  const newDays = Math.max(1, Math.ceil(queued / pl.rate));
  return { newDays, doneDays: Math.max(started, newDays + 55 * f) };
}

// --- Review-count mastery (Kana) --------------------------------------------------------
// Kana are mastered after about 12 answers with a 6-answer streak.
export function kanaAnswersLeft(rec, accuracy) {
  const a = Math.max(0.6, Math.min(1, accuracy));
  if (!rec || !rec.reviews) return 14 / a;
  return Math.max(12 - rec.reviews, 6 - rec.streak, 1) / a;
}

// --- Text -------------------------------------------------------------------------------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function etaText(est, { now = Date.now() } = {}) {
  if (!est) return '';
  if (est.note != null) return est.note;
  const d = est.days;
  if (!d) return 'Done!';
  if (!Number.isFinite(d)) return 'No estimate yet.';
  let span;
  if (d < 1.5) span = 'about a day';
  else if (d < 14) span = `about ${Math.round(d)} days`;
  else if (d < 60) span = `about ${Math.round(d / 7)} weeks`;
  else if (d < 730) span = `about ${Math.round(d / 30.4)} months`;
  else span = `about ${(d / 365).toFixed(1).replace('.0', '')} years`;
  const when = new Date(now + d * DAY);
  const date = d < 60 ? `${MONTHS[when.getMonth()]} ${when.getDate()}` : `${MONTHS[when.getMonth()]} ${when.getFullYear()}`;
  return `${span} left · around ${date}`;
}

// "Mar 14", or "Mar 2028" once it's most of a year away
export function dateText(days, { now = Date.now() } = {}) {
  const d = new Date(now + days * DAY);
  return days < 300 ? `${MONTHS[d.getMonth()]} ${d.getDate()}` : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
export function spanText(d) {
  if (d < 1.5) return '1 day';
  if (d < 100) return `${Math.round(d)} days`;
  if (d < 730) return `${Math.round(d / 30.4)} months`;
  return `${(d / 365).toFixed(1).replace('.0', '')} years`;
}

export function paceText(p, noun) {
  if (!p) return 'Dates use your New per day setting for now, and your own pace after a few days of study.';
  const r = (n) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);
  return `Dates use your last ${p.span} days: ${r(p.newPerDay)} new ${noun} and ${r(p.answersPerDay)} answers a day, ${Math.round(p.accuracy * 100)}% right.`;
}

// --- Total XP -------------------------------------------------------------------------------
// Mastery XP (banked, so forgetting something never takes a level away) plus
// a little for every right answer, so each session moves the bar.
export function totalXp(global, masteryXp) {
  global.xpBank = Math.max(global.xpBank || 0, masteryXp);
  return global.xpBank + (global.earned || 0);
}
export function earn(global, n) { global.earned = (global.earned || 0) + n; }

// --- Today's XP and level-ups -------------------------------------------------------------
// Kept apart from the trainer's store so backups stay unchanged
const XP_KEY = 'jareddesu.xp.v1';
export function trackXp(app, xp, { now = Date.now() } = {}) {
  let all = {};
  try { all = JSON.parse(localStorage.getItem(XP_KEY) || '{}') || {}; } catch { all = {}; }
  const mine = all[app] || {};
  const day = iso(now);
  if (mine.day !== day) { mine.day = day; mine.start = mine.last ?? xp; }
  const before = rankOf(mine.last ?? xp).level;
  mine.last = xp;
  all[app] = mine;
  try { localStorage.setItem(XP_KEY, JSON.stringify(all)); } catch { /* cosmetic */ }
  const level = rankOf(xp).level;
  return { today: Math.max(0, xp - mine.start), levelUp: level > before ? level : 0 };
}

// --- DOM ----------------------------------------------------------------------------------
function el(tag, cls, ...kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  kids.flat().forEach((k) => { if (k != null && k !== '') n.append(k instanceof Node ? k : document.createTextNode(String(k))); });
  return n;
}
const nf = new Intl.NumberFormat('en');

export function rankCard({ xp, today = 0, title }) {
  const r = rankOf(xp);
  const bar = el('div', 'sp-xpbar', el('span'));
  bar.firstChild.style.width = `${Math.round(r.pct * 1000) / 10}%`;
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', `Level ${r.level}: ${r.into} of ${r.need} XP to the next level`);
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', String(r.need));
  bar.setAttribute('aria-valuenow', String(r.into));
  return el('div', 'sp-rank',
    el('div', 'sp-rank-badge', el('span', 'sp-rank-lv', 'Lv'), el('span', 'sp-rank-n', r.level)),
    el('div', 'sp-rank-body',
      el('p', 'sp-rank-title', title),
      bar,
      el('p', 'sp-rank-meta', `${nf.format(r.need - r.into)} XP to Lv ${r.level + 1} · ${nf.format(xp)} XP total`,
        today ? el('span', 'sp-rank-today', ` · +${nf.format(today)} today`) : null)));
}

// --- What's left (the top of the Progress page) ------------------------------------------
// What the page covers: what you're studying, everything, or decks you tick here.
// The ticks only change what's shown, never what you study (unless you press Study these).
// options: [[value, label]…]; 'pick' is the one that opens the list of decks.
// groups: [{ title, items: [{ id, label, sub, lang }] }]; onticks(ids); study: { label, go }
export function scopeSwitch(root, { value, options, onpick, groups, picked = [], onticks, study }) {
  let s = root._scope;
  if (!s) {
    s = root._scope = { open: false };
    const bar = el('div', 'sp-scope');
    bar.setAttribute('role', 'radiogroup');
    bar.setAttribute('aria-label', 'Show progress for');
    bar.style.setProperty('--n', options.length);
    bar.append(el('span', 'sp-scope-thumb'), ...options.map(([v, label]) => {
      const b = el('button', '', el('span', '', label));
      b.type = 'button'; b.dataset.value = v; b.setAttribute('role', 'radio');
      return b;
    }));
    const panel = el('div', 'sp-pick');
    panel.id = `${root.id}-pick`;
    const chooser = bar.querySelector('[data-value="pick"]');
    chooser.setAttribute('aria-controls', panel.id);
    s.show = (on) => { s.open = on; panel.hidden = !on; chooser.setAttribute('aria-expanded', String(on)); };
    const go = (v) => {
      if (v === 'pick') s.show(s.value !== 'pick' || !s.open); else s.show(false);
      if (v !== s.value) s.d.onpick(v);
    };
    bar.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go(b.dataset.value); });
    bar.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      go(options[(options.findIndex(([v]) => v === s.value) + d + options.length) % options.length][0]);
      bar.querySelector('[aria-checked="true"]').focus();
    });
    panel.addEventListener('change', () => s.d.onticks([...panel.querySelectorAll('input:checked')].map((x) => x.value)));
    root.className = 'sp-scope-wrap';
    root.append(bar, panel);
    Object.assign(s, { bar, panel });
    s.show(false);
  }
  const { bar, panel } = s;
  s.d = { onpick, onticks, study };
  s.value = value;
  root.dataset.value = value;
  bar.style.setProperty('--at', options.findIndex(([v]) => v === value));
  bar.querySelectorAll('button').forEach((b) => { const on = b.dataset.value === value; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
  bar.querySelector('button[data-value="pick"] span').textContent = value === 'pick' && picked.length ? `${picked.length} chosen` : 'Choose';
  // Rebuilt only when the decks themselves change, so ticking keeps your place
  const key = JSON.stringify(groups);
  if (s.key !== key) {
    s.key = key;
    const all = el('button', 'btn-link', ''), these = el('button', 'btn-link', ''), done = el('button', 'btn-link', 'Done');
    [all, these, done].forEach((b) => { b.type = 'button'; });
    const boxes = () => [...panel.querySelectorAll('input')];
    all.addEventListener('click', () => { const on = boxes().some((x) => !x.checked); boxes().forEach((x) => { x.checked = on; }); s.d.onticks(on ? boxes().map((x) => x.value) : []); });
    these.addEventListener('click', () => { s.show(false); s.d.study.go(); });
    done.addEventListener('click', () => { s.show(false); bar.querySelector('[data-value="pick"]').focus({ preventScroll: true }); });
    s.paint = () => {
      const on = boxes().filter((x) => x.checked).length;
      all.textContent = on === boxes().length ? 'Clear all' : 'Tick all';
      these.hidden = !s.d.study || !on;
      if (s.d.study) these.textContent = s.d.study.label;
    };
    panel.replaceChildren(...groups.map((g) => {
      const f = el('fieldset', '', el('legend', g.title ? '' : 'visually-hidden', g.title || 'Decks'),
        el('div', `sp-ticks${g.items.some((it) => it.sub || it.label.length > 6) ? ' is-wide' : ''}`, g.items.map((it) => {
          const box = el('input'), sub = it.sub ? el('small', '', it.sub) : null;
          box.type = 'checkbox'; box.value = it.id;
          if (sub && it.lang) sub.lang = it.lang;
          return el('label', 'sp-tick', box, el('span', '', it.label, sub));
        })));
      return f;
    }), el('p', 'sp-pick-do', all, these, done));
  }
  panel.querySelectorAll('input').forEach((x) => { x.checked = picked.includes(x.value); });
  s.paint();
}

const RING = 2 * Math.PI * 52;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Rounded down, so it only says 100% when nothing is left
const startedPct = (total, left) => (total ? Math.floor(((total - left) / total) * 100) : 0);
const pctText = (total, left) => (left < total && !startedPct(total, left) ? '<1' : startedPct(total, left));

// The big number of new items left, a ring of how much is started, and when it ends.
// It counts from what you last saw to what's true now, once it's on screen.
export function board(root, d) {
  let b = root._board;
  if (!b) {
    root.className = 'sp-left';
    root.innerHTML = `<div class="sp-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52"/><circle class="sp-ring-on" cx="60" cy="60" r="52" transform="rotate(-90 60 60)" stroke-dasharray="${RING}" stroke-dashoffset="${RING}"/></svg><p class="sp-ring-in"><b></b><span>started</span></p><span class="sp-ring-seal" lang="ja" aria-hidden="true">済</span></div>
      <div class="sp-left-main"><p class="sp-left-n"><b aria-hidden="true"></b><span class="visually-hidden"></span><small></small></p><p class="sp-left-sub"></p></div><dl class="sp-when"></dl>`;
    b = root._board = { n: null, pct: 0, raf: 0 };
    b.play = () => {
      const to = b.d, from = b.n == null ? to.total : b.n, fromPct = b.pct;
      const pct = to.total ? (to.total - to.left) / to.total : 0;
      b.n = to.left; b.pct = pct;
      cancelAnimationFrame(b.raf);
      const num = root.querySelector('.sp-left-n b'), arc = root.querySelector('.sp-ring-on'), inner = root.querySelector('.sp-ring-in b');
      const paint = (t) => {
        const at = fromPct + (pct - fromPct) * t;
        num.textContent = nf.format(Math.round(from + (to.left - from) * t));
        arc.style.strokeDashoffset = RING * (1 - at);
        inner.textContent = `${t === 1 ? pctText(to.total, to.left) : Math.floor(at * 100)}%`;
      };
      root.classList.toggle('is-done', Boolean(to.total) && !to.left);
      if (still() || (from === to.left && fromPct === pct)) { paint(1); return; }
      const t0 = performance.now();
      const step = (now) => {
        const x = Math.min(1, Math.max(0, now - t0) / 1100);
        paint(x === 1 ? 1 : x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
        if (x < 1) b.raf = requestAnimationFrame(step);
      };
      paint(0);
      b.raf = requestAnimationFrame(step);
    };
    b.io = new IntersectionObserver((es) => { b.seen = es.at(-1).isIntersecting; if (b.seen && b.d) b.play(); }, { threshold: 0.3 });
    b.io.observe(root);
  }
  b.d = d;
  root.hidden = !d.total;
  root.querySelector('.visually-hidden').textContent = nf.format(d.left);
  root.querySelector('.sp-left-n small').textContent = `new ${d.noun} left`;
  root.querySelector('.sp-left-sub').textContent = d.left
    ? `${Math.max(1, 100 - startedPct(d.total, d.left))}% of ${nf.format(d.total)}${d.today ? ` · ${nf.format(d.today)} started today` : ''}`
    : `All ${nf.format(d.total)} started${d.mastered === d.total ? ' and mastered' : ''}.`;
  const cell = (label, value, sub) => el('div', '', el('dt', '', label), el('dd', '', value, sub ? el('small', '', sub) : null));
  const { newDays, doneDays } = d.outlook || {};
  root.querySelector('.sp-when').replaceChildren(...(d.note ? [el('p', 'sp-when-note', d.note)] : [
    cell('Last new one', !d.left ? 'Done' : newDays == null ? 'Not set' : dateText(newDays),
      !d.left ? 'nothing new left' : newDays == null ? 'New per day is 0' : `${spanText(newDays)} ${rateText(d.plan)}`),
    cell('All mastered', d.mastered === d.total ? 'Done' : doneDays == null ? 'Not set' : `~${dateText(doneDays)}`,
      `${nf.format(d.mastered)} of ${nf.format(d.total)} so far`),
  ]));
  if (b.seen && root.offsetParent) b.play();
}

// Decks as rows: name, due and new, a slim bar. Tap one for the rest.
export const deckHead = () => el('div', 'sp-deck-cols', el('span', '', 'Due'), el('span', '', 'New'));
const open = new Set();
export function deckRow({ id, name, sub, lang, t, due, when, notes = [], actions = [], off }) {
  const bar = el('div', 'sp-bar');
  [4, 3, 2, 1].forEach((m) => {
    if (!t.counts[m]) return;
    const s = el('span', `m${m}`);
    s.style.flexGrow = t.counts[m];
    bar.append(s);
  });
  const rest = el('span', 'sp-rest');
  rest.style.flexGrow = t.counts[0];
  bar.append(rest);
  bar.setAttribute('aria-hidden', 'true');
  const left = t.counts[0], num = (n, cls, what) => {
    const c = el('span', `${cls}${n ? '' : ' is-zero'}`, nf.format(n), el('span', 'visually-hidden', ` ${what}`));
    return c;
  };
  const nameEl = el('span', 'sp-deck-name', name, sub ? el('span', 'sp-level-sub', sub) : null);
  if (lang && sub) nameEl.lastChild.lang = lang;
  const row = el('details', `sp-deck${off ? ' is-off' : ''}${left ? '' : ' is-started'}`,
    el('summary', '', nameEl, num(due, 'sp-deck-due', 'due'), num(left, 'sp-deck-new', 'new'), bar,
      el('span', 'sp-deck-meta', left ? `${pctText(t.total, left)}% started${when ? ` · ${when}` : ''}` : t.counts[4] === t.total ? 'All mastered' : `All started · ${Math.floor(t.pct * 100)}% of the way to mastered`)),
    el('div', 'sp-deck-more',
      el('ul', 'sp-deck-counts', [['mastered', 4], ['strong', 3], ['familiar', 2], ['learning', 1], ['new', 0]].map(([w, m]) => el('li', '', el('i', `m${m}`), `${nf.format(t.counts[m])} ${w}`))),
      notes.filter(Boolean).map((x) => el('p', 'sp-deck-note', x)),
      actions.filter(Boolean).length ? el('p', 'sp-deck-actions', actions.filter(Boolean)) : null));
  row.open = open.has(id);
  row.addEventListener('toggle', () => { if (row.open) open.add(id); else open.delete(id); });
  return row;
}
