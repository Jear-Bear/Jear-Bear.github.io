// profile-edit.js — customizing your profile, with the real thing as a live preview on top.
// Nothing is public until Save: pictures go up then too.
import { sendPicture, info } from '../crossword/account.js?v=12';
import { LOOKS, accentOf, surprise, isDark } from './look.js?v=2';
import { PATTERNS, EXTRAS } from './patterns.js?v=2';
import { FRAMES, frame } from './frames.js?v=1';
import { TOOLS } from './board-tools.js?v=2';
import { h, card, wear, backdrop, paint, picture } from './profile-card.js?v=3';

const GIF_MAX = 2000000;
const KANJI = ['夢', '道', '月', '猫', '海', '光', '桜', '静'];
// Traditional colors
const ACCENTS = [['#c2453d', '朱', 'Vermilion'], ['#c9731f', '柿', 'Persimmon'], ['#a8811c', '金', 'Gold'], ['#42602d', '松', 'Pine'], ['#2b7a78', '浅葱', 'Asagi'], ['#2f5f9e', '藍', 'Indigo'], ['#6a4c9c', '藤', 'Wisteria'], ['#b8447a', '牡丹', 'Peony']];

// --- pictures ------------------------------------------------------------------------------------------
const load = (file) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That file isn’t a picture this browser can open.')); i.src = URL.createObjectURL(file); });
const blobOf = (c, type, q) => new Promise((r) => { c.toBlob(r, type, q); });
// As WebP where the browser can write it (Safari can't), else JPEG; smaller until it fits. Redrawing drops the photo's location too.
async function encode(c, most) {
  for (let q = 0.86; ; q -= 0.12) {
    let b = await blobOf(c, 'image/webp', q);
    if (!b || b.type !== 'image/webp') b = await blobOf(c, 'image/jpeg', q);
    if (b.size <= most || q < 0.3) return b;
  }
}
function draw(img, w, hh, { x = 0.5, y = 0.5, zoom = 1 } = {}) {
  const c = h('canvas', { width: w, height: hh }), g = c.getContext('2d'), s = Math.max(w / img.naturalWidth, hh / img.naturalHeight) * zoom, W = img.naturalWidth * s, H = img.naturalHeight * s;
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, (w - W) * x, (hh - H) * y, W, H);
  return c;
}
const SIZE = { avatar: [480, 480], banner: [1500, 500] };
// Drag to move it, slide to zoom
function crop(img, kind) {
  return new Promise((done) => {
    const at = { x: 0.5, y: 0.5, zoom: 1 }, [w, hh] = SIZE[kind];
    const frame = h('div', { class: `pf-crop is-${kind}`, tabindex: '0', role: 'group', 'aria-label': 'Drag to move the picture, or use the arrow keys' }), pic = h('img', { src: img.src, alt: '', draggable: 'false' });
    frame.append(pic);
    const lay = () => {
      const fw = frame.clientWidth, fh = frame.clientHeight, s = Math.max(fw / img.naturalWidth, fh / img.naturalHeight) * at.zoom, W = img.naturalWidth * s, H = img.naturalHeight * s;
      pic.style.width = `${W}px`; pic.style.height = `${H}px`; pic.style.transform = `translate(${(fw - W) * at.x}px, ${(fh - H) * at.y}px)`;
      return [fw - W, fh - H];
    };
    const move = (dx, dy) => { const [ox, oy] = lay(), put = (v, d, o) => (o ? Math.min(1, Math.max(0, v + d / o)) : v); at.x = put(at.x, dx, ox); at.y = put(at.y, dy, oy); lay(); };
    let from = null, used = false;
    frame.addEventListener('pointerdown', (e) => { from = [e.clientX, e.clientY]; frame.setPointerCapture(e.pointerId); });
    frame.addEventListener('pointermove', (e) => { if (!from) return; move(e.clientX - from[0], e.clientY - from[1]); from = [e.clientX, e.clientY]; });
    ['pointerup', 'pointercancel'].forEach((t) => frame.addEventListener(t, () => { from = null; }));
    frame.addEventListener('keydown', (e) => { const d = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key]; if (d) { e.preventDefault(); move(...d); } });
    const d = h('dialog', { class: 'pf-sheet', 'aria-label': 'Position your picture' }, h('h2', {}, 'Position your picture'), frame,
      h('label', { class: 'pf-zoom' }, h('span', {}, 'Zoom'), h('input', { type: 'range', min: '1', max: '3', step: '0.01', value: '1', oninput: (e) => { at.zoom = Number(e.target.value); lay(); } })),
      h('div', { class: 'pf-sheet-do' }, h('button', { type: 'button', class: 'btn', onclick: () => { used = true; d.close(); } }, 'Use picture'), h('button', { type: 'button', class: 'btn-link', onclick: () => d.close() }, 'Cancel')));
    d.addEventListener('close', () => { d.remove(); done(used ? draw(img, w, hh, at) : null); });
    document.body.append(d); d.showModal(); lay();
  });
}
// A picked file → { url, blob, still }
async function prepare(file, kind, opened = () => {}) {
  const gif = file.type === 'image/gif';
  if (gif && kind !== 'backdrop' && file.size > GIF_MAX) throw new Error(`GIFs can be up to 2 MB, and this one is ${(file.size / 1000000).toFixed(1)} MB. A shorter or smaller one will work.`);
  const img = await load(file), small = kind === 'avatar' ? [128, 128] : [480, 160];
  if (gif && kind !== 'backdrop') return { url: img.src, blob: file, still: await encode(draw(img, ...small), 50000) };      // it can't be cropped without stopping it
  if (kind === 'backdrop') {
    const s = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = draw(img, Math.round(img.naturalWidth * s), Math.round(img.naturalHeight * s)), blob = await encode(c, 580000);
    return { url: URL.createObjectURL(blob), blob };
  }
  opened();
  const c = await crop(img, kind);
  if (!c) return null;
  const blob = await encode(c, 400000), t = h('canvas', { width: small[0], height: small[1] });
  t.getContext('2d').drawImage(c, 0, 0, ...small);
  return { url: URL.createObjectURL(blob), blob, still: await encode(t, 50000) };
}
async function upload(kind, v) {
  if (v.id) return v.id;                     // went up already, on a save that didn't finish
  const { id } = await sendPicture(`kind=${kind}`, v.blob);
  if (v.still) await sendPicture(`still=${id}`, v.still);
  v.id = id;
  return id;
}

// --- the editor -----------------------------------------------------------------------------------------
const FIELDS = ['name', 'bio', 'now', 'kanji', 'jlpt', 'look', 'show', 'avatar', 'banner', 'backdrop', 'frame', 'seal'];
export function editor(box, m, { save, done }) {
  const start = { name: m.name, bio: m.bio, now: m.now, kanji: m.kanji, jlpt: m.jlpt, look: m.look, show: m.shared, avatar: m.avatar, banner: m.banner, backdrop: m.backdrop, frame: m.frame || '', seal: Boolean(m.seal) };
  let d = { ...start };
  let trying = null;                       // a frame or pattern for monthly supporters, tried on by someone who isn’t one
  let selling = false;                     // is there anywhere to support yet?
  const same = (k) => (d[k] && d[k].blob ? false : JSON.stringify(d[k]) === JSON.stringify(start[k]));
  const dirty = () => FIELDS.some((k) => !same(k));
  const live = h('div', { class: 'pf-live' }), panel = h('div', { class: 'pf-panel pf-form', role: 'tabpanel', id: 'pf-form' }), msg = h('p', { class: 'pf-msg', role: 'status' });
  const saveBtn = h('button', { type: 'button', class: 'btn', onclick: go }, 'Save'), cancel = h('button', { type: 'button', class: 'btn-link', onclick: () => { if (!dirty() || confirm('Leave without saving your changes?')) finish(null); } }, 'Cancel');
  const leaving = (e) => { if (dirty()) e.preventDefault(); };
  addEventListener('beforeunload', leaving);
  function finish(next, shown) { removeEventListener('beforeunload', leaving); done(next, shown); }
  const tell = (t, bad) => { msg.textContent = t; msg.classList.toggle('is-error', Boolean(bad)); };

  let drawn = {};
  function preview() {
    const w = { ...d, ...trying };
    const $ = (s) => live.querySelector(s), first = [...(w.name || '？')][0], is = { banner: w.banner, avatar: `${(w.avatar && w.avatar.url) || w.avatar || first} ${w.frame}`, kanji: w.kanji };
    const keep = {};
    Object.keys(is).forEach((k) => { if (is[k] === drawn[k] && $(`.pf-${k}`)) keep[k] = $(`.pf-${k}`); });
    drawn = is;
    live.replaceChildren(card({ ...m, ...w }, { own: true, keep }));
    // The picture and the banner can be tapped to change them
    [['.pf-avatar', 'avatar', 'Change your picture'], ['.pf-banner', 'banner', 'Change your banner']].forEach(([s, kind, label]) => $(s).querySelector('.pf-tap') || $(s).append(h('button', { type: 'button', class: 'pf-tap', 'aria-label': label, onclick: () => pick(kind) },
      h('span', { 'aria-hidden': 'true' }, 'Change'))));
    saveBtn.disabled = !dirty();
  }
  const set = (change, { colors = false } = {}) => {
    const was = trying; trying = null;
    d = { ...d, ...change }; tell('');
    if (colors) wear(d.look);
    if ('backdrop' in change || (was && 'backdrop' in was)) backdrop(d, true);
    preview();
  };
  // Nothing here is saved: it's only to see it
  const tryOn = (change) => { trying = change; if ('backdrop' in change) backdrop({ ...d, ...change }, true); preview(); };
  function pick(kind) {
    const f = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', hidden: true });
    f.addEventListener('change', async () => {
      const file = f.files[0]; f.remove();
      if (!file) return;
      tell('Opening your picture…');
      try { const v = await prepare(file, kind, () => tell('')); if (v) { set({ [kind]: v }); if (tab === 'Pictures') fill(); } else tell(''); } catch (e) { tell(e.message, true); }
    });
    f.addEventListener('cancel', () => f.remove());
    document.body.append(f); f.click();
  }
  async function go() {
    const change = {};
    FIELDS.forEach((k) => { if (!same(k)) change[k] = d[k]; });
    if ('show' in change) change.show = d.show;
    saveBtn.disabled = cancel.disabled = true; saveBtn.textContent = 'Saving…'; tell('');
    try {
      for (const k of ['avatar', 'banner', 'backdrop']) if (change[k] && change[k].blob) { tell('Uploading your picture…'); change[k] = await upload(k, change[k]); }
      const next = await save(change);
      finish(next, 'show' in change);
    } catch (e) {
      tell(e.status ? e.message : 'Couldn’t save that. Check your connection; your changes are still here.', true);
      saveBtn.disabled = cancel.disabled = false; saveBtn.textContent = 'Save';
    }
  }

  // --- the four tabs
  const field = (label, input, note) => h('label', { class: 'pf-field' }, h('span', {}, label), input, note || null);
  const seg = (label, opts, cur, on) => {
    const g = h('div', { class: 'pf-seg', role: 'group', 'aria-label': label }, opts.map(([v, name]) => h('button', { type: 'button', 'aria-pressed': String(v === cur), onclick: (e) => { g.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); on(v); } }, name)));
    return g;
  };
  const FORMS = {
    About() {
      const left = h('small', { class: 'pf-count' }), count = () => { left.textContent = `${160 - [...d.bio].length} left`; };
      const bio = h('textarea', { rows: '3', maxlength: '160', placeholder: 'Why you’re learning, what you love, anything' }, d.bio);
      bio.addEventListener('input', () => { set({ bio: bio.value }); count(); }); count();
      const k = h('input', { type: 'text', lang: 'ja', class: 'pf-k', value: d.kanji, placeholder: '夢', autocomplete: 'off' });
      let typing = false;                    // a Japanese keyboard is still choosing
      const took = () => { const c = [...k.value].filter((x) => /\p{Script=Han}/u.test(x)).at(-1) || ''; if (k.value !== c) k.value = c; if (c !== d.kanji) set({ kanji: c }); };
      k.addEventListener('compositionstart', () => { typing = true; });
      k.addEventListener('compositionend', () => { typing = false; took(); });
      k.addEventListener('input', () => { if (!typing) took(); });
      return [
        field('Name', h('input', { type: 'text', maxlength: '20', autocomplete: 'nickname', spellcheck: 'false', value: d.name, oninput: (e) => set({ name: e.target.value }) }), m.onBoards ? h('small', {}, 'The leaderboards show this name too.') : null),
        field('Bio', bio, left),
        field('Favorite kanji', k),
        h('div', { class: 'pf-chips', role: 'group', 'aria-label': 'Some ideas' }, KANJI.map((c) => h('button', { type: 'button', lang: 'ja', onclick: () => { k.value = c; set({ kanji: c }); } }, c))),
        field('Right now', h('input', { type: 'text', maxlength: '60', value: d.now, placeholder: 'What you’re reading, watching or playing', oninput: (e) => set({ now: e.target.value }) })),
        h('div', { class: 'pf-field' }, h('span', {}, 'JLPT level'), seg('JLPT level', [['', 'None'], ...['N5', 'N4', 'N3', 'N2', 'N1'].map((x) => [x, x])], d.jlpt, (v) => set({ jlpt: v })))];
    },
    Pictures() {
      const row = (kind, title, note, pats) => {
        const v = d[kind], cur = trying && kind in trying ? trying[kind] : typeof v === 'string' ? v : '';
        const set2 = (x) => { set({ [kind]: x }); fill(); };
        const own = v && !(typeof v === 'string' && v.startsWith('p:'));
        const tile = ([id, name, ja], tap) => h('button', { type: 'button', title: ja, 'aria-pressed': String(cur === `p:${id}` || (kind === 'banner' && !v && !cur && id === 'seigaiha')), onclick: () => tap(`p:${id}`) }, h('span', { class: 'pf-pat', 'data-pattern': id, ...(kind === 'backdrop' ? { 'data-soft': '' } : {}) }), name);
        return h('div', { class: 'pf-pic' }, h('h3', {}, title), h('p', {}, note),
          h('div', { class: 'pf-pic-do' }, own ? h('span', { class: `pf-thumb is-${kind}` }, picture(v, { own: true })) : null,
            h('button', { type: 'button', class: 'btn', onclick: () => pick(kind) }, own ? 'Change picture' : 'Choose a picture'),
            own ? h('button', { type: 'button', class: 'btn-link', onclick: () => set2('') }, 'Remove') : null),
          pats ? h('div', { class: 'pf-pats', role: 'group', 'aria-label': `${title} patterns` },
            kind === 'backdrop' ? h('button', { type: 'button', 'aria-pressed': String(!v && !cur), onclick: () => set2('') }, h('span', { class: 'pf-pat is-none' }), 'Plain') : null,
            PATTERNS.map((x) => tile(x, set2))) : null,
          pats && (m.looks || selling) ? [thanks('Extra patterns'), h('div', { class: 'pf-pats', role: 'group', 'aria-label': `${title}: extra patterns` }, EXTRAS.map((x) => tile(x, m.looks ? set2 : (v2) => { tryOn({ [kind]: v2 }); fill(); })))] : null);
      };
      // Drawn extras are a thank-you for supporting every month; everyone can see how they'd look
      const thanks = (what) => h('p', { class: 'pf-extra' }, h('b', {}, what), m.looks ? ' Thank you for supporting the site.' : [' A thank-you for ', h('a', { class: 'inline-link', href: '../../support/' }, 'supporting the site monthly'), '. Tap one to try it on; it won’t be saved.']);
      const worn = trying && 'frame' in trying ? trying.frame : d.frame;
      const wearFrame = (id) => { if (m.looks || !id) set({ frame: id }); else tryOn({ frame: id }); fill(); };
      return [row('avatar', 'Profile picture', 'A photo or a GIF up to 2 MB. Without one, it’s the first letter of your name.'),
        m.looks || selling ? h('div', { class: 'pf-pic' }, h('h3', {}, 'Frame'), thanks('Around your picture.'),
          h('div', { class: 'pf-pats is-frames', role: 'group', 'aria-label': 'Frames' },
            h('button', { type: 'button', 'aria-pressed': String(!worn), onclick: () => wearFrame('') }, h('span', { class: 'pf-pat is-none' }), 'None'),
            FRAMES.map(([id, name, ja]) => h('button', { type: 'button', title: ja, 'aria-pressed': String(worn === id), onclick: () => wearFrame(id) }, h('span', { class: 'pf-pat is-frame' }, frame(id)), name)))) : null,
        row('banner', 'Banner', 'Across the top. A photo, a GIF up to 2 MB, or a pattern in your colors.', true),
        row('backdrop', 'Background', 'Behind the whole page. A photo or a pattern.', true)];
    },
    Colors() {
      const l = d.look, own = l && l.id === 'own';
      const wearing = (look, again = true) => { set({ look }, { colors: true }); if (again) fill(); };
      const tile = (look, on, kanji, name, c) => h('button', { type: 'button', class: 'look-tile', 'aria-pressed': String(on), style: `--p:${c[0]};--i:${c[1]};--w:${c[2]}`, onclick: () => wearing(look) }, h('span', { class: 'look-chip', lang: 'ja', 'aria-hidden': 'true' }, kanji), h('span', { class: 'look-name' }, name));
      const color = (label, k, sub) => h('label', { class: 'pf-color' }, h('input', { type: 'color', value: l[k], oninput: (e) => wearing({ ...d.look, [k]: e.target.value }, false) }), h('span', {}, label, h('small', {}, sub)));
      const cur = l && (l.accent || (own ? '' : accentOf(LOOKS.find((x) => x.id === l.id))));
      const m0 = l && !own ? l.mode : 'auto', shade = m0 === 'dark' ? 'dark' : 'light';
      const START = { id: 'own', mode: 'auto', paper: '#f7efe2', ink: '#2a1f33', accent: '#c2453d' };
      return [h('p', { class: 'pf-small' }, 'Everyone who opens your profile sees it in these colors.'),
        h('div', { class: 'look-list', role: 'group', 'aria-label': 'Color theme' },
          tile(null, !l, '客', 'Visitor’s own', ['#d8d2c4', '#1f1c18', '#8f897c']),
          LOOKS.map((x) => { const c = x.swatch ? x.swatch[shade] : [x[shade][0], x[shade][1], x[shade][2][1]]; return tile({ id: x.id, mode: m0 || 'auto' }, l && l.id === x.id, x.kanji, x.name, c); }),
          tile(own ? l : START, own, '私', 'My colors', own ? [l.paper, l.ink, l.accent] : [START.paper, START.ink, START.accent])),
        l && !own ? h('div', { class: 'pf-field' }, h('span', {}, 'Light or dark'), seg('Light or dark', [['auto', 'Like the visitor’s'], ['light', 'Light'], ['dark', 'Dark']], l.mode, (mode) => wearing({ ...d.look, mode }))) : null,
        own ? h('div', { class: 'pf-colors' }, color('Paper', 'paper', 'Background'), color('Ink', 'ink', 'Text, kept readable')) : null,
        l ? h('div', { class: 'pf-field' }, h('span', {}, 'Accent'), h('div', { class: 'pf-accents', role: 'group', 'aria-label': 'Accent color' },
          ACCENTS.map(([c, ja, name]) => h('button', { type: 'button', 'aria-label': name, title: `${name} ${ja}`, 'aria-pressed': String(cur === c), style: `background:${c}`, onclick: () => wearing({ ...d.look, accent: c }) })),
          h('label', { class: 'pf-any', title: 'Any color' }, h('input', { type: 'color', value: cur || '#c2453d', 'aria-label': 'Any accent color', oninput: (e) => wearing({ ...d.look, accent: e.target.value }, false) })))) : null,
        h('button', { type: 'button', class: 'btn-link', onclick: () => { const s = surprise(); wearing({ id: 'own', mode: isDark(s.paper) ? 'dark' : 'light', paper: s.paper, ink: s.ink, accent: s.accent }); } }, 'Surprise me')];
    },
    Numbers() {
      return [h('p', { class: 'pf-small' }, 'What people can see about your studying. Anything you haven’t used stays off the page.'),
        h('div', { class: 'pf-ticks' }, TOOLS.map(([id, name, , , , what]) => h('label', { class: 'pf-tick' }, h('input', { type: 'checkbox', checked: d.show.includes(id), onchange: (e) => set({ show: TOOLS.map((t) => t[0]).filter((x) => (x === id ? e.target.checked : d.show.includes(x))) }) }), h('span', {}, h('b', {}, name), h('small', {}, what)))),
          m.supporter ? h('label', { class: 'pf-tick' }, h('input', { type: 'checkbox', checked: d.seal, onchange: (e) => set({ seal: e.target.checked }) }), h('span', {}, h('b', {}, 'Supporter seal'), h('small', {}, 'A small 援 seal with the others. Nobody can see that you’ve supported the site unless you turn this on.'))) : null)];
    },
  };
  let tab = 'About';
  const tabs = h('div', { class: 'pf-tabs', role: 'tablist', 'aria-label': 'Customize' }, Object.keys(FORMS).map((t) => h('button', { type: 'button', role: 'tab', 'aria-controls': 'pf-form', onclick: () => { tab = t; fill(); }, onkeydown: (e) => {
    const all = Object.keys(FORMS), to = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (to) { tab = all[(all.indexOf(tab) + to + all.length) % all.length]; fill(); tabs.querySelector('[aria-selected="true"]').focus(); }
  } }, t)));
  function fill() {
    tabs.querySelectorAll('button').forEach((b) => { const on = b.textContent === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    panel.replaceChildren(...FORMS[tab]().filter(Boolean));
    panel.querySelectorAll('[data-pattern]').forEach(paint);
  }
  box.replaceChildren(h('div', { class: 'pf-edit' }, live, h('div', { class: 'pf-side' }, tabs, panel), h('div', { class: 'pf-save' }, msg, h('div', {}, saveBtn, cancel))));
  preview(); fill();
  info().then((i) => { selling = Boolean(i.open); if (selling && tab === 'Pictures') fill(); });
}
