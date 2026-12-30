// theme.js — light or dark for the Sponsor desk, set before the page draws (a plain script in <head>,
// so the wrong one never shows). It follows the computer unless one is picked here; the pick is the
// desk's own and leaves the public site's theme alone. Colors: styles/base.css and styles/manage.css.
(function () {
  var KEY = 'crm.theme';
  var root = document.documentElement;
  var system = window.matchMedia('(prefers-color-scheme: dark)');
  function pref() {
    try { var t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : 'auto'; } catch (e) { return memory; }
  }
  var memory = 'auto';      // storage blocked: the pick lasts this page only
  function apply() {
    var p = pref(), t = p === 'auto' ? (system.matches ? 'dark' : 'light') : p;
    root.dataset.theme = t;
    root.dataset.themePref = p;
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.content = t;                    // the bare page behind the styles, while they load
    window.dispatchEvent(new CustomEvent('desk-theme', { detail: { theme: t, pref: p } }));
  }
  system.addEventListener('change', apply);
  window.addEventListener('storage', function (e) { if (e.key === KEY || e.key === null) apply(); });
  window.deskTheme = {
    pref: pref,
    now: function () { return root.dataset.theme; },
    set: function (p) {
      memory = p;
      try { if (p === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, p); } catch (e) { /* storage blocked */ }
      apply();
    },
  };
  apply();
})();
