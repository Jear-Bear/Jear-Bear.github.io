// app.js — UI orchestration for the Kana Trainer.
import { KANA, BY_CHAR, STAGES, stageItems } from './data.js?v=12';
import * as E from './engine.js?v=14';
import * as S from './storage.js?v=17';
import { requestPersistence, backupStatus, describeBackup, storageWorks } from '../study-backup.js';
import * as P from '../study-progress.js?v=4';
import * as F from '../fsrs.js?v=1';
import { finish as finishCard, dayBar, markSessionEnd } from '../study-finish.js?v=2';
import { renderStats as drawStats, cleanRetention } from '../study-stats.js?v=2';
import { gradeWriting } from '../kanji/writing.js?v=2';
import * as W from '../study-writing.js?v=1';

const KT_VERSION = 13;
console.info(`[Kana Trainer] v${KT_VERSION}`);

const $ = (id) => document.getElementById(id);
const store = S.load();

// Haptics — a short buzz on submit. Mobile only (the Vibration API is a no-op
// or absent on desktop), gated behind a persisted, mobile-only setting.
const IS_TOUCH = (('ontouchstart' in window) || navigator.maxTouchPoints > 0) &&
  /iphone|ipad|ipod|android|mobile/i.test(navigator.userAgent);
const CAN_VIBRATE = typeof navigator.vibrate === 'function'; // absent on iOS Safari
function buzz(correct) {
  if (!store.settings.haptics || !IS_TOUCH) return;
  if (CAN_VIBRATE) navigator.vibrate(correct ? 18 : [22, 40, 22]); // 1 pulse vs 2
}
S.flushOnHide(store);

// ---------------------------------------------------------------- state
// Custom study only brings back kana you've already met; Smart review is what introduces new ones
const seen = () => E.seenKana(store);
const MODES = {
  smart:       { name: 'Smart review',    pool: () => E.unlockedKana(store) },
  hiragana:    { name: 'Hiragana',        pool: () => seen().filter((k) => k.script === 'hiragana') },
  writing:     { name: 'Writing',         pool: () => E.writeQueue(store) },
  katakana:    { name: 'Katakana',        pool: () => seen().filter((k) => k.script === 'katakana') },
  weak:        { name: 'Weak kana',       pool: () => weakPool() },
  missed:      { name: 'Recently missed', pool: () => store.recentMisses.map((c) => BY_CHAR[c]).filter(Boolean) },
  confusables: { name: 'Confusables',     pool: () => E.confusablePool(store, new Set(seen().map((k) => k.char))) },
  speed:       { name: 'Speed',           pool: seen, uniform: true, speed: true },
  random:      { name: 'Random',          pool: seen, uniform: true },
};

let session = null; // { mode, pool, history[], current, answered, shownAt, count, correct, combo, bestCombo, placement }
let selectedMode = 'smart';
const JP_FONTS = ['"Noto Sans JP"', '"M PLUS Rounded 1c"', '"Shippori Mincho"', '"Klee One"'];

function weakPool() {
  const pool = E.unlockedKana(store)
    .map((k) => ({ k, rec: store.kana[k.char] }))
    .filter(({ rec }) => rec && rec.reviews >= 2)
    .map(({ k, rec }) => ({ k, score: E.recentAccuracy(rec) }))
    .sort((a, b) => a.score - b.score);
  const cut = Math.max(8, Math.ceil(pool.length * 0.25));
  return pool.slice(0, cut).filter((p) => p.score < 0.9).map((p) => p.k);
}

// ---------------------------------------------------------------- views
// Track the *visual* viewport (shrinks when the mobile keyboard opens) so the
// review overlay can size itself to the space the keyboard doesn't cover.
const COMPACT_BELOW = 560;   // px of visible height (keyboard open, landscape)
function syncViewport() {
  const vv = window.visualViewport;
  const h = vv ? vv.height : window.innerHeight;
  document.documentElement.style.setProperty('--vvh', `${h}px`);
  document.body.classList.toggle('kt-compact', h < COMPACT_BELOW);
  // While the review overlay is up, cancel Safari's focus-pan so the layout
  // and visual viewports stay pinned together at the top. (Chasing the pan
  // with an offset just moves the overlay along with it.)
  if (document.body.classList.contains('kt-focus')) {
    if (window.scrollY !== 0 || (vv && vv.offsetTop > 0)) window.scrollTo(0, 0);
  }
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncViewport);
  window.visualViewport.addEventListener('scroll', syncViewport);
} else {
  window.addEventListener('resize', syncViewport);
}
syncViewport();

// Body scroll lock (iOS ignores overflow:hidden on body — position:fixed is
// the reliable technique; remember and restore the scroll position).
let savedScrollY = 0;
function lockScroll() {
  savedScrollY = window.scrollY;
  // body.kt-focus does the fixed positioning in CSS; just pin to the top.
  // (No -scrollY offset: the page content is hidden during review anyway.)
  window.scrollTo(0, 0);
}
function unlockScroll() {
  window.scrollTo(0, savedScrollY);
}

function show(view) {
  for (const v of ['view-dashboard', 'view-review', 'view-placement']) {
    $(v).hidden = v !== view;
  }
  document.body.classList.toggle('kt-focus', view === 'view-review');
  if (view === 'view-review') {
    syncViewport();
    lockScroll();
  } else {
    unlockScroll();
    window.scrollTo({ top: 0 });
  }
}

// ---------------------------------------------------------------- toasts
const toastQueue = [];
let toastBusy = false;
function toast(html, cls = '') {
  toastQueue.push({ html, cls });
  if (!toastBusy) nextToast();
}
function nextToast() {
  const t = toastQueue.shift();
  if (!t) { toastBusy = false; return; }
  toastBusy = true;
  const el = document.createElement('div');
  el.className = `kt-toast ${t.cls}`;
  el.innerHTML = t.html;
  $('toasts').appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => {
    el.classList.remove('in');
    setTimeout(() => { el.remove(); nextToast(); }, 350);
  }, 2200);
}

// ---------------------------------------------------------------- dashboard
function renderDashboard() {
  renderContinue();
  renderStages();
  renderGrid();
  renderTrouble();
  renderStats();
  renderBackup();
}

// ---------------------------------------------------------------- backups
// Is storage already protected from eviction? (Checking never prompts.)
let persisted = false;
if (navigator.storage && navigator.storage.persisted) {
  navigator.storage.persisted().then((p) => { persisted = p; renderBackup(); }).catch(() => {});
}

function renderBackup() {
  const el = $('backup-status');
  if (!el) return;
  const g = store.global;
  const { text, nudge } = backupStatus({
    lastExportAt: g.lastExportAt,
    reviewsSince: g.reviewCount - (g.reviewsAtExport || 0),
    persisted,
  });
  el.textContent = nudge ? `${text} Time for a backup: export your progress.` : text;
  el.classList.toggle('is-nudge', nudge);
}

let saveWarned = false;
function warnSaveFailed() {
  if (saveWarned) return;
  saveWarned = true;
  toast('Progress can\'t be saved in this browser (private mode or storage full). Export it to keep it.', 'kt-toast-error');
}
window.addEventListener('study-save-failed', warnSaveFailed);
if (!storageWorks()) setTimeout(warnSaveFailed, 800);

function renderContinue() {
  const due = E.dueCount(store);
  const total = Object.values(store.kana).filter((r) => r.reviews > 0).length;
  const newRemaining = Math.max(0, batchSize.newPerDay() - E.newSeenToday(store));
  const freshAvailable = Math.min(newRemaining, E.newKana(store).length);
  const queueSize = due + freshAvailable;
  const line = $('continue-line'), sub = $('continue-sub');
  const done = F.clearedToday(store.global);
  dayBar($('today-bar'), { done, left: queueSize });

  if (selectedMode === 'writing') {
    const n = seen().length ? E.writeQueue(store).length : 0;
    line.textContent = n ? `${n} kana to write.` : 'Nothing to write yet.';
    sub.textContent = n ? 'From memory, on screen or on paper. Only kana you’ve already seen.' : 'Writing uses kana you’ve already seen. Do a Smart review first.';
    $('btn-start').textContent = 'Start writing';
    return;
  }
  if (selectedMode !== 'smart') {
    // a practice (endless) mode is selected — keep it simple
    line.textContent = `${MODES[selectedMode].name}, practice mode.`;
    sub.textContent = 'Kana you’ve already seen, until you stop. No daily limit.';
    $('btn-start').textContent = `Start: ${MODES[selectedMode].name}`;
    return;
  }

  if (total === 0) {
    line.textContent = 'Start with hiragana, or test into your level.';
    sub.textContent = `${freshAvailable} new kana ready today. The first session takes a few minutes.`;
    $('btn-start').textContent = 'Start reviewing';
  } else if (queueSize > 0) {
    const bits = [];
    if (due > 0) bits.push(`${due} due`);
    if (freshAvailable > 0) bits.push(`${freshAvailable} new`);
    line.textContent = `${queueSize} kana ${done ? 'left ' : ''}in today’s queue.`;
    sub.textContent = `${bits.join(' · ')}${nextStepHint() ? '. ' + nextStepHint() : ''}`;
    $('btn-start').textContent = done ? 'Continue' : 'Start';
  } else {
    line.textContent = 'Queue clear for today. Nicely done.';
    sub.textContent = nextStepHint() || 'Come back tomorrow, or use Custom study for extra reps.';
    $('btn-start').textContent = 'Custom study';
  }
}

function nextStepHint() {
  const pairs = E.troublePairs(store);
  if (pairs.length) {
    const p = pairs[0];
    return `Watch out for ${p.a} ↔ ${p.b}, it keeps tripping you up.`;
  }
  const near = E.nearlyMastered(store);
  if (near.length) return `${near.slice(0, 3).join(' ')} ${near.length > 3 ? 'and more ' : ''}are close to mastered.`;
  return '';
}

// Time left per stage. Stages are learned in order: a stage is done when its
// last new kana has been introduced at your pace and then remembered for long
// enough, and so has everything before it.
function stageEstimates() {
  const p = P.plan(store.global, batchSize.newPerDay());
  const out = {};
  const goal = F.target(store.settings);
  const slip = 1 / Math.max(0.6, Math.min(1, p.accuracy));       // misses cost time
  const newRate = p.rate;
  const newItemDays = E.daysToMaster(null, goal) * slip;
  let fresh = 0, last = 0;
  for (const s of STAGES.filter((x) => x.id < 8)) {
    const left = [];
    let unstarted = 0;
    stageItems(s.id).forEach((k) => {
      const rec = store.kana[k.char];
      if (rec && E.masteryLevel(rec) === 4) return;
      if (!rec || !rec.reviews) unstarted++; else left.push(E.daysToMaster(rec, goal) * slip);
    });
    fresh += unstarted;
    if (!left.length && !unstarted) { out[s.id] = { days: 0 }; continue; }
    left.sort((x, y) => x - y);
    let days = left.length ? left[Math.min(left.length - 1, Math.floor(left.length * 0.9))] : 0;
    if (unstarted) {
      if (newRate <= 0) { out[s.id] = { note: 'New per day is 0, so there’s no date.' }; last = Infinity; continue; }
      days = Math.max(days, fresh / newRate + newItemDays);
    }
    last = Math.max(last, days);
    out[s.id] = { days: last };
  }
  out[8] = Number.isFinite(last) ? { days: last } : { note: 'Start some new kana to get an estimate.' };
  return { out, p };
}

const xpNow = () => P.totalXp(store.global, P.tally(KANA.map((k) => (store.kana[k.char] ? E.masteryLevel(store.kana[k.char]) : 0))).xp);

// The Progress page covers unlocked stages, all of them, or ones ticked there (scopePicks)
const scope = () => (['all', 'pick'].includes(store.settings.scope) ? store.settings.scope : 'selected');
const showAll = () => scope() === 'all';
const picks = () => STAGES.map((s) => s.id).filter((id) => id < 8 && (store.settings.scopePicks ? store.settings.scopePicks.map(Number).includes(id) : E.unlockedStageIds(store).has(id)));
function setScope(v, ids) {
  store.settings.scope = v;
  if (v === 'pick') store.settings.scopePicks = ids || picks();
  S.save(store);
  renderDashboard();
}
const isNewKana = (k) => !(store.kana[k.char] && store.kana[k.char].reviews);
const scopeKana = () => { if (showAll()) return KANA; const on = scope() === 'pick' ? new Set(picks()) : E.unlockedStageIds(store); return KANA.filter((k) => on.has(k.stage)); };

function renderRank(p) {
  const xp = xpNow();
  const { today, levelUp } = P.trackXp('kana', xp);
  $('rank-card').replaceChildren(P.rankCard({ xp, today, title: 'Kana rank' }));
  if (levelUp) toast(`Level up! Kana rank ${levelUp}.`);
  $('pace-note').textContent = `${P.paceText(p, 'kana')} A kana is mastered once you’d remember it for three weeks, or after a long run of right answers.`;
}

function renderStages() {
  const unlocked = E.unlockedStageIds(store);
  const frontier = Math.max(...unlocked);
  const { out: eta, p: plan } = stageEstimates();
  renderRank(plan.pace);
  // Unlocked stages (and the next one, to unlock early), or the whole path
  const all = showAll();
  const chosen = scope() === 'pick' ? new Set(picks()) : null;
  P.scopeSwitch($('scope'), {
    value: scope(), options: [['selected', 'Unlocked'], ['all', 'All stages'], ['pick', 'Choose']], onpick: (v) => setScope(v),
    groups: [{ title: 'Stages', items: STAGES.filter((s) => s.id < 8).map((s) => ({ id: String(s.id), label: s.name, sub: s.short, lang: 'ja' })) }],
    picked: picks().map(String), onticks: (t) => setScope('pick', t.map(Number)),
  });
  $('scope-none').hidden = !chosen || chosen.size > 0;
  const items = scopeKana(), left = items.filter(isNewKana).length;
  const last = eta[Math.max(...items.map((k) => k.stage))];
  P.board($('left-board'), {
    total: items.length, left, mastered: items.filter((k) => store.kana[k.char] && E.masteryLevel(store.kana[k.char]) === 4).length, noun: 'kana', plan,
    today: E.newSeenToday(store),
    outlook: { newDays: !left ? 0 : plan.rate > 0 ? Math.max(1, Math.ceil(left / plan.rate)) : null, doneDays: last && last.days != null && Number.isFinite(last.days) ? last.days : null },
  });
  $('stage-track').innerHTML = STAGES.filter((s) => (chosen ? chosen.has(s.id) : all || unlocked.has(s.id) || s.id === frontier + 1)).map((s) => {
    const fresh = s.id < 8 ? stageItems(s.id).filter(isNewKana).length : 0;
    const p = E.stageProgress(store, s.id);
    const isOpen = unlocked.has(s.id);
    const isFrontier = s.id === frontier;
    return `
      <li class="kt-stage ${isOpen ? 'open' : 'locked'} ${isFrontier ? 'frontier' : ''} ${p.total && p.mastered === p.total ? 'done' : ''}" data-stage="${s.id}">
        <div class="kt-stage-head">
          <span class="kt-stage-num">${s.id}</span>
          <span class="kt-stage-name">${s.name}</span>
          <span class="kt-stage-kana" lang="ja" aria-hidden="true">${s.short}</span>
        </div>
        <div class="kt-bar"><div class="kt-bar-fill" style="--w:${p.pct}%"></div></div>
        <div class="kt-stage-meta">
          ${isOpen
            ? `<span>${p.pct}% · ${p.mastered}/${p.total} mastered${fresh ? ` · ${fresh} new` : ''}</span><button class="kt-stage-go" data-go="${s.id}">Review →</button>`
            : `<span>Locked</span><button class="kt-stage-go" data-unlock="${s.id}">Unlock early</button>`}
        </div>
        <p class="kt-stage-eta">${escapeHTML(P.etaText(eta[s.id]))}</p>
      </li>`;
  }).join('');

  $('stage-track').querySelectorAll('[data-go]').forEach((b) =>
    b.addEventListener('click', () => startSession('smart', stageItems(+b.dataset.go === 8 ? 0 : +b.dataset.go).length ? stageItems(+b.dataset.go) : E.unlockedKana(store))));
  $('stage-track').querySelectorAll('[data-unlock]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = +b.dataset.unlock;
      // unlock everything up to and including this stage
      for (let s = 2; s <= id; s++) {
        if (!store.overrides.unlockedStages.includes(s)) store.overrides.unlockedStages.push(s);
      }
      S.save(store);
      toast(`Stage ${id} unlocked. New kana will start appearing.`);
      renderDashboard();
    }));
}

function renderGrid() {
  const groups = [
    { label: 'Hiragana', items: KANA.filter((k) => k.script === 'hiragana' && k.stage <= 4) },
    { label: 'Katakana', items: KANA.filter((k) => k.script === 'katakana' && k.stage <= 4) },
    { label: 'Combinations', items: KANA.filter((k) => k.stage === 5 || k.stage === 6) },
    { label: 'Extended', items: KANA.filter((k) => k.stage === 7) },
  ];
  $('mastery-grid').innerHTML = groups.map((g) => `
    <div class="kt-grid-group">
      <p class="kt-grid-label">${g.label}</p>
      <div class="kt-grid">
        ${g.items.map((k) => {
          const rec = store.kana[k.char];
          const lvl = rec ? E.masteryLevel(rec) : 0;
          const acc = rec && rec.reviews ? Math.round(E.recentAccuracy(rec) * 100) : null;
          const title = `${k.char} · ${k.reading}${acc != null ? ` · ${acc}% · ${E.LEVEL_NAMES[lvl]}` : ' · not yet reviewed'}. Tap to drill this row`;
          return `<button class="kt-cell m${lvl}" lang="ja" data-char="${k.char}" title="${title}" aria-label="${title}">${k.char}</button>`;
        }).join('')}
      </div>
    </div>`).join('');
}

function renderTrouble() {
  const pairs = E.troublePairs(store);
  const el = $('trouble-spots');
  if (!pairs.length) {
    el.innerHTML = `<p class="kt-empty">No confusion pairs yet, and that's a good sign. If patterns emerge (シ↔ツ, ぬ↔め…), they'll show up here with a way to drill them.</p>`;
    return;
  }
  el.innerHTML = `
    <ul class="kt-pairs">
      ${pairs.slice(0, 6).map((p) => `
        <li class="kt-pair">
          <span class="kt-pair-kana" lang="ja">${p.a} <span class="kt-pair-arrow">↔</span> ${p.b}</span>
          <span class="kt-pair-meta">${p.pairAcc}% · mixed up ${p.count}×</span>
        </li>`).join('')}
    </ul>
    <button class="btn btn-primary kt-pairs-btn" id="btn-trouble">Train these</button>`;
  $('btn-trouble').addEventListener('click', () => startSession('confusables'));
}

function renderStats() {
  const g = store.global;
  const today = E.isoDay();
  const kana = scopeKana();
  const reviewedKana = kana.map((k) => store.kana[k.char]).filter((r) => r && r.reviews > 0);
  const mastered = reviewedKana.filter((r) => E.masteryLevel(r) === 4).length;
  const acc = g.reviewCount ? Math.round((g.totalCorrect / g.reviewCount) * 100) : 0;
  const mins = Math.round(g.studyTimeMs / 60000);
  drawStats($('stats-panel'), {
    global: g, goal: store.settings.retention, noun: 'kana', unit: 'kana', where: { all: 'All stages', pick: 'Chosen stages', selected: 'Unlocked stages' }[scope()], whole: 'All stages',
    items: reviewedKana.map((r) => {
      const s = E.memory(r).s;
      return { s, due: r.due ?? (r.lastReviewed || 0) + F.interval(s, 0.9) * 86400000 };
    }),
    head: [
      [`${E.dayStreak(store)}d`, 'day streak'],
      [g.dailyCounts[today] || 0, 'answers today'],
      [`${mastered}/${kana.length}`, 'mastered'],
      [mins >= 60 ? `${(mins / 60).toFixed(1)}h` : `${mins}m`, 'study time'],
    ],
    totals: `${g.reviewCount.toLocaleString('en')} answers in all${g.reviewCount ? `, ${acc}% right` : ''}. ${reviewedKana.length} kana seen, longest run of right answers on one kana: ${Math.max(0, ...reviewedKana.map((r) => r.bestStreak))}.`,
  });
}

// ---------------------------------------------------------------- review loop
function startSession(modeKey, poolOverride = null, label = null) {
  const mode = MODES[modeKey];
  let pool = poolOverride || mode.pool();
  if (!pool.length) {
    toast(modeKey === 'weak' ? 'No weak kana yet. Review a bit first.' : 'Nothing here yet. This only uses kana you’ve already seen, so start with Smart review.');
    return;
  }

  // Smart review is FINITE: a daily queue of due + new kana that ends when
  // worked down. Misses get re-queued (they're still "due"). Other modes
  // (weak/speed/random/row drills) stay endless practice grinds.
  const write = modeKey === 'writing';
  const finite = write || (modeKey === 'smart' && !poolOverride);
  let queue = null, newSet = null;
  if (write) queue = pool.map((k) => k.char);
  else if (finite) {
    const dq = E.dueQueue(store, batchSize.newPerDay());
    pool = dq.pool;
    queue = dq.pool.map((k) => k.char);          // remaining chars to clear
    newSet = new Set(dq.fresh.map((k) => k.char)); // which are new (for daily gate)
  }

  session = {
    modeKey, pool, history: [], current: null, answered: false,
    shownAt: 0, count: 0, correct: 0, combo: 0, bestCombo: 0, placement: null,
    finite, write, queue, newSet, cleared: 0, total: queue ? queue.length : 0,
    base: finite && !write ? F.clearedToday(store.global) : 0, xp: xpNow(), earned: store.global.earned || 0,
  };
  $('hud-mode').textContent = label || mode.name;
  $('speedbar').hidden = !mode.speed;
  $('session-bar').hidden = false;
  $('session-bar-fill').style.width = '0%';
  $('placement-progress').hidden = true;
  markSessionDay();
  syncHint();
  setWriteView(write);
  show('view-review');
  nextCard();
}

function markSessionDay() {
  const today = E.isoDay();
  if (!store.global.sessionDates.includes(today)) store.global.sessionDates.push(today);
}

function nextCard() {
  if (session.write) { nextWriting(); return; }
  const mode = MODES[session.modeKey];

  // Finite session: pick from the remaining queue; finish when empty.
  if (session.finite) {
    if (!session.queue.length) return finishDaily();
    // weighted pick limited to the queue, still avoiding the last 3 shown
    const queuePool = session.pool.filter((k) => session.queue.includes(k.char));
    session.current = E.pickNext(store, queuePool, session.history, { uniform: false });
    // count a new card against the daily gate the first time it's shown
    if (session.newSet.has(session.current.char)) {
      session.newSet.delete(session.current.char);
      const today = E.isoDay();
      store.global.newByDay[today] = (store.global.newByDay[today] || 0) + 1;
    }
  } else {
    session.current = E.pickNext(store, session.pool, session.history, { uniform: !!mode.uniform });
  }

  session.history.push(session.current.char);
  session.answered = false;
  session.awaitingAdvance = false;
  session.cardToken = (session.cardToken || 0) + 1;
  session.shownAt = performance.now();

  const k = $('kana-display');
  k.textContent = session.current.char;
  k.className = 'kt-kana';
  k.style.fontFamily = pickFont();
  void k.offsetWidth; // restart animation
  k.classList.add('enter');

  $('feedback').innerHTML = '&nbsp;';
  $('feedback').className = 'kt-feedback';
  const input = $('answer-input');
  input.value = '';
  input.disabled = false;
  input.focus();

  if (mode.speed) restartSpeedbar();
}

// ---------------------------------------------------------------- writing
// The sound is shown, you write the kana: on screen or on paper (settings.writeOn).
let strokeData = null;
const loadStrokes = () => (strokeData = strokeData || fetch('../../data/kana/strokes.json?v=1').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch((e) => { strokeData = null; throw e; }));
function setWriteView(on) {
  $('write-zone').hidden = !on;
  ['kana-display', 'feedback', 'answer-form', 'hint-line'].forEach((id) => { $(id).hidden = on; });
  if (on) $('answer-input').blur();
}
// じ and ぢ sound the same, so say which one is meant
function soundOf(k) {
  const same = KANA.filter((x) => x.script === k.script && x.reading === k.reading && x !== k);
  const own = same.length ? k.accepted.find((a) => !same.some((x) => x.accepted.includes(a))) : null;
  return { reading: k.reading, note: `${k.script}${own && own !== k.reading ? `, the one typed “${own}”` : ''}` };
}
let stopPaper = null;
function dropPaper() { if (stopPaper) { stopPaper(); stopPaper = null; } }

async function nextWriting() {
  dropPaper();
  if (!session.queue.length) { finishSession(); return; }
  const s = session, k = (s.current = BY_CHAR[s.queue[0]]);
  s.answered = false;
  s.awaitingAdvance = false;
  const token = (s.cardToken = (s.cardToken || 0) + 1);
  const zone = $('write-zone'), body = document.createElement('div'), said = document.createElement('p');
  updateHUD();
  zone.scrollTop = 0;
  const how = store.settings.writeOn;
  const put = (cls, text) => { const p = document.createElement('p'); p.className = cls; p.textContent = text; return p; };
  body.className = 'wr-body';
  if (!how) { zone.replaceChildren(put('wr-sound', 'How do you want to write?'), body); W.chooseHow(body, setWriteOn); return; }
  let strokes;
  try { strokes = await loadStrokes(); } catch {
    if (session !== s || s.cardToken !== token) return;
    zone.replaceChildren(put('wr-ask', 'Couldn’t load the stroke order. Check your connection.'));
    const retry = document.createElement('button');
    retry.className = 'btn btn-primary'; retry.type = 'button'; retry.textContent = 'Try again';
    retry.addEventListener('click', nextWriting);
    zone.append(retry);
    return;
  }
  if (session !== s || s.finished || s.cardToken !== token) return;
  s.shownAt = performance.now();
  const { reading, note } = soundOf(k), sound = put('wr-sound', reading), small = document.createElement('small');
  small.textContent = note;
  sound.append(small);
  said.className = 'wr-said';
  said.setAttribute('role', 'status');
  zone.replaceChildren(put('wr-ask', 'Write the kana for…'), sound, body);
  const chars = [...k.char], paths = chars.map((c) => strokes[c] || []);
  if (how === 'paper') {
    stopPaper = W.onPaper(body, { area: zone, chars, strokes: paths, onSwitch: () => setWriteOn('screen'), onGrade: (ok) => { gradeKana(k, ok); nextWriting(); } });
    return;
  }
  zone.append(said);
  W.onScreen(body, {
    chars, strokes: paths, level: 'guided', checking: 'standard', onSwitch: () => setWriteOn('paper'),
    onFeedback: (msg, kind) => { said.textContent = msg; said.className = `wr-said${kind === 'miss' ? ' is-miss' : ''}`; },
    onDone: (r) => {
      const ok = gradeWriting(r) !== 'again', clean = ok && !r.misses && !r.slips;
      gradeKana(k, ok);
      said.className = `wr-said ${ok ? 'is-ok' : 'is-miss'}`;
      said.textContent = r.revealed ? 'Shown. You’ll see it again soon.' : clean ? 'Clean. Every stroke right.' : ok ? `Done, with ${r.misses} miss${r.misses === 1 ? '' : 'es'}.` : 'Keep practicing this one.';
      const next = document.createElement('button');
      next.className = 'btn btn-primary'; next.type = 'button'; next.textContent = 'Continue';
      const go = () => { if (session === s && !s.finished && s.cardToken === token) nextWriting(); };
      next.addEventListener('click', go);
      zone.append(next);
      next.focus({ preventScroll: true });
      requestAnimationFrame(() => next.scrollIntoView({ block: 'nearest' }));
      if (clean) setTimeout(go, 1300);
    },
  });
}
function setWriteOn(how) {
  store.settings.writeOn = how;
  S.save(store);
  if ($('opt-write')) $('opt-write').value = how;
  if (session && session.write && !session.finished) nextWriting();
}
function gradeKana(k, ok) {
  const s = session, today = E.isoDay();
  E.applyWriting(store, k, ok);
  store.global.dailyCounts[today] = (store.global.dailyCounts[today] || 0) + 1;
  store.global.studyTimeMs += Math.min(40000, performance.now() - s.shownAt);
  s.count++;
  s.queue.shift();
  buzz(ok);
  if (ok) {
    s.correct++; s.combo++; s.cleared++;
    s.bestCombo = Math.max(s.bestCombo, s.combo);
    P.earn(store.global, 1);
    comboFeedback();
  } else {
    s.combo = 0;
    s.requeues = s.requeues || {};
    const n = s.requeues[k.char] || 0;
    if (n < 2) { s.requeues[k.char] = n + 1; s.queue.splice(Math.min(3, s.queue.length), 0, k.char); } else s.cleared++;
  }
  updateHUD();
  S.save(store);
}

function pickFont() {
  if (!store.settings.fontRotation) return JP_FONTS[0];
  // weight toward the standard gothic face; more variety as the user matures
  const r = Math.random();
  const variety = Math.min(0.5, store.global.reviewCount / 2000 + 0.15);
  if (r > variety) return JP_FONTS[0];
  return JP_FONTS[1 + Math.floor(Math.random() * (JP_FONTS.length - 1))];
}

function restartSpeedbar() {
  const bar = $('speedbar').firstElementChild;
  bar.classList.remove('run');
  void bar.offsetWidth;
  bar.classList.add('run');
}

function submitAnswer() {
  const input = $('answer-input');
  if (session.finished) return;
  if (session.placement) return submitPlacement(input.value);

  if (session.awaitingAdvance) { advance(); return; }
  const raw = input.value;
  if (!raw.trim()) return;

  const kana = session.current;
  const revealed = raw.trim() === '?';
  const correct = !revealed && E.grade(kana, raw);
  const levelBefore = store.kana[kana.char] ? E.masteryLevel(store.kana[kana.char]) : 0;
  const unlockedBefore = E.unlockedStageIds(store);

  E.applyAnswer(store, kana, correct);
  const today = E.isoDay();
  store.global.dailyCounts[today] = (store.global.dailyCounts[today] || 0) + 1;
  store.global.studyTimeMs += Math.min(15000, performance.now() - session.shownAt);

  session.count++;
  session.answered = true;
  session.awaitingAdvance = true;
  const k = $('kana-display'), fb = $('feedback');

  if (correct) {
    session.correct++;
    session.combo++;
    session.bestCombo = Math.max(session.bestCombo, session.combo);
    buzz(true);
    P.earn(store.global, session.finite ? 2 : 1);
    if (session.finite) {
      F.clearOne(store.global);
      session.queue = session.queue.filter((c) => c !== kana.char);
      session.cleared++;
    }
    k.classList.add('hit');
    fb.innerHTML = `<span class="ok">✓ ${kana.reading}</span>`;
    fb.className = 'kt-feedback show';
    comboFeedback();
    levelUpCheck(kana, levelBefore);
    unlockCheck(unlockedBefore);
    const token = session.cardToken;
    setTimeout(() => {
      if (session && !session.finished && session.awaitingAdvance && session.cardToken === token) advance();
    }, 380);
  } else {
    session.combo = 0;
    buzz(false);
    // finite session: re-queue a missed kana so it comes back — but cap how
    // many times, so a persistently-missed card can't make the session endless.
    if (session.finite) {
      session.requeues = session.requeues || {};
      const r = (session.requeues[kana.char] || 0);
      if (r < 4 && !session.queue.includes(kana.char)) {
        session.queue.push(kana.char);
        session.requeues[kana.char] = r + 1;
      } else if (r >= 4) {
        // give up on it for this session; it stays due for next time
        session.queue = session.queue.filter((c) => c !== kana.char);
        session.cleared++;
      }
    }
    store.recentMisses = store.recentMisses.filter((c) => c !== kana.char);
    store.recentMisses.push(kana.char);
    const confusedWith = revealed ? null : E.detectConfusion(kana, raw, new Set(E.unlockedKana(store).map((x) => x.char)));
    if (confusedWith) E.recordConfusion(store, kana.char, confusedWith);
    k.classList.add('miss');
    fb.innerHTML = revealed
      ? `<span class="truth">it's <strong>${kana.reading}</strong></span>`
      : `<span class="no">✗ ${escapeHTML(E.normalize(raw)) || '…'}</span>
      <span class="truth">it's <strong>${kana.reading}</strong></span>
      ${confusedWith ? `<span class="confused">you typed <span lang="ja">${confusedWith}</span>'s reading</span>` : ''}`;
    fb.className = 'kt-feedback show';
    input.value = ''; // held state — Enter to continue
  }
  updateHUD();
  S.save(store);
}

function advance() {
  if (!session) return;
  session.awaitingAdvance = false;
  if (session.finite) {
    if (!session.queue.length) return finishDaily();
    return nextCard();
  }
  // endless practice modes keep the every-N checkpoint pacing
  if (session.count > 0 && session.count % batchSize() === 0) showSummary();
  else nextCard();
}

const batchSize = () => {
  const n = parseInt(store.settings.batchSize, 10);
  return Number.isFinite(n) && n >= 5 ? n : 25;
};
batchSize.newPerDay = () => {
  const n = parseInt(store.settings.newPerDay, 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(1000, n) : 15;
};

function updateSessionBar() {
  let pct;
  if (session.finite) {
    pct = session.total ? ((session.base + session.cleared) / (session.base + session.total)) * 100 : 0;   // carries on from earlier today
  } else {
    const b = batchSize();
    const inBatch = session.count % b;
    pct = session.count === 0 ? 0 : (inBatch === 0 ? 100 : (inBatch / b) * 100);
  }
  $('session-bar-fill').style.width = `${Math.min(100, pct)}%`;
}

// The end-of-session card: XP, rank and what's left. Your place is always
// saved, so leaving halfway just means the rest is still in today's queue.
function finishSession() {
  if (!session || session.finished) return;
  session.finished = true;
  session.awaitingAdvance = false;
  dropPaper();
  S.save(store, { now: true });
  const { count, correct, finite, bestCombo } = session;
  const left = finite ? session.queue.length : 0;
  const acc = count ? Math.round((correct / count) * 100) : 100;
  const xp = xpNow();
  const earned = (store.global.earned || 0) - session.earned;
  P.trackXp('kana', xp);
  const card = finishCard({ from: session.xp, to: xp, title: 'Kana rank', parts: [['Right answers', earned], ['Kana that moved up', xp - session.xp - earned]] });
  $('summary-eyebrow').textContent = left ? 'see you soon' : finite ? 'done for today' : 'session done';
  $('summary-title').textContent = left ? 'Saved your place.' : finite ? 'Queue clear.' : 'Nice work.';
  $('summary-stats').replaceChildren(card.el);
  $('summary-hook').textContent = `${count} answered, ${acc}% right, best streak ×${bestCombo}.${left ? ` ${left} left whenever you’re ready.` : ''}`;
  const more = $('btn-summary-continue');
  more.textContent = left || !finite ? 'Keep going' : 'Custom study';
  more.dataset.action = left || !finite ? 'resume' : 'custom';
  $('btn-summary-end').textContent = 'Done';
  // The card says it all: clear the small pop-ups so they don't cover its buttons
  toastQueue.length = 0;
  document.querySelectorAll('.kt-toast').forEach((t) => t.classList.add('is-gone'));
  $('summary-overlay').hidden = false;
  $('btn-summary-end').focus({ preventScroll: true });
  $('answer-input').blur();
  card.play();
}
const finishDaily = finishSession;

function comboFeedback() {
  const el = $('hud-combo');
  el.textContent = `×${session.combo}`;
  el.classList.remove('pop', 'hot', 'blazing');
  void el.offsetWidth;
  el.classList.add('pop');
  if (session.combo >= 25) el.classList.add('blazing');
  else if (session.combo >= 10) el.classList.add('hot');
  if ([10, 25, 50, 100].includes(session.combo)) {
    toast(`<strong>×${session.combo} streak</strong>, locked in.`, 'kt-toast-combo');
  }
}

function levelUpCheck(kana, before) {
  const after = E.masteryLevel(store.kana[kana.char]);
  if (after > before && after >= 2) {
    toast(`<span lang="ja" class="kt-toast-kana">${kana.char}</span> reached <strong>${E.LEVEL_NAMES[after]}</strong>`, after === 4 ? 'kt-toast-mastered' : '');
  }
}

function unlockCheck(before) {
  const after = E.unlockedStageIds(store);
  for (const id of after) {
    if (!before.has(id)) {
      const s = STAGES.find((x) => x.id === id);
      toast(`<strong>Stage ${id} unlocked</strong>. ${s.name}`, 'kt-toast-unlock');
    }
  }
}

function updateHUD() {
  $('hud-count').textContent = session.finite ? `${session.queue.length} left` : `${session.count} reviewed`;
  $('hud-acc').textContent = session.count ? `${Math.round((session.correct / session.count) * 100)}%` : '— %';
  updateSessionBar();
}

function showSummary() {
  $('btn-summary-end').textContent = 'End session';
  $('summary-eyebrow').textContent = 'checkpoint';
  $('btn-summary-continue').textContent = 'Keep going';
  delete $('btn-summary-continue').dataset.action;
  const acc = Math.round((session.correct / session.count) * 100);
  $('summary-title').textContent = `${session.count} down.`;
  $('summary-stats').innerHTML = [
    [`${acc}%`, 'accuracy'],
    [`×${session.bestCombo}`, 'best streak'],
    [E.dueCount(store), 'still due'],
  ].map(([v, l]) => `<div class="kt-stat"><span class="kt-stat-v">${v}</span><span class="kt-stat-l">${l}</span></div>`).join('');
  const near = E.nearlyMastered(store);
  $('summary-hook').innerHTML = near.length
    ? `<p><span lang="ja">${near.join(' ')}</span> ${near.length === 1 ? 'is' : 'are'} a few correct answers from <strong>Mastered</strong>.</p>`
    : '';
  $('summary-overlay').hidden = false;
  $('btn-summary-continue').focus();
}

function endSession() {
  S.save(store, { now: true });
  // After real use, ask the browser to keep this data (Chrome/Safari decide
  // silently; Firefox may ask once)
  if (!persisted && store.global.reviewCount > 0) {
    requestPersistence().then((p) => { persisted = p; renderBackup(); });
  }
  if (session) markSessionEnd();
  dropPaper();
  setWriteView(false);
  session = null;
  $('summary-overlay').hidden = true;
  show('view-dashboard');
  renderDashboard();
}

// ---------------------------------------------------------------- placement
function openPlacement() {
  $('placement-intro').hidden = false;
  $('placement-results').hidden = true;
  show('view-placement');
}

function startPlacement() {
  session = {
    modeKey: 'smart', history: [], answered: false, count: 0, correct: 0,
    combo: 0, bestCombo: 0, shownAt: 0,
    placement: {
      stage: 1, queue: E.placementSample(1), index: 0,
      stageCorrect: 0, results: new Map(), passedThrough: 0, perStage: [],
    },
  };
  setWriteView(false);
  $('hud-mode').textContent = 'Placement test';
  syncHint();
  $('speedbar').hidden = true;
  $('session-bar').hidden = true;
  show('view-review');
  nextPlacementCard();
}

function nextPlacementCard() {
  const p = session.placement;
  session.current = p.queue[p.index];
  session.answered = false;
  const k = $('kana-display');
  k.textContent = session.current.char;
  k.className = 'kt-kana enter';
  k.style.fontFamily = JP_FONTS[0]; // placement is always the standard face
  $('feedback').innerHTML = '&nbsp;';
  $('feedback').className = 'kt-feedback';
  const prog = $('placement-progress');
  prog.hidden = false;
  prog.innerHTML = `Stage ${p.stage} · ${STAGES[p.stage - 1].name} · <strong>${p.index + 1}/${E.PLACEMENT_SAMPLE}</strong>`;
  const input = $('answer-input');
  input.value = '';
  input.focus();
}

function submitPlacement(raw) {
  if (session.answered) return; // placement: no held state, flows continuously
  if (!raw.trim()) return;
  const p = session.placement;
  const kana = session.current;
  const correct = E.grade(kana, raw);
  p.results.set(kana.char, correct);
  if (correct) p.stageCorrect++;
  session.count++;
  if (correct) session.correct++;

  const k = $('kana-display'), fb = $('feedback');
  k.classList.add(correct ? 'hit' : 'miss');
  fb.innerHTML = correct
    ? `<span class="ok">✓ ${kana.reading}</span>`
    : `<span class="no">✗</span> <span class="truth">it's <strong>${kana.reading}</strong></span>`;
  fb.className = 'kt-feedback show';
  $('answer-input').value = '';
  updateHUD();

  session.answered = true;
  setTimeout(() => {
    p.index++;
    if (p.index < p.queue.length) { nextPlacementCard(); return; }
    // stage finished
    const passed = p.stageCorrect >= E.PLACEMENT_PASS;
    p.perStage.push({ stage: p.stage, correct: p.stageCorrect, passed });
    E.seedPlacement(store, p.stage, p.results, passed);
    if (passed) {
      if (!store.overrides.unlockedStages.includes(p.stage + 1) && p.stage < 8) {
        store.overrides.unlockedStages.push(p.stage + 1);
      }
      p.passedThrough = p.stage;
      if (p.stage < 7) {
        p.stage++;
        p.queue = E.placementSample(p.stage);
        p.index = 0; p.stageCorrect = 0; p.results = new Map();
        nextPlacementCard();
        return;
      }
    }
    finishPlacement();
  }, correct ? 350 : 1100);
}

function finishPlacement() {
  S.save(store, { now: true });
  markSessionDay();
  const p = session.placement;
  session = null;
  const passed = p.passedThrough;
  $('placement-intro').hidden = true;
  $('placement-results').hidden = false;
  $('placement-result-title').textContent =
    passed >= 7 ? 'Full clear. 完璧.' :
    passed >= 1 ? `You tested through Stage ${passed}.` :
    'Starting from the top.';
  $('placement-result-body').innerHTML = `
    <ul class="kt-placement-list">
      ${p.perStage.map((s) => `
        <li class="${s.passed ? 'pass' : 'fail'}">
          <span>${STAGES[s.stage - 1].name}</span>
          <span>${s.correct}/${E.PLACEMENT_SAMPLE} ${s.passed ? '· passed' : '· start here'}</span>
        </li>`).join('')}
    </ul>
    <p class="kt-placement-copy">${passed >= 1
      ? `Nice, you already know ${passed >= 8 ? 'all 8 stages' : passed === 1 ? 'stage 1' : `stages 1–${passed}`}. ${passed >= 8 ? '' : `Stage ${passed + 1} is open now. `}Smart review will still quiz you on the old ones once in a while.`
      : 'All good! Let’s get grinding. Smart review will start you on basic hiragana.'}</p>`;
  show('view-placement');
  renderDashboard();
}

// ---------------------------------------------------------------- wiring
$('btn-start').addEventListener('click', () => {
  if (selectedMode === 'smart') {
    const due = E.dueCount(store);
    const newRemaining = Math.max(0, batchSize.newPerDay() - E.newSeenToday(store));
    const fresh = Math.min(newRemaining, E.newKana(store).length);
    if (due + fresh === 0) { openCustomStudy(); return; }
  }
  startSession(selectedMode);
});
$('btn-placement').addEventListener('click', openPlacement);
$('btn-placement-start').addEventListener('click', startPlacement);
$('btn-placement-cancel').addEventListener('click', () => show('view-dashboard'));
$('btn-placement-review').addEventListener('click', () => startSession('smart'));
$('btn-placement-dash').addEventListener('click', () => { renderDashboard(); show('view-dashboard'); });
// Leaving after at least one answer shows what you earned first
const leave = () => (session && !session.placement && session.count && !session.finished ? finishSession() : endSession());
$('btn-end').addEventListener('click', leave);
$('btn-summary-continue').addEventListener('click', () => {
  $('summary-overlay').hidden = true;
  if ($('btn-summary-continue').dataset.action === 'custom') {
    openCustomStudy();
    return;
  }
  if ($('btn-summary-continue').dataset.action === 'resume' && session) {
    session.finished = false;
    session.xp = xpNow();
    session.earned = store.global.earned || 0;
    nextCard();
    return;
  }
  $('session-bar-fill').style.width = '0%';
  nextCard();
});
$('btn-summary-end').addEventListener('click', leave);

// Custom study: scroll the dashboard's mode chips into view so the user can
// pick an endless practice mode (weak/speed/random/etc.) past the daily queue.
function openCustomStudy() {
  endSession();
  const chips = $('mode-chips');
  if (chips) {
    chips.scrollIntoView({ behavior: 'smooth', block: 'center' });
    chips.classList.add('kt-pulse');
    setTimeout(() => chips.classList.remove('kt-pulse'), 1600);
  }
  toast('Pick a practice mode below for extra reps.');
}

$('answer-form').addEventListener('submit', (e) => { e.preventDefault(); submitAnswer(); });

// Auto-submit: the instant the typed text matches an accepted reading of the
// *shown* card, accept it — no Enter needed. Wrong answers still need Enter,
// so a non-advancing input is itself a signal you're off. Prefix-safe because
// we only ever match against the current card ("n" on な waits for "na";
// "n" on ん accepts immediately, which is correct).
$('answer-input').addEventListener('input', (e) => {
  if (!session || !store.settings.autoSubmit) return;
  if (session.awaitingAdvance || session.answered) return;
  const cur = session.current;
  if (cur && e.target.value.trim() && E.grade(cur, e.target.value)) submitAnswer();
});
document.addEventListener('keydown', (e) => {
  if (!session) return;
  if (e.key === 'Escape') {
    if (!$('summary-overlay').hidden) leave();
    else if (session.placement) { finishPlacement(); }
    else leave();
  }
});
// Hard-block drag panning while reviewing: with the keyboard up, iOS lets
// touches pan the visual viewport even over non-scrollable content. The
// checkpoint summary is exempt so it can scroll internally if needed.
$('view-review').addEventListener('touchmove', (e) => {
  if (!e.target.closest('.kt-summary, .wr-zone')) e.preventDefault();
}, { passive: false });

// keep the input owning the keyboard during review
window.addEventListener('focus', () => { if (session && !session.finished && !session.write) $('answer-input').focus(); });
document.addEventListener('click', (e) => {
  if (session && !session.finished && !session.write && !e.target.closest('button, a, input')) $('answer-input').focus();
});

$('mode-chips').addEventListener('click', (e) => {
  const chip = e.target.closest('.kt-chip');
  if (!chip) return;
  selectedMode = chip.dataset.mode;
  store.settings.lastMode = selectedMode;
  S.save(store);
  $('mode-chips').querySelectorAll('.kt-chip').forEach((c) => c.classList.toggle('is-active', c === chip));
  if (selectedMode === 'smart' || selectedMode === 'writing') renderContinue();
  else $('btn-start').textContent = `Start: ${MODES[selectedMode].name}`;
});

// Guarded wiring: if a control is missing (stale HTML deploy), skip it
// rather than letting one null crash everything after it.
function wire(id, setup) {
  const el = $(id);
  if (el) setup(el);
  else console.warn(`[Kana Trainer] missing #${id} — is index.html up to date?`);
}

wire('opt-fonts', (el) => {
  el.checked = store.settings.fontRotation;
  el.addEventListener('change', (e) => {
    store.settings.fontRotation = e.target.checked;
    S.save(store);
  });
});

// Haptics toggle: only shown on mobile devices; persisted like every setting.
if (IS_TOUCH) {
  const wrap = $('opt-haptics-wrap');
  if (wrap) wrap.hidden = false;
  wire('opt-haptics', (el) => {
    el.checked = store.settings.haptics !== false;
    el.addEventListener('change', (e) => {
      store.settings.haptics = e.target.checked;
      S.save(store);
      if (e.target.checked) buzz(true); // let them feel it
    });
  });
}

wire('opt-auto', (el) => {
  el.checked = store.settings.autoSubmit !== false;
  el.addEventListener('change', (e) => {
    store.settings.autoSubmit = e.target.checked;
    S.save(store);
  });
});

function syncHint() {
  const el = $('hint-line');
  if (!el) return;
  el.textContent = store.settings.autoSubmit
    ? 'auto-advances when right · Enter to check · ? to reveal · Esc to end'
    : 'Enter to answer · ? to reveal · Esc to end';
}

wire('opt-batch', (el) => {
  el.value = String(batchSize());
  el.addEventListener('change', (e) => {
    store.settings.batchSize = parseInt(e.target.value, 10);
    S.save(store);
    toast(`Custom-study checkpoint every <strong>${batchSize()}</strong> cards.`);
  });
});

wire('opt-write', (el) => {
  el.value = store.settings.writeOn || '';
  el.addEventListener('change', () => { store.settings.writeOn = el.value || undefined; S.save(store); });
});

wire('opt-ret', (el) => {
  el.value = String(cleanRetention(store.settings.retention));
  el.addEventListener('change', (e) => {
    store.settings.retention = cleanRetention(e.target.value);
    e.target.value = String(store.settings.retention);
    S.save(store);
    renderStats();
  });
});

wire('opt-new', (el) => {
  el.value = String(batchSize.newPerDay());
  const commit = (e) => {
    let n = parseInt(e.target.value, 10);
    if (!Number.isFinite(n)) n = 15;
    n = Math.max(0, Math.min(1000, n));
    e.target.value = String(n);
    store.settings.newPerDay = n;
    S.save(store);
    renderContinue();
  };
  el.addEventListener('change', commit);
});

// tap a mastery-grid cell → drill that kana's gojūon row
function rowPool(kana) {
  let pool = KANA.filter((x) => x.stage === kana.stage && x.script === kana.script && x.row === kana.row);
  if (pool.length < 4) pool = KANA.filter((x) => x.stage === kana.stage);
  // Kana you've met, plus the one you tapped
  return pool.filter((x) => x === kana || (store.kana[x.char] && store.kana[x.char].reviews > 0));
}
$('mastery-grid').addEventListener('click', (e) => {
  const cell = e.target.closest('.kt-cell');
  if (!cell) return;
  const kana = BY_CHAR[cell.dataset.char];
  if (!kana) return;
  startSession('smart', rowPool(kana), `Row drill · ${kana.char}`);
});

$('btn-export').addEventListener('click', () => {
  S.exportJSON(store);
  renderBackup();
  toast('Backup downloaded. Keep the file somewhere safe.');
});
$('btn-import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const backup = S.parseImport(await file.text());
    const synced = window.jdSync;                                  // signed in: add to what's there (scripts/app/sync.js)
    const current = store.global.reviewCount || 0;
    if (current > 0 && !confirm(synced
      ? `Add ${describeBackup(backup)} to your current progress (${current} reviews)?\n\nYou’re signed in, so nothing is replaced: for each card, the latest answer is kept, and it goes to all your devices.`
      : `Replace your current progress (${current} reviews) with ${describeBackup(backup)}?\n\n` +
      'Tip: export your current progress first if you might want it back.')) {
      e.target.value = '';
      return;
    }
    const restored = S.commitImport(synced ? synced.add(store, backup.store) : { ...backup.store, restoredAt: Date.now() });
    Object.keys(store).forEach((k) => delete store[k]);
    Object.assign(store, restored);
    toast(synced ? 'Backup added to your progress.' : 'Progress restored from backup.');
    window.dispatchEvent(new CustomEvent('jd-sync-now', { detail: 'kana' }));
    renderDashboard();
  } catch (err) {
    toast(`Import failed: ${escapeHTML(err.message)}`, 'kt-toast-error');
  }
  e.target.value = '';
});
$('btn-reset').addEventListener('click', () => {
  if (!confirm('Reset all Kana Trainer progress? This cannot be undone (export first if unsure).')) return;
  Object.assign(store, S.reset());
  toast('All progress reset.');
  renderDashboard();
});

function escapeHTML(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------------------------------------------------------------- the account (scripts/app/sync.js)
const becomeStore = (next) => { Object.keys(store).forEach((k) => delete store[k]); Object.assign(store, next); renderDashboard(); };
window.jdStudy = {
  app: 'kana',
  busy: () => $('view-dashboard').hidden,
  get: () => store,
  set: (next) => becomeStore(S.commitImport({ ...S.defaultStore(), ...next, settings: { ...S.defaultStore().settings, ...next.settings } })),
  reset: () => becomeStore(S.defaultStore()),
};

// ---------------------------------------------------------------- boot
renderDashboard();
if (MODES[store.settings.lastMode]) selectedMode = store.settings.lastMode;
$('mode-chips').querySelectorAll('.kt-chip').forEach((c) =>
  c.classList.toggle('is-active', c.dataset.mode === selectedMode));
if (selectedMode !== 'smart') $('btn-start').textContent = `Start: ${MODES[selectedMode].name}`;
show('view-dashboard');