// shell.js — makes the practice tools behave like an app on phones: bottom
// tabs, sheets you can drag closed, Add to Home Screen, and offline support.
(function () {
  const root = new URL('../../', document.currentScript.src).href;
  const doc = document.documentElement;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  if (standalone) doc.classList.add('is-app');

  // --- Status bar colour follows the site's own theme setting --------------
  const metas = [...document.querySelectorAll('meta[name="theme-color"]')];
  const paint = () => metas.forEach((m) => { m.content = doc.dataset.theme === 'dark' ? '#171512' : '#f4efe4'; });
  new MutationObserver(paint).observe(doc, { attributes: true, attributeFilter: ['data-theme'] });
  paint();

  // --- Menu button in the app bar opens the site menu ----------------------
  const more = document.querySelector('.app-more');
  const siteToggle = document.querySelector('.masthead .menu-toggle');
  if (more && siteToggle) more.addEventListener('click', () => siteToggle.click());

  // --- Bottom tabs ---------------------------------------------------------
  const tabs = [...document.querySelectorAll('.app-tabs [data-tab]')];
  if (tabs.length) {
    const scroll = {};
    const phone = matchMedia('(max-width: 899px)');
    const pick = (name, { keep = true } = {}) => {
      const from = doc.dataset.tab;
      if (from === name) { window.scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' }); return; }
      scroll[from] = window.scrollY;
      doc.dataset.tab = name;
      tabs.forEach((t) => { if (t.dataset.tab === name) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current'); });
      window.scrollTo(0, keep ? scroll[name] || 0 : 0);
    };
    tabs.forEach((t) => t.addEventListener('click', () => pick(t.dataset.tab)));
    // A link to something on another tab opens that tab first
    const toHash = () => {
      const el = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)));
      const pane = el && el.closest('[data-pane]');
      if (!pane || !phone.matches) return;
      pick(pane.dataset.pane, { keep: false });
      el.scrollIntoView();
    };
    addEventListener('hashchange', toHash);
    toHash();
  }

  // --- Sheets: drag down from the top to close ------------------------------
  const CLOSE = '.kj-close, .wd-close, .cw-set-x, #done-close, .app-sheet-close';
  let drag = null;
  addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || !matchMedia('(max-width: 640px)').matches) return;
    const sheet = e.target.closest('.kj-sheet, .wd-sheet, .cw-sheet, .app-sheet');
    if (!sheet || sheet.scrollTop > 0 || e.target.closest('input, select, textarea, canvas, svg.kj-pad')) return;
    const close = sheet.querySelector(CLOSE);
    if (close) drag = { sheet, close, y: e.touches[0].clientY, x: e.touches[0].clientX, dy: 0, t: Date.now(), on: false };
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!drag) return;
    const dy = e.touches[0].clientY - drag.y;
    if (!drag.on) {
      if (dy < -4 || Math.abs(e.touches[0].clientX - drag.x) > Math.abs(dy) + 6) { drag = null; return; }
      if (dy < 8) return;
      drag.on = true;
      drag.sheet.style.transition = 'none';
    }
    if (e.cancelable) e.preventDefault();
    drag.dy = Math.max(0, dy);
    drag.sheet.style.transform = `translateY(${drag.dy}px)`;
  }, { passive: false });
  const drop = () => {
    if (!drag) return;
    const { sheet, close, dy, t, on } = drag;
    drag = null;
    if (!on) return;
    const gone = dy > 110 || (dy > 40 && dy / (Date.now() - t) > 0.5);
    sheet.style.transition = 'transform .22s cubic-bezier(.16,1,.3,1)';
    sheet.style.transform = gone ? 'translateY(100%)' : '';
    setTimeout(() => { if (gone) close.click(); sheet.style.transition = sheet.style.transform = ''; }, 220);
  };
  addEventListener('touchend', drop);
  addEventListener('touchcancel', drop);

  // --- Add to Home Screen ----------------------------------------------------
  let prompt = null;
  const rows = [...document.querySelectorAll('[data-install]')];
  const touch = matchMedia('(pointer: coarse)').matches;
  const offer = () => rows.forEach((r) => { r.hidden = standalone || !(prompt || touch); });
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; offer(); });
  addEventListener('appinstalled', () => { prompt = null; rows.forEach((r) => { r.hidden = true; }); });
  offer();

  const hasProgress = () => { try { return ['kana', 'kanji', 'nandoku'].some((k) => { const s = JSON.parse(localStorage.getItem(`jareddesu.${k}.v1`) || 'null'); return s && s.global && s.global.reviewCount > 0; }); } catch { return false; } };
  const SHARE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.8M8 7.5l4-4 4 4M7 11H5.5v9.5h13V11H17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>';
  const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 4.5h15v15h-15zM12 8.5v7M8.5 12h7" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  function howTo(opener) {
    const steps = isIOS
      ? `<li>${SHARE}<span>Tap <strong>Share</strong> in your browser’s bar.</span></li><li>${PLUS}<span>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</span></li>`
      : `<li>${PLUS}<span>Open your browser’s menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</span></li>`;
    const note = isIOS && hasProgress()
      ? '<p class="app-sheet-note"><strong>Bring your progress along.</strong> On iPhone and iPad the app starts with empty progress. First export a backup from each trainer’s Settings tab, then import it in the app.</p>' : '';
    const o = document.createElement('div');
    o.className = 'app-overlay';
    o.innerHTML = `<div class="app-sheet" role="dialog" aria-modal="true" aria-labelledby="app-sheet-title"><button type="button" class="app-sheet-close" aria-label="Close">×</button><div class="app-sheet-head"><img src="${root}images/app/icon-192.png" alt="" width="60" height="60"><h2 id="app-sheet-title">Add まだまだ to your Home Screen</h2></div><ol>${steps}</ol>${note}</div>`;
    const shut = () => { o.remove(); document.removeEventListener('keydown', key); opener.focus(); };
    const key = (e) => { if (e.key === 'Escape') shut(); };
    o.addEventListener('click', (e) => { if (e.target === o || e.target.closest('.app-sheet-close')) shut(); });
    document.addEventListener('keydown', key);
    document.body.append(o);
    o.querySelector('.app-sheet-close').focus();
  }
  rows.forEach((r) => r.querySelector('button').addEventListener('click', async (e) => {
    if (!prompt) { howTo(e.currentTarget); return; }
    const p = prompt; prompt = null;
    p.prompt();
    await p.userChoice;
    offer();
  }));

  // --- Offline ---------------------------------------------------------------
  if ('serviceWorker' in navigator && window.isSecureContext) {
    addEventListener('load', () => {
      navigator.serviceWorker.register(`${root}sw.js`).then(() => navigator.serviceWorker.ready).then((reg) => {
        setTimeout(() => {
          const urls = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.startsWith(root) || /^https:\/\/fonts\./.test(u));
          reg.active.postMessage({ type: 'warm', page: location.href, urls: [...new Set(urls)] });
        }, 1500);
      }).catch(() => { /* no offline copy; everything else still works */ });
    });
  }
})();
