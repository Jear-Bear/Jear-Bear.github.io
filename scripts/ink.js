// ink.js — writes the big characters on the tools lists stroke by stroke, once
// when they come into view and again on hover. The strokes are a mask over the
// real character, so what gets written is the page's own Mincho type and nothing
// is swapped at the end. Stroke paths are KanjiVG (CC BY-SA 3.0, see
// data/kanji/LICENSE.md); the two kana are drawn here.
(function () {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window) || !Element.prototype.animate) return;
  const root = new URL('../', document.currentScript.src).href;
  const NS = 'http://www.w3.org/2000/svg';
  const KANA = {
    あ: ['M22 32C42 35 64 32 84 26', 'M49 13C46 36 45 66 54 91', 'M70 43C63 64 45 88 28 86C13 82 23 60 47 53C73 45 93 53 91 71C89 87 74 94 59 97'],
    ぬ: ['M22 28C27 48 34 66 45 80', 'M55 18C50 46 38 80 22 82C8 80 17 52 42 40C70 27 93 43 91 68C89 90 64 95 62 83C62 71 82 74 96 91'],
  };
  const PEN = 13;                                     // mask width while writing, in 1/109 em
  const files = new Map();
  let ids = 0;

  function strokes(ch) {
    if (KANA[ch]) return Promise.resolve(KANA[ch]);
    if (!files.has(ch)) {
      files.set(ch, fetch(`${root}data/kanji/k/${ch.codePointAt(0).toString(16).padStart(5, '0')}.json`)
        .then((r) => (r.ok ? r.json() : null)).then((d) => (d && Array.isArray(d.s) ? d.s : null)).catch(() => null));
    }
    return files.get(ch);
  }
  const node = (name, attrs, parent) => {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.append(n);
    return n;
  };
  // Don't start in a fallback font and change halfway
  const fontReady = (el, ch) => {
    const s = getComputedStyle(el);
    const load = document.fonts ? document.fonts.load(`${s.fontWeight} 40px ${s.fontFamily}`, ch).catch(() => {}) : null;
    return Promise.race([load, new Promise((r) => setTimeout(r, 1500))]);
  };

  async function write(el) {
    if (el.dataset.ink === 'on') return;
    el.dataset.ink = 'on';
    const ch = el.dataset.char || (el.dataset.char = el.textContent.trim());
    const [paths] = await Promise.all([strokes(ch), fontReady(el, ch)]);
    if (!paths) { el.classList.remove('is-inked'); return; }

    const old = el.querySelector('.ink-svg');
    const id = `ink-${++ids}`;
    const svg = node('svg', { viewBox: '0 0 109 109', class: 'ink-svg', 'aria-hidden': 'true' });
    const mask = node('mask', { id, maskUnits: 'userSpaceOnUse', x: -20, y: -20, width: 149, height: 149 }, svg);
    const pen = node('g', { fill: 'none', stroke: '#fff', 'stroke-width': PEN, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, mask);
    const word = node('text', { x: 54.5, y: 54.5, 'text-anchor': 'middle', 'dominant-baseline': 'central', mask: `url(#${id})` }, svg);
    word.textContent = ch;
    el.classList.add('is-inked');                      // hides the plain text under it
    if (old) old.remove();
    el.append(svg);

    // About a second for the whole character, however many strokes it has
    const each = Math.max(65, Math.min(300, 1100 / paths.length));
    const all = paths.map((d, i) => node('path', { d, pathLength: 1, 'stroke-dasharray': '1 2' }, pen).animate(
      [{ strokeDashoffset: 1, opacity: 0 }, { opacity: 1, offset: 0.02 }, { strokeDashoffset: 0, opacity: 1 }],
      { duration: each * 1.3, delay: i * each, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'both' }));
    // The ink soaks outward to the tips the pen didn't quite reach
    const soak = pen.animate([{ strokeWidth: `${PEN}px` }, { strokeWidth: '46px' }],
      { duration: 420, delay: paths.length * each, easing: 'ease-in-out', fill: 'both' });
    await Promise.all([...all, soak].map((a) => a.finished)).catch(() => {});
    word.removeAttribute('mask');                      // same character, same place: nothing moves
    mask.remove();
    el.dataset.ink = '';
  }

  const seen = new IntersectionObserver((entries) => {
    let n = 0;
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      seen.unobserve(e.target);
      setTimeout(() => write(e.target), 90 * n++);
    });
  }, { threshold: 0.6 });

  document.querySelectorAll('.tool-glyph, .home-tools .g').forEach((el) => {
    el.classList.add('is-inked');                      // blank paper until it's written
    seen.observe(el);
    const link = el.closest('a');
    if (link && matchMedia('(hover: hover)').matches) link.addEventListener('pointerenter', () => write(el));
  });
})();
