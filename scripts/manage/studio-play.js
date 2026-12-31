// studio-play.js: what makes the studio play like a game: the room fills the window, Esc pauses, and Q pulls out a
// phone. The phone holds nothing of its own: its apps are the same cards as the places in the room (studio.js puts
// them inside it), so every button does the same thing there, and Send is still his own press.

import { h, clear } from './dom.js';

const KEY = 'crm.play';
// The desktop app plays unless he switched it off; a browser shows the desk unless he switched it on
export const playing = () => { try { const x = localStorage.getItem(KEY); return x ? x === 'on' : Boolean(window.studioApp); } catch { return Boolean(window.studioApp); } };
export function setPlaying(on) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* storage blocked */ } }

// The apps: the sign on the tile, its name, and its color
export const APPS = [
  ['mail', '便', 'Inbox', '#a04a40'], ['phone', '話', 'Deals', '#3f6f63'], ['desk', '束', 'Review', '#8a6a34'], ['ask', '問', 'Ask Claude', '#5a5488'],
  ['camera', '撮', 'Video', '#3c628f'], ['week', '週', 'Calendar', '#8f4f6c'], ['bank', '金', 'Money', '#93702a'], ['research', '調', 'Research', '#4d6a3c'],
  ['stats', '数', 'Stats', '#44505f'], ['album', '写', 'Album', '#7a4a3c'], ['shelf', '賞', 'Trophies', '#9a5a34'], ['city', '星', 'Audience', '#3b3f78'],
];

// His hand around the phone, in pixels: the sleeve of the plaid shirt, the palm behind it and the thumb over the edge
function hand(front) {
  const c = h('canvas', { class: front ? 'pho-thumb' : 'pho-hand', 'aria-hidden': 'true' }); c.width = 64; c.height = 72; const x = c.getContext('2d'); const SKIN = '#f0bd94'; const SHADE = '#d99f76'; const box = (color, ...q) => { x.fillStyle = color; x.fillRect(...q); };
  if (front) { box(SHADE, 41, 12, 15, 26); box(SKIN, 40, 10, 14, 26); box(SKIN, 36, 8, 14, 9); box('#f8d3b2', 36, 9, 6, 5); return c; }
  box(SKIN, 6, 8, 50, 34); [0, 1, 2, 3].forEach((i) => { box(SHADE, 1, 2 + i * 9, 10, 8); box(SKIN, 2, 1 + i * 9, 10, 7); }); box(SHADE, 8, 38, 46, 6);
  box('#28466b', 3, 44, 56, 28); box('#3c628f', 5, 46, 52, 26); [14, 30, 46].forEach((i) => box('#28466b', i, 46, 4, 26)); box('#a9c0d6', 5, 52, 52, 3); box('#a9c0d6', 5, 63, 52, 3); return c;
}

export function createPhone() {
  const time = h('b', {}); const level = h('span', {}); const screen = h('div', { class: 'pho-screen' });
  const el = h('div', { class: 'pho', role: 'dialog', 'aria-label': 'Phone', hidden: true }, hand(false), h('div', { class: 'pho-case' }, h('div', { class: 'pho-bar', 'aria-hidden': 'true' }, time, h('i'), level), screen), hand(true));
  const clock = () => { time.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
  return {
    el, screen,
    open(on) { if (on) { clock(); el.hidden = false; void el.offsetWidth; } el.classList.toggle('is-out', on); if (!on) setTimeout(() => { if (!el.classList.contains('is-out')) el.hidden = true; }, 220); },
    // What the phone shows before an app is opened
    home({ game, jobs, count, press, go }) {
      clock(); level.textContent = `Lv ${game.level}`; const now = new Date();
      return [h('div', { class: 'pho-day' }, h('strong', {}, now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })), h('span', {}, now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }))),
        h('div', { class: 'pho-next' }, h('h2', {}, jobs.length ? 'Tonight' : 'Nothing left tonight'), jobs.map((j) => press(j.name, () => go(j.id), { small: j.note }))),
        h('div', { class: 'pho-apps' }, APPS.map(([id, sign, name, color], i) => { const tile = h('i', { lang: 'ja', 'aria-hidden': 'true' }, sign); tile.style.background = color; return h('button', { type: 'button', dataset: i < 9 ? { key: String(i + 1) } : null, onclick: () => go(id) }, tile, h('span', {}, name), count[id] ? h('b', { class: 'stu-count' }, count[id] > 99 ? '99+' : count[id]) : null); }))];
    },
  };
}

// The album: a selfie for each moment, drawn by the 3D room when it's looked at, with the date in the corner like an old camera
const stamped = (c, shot) => { const x = c.getContext('2d'); const [y, m, d] = shot.on.split('-'); x.font = `600 ${Math.round(c.height * 0.05)}px "Courier New", monospace`; x.textAlign = 'right'; x.shadowColor = '#ff5a1f'; x.shadowBlur = 6; x.fillStyle = '#ffb347'; const time = shot.at ? `  ${new Date(shot.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}` : ''; x.fillText(`'${y.slice(2)} ${Number(m)} ${Number(d)}${time}`, c.width * 0.95, c.height * 0.95); return c; };
export function createAlbum({ draw, press, acts, title, date, take, drop, again }) {
  const kept = new Map(); const queue = []; let busy = false; let open = null;
  // One at a time, so the room never stalls for the whole album
  async function next() { if (busy) return; busy = true; while (queue.length) { const [shot, box] = queue.shift(); if (box.isConnected) { const c = kept.get(shot.key) || (await draw(shot)); if (!c) { box.replaceChildren(h('em', {}, 'Your selfies need the 3D room, and this device can’t show it.')); queue.length = 0; break; } if (!kept.has(shot.key)) kept.set(shot.key, stamped(c, shot)); put(box, shot); await new Promise((r) => setTimeout(r, 30)); } } busy = false; }
  const put = (box, shot) => { const from = kept.get(shot.key); const c = h('canvas', { role: 'img', 'aria-label': `Selfie, ${shot.label}` }); c.width = from.width; c.height = from.height; c.getContext('2d').drawImage(from, 0, 0); box.replaceChildren(c); };
  const photo = (shot) => { const box = h('span', { class: 'alb-photo' }); if (kept.has(shot.key)) put(box, shot); else { box.append(h('em', {}, 'Developing…')); queue.push([shot, box]); setTimeout(next, 60); } return box; };
  const save = (shot) => { const c = kept.get(shot.key); if (c) c.toBlob((b) => { const a = h('a', { href: URL.createObjectURL(b), download: `selfie-${shot.on}.png` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }); };
  return {
    back() { if (!open) return false; open = null; return true; },
    card(shots) {
      queue.length = 0; const one = open && shots.find((x) => x.key === open);
      if (one) return [title(one.label, date(one.on)), h('div', { class: 'alb-one' }, photo(one)), acts(press('Save the picture', () => save(one), { main: true }), press('All selfies', () => { open = null; again(); }), one.key.startsWith('me:') ? press('Remove', async () => { open = null; kept.delete(one.key); await drop(one); }) : null)];
      return [title('Album', shots.length ? 'One for every milestone and anniversary, and any you take yourself.' : 'The first milestone goes here.'), acts(press('Take a selfie', async () => { const s = await take(); if (s) { open = s.key; again(); } }, { main: true })),
        h('div', { class: 'alb' }, shots.slice(0, 60).map((s) => h('button', { type: 'button', onclick: () => { open = s.key; again(); } }, photo(s), h('b', {}, s.label), h('small', {}, date(s.on)))))];
    },
  };
}

// The pause menu, and the title the app opens with. rows(): the settings as [name, [[label, is it on, press]…]], or [name, a slider],
// or [name, why it does nothing now], or a line of text, or { head }. picture(): the same, for the page with everything about the picture
export function createPause({ where = () => '', resume, rows, picture = null, leave, full, quit, tidy = () => null }) {
  const box = h('div', { class: 'pau-box' }); const el = h('div', { class: 'pau', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Paused', hidden: true }, box); let page = 'menu'; let since = 0; let first = false;
  const item = (label, fn) => h('button', { type: 'button', class: 'pau-item', onclick: fn }, label);
  function draw(focus = true) {
    el.classList.toggle('is-live', page !== 'menu'); el.classList.toggle('is-long', page === 'picture'); const top = box.scrollTop;
    const at = box.contains(document.activeElement) ? [...box.querySelectorAll('button, input')].indexOf(document.activeElement) : -1;
    clear(box); el.classList.toggle('is-title', first && page === 'menu'); if (page === 'menu' && first) box.append(h('p', { class: 'pau-sign', lang: 'ja', 'aria-hidden': 'true' }, 'まだまだ'), h('h2', { class: 'pau-name' }, 'jareddesu', h('br'), 'Studio'), h('p', { class: 'pau-at' }, where()), item('Continue', resume), item('Settings', () => { page = 'settings'; draw(); }), ...(quit ? [item('Quit', quit)] : []));
    else if (page === 'menu') box.append(h('p', { class: 'pau-sign', lang: 'ja', 'aria-hidden': 'true' }, '一時停止'), h('h2', {}, 'Paused'), item('Resume', resume), item('Settings', () => { page = 'settings'; draw(); }), ...(tidy() ? [item('Clean up the room', tidy())] : []), item(full() ? 'Back to the normal desk' : 'Play full screen', leave), ...(quit ? [item('Quit', quit)] : []));
    else {
      const row = (x) => { if (typeof x === 'string') return h('p', { class: 'pau-note' }, x); if (x.head) return h('h3', { class: 'pau-head' }, x.head); const [name, what] = x; return h('div', { class: ['pau-row', typeof what === 'string' && 'is-out'] }, h('span', {}, name), Array.isArray(what) ? h('div', { class: 'pau-pick', role: 'group', 'aria-label': name }, what.map(([label, on, fn]) => h('button', { type: 'button', 'aria-pressed': String(Boolean(on)), onclick: fn }, label))) : typeof what === 'string' ? h('small', {}, what) : what); };
      const back = page === 'picture' ? 'settings' : 'menu'; box.append(h('h2', {}, page === 'picture' ? 'Picture' : 'Settings'), ...(page === 'picture' ? picture : rows)(() => draw(false)).filter(Boolean).map(row), ...(page === 'settings' && picture ? [item('More picture options', () => { page = 'picture'; draw(); })] : []), item('Back', () => { page = back; draw(); }));
    }
    const all = [...box.querySelectorAll('button, input')]; const to = focus ? box.querySelector('.pau-pick [aria-pressed="true"]') || all[0] : all[at]; if (to) to.focus({ preventScroll: !focus }); if (!focus) box.scrollTop = top;
  }
  el.addEventListener('keydown', (e) => {
    const all = [...box.querySelectorAll('.pau-item, .pau-pick, input')]; const step = { ArrowDown: 1, s: 1, ArrowUp: -1, w: -1 }[e.key];
    if (step && !/^INPUT$/.test(e.target.tagName) || (step && /^Arrow(Up|Down)$/.test(e.key))) { e.preventDefault(); const i = all.findIndex((x) => x.contains(document.activeElement)); const to = all[(i + step + all.length) % all.length]; (to.matches('.pau-pick') ? to.querySelector('[aria-pressed="true"]') || to.querySelector('button') : to).focus(); }
    else if (/^Arrow(Left|Right)$/.test(e.key) && e.target.closest('.pau-pick')) { e.preventDefault(); const to = e.key === 'ArrowRight' ? e.target.nextElementSibling : e.target.previousElementSibling; if (to) to.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); if (performance.now() - since < 350) { e.stopPropagation(); return; } if (page !== 'menu') { page = page === 'picture' ? 'settings' : 'menu'; draw(); } else if (!first) resume(); }
    e.stopPropagation();
  });
  return { el, on: () => !el.hidden, title: () => !el.hidden && first, again: () => { if (!el.hidden) draw(false); }, live: () => !el.hidden && (first || page !== 'menu'), open(on, asTitle = false) { if (on === !el.hidden) return; first = on && asTitle; el.hidden = !on; if (on) { since = performance.now(); page = 'menu'; draw(); } } };
}
