// shell.js — makes the site behave like an app on phones: bottom tabs, sheets you can drag closed, Add to Home Screen, and offline support.
(function () {
  const root = new URL('../../', document.currentScript.src).href;
  const doc = document.documentElement;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  if (standalone) doc.classList.add('is-app');

  // --- Status bar colour follows the site's own theme setting --------------
  const metas = [...document.querySelectorAll('meta[name="theme-color"]')];
  const paint = () => metas.forEach((m) => { m.content = getComputedStyle(doc).getPropertyValue('--paper').trim() || '#f4efe4'; });
  new MutationObserver(paint).observe(doc, { attributes: true, attributeFilter: ['data-theme', 'data-look', 'style'] });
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
  const CLOSE = '.kj-close, .wd-close, .cw-set-x, #done-close, .app-sheet-close, .menu-close';
  let drag = null;
  addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || !matchMedia('(max-width: 640px)').matches) return;
    const sheet = e.target.closest('.kj-sheet, .wd-sheet, .cw-sheet, .app-sheet, .menu-sheet');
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
  // Android browsers can install in one tap (beforeinstallprompt). Apple has no
  // such thing, so iPhones and iPads get the steps. The sheet opens from the
  // "Add to Home Screen" row, or once by itself for people who are looking
  // around. "Not now" keeps it away for a month, then for half a year.
  let prompt = null;
  const rows = [...document.querySelectorAll('[data-install]')];
  const touch = matchMedia('(pointer: coarse)').matches;
  const UA = navigator.userAgent;
  const isAndroid = /android/i.test(UA);
  // Browsers inside other apps can't add anything to the Home Screen
  const inApp = /Instagram|FBAN|FBAV|FB_IAB|Line\/|TikTok|musical_ly|BytedanceWebview|Discord|Snapchat|; wv\)/i.test(UA) || window.top !== window;
  const offer = () => rows.forEach((r) => { r.hidden = standalone || !(prompt || touch); });

  const NOTE = 'jareddesu.install.v1';
  const DAY = 864e5;
  const memo = () => { try { return JSON.parse(localStorage.getItem(NOTE) || '{}') || {}; } catch { return { until: Infinity }; } };
  const later = (days) => { try { const m = memo(); localStorage.setItem(NOTE, JSON.stringify({ no: (m.no || 0) + 1, until: Date.now() + (days || (m.no ? 180 : 30)) * DAY })); } catch { /* private mode */ } };

  const hasProgress = () => { try { return ['kana', 'kanji', 'nandoku'].some((k) => { const s = JSON.parse(localStorage.getItem(`jareddesu.${k}.v1`) || 'null'); return s && s.global && s.global.reviewCount > 0; }); } catch { return false; } };
  const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>`;
  const SHARE = icon('M12 15V3.8M8 7.5l4-4 4 4M7 11H5.5v9.5h13V11H17');
  const PLUS = icon('M4.5 4.5h15v15h-15zM12 8.5v7M8.5 12h7');
  const DOTS = icon('M12 5.5v.01M12 12v.01M12 18.5v.01');
  const DONE = icon('M5 12.5l4.5 4.5L19 7.5');
  const OUT = icon('M10 5H5v14h14v-5M13.5 4.5h6v6M19 5l-8.5 8.5');

  function steps() {
    const step = (i, text, small) => `<li>${i}<span>${text}${small ? `<small>${small}</small>` : ''}</span></li>`;
    const open = inApp && window.top === window ? step(OUT, `Open this page in <strong>${isIOS ? 'Safari' : 'your browser'}</strong>.`, 'This app’s built-in browser can’t add it.') : '';
    if (isIOS) {
      return open + step(SHARE, 'Tap <strong>Share</strong>.', 'Can’t see it? Tap ••• in the address bar first.')
        + step(PLUS, 'Choose <strong>Add to Home Screen</strong>.', 'It’s further down the list.')
        + step(DONE, 'Tap <strong>Add</strong>.');
    }
    return open + step(DOTS, 'Open your browser’s <strong>menu</strong>.')
      + step(PLUS, 'Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.')
      + step(DONE, 'Confirm, and it’s with your other apps.');
  }

  let sheetOpen = false;
  function install(opener) {
    if (sheetOpen || standalone) return;
    sheetOpen = true;
    const back = opener || document.activeElement;
    const note = isIOS && hasProgress()
      ? '<p class="app-sheet-note"><strong>Bring your progress along.</strong> On iPhone and iPad the app starts with empty progress. <a class="inline-link" href="${root}account/">Sign in</a> here first, then sign in with the same email in the app.</p>' : '';
    const o = document.createElement('div');
    o.className = 'app-overlay';
    o.innerHTML = `<div class="app-sheet" role="dialog" aria-modal="true" aria-labelledby="app-sheet-title" tabindex="-1">
      <button type="button" class="app-sheet-close" aria-label="Close">×</button>
      <div class="app-sheet-head"><img src="${root}images/app/icon-192.png" alt="" width="60" height="60"><h2 id="app-sheet-title">Add まだまだ to your Home Screen</h2></div>
      <p class="app-sheet-lede">Your daily practice, one tap away. It opens full screen and keeps working offline.</p>
      ${prompt ? '' : `<ol>${steps()}</ol>`}${note}
      <div class="app-sheet-go">${prompt ? '<button type="button" class="btn" data-add>Install</button>' : ''}<button type="button" class="app-later">${opener ? 'Close' : 'Not now'}</button></div></div>`;
    const shut = () => {
      if (!sheetOpen) return;
      sheetOpen = false;
      document.removeEventListener('keydown', key);
      if (!opener) later();
      o.classList.add('is-out');
      setTimeout(() => o.remove(), calm.matches ? 0 : 240);
      if (back && back.focus) back.focus({ preventScroll: true });
    };
    const key = (e) => {
      if (e.key === 'Escape') shut();
      if (e.key !== 'Tab') return;
      const f = [...o.querySelectorAll('a, button')], i = f.indexOf(document.activeElement);
      if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
    };
    o.addEventListener('click', async (e) => {
      if (e.target === o || e.target.closest('.app-sheet-close, .app-later')) { shut(); return; }
      if (!e.target.closest('[data-add]') || !prompt) return;
      const p = prompt; prompt = null;
      p.prompt();
      const { outcome } = await p.userChoice;
      if (outcome === 'accepted') later(3650);
      shut();
      offer();
    });
    document.addEventListener('keydown', key);
    document.body.append(o);
    o.querySelector('.app-sheet').focus({ preventScroll: true });
  }
  rows.forEach((r) => r.querySelector('button').addEventListener('click', (e) => install(e.currentTarget)));

  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; offer(); });
  addEventListener('appinstalled', () => { prompt = null; later(3650); rows.forEach((r) => { r.hidden = true; }); });
  offer();

  // By itself: phones and tablets only, on the main pages (never in the middle of
  // a chapter, a game or a review), after some looking around, and not over
  // something else that's open.
  const browsing = /^(page|hub)$/.test(document.body.dataset.app || '');
  if (browsing && touch && (isIOS || isAndroid) && !standalone && !inApp && !(memo().until > Date.now())) {
    const began = Date.now();
    let seen = 0;
    try { seen = Number(sessionStorage.getItem('jd-pages') || 0) + 1; sessionStorage.setItem('jd-pages', seen); } catch { /* fine */ }
    const wait = seen > 1 ? 2500 : 9000;
    const ready = () => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
      const menu = document.getElementById('site-menu');
      if (Date.now() - began < wait || typing || document.hidden || (menu && !menu.hidden) || document.querySelector('.is-held, iframe[src*="youtube"]')) return;
      if (seen < 2 && scrollY < innerHeight * 0.8) return;
      clearInterval(timer);
      install();
    };
    const timer = setInterval(ready, 700);
  }

  // --- Signed in: progress and theme follow the account (scripts/app/sync.js) ---
  let token = false;
  try { token = Boolean(JSON.parse(localStorage.getItem('jareddesu.crossword.account') || '{}').token); } catch { /* signed out */ }
  const startSync = () => import(`${root}scripts/app/sync.js?v=5`).catch(() => {});
  if (token) { if (document.readyState === 'complete') startSync(); else addEventListener('load', startSync); }
  addEventListener('jd-signed-in', startSync);                 // signed in on this page (the crossword, Wordle, the account page)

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

  // Downloads for offline use are looked over about once a day (scripts/app/offline.js)
  try {
    const packs = Object.values(JSON.parse(localStorage.getItem('jareddesu.offline.v1') || '{}'));
    const saver = navigator.connection && navigator.connection.saveData;
    if (packs.length && navigator.onLine && !saver && packs.some((p) => Date.now() - p.checked > 20 * 3600000)) setTimeout(() => import(`${root}scripts/app/offline.js?v=1`).then((o) => o.refresh()).catch(() => {}), 8000);
  } catch { /* nothing downloaded */ }
})();
