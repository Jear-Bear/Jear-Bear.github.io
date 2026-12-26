// =====================================================================
// JaredDesu.com — shared site behavior
// =====================================================================

// Scroll reveals were retired with the redesign. Scripts that render
// content later still call this; it has nothing left to do.
window.observeReveal = function () {};

// --- Mobile menu (masthead) ---------------------------------------------
(function initMenu() {
  const toggle = document.querySelector('.menu-toggle');
  const sheet = document.getElementById('site-menu');
  if (!toggle || !sheet) return;
  const close = sheet.querySelector('.menu-close');

  function open() {
    sheet.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
    // On phones the links that already have a tab are hidden (styles/app.css)
    ([...sheet.querySelectorAll('nav a')].find((a) => a.offsetParent || a.getClientRects().length) || close).focus({ preventScroll: true });
  }
  function shut() {
    sheet.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
    toggle.focus();
  }

  toggle.addEventListener('click', open);
  if (close) close.addEventListener('click', shut);
  sheet.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => {
    sheet.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
  }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) shut(); });
  // On phones it's a sheet: a tap outside closes it, and does nothing else
  document.addEventListener('click', (e) => {
    if (sheet.hidden || sheet.contains(e.target)) return;
    e.preventDefault(); e.stopPropagation(); shut();
  }, true);
})();

// --- Old navbar menu (pages not yet on the masthead) --------------------
(function initLegacyNav() {
  const burger = document.querySelector('.nav-burger');
  const mobileNav = document.querySelector('.nav-mobile');
  if (!burger || !mobileNav) return;
  burger.addEventListener('click', (e) => { e.stopPropagation(); mobileNav.classList.toggle('open'); });
  mobileNav.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => mobileNav.classList.remove('open')));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') mobileNav.classList.remove('open'); });
})();

// --- Current page in the navigation --------------------------------------
(function markCurrent() {
  const path = window.location.pathname.replace(/\/$/, '').toLowerCase();
  document.querySelectorAll('.masthead-nav a, .menu-sheet a, .nav-links a, .nav-mobile a').forEach((link) => {
    const href = (link.getAttribute('href') || '').replace(/^(\.\.\/)+/, '/').replace(/\/$/, '').toLowerCase();
    if (href && href !== '/' && path.endsWith(href)) {
      link.setAttribute('aria-current', 'page');
      link.classList.add('active');
    }
  });
})();

// --- Themes and the account ------------------------------------------------
// Desktop: two buttons at the end of the nav (themes, account). Phones: both live in the
// menu sheet. The colour themes themselves are scripts/app/look.js, loaded when needed.
// On phones the footer is hidden (styles/app.css), so its links are at the bottom of the More menu
(function initMoreLinks() {
  const sheet = document.querySelector('body[data-app] .menu-sheet');
  if (!sheet) return;
  const base = new URL('../', document.currentScript.src).href;
  const p = document.createElement('p');
  p.className = 'menu-more';
  [['https://youtube.com/@jareddesu', 'YouTube ↗'], ['https://discord.gg/SqeuUd39sJ', 'Discord ↗'], [`${base}terms/`, 'Terms'], [`${base}privacy/`, 'Privacy'], [`${base}refunds/`, 'Refunds']].forEach(([href, name]) => {
    const a = document.createElement('a');
    a.href = href; a.textContent = name;
    if (/↗/.test(name)) { a.target = '_blank'; a.rel = 'noopener'; }
    if (name === 'Terms') p.append(document.createElement('i'));      // the legal ones get their own row
    p.append(a);
  });
  sheet.append(p);
})();

(function initTheme() {
  const api = window.jdTheme;
  const base = new URL('../', document.currentScript.src).href;
  const BRUSH = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/></svg>';
  const PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.2" r="3.9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M4.6 20c.6-4 3.6-6 7.4-6s6.8 2 7.4 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>';
  const looks = () => import(`${base}scripts/app/look.js?v=2`);

  const navList = document.querySelector('.masthead-nav ul');
  const sheetNav = document.querySelector('.menu-sheet nav');
  const onAccount = /^\/account\/?$/.test(location.pathname);

  // The new theme spreads from the button like ink into paper
  window.jdSpread = function (e, change) {
    const root = document.documentElement;
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) { change(); return; }
    const r = e.currentTarget.getBoundingClientRect();
    root.style.setProperty('--ix', `${r.left + r.width / 2}px`);
    root.style.setProperty('--iy', `${r.top + r.height / 2}px`);
    root.classList.add('theme-ink');
    document.startViewTransition(change).finished.finally(() => root.classList.remove('theme-ink'));
  };

  if (navList) {
    const li = document.createElement('li');
    li.className = 'theme-li';
    if (api) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'theme-toggle'; b.innerHTML = BRUSH; b.title = 'Theme';
      b.setAttribute('aria-label', 'Theme'); b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-haspopup', 'dialog');
      let pop = null;
      const shut = (focus) => { if (!pop) return; pop.remove(); pop = null; b.setAttribute('aria-expanded', 'false'); if (focus) b.focus(); };
      b.addEventListener('click', async () => {
        if (pop) { shut(); return; }
        pop = document.createElement('div');
        pop.className = 'look-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Theme'); pop.tabIndex = -1;
        b.setAttribute('aria-expanded', 'true');
        li.append(pop);
        try {
          const L = await looks();
          if (!pop) return;
          pop.append(L.lookPanel({ mode: true, edit: false }));
          pop.classList.add('is-in');
          pop.focus({ preventScroll: true });
        } catch { shut(); }
      });
      document.addEventListener('click', (e) => { if (pop && !li.contains(e.target)) shut(); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop) shut(true); });
      li.append(b);
    }
    const a = document.createElement('a');
    a.className = 'theme-toggle acct-link'; a.href = `${base}account/`; a.innerHTML = PERSON; a.title = 'Account and settings';
    a.setAttribute('aria-label', 'Account and settings');
    if (onAccount) a.setAttribute('aria-current', 'page');
    li.append(a);
    navList.append(li);
  }

  if (sheetNav) {
    const li = document.createElement('li'), a = document.createElement('a'), ja = document.createElement('span');
    a.href = `${base}account/`; a.textContent = 'Account'; ja.lang = 'ja'; ja.textContent = 'アカウント';
    if (onAccount) a.setAttribute('aria-current', 'page');
    a.append(ja); li.append(a);
    sheetNav.querySelector('ul').prepend(li);
    if (api) {
      const label = document.createElement('p');
      label.className = 'theme-seg-label'; label.textContent = 'Theme / テーマ';
      const slot = document.createElement('div');
      slot.className = 'look-slot';
      sheetNav.after(label, slot);
      let asked = false;
      const fill = () => { if (asked) return; asked = true; looks().then((L) => slot.append(L.lookPanel({ mode: true, edit: false }))).catch(() => { asked = false; label.remove(); }); };
      const toggle = document.querySelector('.menu-toggle');
      if (toggle) toggle.addEventListener('click', fill);
      if (matchMedia('(max-width: 899px)').matches) setTimeout(fill, 2500);   // ready before it's opened
    }
  }
})();
