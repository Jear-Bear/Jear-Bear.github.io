// studio-os.js: まだまだOS, the retro system on the computer in the studio. Sitting down at the desk opens it on the
// monitor. It holds nothing of its own: a window shows the same card as the phone and the room (studio.js puts it
// there), so every button does the same thing everywhere, and Send is still his own press. The window he works in is
// the real one; the ones behind it are still pictures of what they showed, and come alive when he presses them.

import { h } from './dom.js';
import { icon, wallpaper, daruma, arrowSheet } from './studio-os-art.js?v=1';

// The programs, in the order they stand on the desktop
export const PROGRAMS = [
  ['quests', 'Quests'], ['mail', 'Inbox'], ['phone', 'Deals'], ['week', 'Calendar'], ['desk', 'Review'], ['ask', 'Ask Claude'], ['camera', 'Video'], ['bank', 'Money'],
  ['research', 'Research'], ['stats', 'Stats'], ['city', 'Audience'], ['shelf', 'Trophies'], ['album', 'Album'], ['out', 'Outbox'], ['tabs', 'Desk tabs'], ['look', 'Settings'], ['gift', 'Present'],
];
const NAME = new Map(PROGRAMS); const HIDDEN = new Set(['out', 'gift']);      // only there when there's something in them
export const THEMES = [['auto', 'Like the room'], ['sakura', 'Sakura'], ['matcha', 'Matcha'], ['yoru', 'Night']];
const KEY = 'crm.os.theme';
export const theme = () => { try { const x = localStorage.getItem(KEY); return THEMES.some(([id]) => id === x) ? x : 'auto'; } catch { return 'auto'; } };
export const setTheme = (x) => { try { localStorage.setItem(KEY, x); } catch { /* storage blocked */ } };
export const worn = (day) => (theme() === 'auto' ? (day ? 'sakura' : 'yoru') : theme());

// ui: { side: the panel he works in, go(program or null), leave(), press, sound(kind), calm() }
export function createComputer(ui) {
  const { side, go, leave, sound, calm } = ui; const wall = h('canvas', { class: 'os-wall', 'aria-hidden': 'true' }); const icons = h('nav', { class: 'os-icons', 'aria-label': 'Programs' }); const space = h('div', { class: 'os-space' });
  const open = h('div', { class: 'os-open' }); const clock = h('time', { class: 'os-clock' }); const lv = h('b', {}); const fill = h('i'); const xp = h('span', { class: 'os-xp', role: 'img' }, fill);
  const face = h('canvas', { 'aria-hidden': 'true' }); const line = h('span', { class: 'os-says' }); const pal = h('button', { type: 'button', class: 'os-pal' }, line, face);
  const list = h('div', { class: 'os-menu', role: 'menu', hidden: true }); const start = h('button', { type: 'button', class: 'os-start', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(list.hidden) }, (() => { const c = h('canvas', { 'aria-hidden': 'true' }); daruma(c); return c; })(), h('span', { lang: 'ja' }, 'まだまだ'));
  const bar = h('div', { class: 'os-bar' }, start, open, h('span', { class: 'os-tray' }, lv, xp, clock, h('button', { type: 'button', class: 'os-off', title: 'Stand up', 'aria-label': 'Stand up from the desk', onclick: () => leave() }, h('i', { class: 'os-power', 'aria-hidden': 'true' }))));
  const desk = h('div', { class: 'os-desk' }, wall, icons, pal, space, list, bar); const boot = h('div', { class: 'os-boot', hidden: true }, (() => { const c = h('canvas', { 'aria-hidden': 'true' }); daruma(c, { mood: 'happy' }); return c; })(), h('strong', { lang: 'ja' }, 'まだまだOS'), h('span', { class: 'os-load', 'aria-hidden': 'true' }, Array.from({ length: 10 }, () => h('i'))), h('small', {}, 'Warming up the monitor'));
  const glass = h('div', { class: 'os-glass', tabindex: '-1' }, desk, boot, h('i', { class: 'os-lines', 'aria-hidden': 'true' })); const el = h('div', { class: 'os', role: 'region', 'aria-label': 'The computer', hidden: true }, glass);
  const wins = new Map(); let at = null; let k = 1; let small = false; let top = 1; let made = 0; let booted = false; let look = ''; let what = null; let tick = 0; let pet = 0; let said = '';

  if (document.fonts && document.fonts.load) document.fonts.load('38px DotGothic16', 'まだまだOS').catch(() => {});      // there before he sits down
  // --- Icons ---
  const buttons = new Map(PROGRAMS.map(([id, name]) => { const count = h('b', { class: 'os-count', hidden: true }); const mark = arrowSheet(); mark.className = 'os-arrow'; mark.hidden = true; mark.setAttribute('aria-hidden', 'true'); const b = h('button', { type: 'button', class: 'os-icon', onclick: () => { menu(false); go(id); } }, icon(id), h('span', {}, name), count, mark); return [id, { b, count, mark, name }]; }));
  icons.append(...[...buttons.values()].map((x) => x.b));
  function menu(on) {
    if (on) list.replaceChildren(h('p', { lang: 'ja' }, 'まだまだOS'), ...PROGRAMS.filter(([id]) => !buttons.get(id).b.hidden).map(([id, name]) => h('button', { type: 'button', role: 'menuitem', onclick: () => { menu(false); go(id); } }, icon(id), name)), h('button', { type: 'button', role: 'menuitem', class: 'is-off', onclick: () => { menu(false); leave(); } }, h('i', { class: 'os-power', 'aria-hidden': 'true' }), 'Stand up'));
    list.hidden = !on; start.setAttribute('aria-expanded', String(on)); if (on) { sound('tap'); list.querySelector('button').focus(); }
  }
  desk.addEventListener('pointerdown', (e) => { if (!list.hidden && !list.contains(e.target) && !start.contains(e.target)) menu(false); });

  // --- Windows ---
  const size = () => { const r = space.getBoundingClientRect(); return [r.width / k || 900, r.height / k || 500]; };
  const put = (w) => { const [W, H] = size(); w.x = Math.max(60 - w.w, Math.min(W - 60, w.x)); w.y = Math.max(0, Math.min(H - 34, w.y)); w.el.style.left = `${Math.round(w.x)}px`; w.el.style.top = `${Math.round(w.y)}px`; w.el.style.width = `${Math.round(w.w)}px`; w.el.style.height = `${Math.round(w.h)}px`; };
  function make(id) {
    const [W, H] = size(); const n = made++ % 5; const w = { id, x: 0, y: 0, w: Math.min(480, W - 16), h: Math.min(id === 'quests' ? 600 : 620, H - 18), big: false, gone: false };
    const tool = (name, sign, fn) => h('button', { type: 'button', 'aria-label': `${name} ${NAME.get(id)}`, title: name, onclick: (e) => { e.stopPropagation(); fn(); } }, h('i', { class: `is-${sign}`, 'aria-hidden': 'true' }));
    const head = h('header', { class: 'osw-top' }, icon(id), h('b', {}, NAME.get(id)), h('span', { class: 'osw-tools' }, tool('Hide', 'low', () => { w.gone = true; if (at === id) go(over()); else draw(); }), tool('Fill the screen with', 'big', () => { w.big = !w.big; w.el.classList.toggle('is-big', w.big); if (at !== id) go(id); }), tool('Close', 'x', () => shut(id, true))));
    w.body = h('div', { class: 'osw-body' }); w.foot = h('footer', { class: 'osw-foot' }); w.el = h('section', { class: 'osw', 'aria-label': NAME.get(id) }, head, w.body, w.foot);
    w.x = Math.max(8, id === 'quests' ? W - w.w - 26 : Math.min(W - w.w - 10, W * 0.24 + n * 30)); w.y = 8 + (id === 'quests' ? 0 : n * 14); w.h = Math.min(w.h, H - w.y - 8);
    w.el.addEventListener('pointerdown', () => { if (at !== id) setTimeout(() => { if (wins.get(id) === w && !w.gone) go(id); }, 0); });
    let grab = null;
    head.addEventListener('pointerdown', (e) => { if (e.button || small || w.big || e.target.closest('button')) return; grab = [e.clientX, e.clientY, w.x, w.y]; head.setPointerCapture(e.pointerId); w.el.classList.add('is-held'); });
    head.addEventListener('pointermove', (e) => { if (!grab) return; w.x = grab[2] + (e.clientX - grab[0]) / k; w.y = grab[3] + (e.clientY - grab[1]) / k; put(w); });
    const drop = () => { grab = null; w.el.classList.remove('is-held'); }; head.addEventListener('pointerup', drop); head.addEventListener('pointercancel', drop); head.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) { w.big = !w.big; w.el.classList.toggle('is-big', w.big); } });
    // The corner makes it bigger or smaller
    const corner = h('i', { class: 'osw-corner', 'aria-hidden': 'true' }); let pull = null; corner.addEventListener('pointerdown', (e) => { if (e.button) return; pull = [e.clientX, e.clientY, w.w, w.h]; corner.setPointerCapture(e.pointerId); e.preventDefault(); });
    corner.addEventListener('pointermove', (e) => { if (!pull) return; w.w = Math.max(320, pull[2] + (e.clientX - pull[0]) / k); w.h = Math.max(220, pull[3] + (e.clientY - pull[1]) / k); put(w); }); const let1 = () => { pull = null; }; corner.addEventListener('pointerup', let1); corner.addEventListener('pointercancel', let1); w.el.append(corner);
    put(w); wins.set(id, w); space.append(w.el); return w;
  }
  const over = () => { const all = [...wins.values()].filter((w) => !w.gone && w.id !== at).sort((a, b) => b.z - a.z); return all.length ? all[0].id : null; };
  function shut(id, own = false) { const w = wins.get(id); if (!w) return over(); const next = id === at ? over() : at; if (id === at) { side.remove(); at = null; } w.el.remove(); wins.delete(id); if (own) { sound('tap'); go(next); } return next; }
  // What he works in moves to that window, and the one he leaves keeps a still picture of itself
  function show(id) {
    if (id === at && (!id || wins.get(id))) { const w = wins.get(id); if (w && w.gone) w.gone = false; return; }
    const was = wins.get(at); if (was) { const copy = side.cloneNode(true); copy.inert = true; copy.removeAttribute('tabindex'); const y = side.scrollTop; was.body.append(copy); copy.scrollTop = y; was.still = copy; was.el.classList.remove('is-front'); }
    at = id; if (!id) { side.remove(); return; } const w = wins.get(id) || make(id); w.gone = false; if (w.still) { w.still.remove(); w.still = null; } w.body.append(side); w.z = ++top; w.el.style.zIndex = String(top); w.el.classList.add('is-front');
  }

  // --- The daruma: one line about what's next, and a press goes there ---
  function paint() { const next = what && what.next; const happy = pet > 0 || (what && !what.next && !what.gift); daruma(face, { blink: !calm() && tick % 14 === 0, mood: happy ? 'happy' : 'idle', lift: pet > 0 ? pet % 2 * 2 : 0 }); if (pet) pet -= 1; const text = what ? (what.gift ? `Level ${what.level}! You have a present.` : next ? next.say : 'All your main quests are done.') : ''; if (text !== said) { said = text; line.textContent = text; line.hidden = !text; pal.setAttribute('aria-label', text); } }
  pal.addEventListener('click', () => { pet = 6; paint(); if (what && what.gift) go('gift'); else if (what && what.next) go(what.next.id); else sound('coin'); });
  const beat = setInterval(() => { if (el.hidden) return; tick += 1; paint(); if (tick % 8 === 0) time(); }, 240);
  const time = () => { const t = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); if (clock.textContent !== t) clock.textContent = t; };

  // now: { level, into, need, counts, mains [program ids], next { id, say } or null, gift, out, day, tabs }
  function draw(now = what) {
    if (!now) return; what = now; const wear = worn(now.day); if (look !== wear) { glass.classList.remove(`is-${look}`); look = wear; glass.classList.add(`is-${wear}`); wallpaper(wall, wear); }
    buttons.forEach((x, id) => { const n = now.counts[id] || 0; x.count.hidden = !n; x.count.textContent = n > 99 ? '99+' : String(n); x.b.hidden = HIDDEN.has(id) && !(id === 'out' ? now.out : now.gift); x.mark.hidden = !(now.mains.includes(id) || (id === 'gift' && now.gift)) || at === id; x.b.setAttribute('aria-label', `${x.name}${n ? `, ${n} waiting` : ''}${now.mains.includes(id) ? ', a main quest' : ''}`); });
    lv.textContent = `Lv ${now.level}`; fill.style.width = `${Math.round((now.into / now.need) * 100)}%`; xp.setAttribute('aria-label', `${now.into} of ${now.need} points to level ${now.level + 1}`); time(); paint();
    open.replaceChildren(...[...wins.values()].map((w) => h('button', { type: 'button', class: [w.id === at && 'is-on'], 'aria-pressed': String(w.id === at), title: NAME.get(w.id), onclick: () => { if (w.id === at) { w.gone = true; go(over()); } else go(w.id); } }, icon(w.id), h('span', {}, NAME.get(w.id)))));
    wins.forEach((w) => { w.el.hidden = w.gone; const t = now.tabs[w.id]; if (t && w.foot.dataset.to !== t[0]) { w.foot.dataset.to = t[0]; w.foot.replaceChildren(h('a', { href: `#/${t[0]}` }, `Open the full ${t[1]}`)); } });
  }
  desk.addEventListener('keydown', (e) => {
    const where = list.hidden ? icons.contains(document.activeElement) ? icons : null : list; if (!list.hidden && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); menu(false); start.focus(); return; } if (!where || !/^Arrow/.test(e.key)) return;
    const all = [...where.querySelectorAll('button')].filter((b) => !b.hidden); const r = document.activeElement.getBoundingClientRect(); const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const near = all.map((b) => { const q = b.getBoundingClientRect(); const a = (q.x - r.x) * dx + (q.y - r.y) * dy; const c = Math.abs((q.x - r.x) * dy) + Math.abs((q.y - r.y) * dx); return [b, a, a + c * 3]; }).filter(([, a]) => a > 4).sort((a, b) => a[2] - b[2])[0]; e.preventDefault(); if (near) near[0].focus();
  });

  return {
    el, glass, show, shut, draw, at: () => at, top: over, first: () => !booted,
    // rect: where the monitor's glass is in the picture, in pixels, or null when the computer fills the picture itself
    place(rect, full) {
      el.classList.toggle('is-close', !rect); el.classList.toggle('is-full', Boolean(full)); if (rect) Object.entries({ left: rect.x, top: rect.y, width: rect.w, height: rect.h }).forEach(([a, v]) => { glass.style[a] = `${v}px`; }); else ['left', 'top', 'width', 'height'].forEach((a) => { glass.style[a] = ''; });
      const W = glass.clientWidth || 900; const H = glass.clientHeight || 560; const k1 = Math.max(1, Math.min(2, Math.floor(Math.min(W / 1060, H / 640) * 20) / 20)); small = W < 700; glass.classList.toggle('is-small', small); if (k1 !== k) { k = k1; desk.style.zoom = String(k); boot.style.zoom = String(k); } if (!small) wins.forEach((w) => { const [W1, H1] = size(); w.w = Math.min(w.w, W1 - 8); w.h = Math.min(w.h, H1 - 8); put(w); });
    },
    // The first time it starts up, which a press skips
    open(done) {
      el.hidden = false; void el.offsetWidth; el.classList.add('is-on'); if (booted || calm()) { booted = true; done(); return; } booted = true; boot.hidden = false; sound('level'); let over1 = false;
      const end = () => { if (over1) return; over1 = true; boot.hidden = true; boot.removeEventListener('click', end); done(); }; boot.addEventListener('click', end); setTimeout(end, 1500);
    },
    close() { menu(false); el.classList.remove('is-on'); el.hidden = true; },
    away() { wins.forEach((w) => w.el.remove()); wins.clear(); made = 0; at = null; },
    // A paper plane across the desktop for every email that goes
    fly() { if (calm()) return; const p = h('i', { class: 'os-plane', 'aria-hidden': 'true' }); desk.append(p); setTimeout(() => p.remove(), 1700); },
    stop() { clearInterval(beat); el.remove(); },
  };
}
