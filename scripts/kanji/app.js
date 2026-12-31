// =====================================================================
// app.js — Kanji Trainer
//
// Dashboard (sets, practice options, progress grid, stats, backups) and the
// review screen (multiple choice, typed readings, handwriting, new-item
// intros, quizzes). All text from data or user lists is inserted as text, never HTML.
// =====================================================================

import * as D from './data.js?v=2';
import * as S from './storage.js?v=6';
import * as R from './srs.js?v=2';
import { toHiragana, finalize } from './romaji.js?v=1';
import { strokeAnimation, gradeWriting } from './writing.js?v=2';
import * as W from '../study-writing.js?v=1';
import { parseFile, parseText } from './importer.js?v=1';
import { requestPersistence, backupStatus, describeBackup, storageWorks, readFileText } from '../study-backup.js';
import * as P from '../study-progress.js?v=4';
import * as F from '../fsrs.js?v=1';
import { finish as finishCard, dayBar, markSessionEnd } from '../study-finish.js?v=2';
import { renderStats as drawStats, retentionNote, cleanRetention } from '../study-stats.js?v=2';
import * as L from '../study-placement.js?v=1';
import * as Q from './quiz.js?v=1';

const $ = (id) => document.getElementById(id);
const store = S.load();
S.flushOnHide(store);
const settings = store.settings;

let selChars = [];          // kanji in the current selection that we have data for
let selSet = new Set();
let scopeSet = selSet;       // kanji the Progress page covers, set as it's drawn
let persisted = false;
let gridExpanded = false;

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
const shortMeaning = (m) => (m || '').split(/;\s*/).slice(0, 2).join('; ');
const fmt = new Intl.NumberFormat('en');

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
function validSelection() {
  const ids = settings.selection.filter((id) => !id.startsWith('custom:') || store.custom.some((l) => `custom:${l.id}` === id));
  return ids;
}

async function refreshSelection() {
  settings.selection = validSelection();
  const raw = D.selectionChars(settings.selection, store.custom);
  await D.ensureChars(raw);
  selChars = raw.filter(D.known);
  selSet = new Set(selChars);
}

const skills = () => R.skillsFor(settings);
const kKey = (c) => `k:${c}`;

function wordKeysInSelection() {
  return Object.keys(store.cards).filter((k) => k.startsWith('w:') && store.cards[k].d &&
    [...k.slice(2)].some((c) => selSet.has(c)));
}

// ---------------------------------------------------------------- dashboard
function renderSets() {
  const box = $('set-picker');
  box.replaceChildren();
  const meta = D.builtinGroups();
  for (const group of meta) {
    const chips = h('div', { class: 'kj-chips' });
    for (const s of group.sets) {
      const n = [...D.setChars(s.id)].length;
      chips.append(setChip(s.id, s.label, n, s.sub));
    }
    box.append(h('div', { class: 'kj-set-group' },
      h('p', { class: 'kj-set-title' }, group.title),
      chips,
      group.note ? h('p', { class: 'kj-set-note' }, group.note) : null));
  }
  const custom = $('custom-sets');
  custom.replaceChildren(...store.custom.map((l) => {
    const chip = setChip(`custom:${l.id}`, l.name, [...l.chars].length);
    chip.append(h('span', {
      class: 'kj-chip-x', role: 'button', tabindex: '0', 'aria-label': `Delete list ${l.name}`,
      onclick: (e) => { e.stopPropagation(); deleteList(l.id); },
      onkeydown: (e) => { if (e.key === 'Enter') { e.stopPropagation(); deleteList(l.id); } },
    }, '×'));
    return chip;
  }));
}

function setChip(id, label, count, sub) {
  const on = settings.selection.includes(id);
  return h('button', {
    class: `kj-chip${on ? ' is-on' : ''}`, 'aria-pressed': on ? 'true' : 'false',
    onclick: () => toggleSet(id),
  }, label, sub ? h('span', { class: 'kj-chip-sub', lang: 'ja' }, sub) : null, h('span', { class: 'kj-chip-count' }, fmt.format(count)));
}

async function toggleSet(id) {
  const i = settings.selection.indexOf(id);
  if (i >= 0) settings.selection.splice(i, 1);
  else settings.selection.push(id);
  S.save(store);
  await refreshSelection();
  renderSets();
  renderDashboard();
}

function deleteList(id) {
  const list = store.custom.find((l) => l.id === id);
  if (!list || !confirm(`Delete the list "${list.name}"? Your progress on its kanji is kept.`)) return;
  store.custom = store.custom.filter((l) => l.id !== id);
  settings.selection = settings.selection.filter((s) => s !== `custom:${id}`);
  if (settings.scopePicks) settings.scopePicks = settings.scopePicks.filter((s) => s !== `custom:${id}`);
  S.save(store, { now: true });
  refreshSelection().then(() => { renderSets(); renderDashboard(); });
}

function renderOptions() {
  document.querySelectorAll('.kj-seg[data-setting]').forEach((seg) => {
    const key = seg.dataset.setting;
    seg.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-checked', String(settings[key] === b.dataset.value));
    });
  });
  document.querySelectorAll('[data-question]').forEach((c) => { c.checked = !!settings.questions[c.dataset.question]; });
  $('opt-new').value = settings.newPerDay;
  $('opt-size').value = String(settings.sessionSize);
  $('opt-auto').checked = settings.autoAdvance;
  renderSchedule();
  $('opt-writing-level').hidden = !settings.questions.writing;
  $('opt-on-screen').hidden = onPaper();
  $('write-on-note').textContent = { screen: 'Draw each stroke on the pad. It’s checked as you go.', paper: 'Write it by hand, check the answer, then swipe left for again or right for pass.' }[settings.writeOn] || 'You’ll be asked on your first writing card.';
  $('stroke-check-note').textContent = {
    lenient: 'Rough shapes pass. Wrong direction or order is pointed out but still counts.',
    standard: 'Shape and placement need to be close. Wrong direction or order counts as a miss.',
    strict: 'Tighter placement and proportions. Wrong direction or order counts as a miss.',
  }[settings.strokeCheck] || '';
  $('writing-level-note').textContent = {
    trace: 'The outline is shown. Draw over it in the right order.',
    guided: 'A blank square. After a miss, the next stroke is shown.',
    memory: 'No outline, and hints only after two misses.',
  }[settings.writingLevel];
}

// Every started question: how strong the memory is and when it's due
const memories = (has = () => true) => Object.entries(store.cards).flatMap(([k, c]) => (c && has(k) ? ['meaning', 'reading', 'writing'] : [])
  .filter((s) => c[s] && c[s].box).map((s) => ({ s: R.memory(c[s]).s, due: c[s].due })));

function renderSchedule() {
  const fsrs = settings.scheduler !== 'steps';
  $('ret-row').hidden = !fsrs;
  $('opt-ret').value = $('opt-ret-range').value = settings.retention;
  $('sched-note').textContent = fsrs
    ? `Adapts to you: each card comes back just before you’d forget it, like Anki’s FSRS. ${retentionNote(settings.retention, memories(), 'kanji')} A change applies as each one comes up.`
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
  renderContinue();
  renderSummary();
  renderLevels();
  renderGrid();
  renderTrouble();
  renderStats();
  renderSchedule();
  renderBackup();
}

function renderSummary() {
  const el = $('selection-summary');
  if (!settings.selection.length) { el.textContent = 'Nothing selected yet. Pick a list above.'; return; }
  const names = settings.selection.map((id) => D.setLabel(id, store.custom)).join(' + ');
  const noStrokes = settings.questions.writing && !onPaper() ? selChars.filter((c) => !D.info(c).hasStrokes).length : 0;
  const left = selChars.filter((c) => R.isNew(store, kKey(c))).length;
  el.textContent = `${names}: ${fmt.format(selChars.length)} kanji, ${left ? `${fmt.format(left)} still new` : 'all started'}` +
    (noStrokes ? ` (${noStrokes} without stroke data, skipped for writing)` : '') + '.';
}

function renderContinue() {
  const line = $('continue-line');
  const sub = $('continue-sub');
  const has = selChars.length > 0;
  $('btn-start').disabled = !has;
  $('btn-practice').disabled = !has || !seenKeys().length;
  renderQuizCard();
  if (!has) {
    line.textContent = 'Choose what to study below.';
    sub.textContent = '';
    return;
  }
  const q = todayPlan();
  const done = F.clearedToday(store.global);
  const words = settings.itemType === 'words';
  const left = q.size;
  line.textContent = left ? `${fmt.format(left)} ${done ? 'left ' : ''}in today’s queue.` : done ? 'Queue clear for today.' : 'All caught up.';
  const mins = Math.max(1, Math.round(left * (settings.questions.writing ? 0.2 : 0.12)));
  sub.textContent = left
    ? `${[q.due.length ? `${fmt.format(q.due.length)} to review` : '', q.newItems ? `${q.newItems} new ${words ? 'word' : 'kanji'}${words && q.newItems !== 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}. About ${mins} min, and you can stop anytime.`
    : 'Come back tomorrow, or do some extra practice.';
  $('btn-start').textContent = done && left ? 'Continue' : 'Start review';
  $('btn-start').disabled = !left;
  dayBar($('today-bar'), { done, left });
}

// What's left today. New words are only looked up when a session starts, so
// until then the queue counts your daily allowance of them.
const canAsk = (key, skill) => skill !== 'writing' || onPaper() || key.startsWith('w:') || D.info(key.slice(2)).hasStrokes;
const newAllowance = () => Math.max(0, settings.newPerDay - R.newToday(store));
function todayPlan() {
  const sk = skills();
  if (settings.itemType === 'words') {
    return R.plan(store, wordKeysInSelection(), sk, { newAllowance: newAllowance(), newKeys: Array.from({ length: newAllowance() }, (_, i) => `w:?${i}`) });
  }
  const keys = selChars.map(kKey);
  return R.plan(store, keys, sk, { newAllowance: newAllowance(), newKeys: keys.filter((k) => R.isNew(store, k)), can: canAsk });
}

const xpNow = () => P.totalXp(store.global, P.tally(Object.keys(store.cards).filter((k) => k.startsWith('k:')).map((k) => R.mastery(store, k, skills()))).xp);

// The Progress page covers the lists you study, every list, or ones ticked there (scopePicks)
const scope = () => (['all', 'pick'].includes(settings.scope) ? settings.scope : 'selected');
const showAll = () => scope() === 'all';
const allIds = () => [...D.builtinGroups().flatMap((g) => g.sets.map((s) => s.id)), ...store.custom.map((l) => `custom:${l.id}`)];
const picks = () => allIds().filter((id) => (settings.scopePicks || settings.selection).includes(id));
const scopeIds = () => (showAll() ? allIds() : scope() === 'pick' ? picks() : settings.selection);
const scopeChars = () => (scope() === 'selected' ? selChars : D.selectionChars(scopeIds(), store.custom));
const listGroups = () => [
  ...D.builtinGroups().map((g) => ({ title: g.title, items: g.sets.map((s) => ({ id: s.id, label: s.label, sub: g.title === 'Official lists' ? s.sub : null, lang: 'ja' })) })),
  ...(store.custom.length ? [{ title: 'Your lists', items: store.custom.map((l) => ({ id: `custom:${l.id}`, label: l.name })) }] : []),
];
function setScope(v, ids) {
  settings.scope = v;
  if (v === 'pick') settings.scopePicks = ids || picks();
  gridExpanded = false;
  S.save(store);
  renderDashboard();
}
async function studyThese() {
  settings.selection = picks();
  settings.scope = 'selected';
  S.save(store);
  await refreshSelection();
  renderSets();
  renderDashboard();
  toast('Now studying these lists.');
}
const avgBox = (key, sk) => { const c = store.cards[key] || {}; return sk.reduce((t, s) => t + (c[s] ? c[s].box : 0), 0) / sk.length; };

function renderLevels() {
  const sk = skills();
  const all = showAll(), ids = scopeIds(), words = settings.itemType === 'words';
  const pl = P.plan(store.global, settings.newPerDay);
  P.scopeSwitch($('scope'), {
    value: scope(), options: [['selected', 'Studying'], ['all', 'All lists'], ['pick', 'Choose']], onpick: (v) => setScope(v),
    groups: listGroups(), picked: picks(), onticks: (t) => setScope('pick', t), study: { label: 'Study these', go: studyThese },
  });

  const chars = scopeChars();
  scopeSet = new Set(chars);
  const lv = chars.map((c) => R.mastery(store, kKey(c), sk));
  const fresh = chars.filter((c) => R.isNew(store, kKey(c)));
  $('scope-none').hidden = chars.length > 0;
  $('scope-none').textContent = scope() === 'pick' ? 'Tick a list above to see where you stand on it.' : 'You’re not studying any lists yet. Pick one on the Study page, or see all of them here.';
  // New kanji arrive in selection order: position in that queue decides when a list's last one starts
  const queue = new Map();
  selChars.filter((c) => R.isNew(store, kKey(c))).forEach((c, i) => queue.set(c, i + 1));
  const studied = ids.every((id) => settings.selection.includes(id));
  P.board($('left-board'), {
    total: chars.length, left: fresh.length, mastered: lv.filter((l) => l === 4).length, noun: 'kanji', plan: pl,
    today: words ? 0 : R.newToday(store),
    outlook: P.outlook({ left: fresh.length, plan: pl, queued: studied ? Math.max(0, ...fresh.map((c) => queue.get(c) || 0)) || fresh.length : fresh.length, boxes: chars.filter((c, i) => lv[i] !== 4 && !R.isNew(store, kKey(c))).map((c) => avgBox(kKey(c), sk)) }),
    note: words ? 'You’re studying words right now, so there’s no date for single kanji. Switch to Kanji on the Study page to get one.' : '',
  });

  const row = (id, name, sub) => {
    const on = settings.selection.includes(id);
    const list = [...D.setChars(id, store.custom)].filter((c) => !on || D.known(c));
    const t = P.tally(list.map((c) => (R.isNew(store, kKey(c)) ? 0 : Math.max(1, R.mastery(store, kKey(c), sk)))));
    const left = t.counts[0];
    const est = P.outlook({ left, plan: pl, queued: on ? Math.max(0, ...list.map((c) => queue.get(c) || 0)) : left, boxes: list.filter((c) => !R.isNew(store, kKey(c)) && R.mastery(store, kKey(c), sk) !== 4).map((c) => avgBox(kKey(c), sk)) });
    return P.deckRow({
      id, name, sub, lang: 'ja', t, off: !on,
      due: R.dueCount(store, list.map(kKey), sk),
      when: words || est.newDays == null ? '' : on ? `last new one ${P.dateText(est.newDays)}` : `${P.spanText(est.newDays)} of new kanji`,
      notes: [on && !words && t.counts[4] < t.total && est.doneDays != null ? `All mastered around ${P.dateText(est.doneDays)}.` : ''],
      actions: [
        h('button', { class: 'btn-link', onclick: () => toggleSet(id) }, on ? 'Stop studying' : 'Study this list'),
        left ? h('button', { class: 'btn-link', onclick: () => markKnown(id, name) }, 'Mark as known') : null],
    });
  };
  const out = [];
  const group = (title, lists) => {
    const rows = lists.filter(([id]) => ids.includes(id)).map((a) => row(...a));
    if (rows.length) out.push(all ? h('h3', { class: 'sp-deck-group' }, title) : null, ...rows);
  };
  for (const g of D.builtinGroups()) {
    const pre = g.title === 'JLPT' ? 'JLPT ' : g.title.startsWith('Kanken') ? 'Kanken ' : '';
    group(g.title, g.sets.map((s) => [s.id, pre + s.label, g.title === 'Official lists' ? s.sub : null]));
  }
  group('Your lists', store.custom.map((l) => [`custom:${l.id}`, l.name]));
  $('level-progress').replaceChildren(...(out.length ? [P.deckHead(), ...out.filter(Boolean)] : []));

  const xp = xpNow();
  const { today, levelUp } = P.trackXp('kanji', xp);
  $('rank-card').replaceChildren(P.rankCard({ xp, today, title: 'Kanji rank' }));
  if (levelUp) toast(`Level up! Kanji rank ${levelUp}.`);
  $('pace-note').textContent = `${P.paceText(pl.pace, 'kanji')} Mastered means you’d remember it for two months or more, in every question type you study.`;
}

// ---------------------------------------------------------------- find my level
const PLACED_SKILLS = ['meaning', 'reading'];

async function openPlacement() {
  const levels = [5, 4, 3, 2, 1].map((n) => ({ id: `jlpt:${n}`, name: `N${n}`, chars: [...D.setChars(`jlpt:${n}`)] }));
  try { await D.ensureChars(levels.flatMap((l) => l.chars)); } catch { toast('Couldn\'t load the kanji data. Try again.', 'error'); return; }
  const meaningOf = (key) => { const inf = D.info(key.slice(2)); return inf ? shortMeaning(inf.meaning) : ''; };
  L.runPlacement({
    title: 'Find your kanji level.', noun: 'kanji',
    levels: levels.map((l) => ({ id: l.id, name: `JLPT ${l.name}`, keys: l.chars.filter(D.known).map(kKey) })),
    ask: (key, pool) => {
      const answer = meaningOf(key);
      const options = answer && L.options(answer, pool, meaningOf);
      return options ? { prompt: key.slice(2), label: 'What does this kanji mean?', answer, options } : null;
    },
    nextLabel: (lv) => `Add ${lv.name} to what I'm studying`,
    save: ({ passed, stoppedAt, next }) => {
      const isNew = (k) => R.isNew(store, k);
      let n = 0;
      passed.forEach((r) => { n += L.credit(store, { right: r.right, known: r.known, skills: PLACED_SKILLS, isNew }); });
      if (stoppedAt) n += L.credit(store, { right: stoppedAt.right, skills: PLACED_SKILLS, isNew });
      if (next && !settings.selection.includes(next.id)) settings.selection.push(next.id);
      afterCredit(n);
    },
  });
}

async function markKnown(id, name) {
  const chars = [...D.setChars(id, store.custom)];
  await D.ensureChars(chars).catch(() => {});
  const keys = chars.filter(D.known).map(kKey).filter((k) => R.isNew(store, k));
  if (!keys.length || !confirm(`Mark the ${keys.length} new kanji in ${name} as known?\n\nThey count as familiar (not mastered) and come back for quick checks, about 25 a day, so anything you've forgotten gets caught.`)) return;
  afterCredit(L.credit(store, { known: keys, skills: PLACED_SKILLS, isNew: (k) => R.isNew(store, k) }));
}

async function afterCredit(n) {
  S.save(store, { now: true });
  await refreshSelection();
  renderSets();
  renderDashboard();
  if (n) toast(`${fmt.format(n)} kanji marked as familiar.`);
}

function renderGrid() {
  const grid = $('mastery-grid');
  const sk = skills();
  const LIMIT = 360;
  const all = showAll();
  const list = all ? scopeChars().filter((c) => !R.isNew(store, kKey(c))) : scopeChars();
  const shown = gridExpanded ? list : list.slice(0, LIMIT);
  $('grid-title').textContent = all ? 'Every kanji you’ve started.' : scope() === 'pick' ? 'Every kanji in these lists.' : 'Every kanji you’re studying.';
  $('grid-help').textContent = list.length ? 'Tap any kanji for readings, words and its stroke order.' : all ? 'Nothing started yet. Do a first review and they’ll show up here.' : 'No lists here yet.';
  grid.replaceChildren(...shown.map((c) => h('button', {
    class: `kj-cell m${R.mastery(store, kKey(c), sk)}`, lang: 'ja',
    title: D.known(c) ? shortMeaning(D.info(c).meaning) : '', onclick: async () => { await D.ensureChars([c]).catch(() => {}); openDetail(c); },
  }, c)));
  const more = $('btn-grid-more');
  more.hidden = list.length <= LIMIT;
  more.textContent = gridExpanded ? 'Show fewer' : `Show all ${fmt.format(list.length)}`;
}

// A word counts if any of its kanji do
function inScope(k) { return showAll() || [...k.slice(2)].some((c) => scopeSet.has(c)); }

function renderTrouble() {
  const box = $('trouble');
  const items = Object.entries(store.misses)
    .filter(([k, n]) => n > 0 && inScope(k))
    .sort((a, b) => b[1] - a[1]).slice(0, 16);
  if (!items.length) {
    box.replaceChildren(h('p', { class: 'kj-empty' }, 'Nothing yet. The kanji and words you miss most will collect here.'));
    return;
  }
  box.replaceChildren(
    h('div', { class: 'kj-trouble' }, items.map(([k, n]) => h('button', {
      class: 'kj-trouble-item', lang: 'ja',
      onclick: () => (k.startsWith('k:') ? openDetail(k.slice(2)) : openDetail([...k.slice(2)].find(D.isKanji))),
    }, k.slice(2), h('span', { class: 'kj-trouble-n' }, `×${n}`)))),
    h('button', { class: 'btn-link', onclick: () => startSession('practice', items.map(([k]) => k)) }, 'Drill these ', h('span', { class: 'arrow' }, '→')));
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
  const started = Object.keys(store.cards).filter((k) => k.startsWith('k:') && !R.isNew(store, k) && inScope(k));
  const words = Object.keys(store.cards).filter((k) => k.startsWith('w:') && inScope(k));
  const mastered = started.filter((k) => R.mastery(store, k, ['meaning', 'reading']) === 4).length;
  const mins = Math.round(g.studyTimeMs / 60000);
  drawStats($('stats'), {
    global: g, items: memories(inScope), where: { all: 'All lists', pick: 'Chosen lists', selected: 'Lists you study' }[scope()], whole: 'All lists', noun: 'kanji and words', unit: 'question',
    goal: settings.scheduler === 'steps' ? 0 : settings.retention,
    head: [
      [`${streakDays()}d`, 'day streak'],
      [fmt.format(g.dailyCounts[R.today()] || 0), 'answers today'],
      [fmt.format(mastered), 'kanji mastered'],
      [mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`, 'study time'],
    ],
    totals: `${fmt.format(g.reviewCount)} answers in all${g.reviewCount ? `, ${Math.round((g.totalCorrect / g.reviewCount) * 100)}% right` : ''}. ${fmt.format(started.length)} kanji and ${fmt.format(words.length)} words started${{ all: '', pick: ' in these lists', selected: ' in what you’re studying' }[scope()]}.`,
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
document.querySelectorAll('.kj-seg[data-setting]').forEach((seg) => {
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    settings[seg.dataset.setting] = b.dataset.value;
    S.save(store);
    renderOptions();
    renderDashboard();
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
    renderOptions();
    renderDashboard();
  });
});
$('opt-new').addEventListener('change', (e) => {
  settings.newPerDay = Math.max(0, Math.min(200, parseInt(e.target.value, 10) || 0));
  e.target.value = settings.newPerDay;
  S.save(store);
  renderContinue();
  renderLevels();
});
$('opt-size').addEventListener('change', (e) => { settings.sessionSize = parseInt(e.target.value, 10) || 20; S.save(store); });
$('opt-auto').addEventListener('change', (e) => { settings.autoAdvance = e.target.checked; S.save(store); });
$('btn-grid-more').addEventListener('click', () => { gridExpanded = !gridExpanded; renderGrid(); });
$('btn-place').addEventListener('click', () => openPlacement());

// ---------------------------------------------------------------- word pool
// Data for a word key: [word, reading, meaning]
function wordData(key) {
  const c = store.cards[key];
  return (c && c.d) || pendingWords.get(key) || null;
}
const pendingWords = new Map();

async function findWord(word) {
  const first = [...word].find(D.isKanji);
  if (!first) return null;
  const det = await D.detail(first);
  return det.w.find((w) => w[0] === word) || null;
}

// New words: from custom lists first, then common words of the selected
// kanji (kanji you've already started first)
async function newWordCandidates(limit) {
  const out = [];
  const taken = new Set(Object.keys(store.cards).filter((k) => k.startsWith('w:')));
  const add = (w) => {
    const key = `w:${w[0]}`;
    if (taken.has(key) || !w[1] || !w[2] || out.length >= limit) return;
    taken.add(key);
    pendingWords.set(key, [w[0], w[1], w[2]]);
    out.push(key);
  };
  for (const id of settings.selection.filter((s) => s.startsWith('custom:'))) {
    const list = store.custom.find((l) => `custom:${l.id}` === id);
    for (const w of (list && list.words) || []) {
      if (out.length >= limit) break;
      if (!w[1] || !w[2]) {
        const found = await findWord(w[0]);
        if (found) add([w[0], w[1] || found[1], w[2] || found[2]]);
      } else add(w);
    }
  }
  const started = selChars.filter((c) => store.cards[kKey(c)]);
  const order = [...started, ...selChars.filter((c) => !store.cards[kKey(c)])].slice(0, 80);
  for (const c of order) {
    if (out.length >= limit) break;
    const det = await D.detail(c);
    let perChar = 0;
    for (const w of det.w) {
      if (perChar >= 2 || out.length >= limit) break;
      if (w[3] >= 2 && [...w[0]].length <= 4) { const before = out.length; add(w); if (out.length > before) perChar++; }
    }
  }
  return out;
}

// ---------------------------------------------------------------- session
let session = null;
const AHEAD = 24;            // cards to download ahead

// Extra practice only brings back what you've already met
const seenKeys = () => (settings.itemType === 'words' ? wordKeysInSelection() : selChars.map(kKey)).filter((k) => !R.isNew(store, k));

async function startSession(mode, keysOverride) {
  if (!selChars.length && !keysOverride) { toast('Pick a list to study first.'); return; }
  const sk = skills();
  let queue;
  if (keysOverride) {
    // One you picked yourself may be new: then it's introduced first
    queue = R.practiceQueue(store, keysOverride, sk, Math.max(settings.sessionSize, keysOverride.length)).map((q) => ({ ...q, isNew: R.isNew(store, q.key) }));
  } else if (settings.itemType === 'words') {
    const allowance = newAllowance();
    const known = wordKeysInSelection();
    const fresh = mode === 'smart' ? await newWordCandidates(allowance) : [];
    if (mode === 'smart') {
      queue = R.smartQueue(store, known, sk, { newAllowance: allowance, newKeys: fresh });
    } else {
      queue = R.practiceQueue(store, seenKeys(), sk, settings.sessionSize);
    }
  } else {
    const keys = selChars.map(kKey);
    queue = mode === 'smart'
      ? R.smartQueue(store, keys, sk, { newAllowance: newAllowance(), newKeys: keys.filter((k) => R.isNew(store, k)), can: canAsk })
      : R.practiceQueue(store, seenKeys(), sk, settings.sessionSize);
  }
  // Drawing on screen needs stroke data
  queue = queue.filter((q) => canAsk(q.key, q.skill));
  if (!queue.length) {
    toast(mode === 'smart' ? 'Nothing due right now. Try Extra practice, or raise New per day.' : 'Nothing to practice yet. Extra practice uses what you’ve already started.');
    return;
  }
  // Download every card's stroke/word file in the background, in order.
  // Cards never wait on it: the kanji, meaning and readings come from the
  // index, and strokes/words fill in when they arrive.
  D.prefetch(queue.slice(0, AHEAD).flatMap((q) => charsFor(q.key)));

  session = {
    mode, queue, i: 0, right: 0, wrong: 0, answered: 0,
    introduced: new Set(), retries: new Map(), missed: new Set(),
    startedAt: Date.now(), keysOverride,
    smart: mode === 'smart' && !keysOverride, base: F.clearedToday(store.global), xp: xpNow(), earned: store.global.earned || 0,
  };
  $('btn-end').textContent = '← Save and close';
  $('hud-mode').textContent = keysOverride ? 'Drill' : (mode === 'smart' ? 'Review' : 'Practice');
  show('view-review');
  next();
}

function updateHud() {
  const s = session;
  if (s.quiz) { quizHud(); return; }
  $('hud-count').textContent = `${fmt.format(s.queue.length - s.i)} left`;
  $('hud-acc').textContent = s.answered ? `${Math.round((s.right / s.answered) * 100)}%` : '— %';
  const base = s.smart ? s.base : 0;     // carries on from earlier today
  $('session-bar').style.width = `${((base + s.i) / (base + s.queue.length)) * 100}%`;
}

let pad = null;
let current = null;   // { q, type, ... }

function clearCard() {
  pad = null;
  if (current && current.stop) { current.stop(); current.stop = null; }
  ['q-label', 'q-sub', 'feedback'].forEach((id) => { $(id).textContent = ''; });
  $('q-prompt').replaceChildren();
  $('q-prompt').className = 'kj-prompt';
  $('q-body').replaceChildren();
  $('after').hidden = true;
  $('after').replaceChildren();
  $('feedback').className = 'kj-feedback';
}

async function next() {
  const s = session;
  if (!s) return;
  if (s.quiz) { nextQuiz(); return; }
  if (s.i >= s.queue.length) { finish(); return; }
  updateHud();
  clearCard();
  if (s.i && s.i % 8 === 0) D.prefetch(s.queue.slice(s.i, s.i + AHEAD).flatMap((x) => charsFor(x.key)));
  const q = s.queue[s.i];
  if (q.isNew && !s.introduced.has(q.key)) { await showIntro(q); return; }
  await ask(q);
}

// ---------------------------------------------------------------- intro
async function showIntro(q) {
  current = { q, type: 'intro' };
  const isWord = q.key.startsWith('w:');
  const zone = $('q-body');
  $('q-label').textContent = isWord ? 'New word' : 'New kanji';
  if (isWord) {
    const [word, reading, meaning] = wordData(q.key);
    $('q-prompt').textContent = word;
    $('q-sub').textContent = `${reading} · ${meaning}`;
    const parts = [...word].filter(D.isKanji).map((c) => {
      const inf = D.info(c);
      return inf ? h('li', null, h('span', { lang: 'ja', class: 'kj-mini-char' }, c), ` ${shortMeaning(inf.meaning)}`) : null;
    });
    zone.append(h('ul', { class: 'kj-intro-parts' }, parts));
  } else {
    const c = q.key.slice(2);
    const inf = D.info(c);
    // Everything from the index shows at once; stroke order and words
    // fill in when the kanji's file arrives (usually already prefetched)
    $('q-prompt').textContent = c;
    $('q-sub').textContent = shortMeaning(inf.meaning);
    const anim = h('div', { class: 'kj-intro-anim' });
    const info = h('div', { class: 'kj-intro-info' }, readingsBlock(inf));
    zone.append(h('div', { class: 'kj-intro' }, inf.hasStrokes ? anim : null, info));
    D.detail(c).then((det) => {
      if (!current || current.q !== q || current.type !== 'intro') return;
      if (det.s.length) strokeAnimation(anim, det.s, { strokeMs: 320 });
      const words = wordsList(det.w.slice(0, 3));
      if (words) info.append(words);
    });
  }
  const btn = h('button', { class: 'btn btn-primary', onclick: () => {
    R.markIntroduced(store, q.key, q.key.startsWith('w:') ? wordData(q.key) : null);
    session.introduced.add(q.key);
    S.save(store);
    clearCard();
    ask(q);
  } }, 'Got it');
  zone.append(h('div', { class: 'kj-actions' }, btn));
  btn.focus();
}

function readingsBlock(inf) {
  return h('dl', { class: 'kj-readings' },
    inf.on.length ? [h('dt', null, 'On'), h('dd', { lang: 'ja' }, inf.on.join('、'))] : null,
    inf.kun.length ? [h('dt', null, 'Kun'), h('dd', { lang: 'ja' }, inf.kun.map(kunNode).reduce((acc, n, i) => (i ? [...acc, '、', n] : [n]), []))] : null);
}

function kunNode(r) {
  const { stem, okuri } = D.splitKun(r);
  return h('span', { class: 'kj-kun' }, stem, okuri ? h('span', { class: 'kj-okuri' }, okuri) : null);
}

function wordsList(words) {
  if (!words.length) return null;
  return h('ul', { class: 'kj-words' }, words.map((w) => h('li', null,
    h('span', { class: 'kj-word', lang: 'ja' }, w[0]), h('span', { class: 'kj-word-r', lang: 'ja' }, w[1]), h('span', { class: 'kj-word-m' }, w[2]))));
}

// ---------------------------------------------------------------- questions
function questionTypes(skill) {
  const q = settings.questions;
  if (skill === 'meaning') return [q.meaning && 'meaning', q.reverse && 'reverse'].filter(Boolean);
  if (skill === 'reading') return [q.reading && 'reading', q.typed && 'typed'].filter(Boolean);
  return ['writing'];
}

function similarChars(c, n) {
  const inf = D.info(c);
  const out = [];
  const seen = new Set([c]);
  const push = (x) => { if (!seen.has(x) && D.info(x) && out.length < n) { seen.add(x); out.push(x); } };
  D.lookalikes(c).forEach(push);
  const mine = session && session.quiz ? session.quiz.chars : selChars;
  const pool = mine.length >= 12 ? mine : D.selectionChars(['joyo']);
  const near = shuffle(pool.filter((x) => Math.abs(D.info(x).strokes - inf.strokes) <= 3));
  near.forEach(push);
  shuffle([...pool]).forEach(push);
  return out;
}

async function wordPool(word) {
  const words = [];
  for (const c of new Set([...word].filter(D.isKanji))) {
    const det = await D.detail(c);
    words.push(...det.w);
  }
  session.queue.forEach((q) => { if (q.key.startsWith('w:')) { const d = wordData(q.key); if (d) words.push(d); } });
  const seen = new Set([word]);
  return shuffle(words.filter((w) => { if (seen.has(w[0])) return false; seen.add(w[0]); return true; }));
}

// Shows a small "Loading…" only if the data takes more than a moment
function loading(promise) {
  const body = $('q-body');
  const t = setTimeout(() => {
    if (!body.children.length) body.append(h('p', { class: 'kj-loading' }, 'Loading…'));
  }, 250);
  return promise.finally(() => {
    clearTimeout(t);
    const l = body.querySelector('.kj-loading');
    if (l) l.remove();
  });
}

// The card may have moved on (End, skip) while data was loading
const stillAsking = (q) => session && current && current.q === q;

// Kanji whose files a queue item needs (the kanji itself, or a word's kanji)
function charsFor(key) {
  return key.startsWith('k:') ? [key.slice(2)] : [...key.slice(2)].filter(D.isKanji);
}

async function ask(q) {
  const isWord = q.key.startsWith('w:');
  const types = q.type ? [q.type] : questionTypes(q.skill);
  const type = types[Math.floor(Math.random() * types.length)];
  current = { q, type, answered: false };
  if (isWord) await askWord(q, type);
  else await askKanji(q, type);
}

async function askKanji(q, type) {
  const c = q.key.slice(2);
  const inf = D.info(c);
  const prompt = $('q-prompt');

  if (type === 'meaning') {
    $('q-label').textContent = 'What does this kanji mean?';
    prompt.textContent = c;
    const correct = shortMeaning(inf.meaning);
    const others = [];
    for (const x of similarChars(c, 12)) {
      const m = shortMeaning(D.info(x).meaning);
      if (m && m !== correct && !others.includes(m)) others.push(m);
      if (others.length >= 3) break;
    }
    choices(correct, others, (t) => h('span', null, t));
  } else if (type === 'reading') {
    const readings = [...inf.on.map((r) => ({ r, kind: 'on' })), ...inf.kun.map((r) => ({ r, kind: 'kun' }))];
    if (!readings.length) { skip(); return; }
    const target = Math.random() < 0.7 ? readings[0] : readings[Math.floor(Math.random() * readings.length)];
    const mine = D.acceptedReadings(inf);
    const others = [];
    for (const x of similarChars(c, 20)) {
      const xi = D.info(x);
      const pool = target.kind === 'on' ? xi.on : xi.kun;
      for (const r of pool) {
        const norm = target.kind === 'on' ? D.kataToHira(r) : D.splitKun(r).stem + D.splitKun(r).okuri;
        if (!mine.has(norm) && !others.includes(r)) { others.push(r); break; }
      }
      if (others.length >= 3) break;
    }
    $('q-label').textContent = target.kind === 'on' ? 'Which is its on\'yomi?' : 'Which is its kun\'yomi?';
    prompt.textContent = c;
    choices(target.r, others, (r) => (target.kind === 'kun' ? kunNode(r) : h('span', { lang: 'ja' }, r)), true);
  } else if (type === 'reverse') {
    $('q-label').textContent = 'Which kanji means…';
    prompt.textContent = shortMeaning(inf.meaning);
    prompt.classList.add('is-text');
    const same = shortMeaning(inf.meaning);
    choices(c, similarChars(c, 12).filter((x) => shortMeaning(D.info(x).meaning) !== same).slice(0, 3), (x) => h('span', { lang: 'ja', class: 'kj-choice-kanji' }, x));
  } else if (type === 'typed') {
    $('q-label').textContent = 'Type a reading (on or kun)';
    prompt.textContent = c;
    typedInput(D.acceptedReadings(inf));
  } else if (type === 'writing') {
    $('q-label').textContent = 'Write the kanji for…';
    prompt.textContent = shortMeaning(inf.meaning);
    prompt.classList.add('is-text');
    $('q-sub').textContent = [inf.on[0], inf.kun[0] && inf.kun[0].replace('.', '')].filter(Boolean).join(' · ');
    const det = await loading(D.detail(c));
    if (!stillAsking(q)) return;
    writing([c], [det.s], readingsBlock(inf));
  }
}

async function askWord(q, type) {
  const data = wordData(q.key);
  if (!data) { skip(); return; }
  const [word, reading, meaning] = data;
  const prompt = $('q-prompt');
  if ((type === 'reading' || type === 'typed') && !reading) { skip(); return; }
  if ((type === 'meaning' || type === 'reverse') && !meaning) { skip(); return; }

  if (type === 'meaning') {
    $('q-label').textContent = 'What does this word mean?';
    prompt.textContent = word;
    const pool0 = await loading(wordPool(word));
    if (!stillAsking(q)) return;
    const others = pool0.map((w) => w[2]).filter((m) => m && m !== meaning);
    choices(meaning, [...new Set(others)].slice(0, 3), (t) => h('span', null, t));
  } else if (type === 'reading') {
    $('q-label').textContent = 'How is this word read?';
    prompt.textContent = word;
    const len = [...reading].length;
    const pool = (await loading(wordPool(word))).filter((w) => w[1] && w[1] !== reading);
    if (!stillAsking(q)) return;
    pool.sort((a, b) => Math.abs([...a[1]].length - len) - Math.abs([...b[1]].length - len));
    choices(reading, [...new Set(pool.map((w) => w[1]))].slice(0, 3), (r) => h('span', { lang: 'ja' }, r), true);
  } else if (type === 'reverse') {
    $('q-label').textContent = 'Which word means…';
    prompt.textContent = meaning;
    prompt.classList.add('is-text');
    const others = (await loading(wordPool(word))).map((w) => w[0]).filter((w) => w !== word);
    if (!stillAsking(q)) return;
    choices(word, [...new Set(others)].slice(0, 3), (w) => h('span', { lang: 'ja', class: 'kj-choice-word' }, w));
  } else if (type === 'typed') {
    $('q-label').textContent = 'Type the reading';
    prompt.textContent = word;
    typedInput(new Set([D.kataToHira(reading)]));
  } else if (type === 'writing') {
    const kanji = [...word].filter(D.isKanji);
    $('q-label').textContent = 'Write the word for…';
    prompt.textContent = meaning;
    prompt.classList.add('is-text');
    $('q-sub').textContent = reading;
    const dets = await loading(Promise.all(kanji.map((c) => D.detail(c))));
    if (!stillAsking(q)) return;
    if (!onPaper() && dets.some((d) => !d.s.length)) { skip(); return; }
    let n = 0;
    writing([...word], [...word].map((c) => (D.isKanji(c) ? dets[n++].s : null)));
  }
}

// Question can't be asked (missing data): move on without grading
function skip() {
  if (session.quiz) { next(); return; }
  session.queue.splice(session.i, 1);
  next();
}

// ---------------------------------------------------------------- multiple choice
function choices(correct, others, render, isReading = false) {
  const opts = shuffle([correct, ...others.slice(0, 3)]);
  const list = h('div', { class: `kj-choices${isReading ? ' is-reading' : ''}` });
  opts.forEach((o, i) => {
    list.append(h('button', {
      class: 'kj-choice', 'data-key': String(i + 1), 'data-correct': String(o === correct),
      onclick: (e) => pick(e.currentTarget, o === correct),
    }, h('span', { class: 'kj-choice-n' }, String(i + 1)), render(o)));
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
  if (!ok) {
    // highlight the right answer
    [...list.children].forEach((b) => { if (b.dataset.correct === 'true') b.classList.add('is-right'); });
  }
  settle(ok ? 'good' : 'again');
}

// ---------------------------------------------------------------- typed
function typedInput(accepted) {
  const form = h('form', { class: 'kj-typed', autocomplete: 'off' });
  const input = h('input', {
    type: 'text', class: 'kj-typed-input', lang: 'ja', autocapitalize: 'off', autocorrect: 'off',
    spellcheck: 'false', placeholder: 'reading…', 'aria-label': 'Type the reading',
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
    const ok = accepted.has(val);
    input.readOnly = true;
    form.classList.add(ok ? 'is-right' : 'is-wrong');
    current.answered = true;
    settle(ok ? 'good' : 'again');
  });
  form.append(input, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Check'));
  $('q-body').append(form);
  setTimeout(() => input.focus(), 30);
}

// ---------------------------------------------------------------- writing
// How: on screen or on paper (settings.writeOn). Asked the first time, then remembered.
const onPaper = () => settings.writeOn === 'paper';
function setWriteOn(how) {
  settings.writeOn = how;
  S.save(store);
  renderOptions();
  const q = current && current.q;
  if (q && !current.answered) { clearCard(); ask(q); }
}
// strokeSets: one list per character, null for the kana already given in a word
function writing(chars, strokeSets, info) {
  const body = $('q-body');
  if (!settings.writeOn) {
    ['q-label', 'q-sub'].forEach((id) => { $(id).textContent = ''; });
    $('q-prompt').textContent = 'How do you want to write?';
    W.chooseHow(body, setWriteOn);
    return;
  }
  if (onPaper()) {
    current.stop = W.onPaper(body, {
      area: $('card-zone'), chars, strokes: strokeSets, info,
      onSwitch: () => setWriteOn('screen'),
      onGrade: (passed) => { current.answered = true; settle(passed ? 'good' : 'again', { quiet: true }); advance(); },
    });
    return;
  }
  pad = W.onScreen(body, {
    chars, strokes: strokeSets, level: settings.writingLevel, checking: settings.strokeCheck,
    onSwitch: () => setWriteOn('paper'),
    onFeedback: (msg, kind) => {
      const f = $('feedback');
      f.textContent = msg;
      f.className = `kj-feedback${kind === 'miss' ? ' is-miss' : kind === 'note' ? ' is-hard' : ''}`;
    },
    onDone: (r) => { current.answered = true; settle(gradeWriting(r), r); },
  });
}

// ---------------------------------------------------------------- grading
function settle(result, extra = {}) {
  const s = session;
  const q = current.q;
  s.answered++;
  if (s.quiz) { s.quiz.answer(q.ask, result !== 'again'); updateHud(); showResult(q, result, extra); return; }
  R.grade(store, q.key, q.skill, result);
  if (result === 'again') {
    s.wrong++;
    s.missed.add(q.key);
    const tries = s.retries.get(`${q.key}|${q.skill}`) || 0;
    if (tries < 2) {
      s.retries.set(`${q.key}|${q.skill}`, tries + 1);
      s.queue.splice(Math.min(s.queue.length, s.i + 3), 0, { key: q.key, skill: q.skill, isNew: false });
    }
  } else {
    s.right++;
    P.earn(store.global, s.smart ? 2 : 1);
    if (s.smart) F.clearOne(store.global);
    if (store.misses[q.key] && result === 'good') store.misses[q.key] = Math.max(0, store.misses[q.key] - 1);
  }
  S.save(store);
  updateHud();
  showResult(q, result, extra);
}

function showResult(q, result, extra) {
  if (extra.quiet) return;             // graded by hand, with the answer already on screen

  const f = $('feedback');
  if (current.type === 'writing') {
    f.textContent = extra.revealed ? 'Shown. You\'ll see it again soon.'
      : result === 'good' && extra.slips ? `Counted, with ${extra.slips} direction/order slip${extra.slips === 1 ? '' : 's'}.`
      : result === 'good' ? 'Clean. Every stroke right.'
      : result === 'hard' ? `Done, with ${extra.misses} miss${extra.misses === 1 ? '' : 'es'}.`
      : 'Keep practicing this one.';
  } else {
    f.textContent = result === 'good' ? 'Right.' : 'Not quite.';
  }
  f.className = `kj-feedback ${result === 'good' ? 'is-ok' : result === 'hard' ? 'is-hard' : 'is-miss'}`;
  showAfter(q);
  if (result === 'good' && settings.autoAdvance) {
    // Writing: only a clean kanji moves on by itself, after a moment to see it
    const clean = current.type !== 'writing' || (!extra.misses && !extra.slips);
    if (clean) current.autoTimer = setTimeout(advance, current.type === 'writing' ? 1500 : 900);
  }
}

function showAfter(q) {
  const after = $('after');
  after.replaceChildren();
  if (q.key.startsWith('w:')) {
    const [word, reading, meaning] = wordData(q.key);
    after.append(h('p', { class: 'kj-after-main' }, h('span', { lang: 'ja', class: 'kj-after-char' }, word),
      h('span', { lang: 'ja' }, reading), h('span', null, meaning)));
  } else {
    const c = q.key.slice(2);
    const inf = D.info(c);
    // After writing, the meaning is already on screen above the pad
    const meaningLine = current.type === 'writing' ? null : h('p', { class: 'kj-after-meaning' }, shortMeaning(inf.meaning));
    after.append(h('div', { class: 'kj-after-main' },
      h('button', { class: 'kj-after-char', lang: 'ja', title: 'Details', onclick: () => openDetail(c) }, c),
      h('div', null, meaningLine, readingsBlock(inf))));
  }
  const btn = h('button', { class: 'btn btn-primary', onclick: advance }, 'Continue');
  after.append(h('div', { class: 'kj-actions' }, btn, h('span', { class: 'kj-hint-key' }, 'Enter')));
  after.hidden = false;
  if (!(current.type === 'typed')) btn.focus({ preventScroll: true });
  // If the card is still taller than the screen, bring Continue into view
  // (so there's no scrolling, and no tap spent stopping a scroll)
  requestAnimationFrame(() => requestAnimationFrame(() => btn.scrollIntoView({ block: 'nearest' })));
}

function advance() {
  if (!session || !current || (!current.answered && current.type !== 'intro')) return;
  clearTimeout(current.autoTimer);
  session.i++;
  next();
}

function finish() {
  const s = session;
  if (!s || s.finished) return;
  s.finished = true;
  if (current && current.stop) current.stop();      // no swiping behind the summary
  if (current) clearTimeout(current.autoTimer);
  if (s.quiz) { finishQuiz(); return; }
  const ms = Date.now() - s.startedAt;
  store.global.studyTimeMs += Math.min(ms, 2 * 3600000);
  const d = R.today();
  if (store.global.sessionDates[store.global.sessionDates.length - 1] !== d) store.global.sessionDates.push(d);
  S.save(store, { now: true });
  if (!persisted) requestPersistence().then((p) => { persisted = p; renderBackup(); });

  const acc = s.answered ? Math.round((s.right / s.answered) * 100) : 0;
  const left = s.smart ? Math.max(0, s.queue.length - s.i - (current && current.answered ? 1 : 0)) : 0;
  s.left = left;
  $('summary-title').textContent = left ? 'Saved your place.' : s.smart ? 'Queue clear.' : acc >= 90 ? 'Excellent.' : acc >= 70 ? 'Nice work.' : 'Good practice.';
  const xp = xpNow();
  const earned = (store.global.earned || 0) - s.earned;
  P.trackXp('kanji', xp);
  const card = finishCard({ from: s.xp, to: xp, title: 'Kanji rank', parts: [['Right answers', earned], ['Kanji that moved up', xp - s.xp - earned]] });
  const body = $('summary-body');
  body.replaceChildren(card.el,
    h('p', { class: 'kj-help' }, `${s.answered} answered, ${acc}% right${s.introduced.size ? `, ${s.introduced.size} new` : ''}.${left ? ` ${fmt.format(left)} left whenever you’re ready.` : ''}`),
    ...(s.missed.size ? [h('div', null, h('p', { class: 'kj-help' }, 'Missed this time:'),
      h('div', { class: 'kj-trouble' }, [...s.missed].slice(0, 24).map((k) => h('span', { class: 'kj-trouble-item', lang: 'ja' }, k.slice(2)))))] : []));
  $('summary-again').textContent = left ? 'Keep going' : 'Extra practice';
  S.save(store);
  card.play();
  $('summary-overlay').hidden = false;
  $('summary-done').focus({ preventScroll: true });
}

function endSession() {
  if (session && session.quiz) {       // nothing of a quiz is kept in the store
    if (current && current.stop) current.stop();
    if (current) clearTimeout(current.autoTimer);
    session = null;
    current = null;
    $('summary-overlay').hidden = true;
    show('view-dashboard');
    renderQuizCard();
    return;
  }
  if (session && session.answered && !session.finished) {
    store.global.studyTimeMs += Math.min(Date.now() - session.startedAt, 2 * 3600000);
    const d = R.today();
    if (store.global.sessionDates[store.global.sessionDates.length - 1] !== d) store.global.sessionDates.push(d);
  }
  S.save(store, { now: true });
  if (session) markSessionEnd();
  if (current && current.stop) current.stop();
  session = null;
  current = null;
  $('summary-overlay').hidden = true;
  show('view-dashboard');
  renderDashboard();
}

$('btn-end').addEventListener('click', () => (session && session.answered ? finish() : endSession()));
$('summary-done').addEventListener('click', endSession);
$('summary-again').addEventListener('click', () => {
  if (session && session.quiz) { startQuiz(); return; }
  const keys = session && session.keysOverride;
  const mode = session && session.smart && session.left ? 'smart' : 'practice';
  $('summary-overlay').hidden = true;
  session = null;
  startSession(mode, keys).then(() => { if (!session) endSession(); });
});
$('btn-start').addEventListener('click', () => startSession('smart'));
$('btn-practice').addEventListener('click', () => startSession('practice'));

// ---------------------------------------------------------------- quiz
// Rounds you can start whenever you like (quiz.js). They ask through the same cards as a
// review, but nothing here writes to the store, so the schedule, XP and rank stay as they are.
const quiz = Q.load();

const troubleChars = () => Object.entries(store.misses).filter(([k, n]) => n > 0 && k.startsWith('k:')).sort((a, b) => b[1] - a[1]).map(([k]) => k.slice(2));
function quizSources() {
  const met = selChars.filter((c) => !R.isNew(store, kKey(c)));
  const list = (id, name) => ({ id, name, n: [...D.setChars(id, store.custom)].length });
  return [
    { title: 'Your study', items: [
      { id: 'lists', name: 'Everything in your lists', n: selChars.length },
      { id: 'met', name: 'Only kanji you’ve started', n: met.length },
      { id: 'trouble', name: 'What you miss most', n: troubleChars().length }] },
    { title: 'JLPT', items: [5, 4, 3, 2, 1].map((n) => list(`jlpt:${n}`, `JLPT N${n}`)) },
    { title: 'Official lists', items: [list('joyo', 'Jōyō'), list('jinmeiyo', 'Jinmeiyō')] },
    { title: 'Kanken', items: D.KANKEN_LEVELS.map(([id, label]) => list(`kanken:${id}`, `Kanken ${label}`)) },
    ...(store.custom.length ? [{ title: 'Your lists', items: store.custom.map((l) => list(`custom:${l.id}`, l.name)) }] : []),
  ];
}
const quizSource = () => { const all = quizSources().flatMap((g) => g.items).filter((x) => x.n); return all.find((x) => x.id === quiz.options.from) || all[0]; };
async function quizPool(id) {
  const raw = id === 'lists' ? selChars : id === 'met' ? selChars.filter((c) => !R.isNew(store, kKey(c))) : id === 'trouble' ? troubleChars() : [...D.setChars(id, store.custom)];
  await D.ensureChars(raw);
  return raw.filter(D.known);
}
function quizCan(c, type) {
  const inf = D.info(c);
  if (type === 'reading' || type === 'typed') return inf.on.length + inf.kun.length > 0;
  if (type === 'writing' && !onPaper() && !inf.hasStrokes) return false;
  return Boolean(inf.meaning);
}

function renderQuizCard() {
  $('btn-quiz').disabled = false;
  $('quiz-sub').textContent = `Test yourself whenever you like, as many rounds as you want. It won’t change your reviews.${quiz.best > 1 ? ` Best run: ${quiz.best} in a row.` : ''}`;
}
function renderQuizSheet() {
  const from = quizSource();
  $('quiz-from').replaceChildren(...quizSources().map((g) => h('optgroup', { label: g.title },
    g.items.map((x) => h('option', { value: x.id, disabled: !x.n, selected: x === from || (from && x.id === from.id) }, `${x.name} (${fmt.format(x.n)})`)))));
  document.querySelectorAll('[data-quiz-type]').forEach((c) => { c.checked = quiz.options.types.includes(c.dataset.quizType); });
  $('quiz-length').querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.value) === quiz.options.length)));
}
$('btn-quiz').addEventListener('click', () => { renderQuizSheet(); $('quiz-overlay').hidden = false; $('quiz-start').focus({ preventScroll: true }); });
$('quiz-close').addEventListener('click', () => closeOverlay('quiz-overlay'));
$('quiz-overlay').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeOverlay('quiz-overlay'); });
$('quiz-from').addEventListener('change', (e) => { quiz.options.from = e.target.value; Q.save(quiz); });
$('quiz-length').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; quiz.options.length = Number(b.dataset.value); Q.save(quiz); renderQuizSheet(); });
document.querySelectorAll('[data-quiz-type]').forEach((c) => c.addEventListener('change', () => {
  const on = Q.TYPES.filter((t) => document.querySelector(`[data-quiz-type="${t}"]`).checked);
  if (!on.length) { c.checked = true; toast('Keep at least one question type on.'); return; }
  quiz.options.types = on;
  Q.save(quiz);
}));
$('quiz-start').addEventListener('click', () => startQuiz());

// only: just these kanji, each once (the ones missed last round)
async function startQuiz(only) {
  const btns = [$('quiz-start'), $('summary-again')];
  btns.forEach((b) => { b.disabled = true; });
  try {
    const { types, length } = quiz.options, from = quizSource();
    const pool = only || (from ? await quizPool(from.id) : []);
    const r = Q.round({ pool, types, can: quizCan, length: only ? only.length : length });
    if (!r.chars.length) { toast('None of these kanji can be asked that way. Try another question type.'); return; }
    session = { mode: 'quiz', quiz: r, i: 0, queue: [], answered: 0, startedAt: Date.now(), before: quiz.best };
  } catch { toast('Couldn’t load the kanji data. Try again.', 'error'); return; } finally { btns.forEach((b) => { b.disabled = false; }); }
  $('quiz-overlay').hidden = true;
  $('summary-overlay').hidden = true;
  $('hud-mode').textContent = 'Quiz';
  $('btn-end').textContent = '← End quiz';
  show('view-review');
  next();
}
function nextQuiz() {
  const s = session;
  const q = s.quiz.next();
  if (!q) { finish(); return; }
  s.extra = Boolean(s.quiz.length && s.quiz.asked >= s.quiz.length);      // only misses are still coming back
  updateHud();
  clearCard();
  ask({ key: kKey(q.char), type: q.type, ask: q });
}
function quizHud() {
  const r = session.quiz;
  $('hud-count').textContent = session.extra ? 'Your misses again' : r.length ? `${fmt.format(r.length - r.asked)} left` : `${fmt.format(r.asked)} answered`;
  $('hud-acc').textContent = r.asked ? `${Math.round((r.right / r.asked) * 100)}%` : '— %';
  $('session-bar').style.width = r.length ? `${(r.asked / r.length) * 100}%` : '0';
}
function finishQuiz() {
  const r = session.quiz;
  const acc = r.asked ? r.right / r.asked : 0;
  if (r.best > quiz.best) { quiz.best = r.best; Q.save(quiz); }
  const missed = [...r.missed];
  $('summary-title').textContent = acc === 1 ? 'Perfect.' : acc >= 0.9 ? 'Excellent.' : acc >= 0.7 ? 'Nice work.' : 'Good practice.';
  $('summary-body').replaceChildren(
    h('p', { class: 'kj-quiz-score' }, h('strong', null, fmt.format(r.right)), ` of ${fmt.format(r.asked)} right`),
    h('p', { class: 'kj-help' }, `Longest run: ${r.best} in a row${session.before && r.best > session.before ? ', your best yet' : ''}. Your reviews, XP and rank stay as they were.`),
    ...(missed.length ? [h('div', null, h('p', { class: 'kj-help' }, 'Missed this time:'),
      h('ul', { class: 'kj-quiz-missed' }, missed.slice(0, 24).map((c) => h('li', null, h('span', { class: 'kj-mini-char', lang: 'ja' }, c), ` ${shortMeaning(D.info(c).meaning)}`))),
      missed.length > 24 ? h('p', { class: 'kj-help' }, `And ${missed.length - 24} more.`) : null,
      h('button', { class: 'btn-link', type: 'button', onclick: () => startQuiz(missed) }, 'Quiz just these ', h('span', { class: 'arrow' }, '→')))] : []));
  $('summary-again').textContent = 'New round';
  $('summary-overlay').hidden = false;
  $('summary-again').focus({ preventScroll: true });
}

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
  if (!$('detail-overlay').hidden || !$('import-overlay').hidden || !$('quiz-overlay').hidden) {
    if (e.key === 'Escape') { closeOverlay('detail-overlay'); closeOverlay('import-overlay'); closeOverlay('quiz-overlay'); }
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
  if (e.key === 'Enter' && !typing && current.answered) { e.preventDefault(); advance(); return; }
  if (current.type === 'writing' && !typing && pad) {
    if (e.key === 'h') pad.showHint();
    if (e.key === '?') pad.reveal();
  }
});

// ---------------------------------------------------------------- detail
function closeOverlay(id) {
  const o = $(id);
  if (o.hidden) return;
  o.hidden = true;
  if (id === 'detail-overlay' && detailAnim) { detailAnim.destroy(); detailAnim = null; }
}
let detailAnim = null;

async function openDetail(c) {
  const inf = D.info(c);
  if (!inf) return;
  const body = $('detail-body');
  // Open straight away; fill in once the kanji's file is loaded
  if (detailAnim) { detailAnim.destroy(); detailAnim = null; }
  body.replaceChildren(h('p', { class: 'kj-detail-char', lang: 'ja' }, c), h('p', { class: 'kj-loading' }, 'Loading…'));
  $('detail-overlay').hidden = false;
  const det = await D.detail(c);
  if ($('detail-overlay').hidden) return;
  const tags = [
    D.setChars('joyo').includes(c) ? 'Jōyō' : D.setChars('jinmeiyo').includes(c) ? 'Jinmeiyō' : null,
    inf.jlpt ? `JLPT N${inf.jlpt}` : null,
    inf.kanken ? `Kanken ${(D.KANKEN_LEVELS.find(([k]) => k === inf.kanken) || [, inf.kanken])[1]}` : null,
    `${inf.strokes} strokes`,
  ].filter(Boolean);
  const anim = h('div', { class: 'kj-detail-anim' });
  const sk = ['meaning', 'reading', 'writing'];
  const card = store.cards[kKey(c)] || {};
  const progress = sk.map((s) => {
    const st = card[s];
    let text = 'not started';
    if (st) {
      const days = Math.round((st.due - Date.now()) / 86400000);
      text = st.due <= Date.now() ? 'due now' : days <= 0 ? 'due today' : `next in ${days} day${days === 1 ? '' : 's'}`;
    }
    return h('li', null, h('span', null, s), h('span', null, text));
  });
  const looks = D.lookalikes(c).filter((x) => D.info(x));
  body.replaceChildren(...[
    h('div', { class: 'kj-detail-head' },
      h('div', null,
        h('p', { class: 'kj-detail-char', id: 'detail-char', lang: 'ja' }, c),
        h('p', { class: 'kj-detail-meaning' }, inf.meaning)),
      det.s.length ? h('div', { class: 'kj-detail-anim-wrap' }, anim,
        h('button', { class: 'btn-link', onclick: () => detailAnim && detailAnim.replay() }, 'Replay strokes')) : null),
    h('p', { class: 'kj-tags' }, tags.map((t) => h('span', { class: 'kj-tag' }, t))),
    readingsBlock(inf),
    det.w.length ? [h('p', { class: 'kj-opt-label' }, 'Common words'), wordsList(det.w)] : null,
    looks.length ? [h('p', { class: 'kj-opt-label' }, 'Looks like'),
      h('div', { class: 'kj-looks' }, looks.map((x) => h('button', { class: 'kj-trouble-item', lang: 'ja', onclick: () => openDetail(x) }, x)))] : null,
    h('p', { class: 'kj-opt-label' }, 'Your progress'),
    h('ul', { class: 'kj-progress' }, progress),
    h('div', { class: 'kj-sheet-actions' },
      h('button', { class: 'btn btn-primary', onclick: () => { closeOverlay('detail-overlay'); startSession('practice', [kKey(c)]); } }, 'Practice this kanji')),
  ].flat().filter(Boolean));
  $('detail-overlay').hidden = false;
  if (detailAnim) detailAnim.destroy();
  detailAnim = det.s.length ? strokeAnimation(anim, det.s) : null;
  $('detail-close').focus();
}
$('detail-close').addEventListener('click', () => closeOverlay('detail-overlay'));
$('detail-overlay').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeOverlay('detail-overlay'); });

// ---------------------------------------------------------------- add a list
let pendingList = null;

async function previewList(parsed) {
  await D.loadAllIndex();
  const chars = [...parsed.chars];
  const known = chars.filter(D.known);
  const unknown = chars.length - known.length;
  pendingList = { chars: known.join(''), words: parsed.words };
  const parts = [`Found ${fmt.format(known.length)} kanji`];
  if (parsed.words.length) parts.push(`${fmt.format(parsed.words.length)} words`);
  let text = parts.join(' and ') + '.';
  if (unknown) text += ` ${unknown} character${unknown === 1 ? '' : 's'} aren't in the dictionary and will be skipped.`;
  $('list-preview').textContent = known.length ? text : 'No kanji found yet.';
  $('list-save').disabled = !known.length;
}

let textTimer = null;
$('list-text').addEventListener('input', () => {
  clearTimeout(textTimer);
  textTimer = setTimeout(() => {
    $('list-file-name').textContent = '';
    previewList(parseText($('list-text').value));
  }, 250);
});
$('list-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  $('list-file-name').textContent = file.name;
  try {
    const parsed = await parseFile(file);
    if (!$('list-name').value) $('list-name').value = file.name.replace(/\.[^.]+$/, '').slice(0, 40);
    await previewList(parsed);
  } catch (err) {
    $('list-preview').textContent = err.message;
    $('list-save').disabled = true;
  }
  e.target.value = '';
});
$('btn-add-list').addEventListener('click', () => {
  pendingList = null;
  $('list-name').value = '';
  $('list-text').value = '';
  $('list-file-name').textContent = '';
  $('list-preview').textContent = '';
  $('list-save').disabled = true;
  $('import-overlay').hidden = false;
  $('list-name').focus();
});
$('list-save').addEventListener('click', async () => {
  if (!pendingList) return;
  const id = Date.now().toString(36);
  const name = ($('list-name').value || '').trim() || `My list ${store.custom.length + 1}`;
  store.custom.push({ id, name, chars: pendingList.chars, words: pendingList.words.slice(0, 2000), createdAt: Date.now() });
  settings.selection.push(`custom:${id}`);
  S.save(store, { now: true });
  closeOverlay('import-overlay');
  await refreshSelection();
  renderSets();
  renderDashboard();
  toast(`Saved "${name}" and added it to your selection.`);
});
['import-close', 'list-cancel'].forEach((id) => $(id).addEventListener('click', () => closeOverlay('import-overlay')));
$('import-overlay').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeOverlay('import-overlay'); });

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
    const current = store.global.reviewCount || 0;
    if (current > 0 && !confirm(synced
      ? `Add ${describeBackup(backup)} to your current progress (${current} reviews)?\n\nYou’re signed in, so nothing is replaced: for each card, the latest answer is kept, and it goes to all your devices.`
      : `Replace your current progress (${current} reviews) with ${describeBackup(backup)}?\n\n` +
      'Tip: export your current progress first if you might want it back.')) return;
    const restored = S.commitImport(synced ? synced.add(store, backup.store) : { ...backup.store, restoredAt: Date.now() });
    Object.keys(store).forEach((k) => delete store[k]);
    Object.assign(store, restored);
    Object.assign(settings, store.settings);
    store.settings = settings;
    await refreshSelection();
    renderOptions();
    renderSets();
    renderDashboard();
    toast(synced ? 'Backup added to your progress.' : 'Progress restored from backup.');
    window.dispatchEvent(new CustomEvent('jd-sync-now', { detail: 'kanji' }));
  } catch (err) {
    toast(`Import failed: ${err.message}`, 'error');
  }
});
$('btn-reset').addEventListener('click', async () => {
  if (!confirm('Reset all Kanji Trainer progress and lists? This can\'t be undone (export first if unsure).')) return;
  const fresh = S.reset();
  Q.forget();
  Object.assign(quiz, Q.load());
  Object.keys(store).forEach((k) => delete store[k]);
  Object.assign(store, fresh);
  Object.keys(settings).forEach((k) => delete settings[k]);
  Object.assign(settings, fresh.settings);
  store.settings = settings;
  await refreshSelection();
  renderOptions();
  renderSets();
  renderDashboard();
  toast('All progress reset.');
});

// ---------------------------------------------------------------- the account (scripts/app/sync.js)
async function becomeStore(next) {
  Object.keys(store).forEach((k) => delete store[k]);
  Object.assign(store, next);
  Object.keys(settings).forEach((k) => delete settings[k]);
  Object.assign(settings, next.settings);
  store.settings = settings;
  await refreshSelection();
  renderOptions(); renderSets(); renderDashboard();
}
window.jdStudy = {
  app: 'kanji',
  busy: () => $('view-dashboard').hidden,
  get: () => store,
  set: (next) => { const base = S.defaultStore(); becomeStore(S.commitImport({ ...base, ...next, settings: { ...base.settings, ...next.settings } })); },
  reset: () => becomeStore(S.defaultStore()),
};

// ---------------------------------------------------------------- boot
(async function boot() {
  renderOptions();
  try {
    await D.loadMeta();
  } catch (err) {
    $('continue-line').textContent = 'Couldn\'t load the kanji data. Check your connection and reload.';
    console.error(err);
    return;
  }
  await refreshSelection();
  renderSets();
  renderDashboard();
  if (window.observeReveal) window.observeReveal(document.querySelector('.kj'));
})();
