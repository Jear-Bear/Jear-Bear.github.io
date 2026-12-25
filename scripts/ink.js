// ink.js — writes the big characters on the tools lists stroke by stroke, once
// when they come into view and again on hover. Stroke paths are KanjiVG
// (CC BY-SA 3.0, see data/kanji/LICENSE.md); kana get a brush wipe instead.
(function () {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
  const root = new URL('../', document.currentScript.src).href;
  const NS = 'http://www.w3.org/2000/svg';
  const files = new Map();
  const strokes = (ch) => {
    if (!files.has(ch)) {
      const kanji = /[\u4e00-\u9fff]/.test(ch);
      files.set(ch, kanji ? fetch(`${root}data/kanji/k/${ch.codePointAt(0).toString(16).padStart(5, '0')}.json`).then((r) => (r.ok ? r.json() : null)).then((d) => (d && d.s) || null).catch(() => null) : Promise.resolve(null));
    }
    return files.get(ch);
  };

  async function write(el) {
    if (el.dataset.ink === 'on') return;
    el.dataset.ink = 'on';
    const paths = await strokes(el.textContent.trim());
    if (!Array.isArray(paths)) {
      const a = el.animate([{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 520, easing: 'cubic-bezier(.16,1,.3,1)' });
      a.onfinish = a.oncancel = () => { el.dataset.ink = ''; };
      return;
    }
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 109 109');
    svg.setAttribute('class', 'ink-svg');
    svg.setAttribute('aria-hidden', 'true');
    const size = parseFloat(getComputedStyle(el).fontSize) * 1.06;
    svg.style.width = svg.style.height = `${size}px`;
    // The whole character takes about a second, however many strokes it has
    const each = Math.max(60, Math.min(240, 1000 / paths.length));
    paths.forEach((d, i) => {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      p.setAttribute('pathLength', '1');
      p.style.animation = `ink-stroke ${each * 1.25}ms ${i * each}ms cubic-bezier(.45,.05,.35,1) both`;
      svg.append(p);
    });
    el.classList.add('is-writing');
    el.append(svg);
    setTimeout(() => {
      el.classList.remove('is-writing');
      svg.classList.add('is-dry');
      setTimeout(() => { svg.remove(); el.dataset.ink = ''; }, 320);
    }, paths.length * each + 160);
  }

  const seen = new IntersectionObserver((entries) => {
    let n = 0;
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      seen.unobserve(e.target);
      setTimeout(() => write(e.target), 120 + 90 * n++);
    });
  }, { threshold: 0.6 });

  document.querySelectorAll('.tool-glyph, .home-tools .g').forEach((el) => {
    seen.observe(el);
    const link = el.closest('a');
    if (link && matchMedia('(hover: hover)').matches) link.addEventListener('pointerenter', () => write(el));
  });
})();
