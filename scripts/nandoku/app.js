// =====================================================================
// app.js — Nandoku Trainer
//
// Rare-kanji words from 漢字でGO!: type the reading, pick the meaning
// (multiple choice, Japanese definitions), on the Kanji Trainer's spaced-
// repetition schedule, plus a Challenge run (timer, three lives, high
// scores). All text from the data is inserted as text, never HTML.
// =====================================================================

import * as D from './data.js?v=4';
import * as S from './storage.js?v=4';
import * as R from '../kanji/srs.js?v=2';
import { toHiragana, finalize } from '../kanji/romaji.js?v=1';
import { requestPersistence, backupStatus, describeBackup, storageWorks, readFileText } from '../study-backup.js';
import * as P from '../study-progress.js?v=4';
import * as F from '../fsrs.js?v=1';
import { finish as finishCard, dayBar, markSessionEnd } from '../study-finish.js?v=2';
import { renderStats as drawStats, retentionNote, cleanRetention } from '../study-stats.js?v=2';
import * as L from '../study-placement.js?v=1';

const $ = (id) => document.getElementById(id);
const store = S.load();
S.flushOnHide(store);
const settings = store.settings;

let selSet = new Set();
let selIds = [];            // term ids in the selected levels
let persisted = false;
const FONT = '"Nandoku Pop"';
const ALL_LEVELS = ['01', '02', '03', '04', '05', '06', '07', '08'];

// ---------------------------------------------------------------- DOM helper
function h(tag, attrs, ...children) {
  const n = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (v === null || v === undefined || v === false) return;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  });
  children.flat().forEach((c) => {
    if (c === null || c === undefined || c === false || c === '') return;
    n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  });
  return n;
}

const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const fmt = new Intl.NumberFormat('en');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const listText = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

// The word as the game draws it: yellow runs in <span class="k">, white runs
// (okurigana, given parts) as plain text. The wiki marks the white runs; for
// other spellings, kana count as white.
const KANA = /^[\u3040-\u30ff\uff66-\uff9f]$/;
function termNodes(t) {
  if (t.segs && t.segs.length) {
    return t.segs.map((run, i) => (i % 2 ? run : run && h('span', { class: 'k' }, run))).filter(Boolean);
  }
  const out = [];
  let run = '';
  let runKanji = null;
  for (const ch of t.term) {
    if (/[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/u.test(ch)) { run += ch; continue; }  // variation selector
    const k = !KANA.test(ch);
    if (runKanji !== null && k !== runKanji) { out.push(runKanji ? h('span', { class: 'k' }, run) : run); run = ''; }
    runKanji = k;
    run += ch;
  }
  if (run) out.push(runKanji ? h('span', { class: 'k' }, run) : run);
  return out;
}

// Loads the font chunks a word needs (unicode-range), without waiting forever
function warmFont(text, wait = 0) {
  if (!text || !document.fonts || !document.fonts.load) return Promise.resolve();
  const p = document.fonts.load(`48px ${FONT}`, text).catch(() => {});
  return wait ? Promise.race([p, sleep(wait)]) : p;
}

// ---------------------------------------------------------------- toasts
function toast(text, kind = '') {
  const t = h('div', { class: `kj-toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, text);
  $('toasts').append(t);
  setTimeout(() => t.classList.add('out'), 3800);
  setTimeout(() => t.remove(), 4300);
}

let saveWarned = false;
function warnSaveFailed() {
  if (saveWarned) return;
  saveWarned = true;
  toast('Progress can\'t be saved in this browser (private mode or storage full). Export it to keep it.', 'error');
}
window.addEventListener('study-save-failed', warnSaveFailed);
if (!storageWorks()) setTimeout(warnSaveFailed, 800);

// ---------------------------------------------------------------- selection
function refreshSelection() {
  const have = D.levelList();
  settings.levels = settings.levels.filter((l) => have.includes(l));
  if (!settings.levels.length && have.length) settings.levels = [have[0]];
  selIds = settings.levels.flatMap((l) => D.inLevel(l).map((t) => t.id));
  selSet = new Set(selIds);
}

function skills() {
  const q = settings.questions;
  const out = [];
  if (q.reading) out.push('reading');
  if (q.meaning) out.push('meaning');
  return out.length ? out : ['reading'];
}
const bestKey = () => [...settings.levels].sort().join('+');
const started = (ids) => ids.filter((id) => store.cards[id] && !R.isNew(store, id));

// ---------------------------------------------------------------- dashboard
function renderLevels() {
  const box = $('level-picker');
  box.replaceChildren(...D.levelList().map((lv) => h('button', {
    class: `kj-chip${settings.levels.includes(lv) ? ' is-on' : ''}`, 'aria-pressed': String(settings.levels.includes(lv)),
    onclick: () => toggleLevel(lv),
  }, D.levelName(lv), h('span', { class: 'kj-chip-count' }, fmt.format(D.levelCount(lv))))));
  const missing = ALL_LEVELS.filter((l) => !D.levelCount(l)).map(Number);
  $('level-note').textContent = [
    missing.length ? `Level${missing.length === 1 ? '' : 's'} ${listText(ranges(missing))} ${missing.length === 1 ? 'isn\'t' : 'aren\'t'} in the word list yet.` : '',
    'Levels 1–3 are partial: the fan wiki hasn\'t written all of them out yet.',
  ].filter(Boolean).join(' ');
}

// [1,2,3,4,8] -> ['1–4', '8']
function ranges(nums) {
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(j > i ? `${nums[i]}–${nums[j]}` : String(nums[i]));
    i = j;
  }
  return out;
}

function toggleLevel(lv) {
  const on = settings.levels.includes(lv);
  if (on && settings.levels.length === 1) { toast('Keep at least one level on.'); return; }
  settings.levels = on ? settings.levels.filter((l) => l !== lv) : [...settings.levels, lv].sort();
  S.save(store);
  refreshSelection();
  renderLevels();
  renderDashboard();
}

function renderOptions() {
  document.querySelectorAll('[data-question]').forEach((c) => { c.checked = !!settings.questions[c.dataset.question]; });
  document.querySelectorAll('.kj-seg').forEach((seg) => {
    seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === String(settings[seg.dataset.setting]))));
  });
  $('opt-new').value = settings.newPerDay;
  $('opt-size').value = String(settings.sessionSize);
  $('opt-auto').checked = settings.autoAdvance;
  renderSchedule();
}

// Every started question: how strong the memory is and when it's due
const memories = (has = () => true) => Object.entries(store.cards).flatMap(([k, c]) => (D.get(k) && has(k) ? ['meaning', 'reading', 'writing'] : [])
  .filter((s) => c[s] && c[s].box).map((s) => ({ s: R.memory(c[s]).s, due: c[s].due })));

function renderSchedule() {
  const fsrs = settings.scheduler !== 'steps';
  $('ret-row').hidden = !fsrs;
  $('opt-ret').value = $('opt-ret-range').value = settings.retention;
  $('sched-note').textContent = fsrs
    ? `Adapts to you: each card comes back just before you’d forget it, like Anki’s FSRS. ${retentionNote(settings.retention, memories(), 'words')} A change applies as each one comes up.`
    : 'The same waits for every card: 10 minutes, then 1, 3, 7, 14, 30, 60, 120 and 240 days. A miss starts over.';
}
function setRetention(v) {
  settings.retention = cleanRetention(v);
  S.save(store);
  renderSchedule();
}
$('opt-ret-range').addEventListener('input', (e) => setRetention(e.target.value));
$('opt-ret').addEventListener('change', (e) => { setRetention(e.target.value); });

function renderDashboard() {
  renderSummary();
  renderContinue();
  renderProgress();
  renderTrouble();
  renderStats();
  renderSchedule();
  renderBackup();
}

function renderSummary() {
  const n = started(selIds).length;
  $('selection-summary').textContent = `${fmt.format(selIds.length)} words selected, ${n === selIds.length ? 'all started' : `${fmt.format(selIds.length - n)} still new`}.`;
}

function newAllowance() {
  return Math.max(0, settings.newPerDay - R.newToday(store));
}

function renderContinue() {
  const unstarted = selIds.filter((id) => R.isNew(store, id));
  const q = R.plan(store, selIds, skills(), { newAllowance: newAllowance(), newKeys: unstarted });
  const left = q.size, done = F.clearedToday(store.global);
  const line = $('continue-line');
  const sub = $('continue-sub');
  if (left) {
    line.textContent = `${fmt.format(left)} ${done ? 'left ' : ''}in today’s queue.`;
    sub.textContent = `${[q.due.length ? `${fmt.format(q.due.length)} to review` : '', q.newItems ? `${q.newItems} new word${q.newItems === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}. About ${Math.max(1, Math.round(left * 0.2))} min, and you can stop anytime.`;
  } else {
    line.textContent = done ? 'Queue clear for today.' : 'All caught up.';
    sub.textContent = unstarted.length ? 'New words unlock again tomorrow. Try a challenge run meanwhile.' : 'Every word here is started. Try a challenge run.';
  }
  $('btn-start').textContent = done && left ? 'Continue' : 'Start review';
  $('btn-start').disabled = !left;
  dayBar($('today-bar'), { done, left });
  $('btn-practice').disabled = !selIds.length;
  $('btn-challenge').disabled = !selIds.length;
  const best = store.best[bestKey()];
  $('btn-challenge').firstChild.textContent = best ? `Challenge run (best ${best.score}) ` : 'Challenge run ';
}

// ---------------------------------------------------------------- find my level
const PLACED_SKILLS = ['reading', 'meaning'];

function openPlacement() {
  const readingOf = (id) => { const t = D.get(id); return t && t.readings[0] ? t.readings[0] : ''; };
  L.runPlacement({
    title: 'Find your Nandoku level.', noun: 'words',
    levels: D.levelList().filter((lv) => /^\d+$/.test(lv)).map((lv) => ({ id: lv, name: D.levelName(lv), keys: D.inLevel(lv).map((t) => t.id) })),
    ask: (id, pool) => {
      const answer = readingOf(id);
      const options = answer && L.options(answer, pool, readingOf);
      return options ? { prompt: D.get(id).term, promptClass: 'nd-pop', label: 'How is this read?', answer, options, optionsClass: 'is-reading', optionsLang: 'ja' } : null;
    },
    nextLabel: (lv) => `Add ${lv.name} to what I'm studying`,
    save: ({ passed, stoppedAt, next }) => {
      const isNew = (id) => R.isNew(store, id);
      let n = 0;
      passed.forEach((r) => { n += L.credit(store, { right: r.right, known: r.known, skills: PLACED_SKILLS, isNew }); });
      if (stoppedAt) n += L.credit(store, { right: stoppedAt.right, skills: PLACED_SKILLS, isNew });
      if (next && !settings.levels.includes(next.id)) settings.levels = [...settings.levels, next.id].sort();
      afterCredit(n);
    },
  });
}

function markKnown(lv) {
  const ids = D.inLevel(lv).map((t) => t.id).filter((id) => R.isNew(store, id));
  if (!ids.length || !confirm(`Mark the ${ids.length} new words in ${D.levelName(lv)} as known?\n\nThey count as familiar (not mastered) and come back for quick checks, about 25 a day, so anything you've forgotten gets caught.`)) return;
  afterCredit(L.credit(store, { known: ids, skills: PLACED_SKILLS, isNew: (id) => R.isNew(store, id) }));
}

function afterCredit(n) {
  S.save(store, { now: true });
  refreshSelection();
  renderLevels();
  renderDashboard();
  if (n) toast(`${fmt.format(n)} words marked as familiar.`);
}

const xpNow = () => P.totalXp(store.global, P.tally(Object.keys(store.cards).filter((id) => D.get(id)).map((id) => R.mastery(store, id, skills()))).xp);

// The Progress page covers the levels you study, all of them, or ones ticked there (scopePicks)
const scope = () => (['all', 'pick'].includes(settings.scope) ? settings.scope : 'selected');
const showAll = () => scope() === 'all';
const picks = () => D.levelList().filter((lv) => (settings.scopePicks || settings.levels).map(String).includes(String(lv)));
let scopeSet = new Set();       // words the Progress page covers, set as it's drawn
const inScope = (id) => Boolean(D.get(id)) && (showAll() || scopeSet.has(id));
function setScope(v, ids) {
  settings.scope = v;
  if (v === 'pick') settings.scopePicks = ids || picks();
  S.save(store);
  renderDashboard();
}
function studyThese() {
  settings.levels = [...picks()].sort();
  settings.scope = 'selected';
  S.save(store);
  refreshSelection();
  renderLevels();
  renderDashboard();
  toast('Now studying these levels.');
}

function renderProgress() {
  const sk = skills();
  const all = showAll();
  const pl = P.plan(store.global, settings.newPerDay);
  P.scopeSwitch($('scope'), {
    value: scope(), options: [['selected', 'Studying'], ['all', 'All levels'], ['pick', 'Choose']], onpick: (v) => setScope(v),
    groups: [{ title: 'Levels', items: D.levelList().map((lv) => ({ id: String(lv), label: D.levelName(lv) })) }],
    picked: picks().map(String), onticks: (t) => setScope('pick', t), study: { label: 'Study these', go: studyThese },
  });
  const avgBox = (id) => { const c = store.cards[id] || {}; return sk.reduce((t, s) => t + (c[s] ? c[s].box : 0), 0) / sk.length; };
  const growing = (ids) => ids.filter((id) => !R.isNew(store, id) && R.mastery(store, id, sk) !== 4).map(avgBox);
  const levels = all ? D.levelList() : scope() === 'pick' ? picks() : D.levelList().filter((lv) => settings.levels.includes(lv));
  const ids = [...new Set(levels.flatMap((lv) => D.inLevel(lv).map((t) => t.id)))];
  scopeSet = new Set(ids);
  $('scope-none').hidden = ids.length > 0;
  const fresh = ids.filter((id) => R.isNew(store, id)), left = fresh.length;
  // New words arrive in the order of your selected levels
  const queue = new Map();
  selIds.filter((id) => R.isNew(store, id)).forEach((id, i) => queue.set(id, i + 1));
  const studied = levels.every((lv) => settings.levels.includes(lv));
  P.board($('left-board'), {
    total: ids.length, left, mastered: ids.filter((id) => R.mastery(store, id, sk) === 4).length, noun: 'words', plan: pl,
    today: R.newToday(store), outlook: P.outlook({ left, plan: pl, queued: studied ? Math.max(0, ...fresh.map((id) => queue.get(id) || 0)) || left : left, boxes: growing(ids) }),
  });
  $('level-progress').replaceChildren(...(levels.length ? [P.deckHead()] : []), ...levels.map((lv) => {
    const on = settings.levels.includes(lv);
    const mine = D.inLevel(lv).map((t) => t.id);
    const t = P.tally(mine.map((id) => (R.isNew(store, id) ? 0 : Math.max(1, R.mastery(store, id, sk)))));
    const n = t.counts[0];
    const est = P.outlook({ left: n, plan: pl, queued: on ? Math.max(0, ...mine.map((id) => queue.get(id) || 0)) : n, boxes: growing(mine) });
    const best = store.best[lv];
    return P.deckRow({
      id: lv, name: D.levelName(lv), t, off: !on, due: R.dueCount(store, mine, sk),
      when: est.newDays == null ? '' : on ? `last new one ${P.dateText(est.newDays)}` : `${P.spanText(est.newDays)} of new words`,
      notes: [on && t.counts[4] < t.total && est.doneDays != null ? `All mastered around ${P.dateText(est.doneDays)}.` : '', best ? `Best challenge run: ${best.score}.` : ''],
      actions: [
        on && settings.levels.length === 1 ? null : h('button', { class: 'btn-link', onclick: () => toggleLevel(lv) }, on ? 'Stop studying' : 'Study this level'),
        n ? h('button', { class: 'btn-link', onclick: () => markKnown(lv) }, 'Mark as known') : null],
    });
  }));
  const xp = xpNow();
  const { today, levelUp } = P.trackXp('nandoku', xp);
  $('rank-card').replaceChildren(P.rankCard({ xp, today, title: 'Nandoku rank' }));
  if (levelUp) toast(`Level up! Nandoku rank ${levelUp}.`);
  $('pace-note').textContent = `${P.paceText(pl.pace, 'words')} Mastered means you’d remember it for two months or more, in every question type you study.`;
}

function renderTrouble() {
  const list = Object.entries(store.misses).filter(([id, n]) => n > 0 && inScope(id)).sort((a, b) => b[1] - a[1]).slice(0, 30);
  $('trouble').replaceChildren(list.length
    ? h('div', { class: 'kj-trouble' }, list.map(([id, n]) => h('button', { class: 'kj-trouble-item nd-pop', lang: 'ja', onclick: () => openDetail(id) },
      D.get(id).term, h('span', { class: 'kj-trouble-n' }, `×${n}`))))
    : h('p', { class: 'kj-empty' }, 'Nothing yet. Words you miss will show up here.'));
}

function streakDays() {
  const days = new Set(store.global.sessionDates);
  let n = 0;
  const d = new Date();
  if (!days.has(R.today(d.getTime()))) d.setDate(d.getDate() - 1);
  while (days.has(R.today(d.getTime()))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

function renderStats() {
  const g = store.global;
  const ids = Object.keys(store.cards).filter((id) => inScope(id) && !R.isNew(store, id));
  const mastered = ids.filter((id) => R.mastery(store, id, skills()) === 4).length;
  const mins = Math.round(g.studyTimeMs / 60000);
  const best = store.best[bestKey()];
  drawStats($('stats'), {
    global: g, items: memories(inScope), where: { all: 'All levels', pick: 'Chosen levels', selected: 'Levels you study' }[scope()], whole: 'All levels', noun: 'words', unit: 'question',
    goal: settings.scheduler === 'steps' ? 0 : settings.retention,
    head: [
      [`${streakDays()}d`, 'day streak'],
      [fmt.format(g.dailyCounts[R.today()] || 0), 'answers today'],
      [fmt.format(mastered), 'words mastered'],
      [mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`, 'study time'],
    ],
    totals: `${fmt.format(g.reviewCount)} answers in all${g.reviewCount ? `, ${Math.round((g.totalCorrect / g.reviewCount) * 100)}% right` : ''}. ${fmt.format(ids.length)} words started${{ all: '', pick: ' in these levels', selected: ' in what you’re studying' }[scope()]}.${best ? ` Best challenge run: ${best.score}.` : ''}`,
  });
}

function renderBackup() {
  const g = store.global;
  const { text, nudge } = backupStatus({ lastExportAt: g.lastExportAt, reviewsSince: g.reviewCount - (g.reviewsAtExport || 0), persisted });
  const el = $('backup-status');
  el.textContent = nudge ? `${text} Time for a backup: export your progress.` : text;
  el.classList.toggle('is-nudge', nudge);
}

if (navigator.storage && navigator.storage.persisted) {
  navigator.storage.persisted().then((p) => { persisted = p; renderBackup(); }).catch(() => {});
}

// ---------------------------------------------------------------- options wiring
document.querySelectorAll('.kj-seg').forEach((seg) => {
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const v = b.dataset.value;
    settings[seg.dataset.setting] = /^\d+$/.test(v) ? Number(v) : v;
    S.save(store);
    renderOptions();
  });
});
document.querySelectorAll('[data-question]').forEach((c) => {
  c.addEventListener('change', () => {
    settings.questions[c.dataset.question] = c.checked;
    if (!Object.values(settings.questions).some(Boolean)) {
      settings.questions[c.dataset.question] = true;
      c.checked = true;
      toast('Keep at least one question type on.');
    }
    S.save(store);
    renderDashboard();
  });
});
$('opt-new').addEventListener('change', (e) => {
  settings.newPerDay = Math.max(0, Math.min(200, parseInt(e.target.value, 10) || 0));
  e.target.value = settings.newPerDay;
  S.save(store);
  renderContinue();
  renderProgress();
});
$('opt-size').addEventListener('change', (e) => { settings.sessionSize = parseInt(e.target.value, 10) || 20; S.save(store); renderContinue(); });
$('opt-auto').addEventListener('change', (e) => { settings.autoAdvance = e.target.checked; S.save(store); });

// ---------------------------------------------------------------- session
let session = null;
let current = null;   // { q, t, answered, ... }

function startSession(mode) {
  const sk = skills();
  let queue;
  if (mode === 'challenge') {
    queue = shuffle([...selIds]).map((key) => ({ key, skill: 'reading', isNew: false }));
  } else if (mode === 'practice') {
    const pool = started(selIds);
    queue = R.practiceQueue(store, pool.length >= 8 ? pool : selIds, sk, settings.sessionSize);
  } else {
    const newKeys = selIds.filter((id) => R.isNew(store, id));
    queue = R.smartQueue(store, selIds, sk, { newAllowance: newAllowance(), newKeys });
  }
  if (!queue.length) { toast('Nothing to review right now. Try extra practice or a challenge run.'); return; }
  session = {
    mode, queue, i: 0, answered: 0, right: 0, wrong: 0, streak: 0, bestStreak: 0,
    lives: 3, score: 0, missed: new Set(), retries: new Map(), introduced: new Set(), startedAt: Date.now(),
    base: F.clearedToday(store.global), xp: xpNow(), earned: store.global.earned || 0,
  };
  $('hud-mode').textContent = mode === 'challenge' ? 'Challenge' : mode === 'practice' ? 'Practice' : 'Review';
  $('hud-lives').hidden = mode !== 'challenge';
  show('view-review');
  updateHud();
  next();
}

function updateHud() {
  const s = session;
  if (!s) return;
  const challenge = s.mode === 'challenge';
  $('hud-count').textContent = challenge ? `Score ${s.score}` : `${fmt.format(s.queue.length - s.i)} left`;
  $('hud-acc').textContent = s.answered ? `${Math.round((s.right / s.answered) * 100)}%` : '— %';
  $('hud-streak').textContent = s.streak >= 3 ? `${s.streak} in a row` : '';
  $('hud-lives').textContent = '♥'.repeat(s.lives) + '♡'.repeat(3 - s.lives);
  $('hud-lives').setAttribute('aria-label', `${s.lives} lives left`);
  const base = s.mode === 'smart' ? s.base : 0;     // carries on from earlier today
  $('session-bar').style.width = `${((base + s.i) / (base + s.queue.length)) * 100}%`;
}

function clearCard() {
  if (current) { clearTimeout(current.autoTimer); clearTimeout(current.timer); }
  $('q-body').replaceChildren();
  $('feedback').textContent = '';
  $('feedback').className = 'kj-feedback';
  $('after').replaceChildren();
  $('after').hidden = true;
  const bar = $('q-timer');
  bar.hidden = true;
  bar.firstElementChild.style.transition = 'none';
  bar.firstElementChild.style.width = '100%';
}

function next() {
  const s = session;
  if (!s) return;
  if (s.i >= s.queue.length) { finish(); return; }
  updateHud();
  // Fetch the font pieces the next few words need while this one is answered
  s.queue.slice(s.i + 1, s.i + 4).forEach((q) => { const t = D.get(q.key); if (t) warmFont(t.term); });
  ask(s.queue[s.i]);
}

const stillAsking = (q) => session && current && current.q === q;

async function ask(q) {
  clearCard();
  const t = D.get(q.key);
  if (!t) { session.i++; next(); return; }
  // Words whose meaning is unknown (字義未詳) are only asked for their reading
  if (q.skill === 'meaning' && !D.hasMeaning(t)) q.skill = 'reading';
  current = { q, t, answered: false };
  const reading = q.skill === 'reading';
  $('q-label').textContent = `${q.isNew ? 'New word · ' : ''}${reading ? 'How is this read?' : 'What does it mean?'}`;
  const prompt = $('q-prompt');
  prompt.replaceChildren(...termNodes(t));
  $('q-hint').textContent = reading && t.hint ? `${t.hint}文字` : '';
  prompt.setAttribute('aria-label', t.term);
  prompt.dataset.len = String(Math.min(8, [...t.term.replace(/[︀-️\u{E0100}-\u{E01EF}]/gu, '')].length));
  prompt.classList.add('is-loading');
  await warmFont(t.term, 1500);
  if (!stillAsking(q)) return;
  prompt.classList.remove('is-loading');
  warmFont(t.vars.join(''));
  if (reading) typedInput(t);
  else meaningChoices(t);
  if (session.mode === 'challenge' && settings.timer) startTimer(settings.timer);
}

// ---------------------------------------------------------------- challenge timer
function startTimer(secs) {
  const bar = $('q-timer');
  const fill = bar.firstElementChild;
  bar.hidden = false;
  fill.style.transition = 'none';
  fill.style.width = '100%';
  fill.classList.remove('is-low');
  void fill.offsetWidth;   // restart the transition
  fill.style.transition = `width ${secs}s linear`;
  fill.style.width = '0%';
  const q = current.q;
  current.lowTimer = setTimeout(() => { if (stillAsking(q)) fill.classList.add('is-low'); }, secs * 700);
  current.timer = setTimeout(() => {
    if (!stillAsking(q) || current.answered) return;
    current.answered = true;
    lockInputs();
    settle('again', { timeout: true });
  }, secs * 1000);
}

function stopTimer() {
  if (!current) return;
  clearTimeout(current.timer);
  clearTimeout(current.lowTimer);
  const fill = $('q-timer').firstElementChild;
  fill.style.width = `${fill.getBoundingClientRect().width / Math.max(1, $('q-timer').getBoundingClientRect().width) * 100}%`;
  fill.style.transition = 'none';
}

function lockInputs() {
  $('q-body').querySelectorAll('input').forEach((i) => { i.readOnly = true; });
  $('q-body').querySelectorAll('button').forEach((b) => { if (b.type !== 'submit') b.disabled = true; });
}

// ---------------------------------------------------------------- typed reading
function typedInput(t) {
  const form = h('form', { class: 'kj-typed nd-typed', autocomplete: 'off' });
  const input = h('input', {
    type: 'text', class: 'kj-typed-input', lang: 'ja', autocapitalize: 'off', autocorrect: 'off',
    spellcheck: 'false', enterkeyhint: 'done', placeholder: 'reading…', 'aria-label': 'Type the reading',
  });
  // Convert romaji as you type, but never while a Japanese keyboard is still
  // composing a character (rewriting the value then garbles the input)
  let composing = false;
  const convert = () => {
    const conv = toHiragana(input.value);
    if (conv !== input.value) input.value = conv;
  };
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; convert(); });
  input.addEventListener('input', (e) => { if (!composing && !e.isComposing) convert(); });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (current.answered) { advance(); return; }
    const val = D.kataToHira(finalize(input.value.trim())).replace(/\s/g, '');
    if (!val) return;
    input.value = val;
    const ok = D.accepts(t, val);
    input.readOnly = true;
    form.classList.add(ok ? 'is-right' : 'is-wrong');
    current.answered = true;
    current.typed = val;
    settle(ok ? 'good' : 'again');
  });
  form.append(input, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Check'));
  const giveUp = h('button', {
    class: 'btn-link nd-giveup', type: 'button',
    onclick: () => {
      if (current.answered) return;
      current.answered = true;
      input.readOnly = true;
      settle('again', { gaveUp: true });
    },
  }, 'Don\'t know');
  $('q-body').append(form, giveUp);
  setTimeout(() => input.focus(), 30);
}

// ---------------------------------------------------------------- meaning (multiple choice)
function meaningChoices(t) {
  const pool = D.inLevel(t.level);
  const others = [];
  const seen = new Set([t.meaning]);
  for (let tries = 0; others.length < 3 && tries < 60; tries++) {
    const o = pool[Math.floor(Math.random() * pool.length)];
    if (D.hasMeaning(o) && !seen.has(o.meaning)) { seen.add(o.meaning); others.push(o.meaning); }
  }
  const opts = shuffle([t.meaning, ...others]);
  const list = h('div', { class: 'kj-choices nd-choices' });
  opts.forEach((o, i) => {
    list.append(h('button', {
      class: 'kj-choice', lang: 'ja', 'data-correct': String(o === t.meaning),
      onclick: (e) => pick(e.currentTarget, o === t.meaning),
    }, h('span', { class: 'kj-choice-n' }, String(i + 1)), o));
  });
  $('q-body').append(list);
  current.choiceList = list;
}

function pick(btn, ok) {
  if (current.answered) return;
  current.answered = true;
  const list = current.choiceList;
  list.querySelectorAll('.kj-choice').forEach((b) => { b.disabled = true; });
  btn.classList.add(ok ? 'is-right' : 'is-wrong');
  if (!ok) [...list.children].forEach((b) => { if (b.dataset.correct === 'true') b.classList.add('is-right'); });
  settle(ok ? 'good' : 'again');
}

// ---------------------------------------------------------------- grading
function snapshot(id) {
  const g = store.global;
  return {
    card: store.cards[id] ? JSON.parse(JSON.stringify(store.cards[id])) : null,
    miss: store.misses[id],
    reviewCount: g.reviewCount, totalCorrect: g.totalCorrect,
    today: g.dailyCounts[R.today()] || 0,
    ret: g.ret && g.ret[R.today()] ? [...g.ret[R.today()]] : null,
    log: (store.log || []).length, skillDay: g.skillDay ? { ...g.skillDay } : null,
  };
}

function restore(id, snap) {
  const g = store.global;
  if (snap.card) store.cards[id] = snap.card; else delete store.cards[id];
  if (snap.miss === undefined) delete store.misses[id]; else store.misses[id] = snap.miss;
  g.reviewCount = snap.reviewCount;
  g.totalCorrect = snap.totalCorrect;
  g.dailyCounts[R.today()] = snap.today;
  if (snap.ret) g.ret[R.today()] = snap.ret; else if (g.ret) delete g.ret[R.today()];
  if (store.log && store.log.length > snap.log) store.log.length = snap.log;
  if (snap.skillDay) g.skillDay = snap.skillDay; else delete g.skillDay;
}

function reward(s) {
  P.earn(store.global, s.mode === 'smart' ? 2 : 1);
  if (s.mode === 'smart') F.clearOne(store.global);
}

function settle(result, extra = {}) {
  const s = session;
  const { q, t } = current;
  stopTimer();
  $('q-body').querySelector('.nd-giveup')?.remove();
  current.snap = snapshot(q.key);
  current.streakBefore = s.streak;
  if (R.isNew(store, q.key)) {
    if (s.mode === 'smart' && q.isNew) R.markIntroduced(store, q.key);
    else { store.cards[q.key] = store.cards[q.key] || {}; store.cards[q.key].added = store.cards[q.key].added || Date.now(); }
    s.introduced.add(q.key);
  }
  R.grade(store, q.key, q.skill, result);
  s.answered++;
  if (result === 'again') {
    s.wrong++;
    s.streak = 0;
    s.missed.add(q.key);
    if (s.mode === 'challenge') s.lives--;
    else {
      const tries = s.retries.get(`${q.key}|${q.skill}`) || 0;
      if (tries < 2) {
        s.retries.set(`${q.key}|${q.skill}`, tries + 1);
        const at = Math.min(s.queue.length, s.i + 4);
        current.retry = { key: q.key, skill: q.skill, isNew: false };
        s.queue.splice(at, 0, current.retry);
      }
    }
  } else {
    s.right++;
    s.streak++;
    s.bestStreak = Math.max(s.bestStreak, s.streak);
    reward(s);
    if (s.mode === 'challenge') s.score++;
    if (store.misses[q.key]) store.misses[q.key] = Math.max(0, store.misses[q.key] - 1);
  }
  S.save(store);
  updateHud();

  const f = $('feedback');
  f.textContent = result === 'good'
    ? (s.streak >= 5 && s.streak % 5 === 0 ? `Right. ${s.streak} in a row!` : 'Right.')
    : extra.timeout ? 'Time\'s up.' : extra.gaveUp ? 'Here it is.' : 'Not quite.';
  f.className = `kj-feedback ${result === 'good' ? 'is-ok' : 'is-miss'}`;
  showAfter(t, result, extra);
  const gameOver = s.mode === 'challenge' && s.lives <= 0;
  // Meaning questions wait for Continue, so there's time to read the definition
  if (result === 'good' && !gameOver && q.skill === 'reading' && (settings.autoAdvance || s.mode === 'challenge')) {
    current.autoTimer = setTimeout(advance, s.mode === 'challenge' ? 700 : 1100);
  }
}

// "I was right": undo a miss when the typed answer is a reading the data lacks
function overrideAsRight() {
  const s = session;
  const { q } = current;
  if (!current.snap || current.overridden) return;
  current.overridden = true;
  restore(q.key, current.snap);
  R.grade(store, q.key, q.skill, 'good');
  s.wrong--;
  s.right++;
  s.streak = (current.streakBefore || 0) + 1;
  s.bestStreak = Math.max(s.bestStreak, s.streak);
  s.missed.delete(q.key);
  reward(s);
  if (s.mode === 'challenge') { s.lives++; s.score++; }
  if (current.retry) {
    const at = s.queue.indexOf(current.retry, s.i + 1);
    if (at > 0) s.queue.splice(at, 1);
    s.retries.delete(`${q.key}|${q.skill}`);
  }
  S.save(store);
  updateHud();
  $('feedback').textContent = 'Counted as right.';
  $('feedback').className = 'kj-feedback is-ok';
  $('q-body').querySelector('.kj-typed')?.classList.replace('is-wrong', 'is-right');
  $('after').querySelector('.nd-override')?.remove();
  const cont = $('after').querySelector('.kj-actions .btn');
  if (cont) cont.textContent = 'Continue';
}

function showAfter(t, result, extra) {
  const after = $('after');
  after.replaceChildren();
  const s = session;
  after.append(h('div', { class: 'nd-answer' },
    h('button', { class: 'nd-answer-term nd-pop', lang: 'ja', title: 'Details', onclick: () => openDetail(t.id) }, t.term),
    h('p', { class: 'nd-answer-reading', lang: 'ja' }, D.readingsText(t)),
    h('p', { class: 'nd-answer-meaning', lang: 'ja' }, t.meaning),
    t.note ? h('p', { class: 'nd-answer-note', lang: 'ja' }, t.note) : null,
    t.tags.length ? h('p', { class: 'kj-tags nd-tags' }, t.tags.map((g) => h('span', { class: 'kj-tag', lang: 'ja' }, g))) : null,
    t.vars.length ? h('p', { class: 'nd-answer-vars' }, 'Also written ', h('span', { class: 'nd-pop', lang: 'ja' }, t.vars.slice(0, 6).join('、'))) : null));
  if (result === 'again' && current.typed && current.q.skill === 'reading') {
    after.append(h('p', { class: 'nd-override' }, 'You typed', h('span', { lang: 'ja', class: 'nd-typed-was' }, current.typed), '·',
      h('button', { class: 'btn-link', type: 'button', onclick: overrideAsRight }, 'I was right')));
  }
  const gameOver = s.mode === 'challenge' && s.lives <= 0;
  const btn = h('button', { class: 'btn btn-primary', onclick: advance }, gameOver ? 'See results' : 'Continue');
  after.append(h('div', { class: 'kj-actions' }, btn, h('span', { class: 'kj-hint-key' }, 'Enter')));
  after.hidden = false;
  if (current.q.skill !== 'reading') btn.focus({ preventScroll: true });
  requestAnimationFrame(() => requestAnimationFrame(() => btn.scrollIntoView({ block: 'nearest' })));
}

function advance() {
  if (!session || !current || !current.answered) return;
  clearTimeout(current.autoTimer);
  if (session.mode === 'challenge' && session.lives <= 0) { finish(); return; }
  session.i++;
  next();
}

function recordTime() {
  const s = session;
  store.global.studyTimeMs += Math.min(Date.now() - s.startedAt, 2 * 3600000);
  const d = R.today();
  if (store.global.sessionDates[store.global.sessionDates.length - 1] !== d) store.global.sessionDates.push(d);
}

function finish() {
  const s = session;
  if (s.finished) return;
  s.finished = true;
  if (current) { clearTimeout(current.autoTimer); stopTimer(); }
  recordTime();
  const stat = (v, l) => h('div', null, h('p', { class: 'kj-stat-v' }, String(v)), h('p', { class: 'kj-stat-l' }, l));
  const body = $('summary-body');
  const xp = xpNow();
  const earned = (store.global.earned || 0) - s.earned;
  P.trackXp('nandoku', xp);
  const card = finishCard({ from: s.xp, to: xp, title: 'Nandoku rank', parts: [['Right answers', earned], ['Words that moved up', xp - s.xp - earned]] });
  if (s.mode === 'challenge') {
    store.global.games = (store.global.games || 0) + 1;
    const key = bestKey();
    const prev = store.best[key] ? store.best[key].score : 0;
    const isBest = s.score > prev;
    if (isBest) {
      store.best[key] = { score: s.score, at: Date.now() };
      // single-level runs also count as that level's best
      if (settings.levels.length === 1) store.best[settings.levels[0]] = store.best[key];
    }
    const cleared = s.lives > 0;
    $('summary-eyebrow').textContent = cleared ? 'every word done' : 'game over';
    $('summary-title').textContent = isBest && s.score ? 'New best!' : cleared ? 'All the way through.' : s.score >= 10 ? 'Good run.' : 'Nice try.';
    body.replaceChildren(card.el, h('div', { class: 'kj-summary-stats' },
      stat(s.score, 'score'), stat(s.bestStreak, 'best streak'), stat(Math.max(prev, s.score), 'best')));
    $('summary-again').textContent = 'Play again';
  } else {
    const acc = s.answered ? Math.round((s.right / s.answered) * 100) : 0;
    const left = s.mode === 'smart' ? Math.max(0, s.queue.length - s.i - (current && current.answered ? 1 : 0)) : 0;
    s.left = left;
    $('summary-eyebrow').textContent = left ? 'see you soon' : 'session done';
    $('summary-title').textContent = left ? 'Saved your place.' : s.mode === 'smart' ? 'Queue clear.' : acc >= 90 ? 'Excellent.' : acc >= 70 ? 'Nice work.' : 'Good practice.';
    body.replaceChildren(card.el, h('p', { class: 'kj-help' },
      `${s.answered} answered, ${acc}% right${s.introduced.size ? `, ${s.introduced.size} new` : ''}.${left ? ` ${fmt.format(left)} left whenever you’re ready.` : ''}`));
    $('summary-again').textContent = left ? 'Keep going' : 'Extra practice';
  }
  if (s.missed.size) {
    body.append(h('div', null, h('p', { class: 'kj-help' }, 'Missed this time (tap for details):'),
      h('div', { class: 'kj-trouble' }, [...s.missed].slice(0, 24).map((id) => h('button', { class: 'kj-trouble-item nd-pop', lang: 'ja', onclick: () => openDetail(id) }, D.get(id).term)))));
  }
  S.save(store, { now: true });
  if (!persisted) requestPersistence().then((p) => { persisted = p; renderBackup(); });
  $('summary-overlay').hidden = false;
  $(s.mode === 'challenge' ? 'summary-again' : 'summary-done').focus({ preventScroll: true });
  card.play();
}

function endSession() {
  if (session && session.answered && !session.finished) recordTime();
  if (current) { clearTimeout(current.autoTimer); clearTimeout(current.timer); }
  S.save(store, { now: true });
  if (session) markSessionEnd();
  session = null;
  current = null;
  $('summary-overlay').hidden = true;
  show('view-dashboard');
  renderDashboard();
}

$('btn-end').addEventListener('click', () => (session && session.answered ? finish() : endSession()));
$('summary-done').addEventListener('click', endSession);
$('summary-again').addEventListener('click', () => {
  const mode = session && session.mode === 'challenge' ? 'challenge' : session && session.left ? 'smart' : 'practice';
  $('summary-overlay').hidden = true;
  if (current) clearTimeout(current.autoTimer);
  session = null;
  current = null;
  startSession(mode);
  if (!session) endSession();
});
$('btn-start').addEventListener('click', () => startSession('smart'));
$('btn-practice').addEventListener('click', () => startSession('practice'));
$('btn-challenge').addEventListener('click', () => startSession('challenge'));
$('btn-place').addEventListener('click', () => openPlacement());

// ---------------------------------------------------------------- views + viewport
const COMPACT_BELOW = 560;
function syncViewport() {
  const vv = window.visualViewport;
  const hgt = vv ? vv.height : window.innerHeight;
  document.documentElement.style.setProperty('--vvh', `${hgt}px`);
  document.body.classList.toggle('kj-compact', hgt < COMPACT_BELOW);
  if (document.body.classList.contains('kj-focus') && (window.scrollY !== 0 || (vv && vv.offsetTop > 0))) window.scrollTo(0, 0);
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncViewport);
  window.visualViewport.addEventListener('scroll', syncViewport);
} else window.addEventListener('resize', syncViewport);
syncViewport();

let savedScroll = 0;
function show(view) {
  const toReview = view === 'view-review';
  if (toReview) savedScroll = window.scrollY;
  $('view-dashboard').hidden = toReview;
  $('view-review').hidden = !toReview;
  document.body.classList.toggle('kj-focus', toReview);
  syncViewport();
  window.scrollTo(0, toReview ? 0 : savedScroll);
}

// ---------------------------------------------------------------- keyboard
document.addEventListener('keydown', (e) => {
  if (!$('detail-overlay').hidden) {
    if (e.key === 'Escape') closeDetail();
    return;
  }
  if (!session || $('view-review').hidden) return;
  if (!$('summary-overlay').hidden) return;
  const typing = e.target.matches && e.target.matches('input, textarea');
  if (e.key === 'Escape') { e.preventDefault(); $('btn-end').click(); return; }
  if (!current) return;
  if (current.choiceList && !current.answered && /^[1-4]$/.test(e.key)) {
    const b = current.choiceList.children[Number(e.key) - 1];
    if (b) b.click();
    return;
  }
  if (e.key === 'Enter' && !typing && current.answered) { e.preventDefault(); advance(); }
});

// ---------------------------------------------------------------- detail
let detailReturn = null;
function closeDetail() {
  $('detail-overlay').hidden = true;
  if (detailReturn) detailReturn.focus({ preventScroll: true });
}
$('detail-close').addEventListener('click', closeDetail);
$('detail-overlay').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeDetail(); });

function openDetail(id) {
  const t = D.get(id);
  if (!t) return;
  detailReturn = document.activeElement;
  warmFont(t.term + t.vars.join(''));
  const c = store.cards[id] || {};
  const when = (ts) => {
    const d = Math.round((ts - Date.now()) / 86400000);
    return d <= 0 ? 'due now' : d === 1 ? 'next in 1 day' : `next in ${d} days`;
  };
  const progress = ['reading', 'meaning'].map((sk) => h('li', null, h('span', null, sk),
    h('span', null, c[sk] ? `${c[sk].right} right · ${c[sk].wrong} missed · ${when(c[sk].due)}` : 'not started')));
  $('detail-body').replaceChildren(...[
    h('p', { class: 'eyebrow' }, t.of ? `別表記 · ${t.of.replace('_', ' #')}` : `${D.levelName(t.level)} · ${t.id.replace('_', ' #')}`),
    h('p', { class: 'nd-detail-term nd-pop', id: 'detail-term', lang: 'ja' }, t.term),
    t.tags.length || t.hint ? h('p', { class: 'kj-tags' }, [t.hint ? `${t.hint}文字指定` : null, ...t.tags].filter(Boolean).map((g) => h('span', { class: 'kj-tag', lang: 'ja' }, g))) : null,
    h('p', { class: 'nd-answer-reading', lang: 'ja' }, D.readingsText(t)),
    h('p', { class: 'nd-answer-meaning', lang: 'ja' }, t.meaning),
    t.note ? h('p', { class: 'nd-answer-note', lang: 'ja' }, t.note) : null,
    t.of && D.get(t.of) ? h('p', { class: 'kj-help nd-of' }, 'Another spelling of ',
      h('button', { class: 'btn-link nd-pop', lang: 'ja', onclick: () => openDetail(t.of) }, D.get(t.of).term),
      ` (${D.levelName(D.get(t.of).level)}).`) : null,
    t.vars.length ? h('div', null, h('p', { class: 'kj-opt-label' }, t.of ? 'Main spelling and others' : 'Also written'),
      h('p', { class: 'nd-detail-vars nd-pop', lang: 'ja' }, t.vars.join('　'))) : null,
    h('div', null, h('p', { class: 'kj-opt-label' }, 'Your progress'), h('ul', { class: 'kj-progress' }, progress))].filter(Boolean));
  $('detail-overlay').hidden = false;
  $('detail-close').focus({ preventScroll: true });
}

// ---------------------------------------------------------------- backups
$('btn-export').addEventListener('click', () => {
  S.exportJSON(store);
  renderBackup();
  toast('Backup downloaded. Keep the file somewhere safe.');
});
$('btn-import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const backup = S.parseImport(await readFileText(file));
    const synced = window.jdSync;                                  // signed in: add to what's there (scripts/app/sync.js)
    const count = store.global.reviewCount || 0;
    if (count > 0 && !confirm(synced
      ? `Add ${describeBackup(backup)} to your current progress (${count} answers)?\n\nYou’re signed in, so nothing is replaced: for each card, the latest answer is kept, and it goes to all your devices.`
      : `Replace your current progress (${count} answers) with ${describeBackup(backup)}?\n\n` +
      'Tip: export your current progress first if you might want it back.')) return;
    replaceStore(S.commitImport(synced ? synced.add(store, backup.store) : { ...backup.store, restoredAt: Date.now() }));
    toast(synced ? 'Backup added to your progress.' : 'Progress restored from backup.');
    window.dispatchEvent(new CustomEvent('jd-sync-now', { detail: 'nandoku' }));
  } catch (err) {
    toast(`Import failed: ${err.message}`, 'error');
  }
});
$('btn-reset').addEventListener('click', () => {
  if (!confirm('Reset all Nandoku Trainer progress and high scores? This can\'t be undone (export first if unsure).')) return;
  replaceStore(S.reset());
  toast('All progress reset.');
});

function replaceStore(next) {
  next = JSON.parse(JSON.stringify(next));                       // may share objects with store, which is emptied first
  Object.keys(store).forEach((k) => delete store[k]);
  Object.assign(store, next);
  Object.keys(settings).forEach((k) => delete settings[k]);
  Object.assign(settings, store.settings);
  store.settings = settings;
  refreshSelection();
  renderOptions();
  renderLevels();
  renderDashboard();
}

// ---------------------------------------------------------------- the account (scripts/app/sync.js)
window.jdStudy = {
  app: 'nandoku',
  busy: () => $('view-dashboard').hidden,
  get: () => store,
  set: (next) => { const base = S.defaultStore(); replaceStore(S.commitImport({ ...base, ...next, settings: { ...base.settings, ...next.settings } })); },
  reset: () => replaceStore(S.defaultStore()),
};

// ---------------------------------------------------------------- boot
(async function boot() {
  renderOptions();
  try {
    await D.load();
  } catch (err) {
    $('continue-line').textContent = 'Couldn\'t load the word list. Check your connection and reload.';
    console.error(err);
    return;
  }
  refreshSelection();
  renderLevels();
  renderDashboard();
  if (window.observeReveal) window.observeReveal(document.querySelector('.kj'));
})();
