// study-writing.js — writing questions, shared by the Kanji and Kana trainers.
// Two ways to answer: on screen (scripts/kanji/writing.js checks each stroke), or on
// paper, where you write it by hand, look at the answer and grade yourself: swipe left
// for again, right for pass (or the buttons, or the arrow keys).
//
// chars: ['食', 'べ'], strokes: one list of paths per character, or null for a character
// that's given to you (the kana in a word) or has no stroke data.
import { WritingPad, strokeAnimation } from './kanji/writing.js?v=2';

function el(tag, cls, ...kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids.flat().filter((k) => k != null && k !== false));
  return n;
}
function button(cls, onclick, ...kids) {
  const b = el('button', cls, ...kids);
  b.type = 'button';
  b.addEventListener('click', onclick);
  return b;
}
const ja = (n) => { n.lang = 'ja'; return n; };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// --- The first time: how do you want to write? ------------------------------------------
export function chooseHow(body, onPick) {
  const way = (id, mark, name, what) => button('wr-way', () => onPick(id),
    ja(el('span', 'wr-way-mark', mark)), el('span', '', el('strong', '', name), el('small', '', what)));
  const box = el('div', 'wr-ways',
    way('screen', '画面', 'Draw on screen', 'With a finger or stylus. Each stroke is checked for you.'),
    way('paper', '紙', 'Write on paper', 'Write it by hand, check the answer, then swipe to grade yourself.'),
    el('p', 'wr-note', 'You can switch on any writing card, or in Settings.'));
  body.append(box);
}

// --- On screen ----------------------------------------------------------------------------
// onDone({ misses, slips, revealed }). Returns { showHint, reveal } for keyboard shortcuts.
export function onScreen(body, { chars, strokes, level, checking, onFeedback, onDone, onSwitch }) {
  const slots = ja(el('div', 'kj-word-slots')), holder = el('div', 'kj-pad-holder');
  let pad = null;
  const tools = el('div', 'kj-pad-tools',
    button('btn-link', () => pad.showHint(true), 'Hint'),
    button('btn-link', () => pad.reveal(), 'Show me'),
    button('btn-link', onSwitch, 'Use paper'));
  if (chars.length > 1) body.append(slots);
  body.append(holder, tools);
  const todo = chars.map((c, i) => (strokes[i] ? i : -1)).filter((i) => i >= 0);
  const sum = { misses: 0, slips: 0, revealed: false };
  let k = 0;
  const drawSlots = () => slots.replaceChildren(...chars.map((c, i) => {
    const shown = !strokes[i] || todo.indexOf(i) < k;
    return el('span', `kj-slot${i === todo[k] ? ' is-current' : ''}${shown ? ' is-done' : ''}`, shown ? c : '　');
  }));
  const load = () => {
    drawSlots();
    pad = new WritingPad(holder, {
      level, checking, onFeedback,
      onDone: (r) => {
        sum.misses += r.misses; sum.slips += r.slips || 0; sum.revealed = sum.revealed || r.revealed;
        k++;
        if (k < todo.length) { setTimeout(() => { if (holder.isConnected) load(); }, 350); return; }
        drawSlots();
        tools.hidden = true;
        holder.classList.add('is-done');          // shrink the finished drawing so Continue fits on screen
        onDone(sum);
      },
    });
    pad.load(strokes[todo[k]]);
  };
  load();
  return { showHint: () => pad.showHint(true), reveal: () => pad.reveal() };
}

// --- On paper -----------------------------------------------------------------------------
const TAUGHT = 'jareddesu.paper.swipes';          // the swipe tip goes away once you've used it a few times
const swipes = (add = 0) => { try { const n = (Number(localStorage.getItem(TAUGHT)) || 0) + add; if (add) localStorage.setItem(TAUGHT, String(n)); return n; } catch { return 0; } };

// area: where a swipe counts (the whole question, not only the card). info: shown with the
// answer. onGrade(passed). Returns a function that takes it all down again.
export function onPaper(body, { area, chars, strokes, info, onGrade, onSwitch }) {
  const boxes = ja(el('div', `wr-boxes${chars.length > 1 ? ' is-many' : ''}`));
  boxes.style.setProperty('--n', chars.length);
  const given = (i) => strokes[i] === null;         // an empty list means: ask for it, but there's no stroke order to show
  chars.forEach((c, i) => boxes.append(el('div', `wr-box${given(i) ? ' is-given' : ''}`, given(i) ? el('span', 'wr-glyph', c) : null)));
  const again = ja(el('span', 'wr-stamp is-again', '再')), pass = ja(el('span', 'wr-stamp is-pass', '合'));
  [again, pass].forEach((s) => s.setAttribute('aria-hidden', 'true'));
  const card = el('div', 'wr-card', boxes, again, pass);
  card.tabIndex = -1;
  const show = button('btn btn-primary wr-show', () => reveal(), 'Show answer');
  const foot = el('div', 'wr-foot', el('p', 'wr-note', 'Write it on paper, then check.'), show);
  const swap = button('btn-link wr-swap', () => { stop(); onSwitch(); }, 'Draw on screen instead');
  body.append(card, foot, swap);

  let open = false, over = false, drag = null;
  function reveal() {
    if (open || over) return;
    open = true;
    chars.forEach((c, i) => {
      if (given(i)) return;
      if (strokes[i] && strokes[i].length) strokeAnimation(boxes.children[i], strokes[i], { strokeMs: 260, gapMs: 60, numbers: chars.length < 3 });
      else boxes.children[i].append(el('span', 'wr-glyph', c));
    });
    boxes.setAttribute('role', 'img');
    boxes.setAttribute('aria-label', chars.join(''));
    if (info) card.append(info);
    card.classList.add('is-open');
    foot.replaceChildren(
      el('div', 'wr-grade',
        button('wr-btn is-again', () => leave(false), ja(el('span', '', '再')), 'Again'),
        button('wr-btn is-pass', () => leave(true), 'Pass', ja(el('span', '', '合')))),
      swipes() < 6 ? el('p', 'wr-note', matchMedia('(pointer: coarse)').matches ? 'Or swipe the card: left for again, right for pass.' : 'Or drag the card, or press ← for again and → for pass.') : null);
    swap.remove();
    card.focus({ preventScroll: true });
    requestAnimationFrame(() => foot.scrollIntoView({ block: 'nearest' }));
  }

  const place = (x) => {
    const far = Math.min(1, Math.abs(x) / 110);
    card.style.transform = x ? `translateX(${x}px) rotate(${x / 26}deg)` : '';
    again.style.opacity = x < 0 ? far : 0;
    pass.style.opacity = x > 0 ? far : 0;
  };
  function leave(ok) {
    if (over || !open) return;
    stop();
    const done = () => onGrade(ok);
    if (calm()) { done(); return; }
    card.classList.add('is-leaving');
    place((ok ? 1 : -1) * Math.max(420, innerWidth * 0.75));
    card.style.opacity = '0';
    setTimeout(done, 230);
  }

  // Swiping. It only counts as one once it's clearly sideways, so taps and scrolling still work.
  const down = (e) => { if (open && !over && e.isPrimary && !e.button) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, dx: 0, on: false }; };
  const move = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.on) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
      if (Math.abs(dx) < 10) return;
      drag.on = true;
      card.classList.add('is-dragging');
      try { area.setPointerCapture(e.pointerId); } catch { /* already gone */ }
    }
    drag.dx = dx;
    place(dx);
  };
  const up = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { on, dx, t } = drag;
    drag = null;
    if (!on) return;
    card.classList.remove('is-dragging');
    const fast = Math.abs(dx) / Math.max(1, e.timeStamp - t) > 0.55 && Math.abs(dx) > 45;
    if (e.type === 'pointerup' && (Math.abs(dx) > Math.min(110, innerWidth * 0.27) || fast)) { swipes(1); leave(dx > 0); } else place(0);
    // The tap that ends a swipe shouldn't also press a button under it
    const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
    area.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => area.removeEventListener('click', eat, { capture: true }), 60);
  };
  const press = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.target.matches('input, textarea, select')) return;
    if (!open) { if ((e.key === ' ' || e.key === 'Enter') && !e.target.closest('button')) { e.preventDefault(); reveal(); } return; }
    if (e.key === 'ArrowLeft' || e.key === '1') { e.preventDefault(); leave(false); }
    if (e.key === 'ArrowRight' || e.key === '2') { e.preventDefault(); leave(true); }
  };
  const on = [[area, 'pointerdown', down], [area, 'pointermove', move], [area, 'pointerup', up], [area, 'pointercancel', up], [document, 'keydown', press]];
  on.forEach(([t, n, f]) => t.addEventListener(n, f));
  area.classList.add('wr-area');
  function stop() { over = true; on.forEach(([t, n, f]) => t.removeEventListener(n, f)); area.classList.remove('wr-area'); }
  show.focus({ preventScroll: true });
  return stop;
}
