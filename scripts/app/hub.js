// hub.js — the line under each tool that says what's waiting today. It only
// reads the progress each tool already saves in this browser; it never writes.
import { dueQueue } from '../kana/engine.js?v=13';

const read = (k) => { try { return JSON.parse(localStorage.getItem(`jareddesu.${k}.v1`) || 'null'); } catch { return null; } };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function kana() {
  const s = read('kana');
  if (!s || !s.global || !s.global.reviewCount) return null;
  const store = { overrides: { unlockedStages: [] }, confusions: {}, ...s };
  const { due, fresh } = dueQueue(store, s.settings?.newPerDay ?? 15);
  if (due.length) return [`${due.length + fresh.length} left today`, 'due'];
  return fresh.length ? [`${fresh.length} new kana ready`, 'due'] : ['Caught up', 'done'];
}
function cards(name) {
  const s = read(name);
  if (!s || !s.global || !s.global.reviewCount) return null;
  const now = Date.now();
  const due = Object.values(s.cards || {}).some((c) => Object.values(c || {}).some((x) => x && typeof x === 'object' && x.due && x.due <= now));
  if (due) return ['Reviews due', 'due'];
  const fresh = (s.settings?.newPerDay ?? 10) - (s.global.newByDay?.[today()] || 0);
  return fresh > 0 ? ['New cards ready', 'due'] : ['Caught up', 'done'];
}
function puzzle(list, isDone, isStarted) {
  if (list.some(isDone)) return ['Played today', 'done'];
  return list.some(isStarted) ? ['Pick up where you left off', 'due'] : ['New today', 'due'];
}
const wordle = () => puzzle(Object.entries(read('wordle')?.games || {}).filter(([k]) => k.startsWith('daily:') && k.includes(today())).map(([, g]) => g), (g) => g.done, (g) => g.guesses?.length);
const crossword = () => puzzle(Object.entries(read('crossword')?.progress || {}).filter(([k]) => k.startsWith(today())).map(([, g]) => g), (g) => g.done, (g) => Object.keys(g.cells || {}).length);

const STATUS = { kana, wordle, crossword, kanji: () => cards('kanji'), nandoku: () => cards('nandoku') };
function render() {
  document.querySelectorAll('[data-status]').forEach((el) => {
    let s = null;
    try { s = STATUS[el.dataset.status]?.(); } catch { /* unreadable progress: show nothing */ }
    el.hidden = !s;
    if (s) { el.textContent = s[0]; el.dataset.state = s[1]; }
  });
}
render();
addEventListener('pageshow', render);
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
