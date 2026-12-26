// look.js — the site's colour themes: the ready-made ones, making your own, and the
// panel that shows them (in the menu, from the desktop nav, and on /account/).
//
// A theme is a paper colour, an ink colour, the homepage water, and optionally one accent
// for the whole site or one per page. Everything else (hairlines, softer inks, form
// fields) is worked out from paper and ink, and nudged until text is readable. What gets
// saved is the finished list of CSS variables, so the small script at the top of every
// page can apply it before the page draws (window.jdTheme).

// ------------------------------------------------------------------ colour sums
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const isHex = (v) => /^#[0-9a-f]{6}$/i.test(v || '');
export const isDark = (paper) => lum(paper) < 0.18;
// Move a colour towards black or white, whichever reads on this paper, until it does
function readable(c, paper, min) {
  const end = isDark(paper) ? '#ffffff' : '#000000';
  for (let t = 0; t <= 1; t += 0.04) { const x = mix(c, end, t); if (contrast(x, paper) >= min) return x; }
  return end;
}
function hsl(h, s, l) { const f = (n) => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return hex([f(0), f(8), f(4)]); }

function sheet(paper, ink0, water) {
  const dark = isDark(paper), ink = readable(ink0, paper, 9);
  return {
    '--paper': paper,
    '--paper-deep': mix(paper, dark ? '#000000' : ink, dark ? 0.32 : 0.055),
    '--paper-light': mix(paper, '#ffffff', dark ? 0.055 : 0.5),
    '--ink': ink,
    '--ink-soft': readable(mix(ink, paper, 0.2), paper, 7),
    '--muted': readable(mix(ink, paper, 0.4), paper, 4.8),
    '--faint': mix(ink, paper, 0.58),
    '--rule': mix(paper, ink, 0.15),
    '--rule-strong': mix(paper, ink, 0.31),
    ...(water ? { '--water': water[0], '--water-top': water[1], '--water-foam': water[2] } : {}),
  };
}
const accent = (c, paper) => ({ '--page-color': c, '--page-ink': readable(c, paper, 4.6) });

// ------------------------------------------------------------------ ready-made
// light and dark: [paper, ink, [water deep, water top, foam]]
export const LOOKS = [
  { id: 'sumi', kanji: '墨', name: 'Sumi', note: 'Ink on paper', swatch: { light: ['#f4efe4', '#1f1c18', '#427ca3'], dark: ['#171512', '#ece5d8', '#34688e'] } },
  { id: 'ai', kanji: '藍', name: 'Ai', note: 'Indigo', light: ['#e8eff3', '#14243a', ['#12355c', '#4a86ad', '#dceaf0']], dark: ['#0e1928', '#dfe8ef', ['#0a2a4c', '#2f6a99', '#a9cbdc']] },
  { id: 'sakura', kanji: '桜', name: 'Sakura', note: 'Cherry blossom', light: ['#fbeff0', '#3b1d28', ['#b2536f', '#eaa3b5', '#fff4f5']], dark: ['#23141a', '#f4e2e5', ['#702c45', '#c06b86', '#f3cdd6']] },
  { id: 'matcha', kanji: '抹', name: 'Matcha', note: 'Green tea', light: ['#eff1e0', '#1f2a15', ['#48662a', '#93b05c', '#f3f7df']], dark: ['#131a0f', '#e5ebd4', ['#2c451a', '#69893f', '#cfdfab']] },
  { id: 'yuyake', kanji: '夕', name: 'Yūyake', note: 'Sunset', light: ['#fcefdf', '#3a1c14', ['#a43a20', '#ef9552', '#fff1d6']], dark: ['#24120f', '#f8e3cf', ['#75220f', '#cf6a34', '#fbd09a']] },
  { id: 'fuji', kanji: '藤', name: 'Fuji', note: 'Wisteria', light: ['#f2eef7', '#281f3b', ['#55448c', '#a28dcc', '#f5f0fb']], dark: ['#191427', '#eae4f4', ['#372a66', '#7460ac', '#cdbfe8']] },
  { id: 'yuki', kanji: '雪', name: 'Yuki', note: 'Plain and high contrast', light: ['#ffffff', '#111111', ['#3b4a57', '#93a7b6', '#f3f7f9']], dark: ['#000000', '#f5f5f5', ['#26313a', '#5c7080', '#c9d6df']] },
];
const both = (l) => ({ id: l.id, light: sheet(l.light[0], l.light[1], l.light[2]), dark: sheet(l.dark[0], l.dark[1], l.dark[2]) });

// Pages that can have their own accent; the keys are what the head script works out from the address
const PAGES = [['home', 'Home'], ['guide', 'Guide'], ['tools', 'Tools'], ['crossword', 'Crossword'], ['wordle', 'Wordle'], ['kana', 'Kana'], ['kanji', 'Kanji'], ['nandoku', 'Nandoku'], ['jis', 'JIS Grind'], ['projects', 'Projects'], ['about', 'About'], ['contact', 'Contact'], ['account', 'Account']];

// Your own: { paper, ink, water, accent: '#…' | null, pages: { kana: '#…' } }
export function custom(c) {
  const dark = isDark(c.paper), m = dark ? 'dark' : 'light', w = c.water;
  const water = [mix(w, '#000000', dark ? 0.55 : 0.42), dark ? mix(w, '#000000', 0.12) : w, mix(w, '#ffffff', dark ? 0.6 : 0.84)];
  const vars = sheet(c.paper, c.ink, water);
  if (!c.accent) vars['--page-ink'] = `color-mix(in srgb, var(--page-color) 55%, ${vars['--ink']})`;
  const out = { id: 'own', fix: m, [m]: vars, own: c };
  if (c.accent) out.accent = { [m]: accent(c.accent, c.paper) };
  const pages = Object.entries(c.pages || {}).filter(([, v]) => isHex(v));
  if (pages.length) out.pages = Object.fromEntries(pages.map(([k, v]) => [k, { [m]: accent(v, c.paper) }]));
  return out;
}
const START = { paper: '#f7efe2', ink: '#2a1f33', water: '#3f8f8a', accent: '#c2453d', pages: {} };
const OWN = 'jareddesu.look.own';           // your own theme is kept while you try the others
const readOwn = () => { try { const o = JSON.parse(localStorage.getItem(OWN) || 'null'); return o && isHex(o.paper) && isHex(o.ink) && isHex(o.water) ? { ...START, ...o } : null; } catch { return null; } };
const writeOwn = (o) => { try { localStorage.setItem(OWN, JSON.stringify(o)); } catch { /* private mode */ } };
export function surprise() {
  const h = Math.random() * 360, dark = Math.random() < 0.4, turn = [30, 150, 180, 210][Math.floor(Math.random() * 4)];
  return { paper: dark ? hsl(h, 0.3, 0.08) : hsl(h, 0.55, 0.94), ink: dark ? hsl(h, 0.3, 0.92) : hsl(h, 0.4, 0.13), water: hsl((h + turn) % 360, 0.5, dark ? 0.45 : 0.55), accent: hsl((h + turn + 25) % 360, 0.6, 0.45), pages: {} };
}

// Someone's profile in their colours (scripts/app/profile-card.js), whatever theme the visitor uses.
// look: { id, mode: 'auto' | 'light' | 'dark', accent, paper, ink } → { mode, vars }
export const accentOf = (l) => (l.light ? l.light[2][0] : '#95483f');
export function dress(look, dark) {
  const own = look.id === 'own', l = LOOKS.find((x) => x.id === look.id) || LOOKS[0];
  const mode = own ? (isDark(look.paper) ? 'dark' : 'light') : look.mode === 'light' || look.mode === 'dark' ? look.mode : dark ? 'dark' : 'light';
  const [paper, ink] = own ? [look.paper, look.ink] : (l[mode] || l.swatch[mode]);
  return { mode, vars: { ...sheet(paper, ink), ...accent(look.accent || (own ? '#95483f' : accentOf(l)), paper) } };
}

// ------------------------------------------------------------------ using one
const T = window.jdTheme;
export const canLook = Boolean(T && T.setLook);
const now = () => { const l = T.look(); return l ? l.id : 'sumi'; };
const told = () => dispatchEvent(new CustomEvent('jd-look'));
export function wear(id) {
  if (id === 'own') T.setLook(custom(readOwn() || START));
  else { const l = LOOKS.find((x) => x.id === id); T.setLook(l && l.light ? both(l) : null); }
  told();
}

// ------------------------------------------------------------------ the panel
function h(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (v == null || v === false) return;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') n.style.cssText = v;
    else n.setAttribute(k, v === true ? '' : v);
  });
  n.append(...kids.flat().filter((c) => c != null && c !== false));
  return n;
}
const spread = (e, change) => (window.jdSpread ? window.jdSpread(e, change) : change());

const EDITOR = new URL('../../account/#colors', import.meta.url).href;
// mode: include Auto / Light / Dark (the menu sheet has its own). edit: colors can be changed here (else it links to /account/)
export function lookPanel({ mode = false, edit = true } = {}) {
  const root = h('div', { class: 'look' });
  const seg = mode ? h('div', { class: 'theme-seg', role: 'group', 'aria-label': 'Light or dark' }, ['auto', 'light', 'dark'].map((m) =>
    h('button', { type: 'button', 'data-pref': m, onclick: (e) => spread(e, () => { T.set(m); told(); }) }, m[0].toUpperCase() + m.slice(1)))) : null;
  const list = h('div', { class: 'look-list', role: 'group', 'aria-label': 'Color theme' });
  const editor = h('div', { class: 'look-edit', hidden: true });
  const tile = (id, kanji, name, note, c) => h('button', { type: 'button', class: 'look-tile', 'data-look': id, title: note, style: `--p:${c[0]};--i:${c[1]};--w:${c[2]}`, onclick: (e) => {
    if (id === 'own' && !readOwn()) { if (!edit) { location.href = EDITOR; return; } writeOwn(START); }
    spread(e, () => wear(id));
    if (edit) { editor.hidden = id !== 'own'; if (id === 'own') drawEditor(); }
  } }, h('span', { class: 'look-chip', lang: 'ja', 'aria-hidden': 'true' }, kanji), h('span', { class: 'look-name' }, name));

  function draw() {
    const m = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light', cur = now(), own = readOwn() || START, worn = custom(own);
    const at = list.scrollLeft, had = list.contains(document.activeElement) && document.activeElement.dataset.look;
    list.replaceChildren(
      ...LOOKS.map((l) => tile(l.id, l.kanji, l.name, l.note, l.swatch ? l.swatch[m] : [l[m][0], l[m][1], l[m][2][1]])),
      tile('own', '私', readOwn() ? 'Yours' : 'Make your own', 'Pick your own colors', [own.paper, worn[worn.fix]['--ink'], own.water]));
    list.querySelectorAll('button').forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.look === cur)); if (b.dataset.look === had) b.focus({ preventScroll: true }); });
    list.scrollLeft = at;
    if (seg) seg.querySelectorAll('button').forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.pref === T.get())); b.disabled = cur === 'own'; });
    root.classList.toggle('is-own', cur === 'own');
  }

  function drawEditor() {
    let c = readOwn() || { ...START };
    const say = h('p', { class: 'look-say', role: 'status' });
    let frame = 0;
    const use = (next) => {
      c = next; writeOwn(c);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const l = custom(c); T.setLook(l); told();
        say.textContent = l[l.fix]['--ink'].toLowerCase() === c.ink.toLowerCase() ? '' : 'The text color was too close to the paper, so it’s been adjusted to stay readable.';
      });
    };
    const pick = (label, value, on, sub) => h('label', { class: 'look-pick' }, h('input', { type: 'color', value, 'aria-label': label, oninput: (e) => on(e.target.value) }), h('span', {}, label, sub ? h('small', {}, sub) : null));
    const one = h('input', { type: 'checkbox', checked: Boolean(c.accent), onchange: (e) => { use({ ...c, accent: e.target.checked ? c.lastAccent || START.accent : null, lastAccent: c.accent || c.lastAccent }); drawEditor(); } });
    const pageRows = PAGES.map(([k, name]) => {
      const set = c.pages && c.pages[k];
      const clear = h('button', { type: 'button', class: 'btn-link', hidden: !set, 'aria-label': `Clear ${name}`, onclick: () => {
        const pages = { ...c.pages }; delete pages[k];
        use({ ...c, pages }); keepOpen = true; drawEditor();
      } }, 'Clear');
      return h('li', {}, pick(name, set || c.accent || '#95483f', (v) => { use({ ...c, pages: { ...c.pages, [k]: v } }); clear.hidden = false; }), clear);
    });
    editor.replaceChildren(
      h('div', { class: 'look-picks' },
        pick('Paper', c.paper, (v) => use({ ...c, paper: v }), 'Background'),
        pick('Ink', c.ink, (v) => use({ ...c, ink: v }), 'Text'),
        pick('Water', c.water, (v) => use({ ...c, water: v }), 'On the homepage'),
        c.accent ? pick('Accent', c.accent, (v) => use({ ...c, accent: v }), 'Marks and links') : null),
      h('label', { class: 'look-check' }, one, h('span', {}, 'Use one accent on every page')),
      h('details', { class: 'look-pages', open: keepOpen || Object.keys(c.pages || {}).length > 0 }, h('summary', {}, 'Give pages their own accent'), h('ul', {}, pageRows)),
      say,
      h('div', { class: 'look-do' },
        h('button', { type: 'button', class: 'btn', onclick: (e) => spread(e, () => { c = surprise(); writeOwn(c); T.setLook(custom(c)); told(); drawEditor(); }) }, 'Surprise me'),
        h('button', { type: 'button', class: 'btn-link', onclick: (e) => { try { localStorage.removeItem(OWN); } catch { /* fine */ } editor.hidden = true; spread(e, () => wear('sumi')); } }, 'Delete my theme')));
    keepOpen = false;
  }
  let keepOpen = false;

  root.append(...[seg, list, editor, edit || !readOwn() ? null : h('a', { class: 'text-link', href: EDITOR }, 'Edit your theme')].filter(Boolean));
  if (edit && now() === 'own') { editor.hidden = false; drawEditor(); }
  draw();
  const redraw = () => { if (root.isConnected) draw(); };
  addEventListener('jd-look', redraw);
  new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-look'] });
  return root;
}
