// app.js — the sponsor CRM shell: navigation, theme, settings.
// Loaded as a module by /desk/. Nothing is fetched and no data is shown
// without a session, which comes from /desk/sign-in/ (sign-in.js).

import { h, clear, $ } from './dom.js';
import { api, request, hasSession, clearSession, whenSignedOut, API_BASE } from './api.js';
import { store, reload, subscribe } from './store.js';
import { dashboardView, pipelineView, companiesView, videosView, paymentsView, ratesView } from './views.js';
import { openDeal, openCompany } from './panels.js';
import { openImport, exportAs, CSV_TABLES } from './io.js';
import { calendarView, invalidate as invalidateCalendar } from './cal-view.js';
import { reviewView, refreshReviewCount, whenReviewCountChanges } from './review.js?v=2';
import { insightsView, invalidateInsights } from './insights-view.js';
import { trafficView } from './traffic-view.js?v=16';
import { usersView } from './users-view.js?v=2';
import { botView } from './bot-view.js?v=1';
import { studioView, studioOff } from './studio.js?v=25';
import { desktop, appSettings } from './desktop.js?v=25';
import { net, begin, whenNet, sync, warm, lost, forget, hasCopy, reachable, waitingItems } from './offline.js';
import { offlineSettings, summed } from './outbox.js?v=1';
import { today } from './store.js';
import { addDays, weekStart } from './rules.js';
import { DEFAULT_AVOID, DEFAULT_TEMPLATES, templatesFrom, avoidFrom } from './pitching.js';
import { closePanel, panelOpen, panelDirty, toast, button, busy } from './ui.js';

// Refuse to run inside a frame (GitHub Pages can't send frame-ancestors)
if (window.top !== window.self) {
  document.documentElement.hidden = true;
  throw new Error('Framed');
}

const VIEWS = [
  { id: 'studio', label: 'Studio', render: studioView },
  { id: 'dashboard', label: 'Dashboard', render: dashboardView },
  { id: 'review', label: 'Review', render: reviewView },
  { id: 'calendar', label: 'Calendar', render: calendarView },
  { id: 'insights', label: 'Insights', render: insightsView },
  { id: 'traffic', label: 'Traffic', render: trafficView },
  { id: 'users', label: 'Users', render: usersView },
  { id: 'pipeline', label: 'Pipeline', render: pipelineView },
  { id: 'companies', label: 'Companies', render: companiesView },
  { id: 'videos', label: 'Videos', render: videosView },
  { id: 'payments', label: 'Payments', render: paymentsView },
  { id: 'rates', label: 'Rate card', render: ratesView },
  { id: 'bot', label: 'Bot', render: botView },
  { id: 'settings', label: 'Settings', render: settingsView },
];

const app = $('#crm-app');
let current = null;   // { id, rerender }

// --- Sign in ---------------------------------------------------------------------------
// Another page, so Google's script never runs where the data is. It comes back to the same tab
// Signing out clears this device, so what isn't done yet would go with it
const mayLeave = (what) => !net.items.length || window.confirm(`${what}? ${net.items.length === 1 ? 'One thing' : `${net.items.length} things`} you did offline ${net.items.length === 1 ? 'isn’t' : 'aren’t'} done yet and would be dropped.`);
function showLogin(why) {
  closePanel({ force: true });
  app.replaceChildren();
  const back = location.hash.replace(/^#/, '');
  location.replace(`sign-in/#${new URLSearchParams({ ...(why ? { why } : {}), ...(back ? { back } : {}) })}`);
}

whenSignedOut(() => showLogin('ended'));

// --- Shell -----------------------------------------------------------------------------
function shell() {
  const nav = h('nav', { class: 'crm-tabs', 'aria-label': 'Sections' },
    VIEWS.map((v) => h('a', { href: `#/${v.id}`, dataset: { view: v.id } }, v.label,
      v.id === 'review' ? h('span', { class: 'crm-badge', id: 'crm-review-badge', hidden: true }) : null)));
  whenReviewCountChanges((n) => {
    const b = document.getElementById('crm-review-badge');
    if (!b) return;
    b.textContent = n > 99 ? '99+' : String(n);
    b.hidden = !n;
    b.setAttribute('aria-label', `${n} to review`);
  });
  const signOut = h('button', { type: 'button', class: 'crm-link-btn', onclick: async () => { if (!mayLeave('Sign out')) return; await forget(); clearSession(); showLogin('out'); } }, 'Sign out');
  const theme = h('button', { type: 'button', class: 'crm-theme-btn', onclick: () => window.deskTheme.set(window.deskTheme.now() === 'dark' ? 'light' : 'dark') });
  const nameTheme = () => { const to = window.deskTheme.now() === 'dark' ? 'Light theme' : 'Dark theme'; theme.title = to; theme.setAttribute('aria-label', to); };
  nameTheme();
  window.addEventListener('desk-theme', nameTheme);
  const state = h('span', { class: 'crm-sync', 'aria-live': 'polite' });
  const tell = () => { const n = waitingItems().length; state.textContent = net.off ? `Offline${n ? `, ${n} saved` : ''}` : store.loading || net.working ? 'Syncing…' : store.error ? 'Offline' : ''; };
  subscribe(tell); whenNet(tell); tell();
  app.replaceChildren(
    h('header', { class: 'crm-top' },
      h('a', { class: 'crm-brand', href: '#/' }, h('span', { class: 'crm-brand-ja', lang: 'ja' }, '営業'), h('span', {}, 'Sponsor desk')),
      h('div', { class: 'crm-top-right' }, state, theme, signOut)),
    nav,
    h('main', { class: 'crm-main', id: 'main', tabindex: '-1' }));
  document.body.classList.add('is-signed-in');
}

function route() {
  if (!store.state) return;
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
  const id = VIEWS.some((v) => v.id === path) ? path : studioOff() ? 'dashboard' : 'studio';
  const view = VIEWS.find((v) => v.id === id);
  document.querySelectorAll('.crm-tabs a').forEach((a) => {
    if (a.dataset.view === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const main = $('.crm-main');
  if (!main) return;
  document.title = `${view.label} · Sponsor desk`;
  current = { id, rerender: view.render(main, new URLSearchParams(query || '')) };
}

async function start() {
  shell();
  const main = $('.crm-main');
  main.append(h('p', { class: 'crm-note is-muted' }, 'Loading…'));
  await reload();
  if (store.error) {
    clear(main).append(h('p', { class: 'crm-note is-error' }, store.error.message), button('Try again', () => start(), { kind: 'primary' }));
    return;
  }
  route();
  refreshReviewCount();
  lastSync = Date.now();
  if (waitingItems().length && !net.off) sync().then(freshen);      // left from last time
  later();
}
// A little after things settle, so opening the desk stays quick
const later = () => setTimeout(() => { if (store.state) { const w = weekStart(today()); warm(`calendar?from=${addDays(w, -14)}&to=${addDays(w, 20)}`); } }, 4000);

whenNet((what) => {
  if (what === 'fresh') { freshen(); later(); }
  if (what === 'done' && net.report) { const r = net.report; if (r.done.length || r.held) toast(`You’re back online. ${summed(r)}.`, { kind: r.held ? 'info' : 'ok', ms: 9000, action: 'See it', onAction: () => { location.hash = '#/studio?at=out'; } }); }
});
window.addEventListener('desk-sign-in', () => showLogin('saved'));

// Re-render the current view whenever the data changes
subscribe((s) => { if (!s.loading && s.state && current && current.rerender) current.rerender(); });
window.addEventListener('hashchange', route);

// --- Stay in sync across devices --------------------------------------------------------------
// Everything is loaded once at sign-in, so a tab left open on another device
// kept showing tasks you'd already dismissed or done elsewhere. Now the desk
// refetches when you come back to it after a minute away, and every 5
// minutes while it's open, unless you're in the middle of editing something.
const AWAY_MS = 60 * 1000;
const EVERY_MS = 5 * 60 * 1000;
let lastSync = Date.now();
let hiddenAt = null;
async function freshen() {
  if (!store.state || !hasSession() || net.off || store.loading || panelDirty()) return;
  lastSync = Date.now();
  invalidateCalendar();
  invalidateInsights();
  await reload();                      // re-renders the current view with fresh data
  if (!panelOpen()) route();           // views that load their own data (calendar, traffic…) fetch again
  refreshReviewCount();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (hiddenAt && Date.now() - hiddenAt >= AWAY_MS) freshen();
  hiddenAt = null;
});
window.addEventListener('focus', () => { if (Date.now() - lastSync >= AWAY_MS) freshen(); });
// The desktop app also looks while it's in the background, to say when a brand is waiting
setInterval(() => { if (Date.now() - lastSync >= (document.hidden ? 3 * EVERY_MS : EVERY_MS) && (!document.hidden || window.studioApp)) freshen(); }, 30 * 1000);
desktop();

// A window that stays open for days still gets the newest desk: it looks now and then whether the page it was made from
// has changed. Out of sight it loads the new one by itself, unless something typed would be lost. Otherwise it asks
const codeAt = (text) => { const v = /manage\/app\.js\?v=(\d+)/.exec(text); return v ? Number(v[1]) : 0; };
const mineAt = codeAt([...document.scripts].map((s) => s.src).join(' ')); let told = 0; let newest = mineAt;
const typed = () => panelOpen() || [...document.querySelectorAll('textarea, input[type="text"]')].some((x) => x.value !== x.defaultValue && x.offsetParent !== null) || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement ? document.activeElement.tagName : '');
const swap = () => { if (newest > mineAt && document.hidden && !typed() && !net.off) location.reload(); };
async function lookForNew() {
  if (net.off || !mineAt) return;
  try { const r = await fetch(location.pathname, { cache: 'no-store', credentials: 'omit' }); if (r.ok) newest = Math.max(newest, codeAt(await r.text())); } catch { return; }
  if (newest <= mineAt) return; if (document.hidden) { swap(); return; } if (told !== newest) { told = newest; toast('There’s a new version of your desk.', { ms: 30000, action: 'Load it', onAction: () => location.reload() }); }
}
setInterval(lookForNew, 20 * 60 * 1000); document.addEventListener('visibilitychange', () => setTimeout(swap, 1500));

// --- Settings --------------------------------------------------------------------------
function settingsView(root) {
  const render = () => {
    const s = store.state;
    const cats = h('textarea', { rows: 6, 'aria-label': 'Categories, one per line' }, s.settings.categories.join('\n'));
    const saveCats = button('Save categories', async () => {
      const list = cats.value.split('\n').map((x) => x.trim()).filter(Boolean);
      await busy(saveCats, () => api.setting('categories', list));
      await reload();
      toast('Categories saved', { kind: 'ok', ms: 2500 });
    });
    const exportBtns = [
      ['Excel (.xlsx)', 'xlsx'], ['JSON', 'json'],
    ].map(([label, f]) => { const b = button(label, () => exportAs(f, b), { kind: 'chip' }); return b; });
    const csvBtns = CSV_TABLES.map((t) => { const b = button(t, () => exportAs(t, b), { kind: 'chip' }); return b; });
    const planInput = h('input', {
      type: 'file', accept: '.json,application/json', 'aria-label': 'Plan file',
      onchange: async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          if (f.size > 2 * 1024 * 1024) throw new Error('That file is too large for a plan.');
          const plan = JSON.parse(await f.text());
          const n = await api.plan(plan);
          toast(`Plan imported: ${n.items} items, ${n.series} recurring blocks, ${n.videos} videos${n.skipped ? ` (${n.skipped} already there)` : ''}.`, { kind: 'ok', ms: 9000 });
          await reload();
        } catch (err) {
          toast(Array.isArray(err.details) ? `${err.message}: ${err.details.slice(0, 3).join(' · ')}` : err.message || 'Couldn’t read that plan file', { kind: 'error', ms: 12000 });
        } finally { e.target.value = ''; }
      },
    });
    const cap = s.settings.capacity || { min: 10, max: 15 };
    const job = s.settings.jobHours || { days: [1, 2, 3, 4, 5], start: '08:00', end: '17:00' };
    const capMin = h('input', { type: 'number', min: 0, max: 80, step: 0.5, value: cap.min });
    const capMax = h('input', { type: 'number', min: 0, max: 80, step: 0.5, value: cap.max });
    const jobStart = h('input', { type: 'time', value: job.start, step: 900 });
    const jobEnd = h('input', { type: 'time', value: job.end, step: 900 });
    const jobDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => h('label', { class: 'crm-check' },
      h('input', { type: 'checkbox', value: i, checked: job.days.includes(i) }), ` ${d}`));
    const saveHours = button('Save', async () => {
      await busy(saveHours, async () => {
        await api.setting('capacity', { min: Number(capMin.value), max: Number(capMax.value) });
        await api.setting('jobHours', { days: jobDays.map((l) => l.querySelector('input')).filter((i) => i.checked).map((i) => Number(i.value)), start: jobStart.value, end: jobEnd.value });
      });
      await reload();
      toast('Saved', { kind: 'ok', ms: 2500 });
    });
    const inv = s.settings.invoicing || {};
    const invF = {
      name: h('input', { value: inv.name || '', placeholder: 'Your name or business name' }),
      email: h('input', { type: 'email', value: inv.email || '' }),
      address: h('textarea', { rows: 2 }, inv.address || ''),
      payment: h('textarea', { rows: 3, placeholder: 'e.g. PayPal: you@example.com, or bank details' }, inv.payment || ''),
      termsDays: h('input', { type: 'number', min: 0, max: 120, value: inv.termsDays ?? 30 }),
      prefix: h('input', { value: inv.prefix || 'INV-', maxlength: 10 }),
      startAt: h('input', { type: 'number', min: 1, value: inv.startAt ?? 1 }),
    };
    const saveInv = button('Save', async () => {
      await busy(saveInv, () => api.setting('invoicing', Object.fromEntries(Object.entries(invF).map(([k, el]) => [k, ['termsDays', 'startAt'].includes(k) ? Number(el.value) : el.value]))));
      await reload();
      toast('Saved', { kind: 'ok', ms: 2500 });
    });
    const avoidEl = h('textarea', { rows: 6, 'aria-label': 'Avoid list, one per line' }, avoidFrom(s.settings).join('\n'));
    const saveAvoid = button('Save avoid list', async () => {
      await busy(saveAvoid, () => api.setting('avoid', avoidEl.value.split('\n').map((x) => x.trim()).filter(Boolean)));
      await reload();
      toast('Saved', { kind: 'ok', ms: 2500 });
    });
    const tpls = templatesFrom(s.settings).map((t) => ({ ...t }));
    const tplBox = h('div', { class: 'crm-templates' });
    const drawTpls = () => tplBox.replaceChildren(...tpls.map((t, i) => h('fieldset', { class: 'crm-template' },
      h('legend', {}, t.name || `Template ${i + 1}`),
      h('label', { class: 'crm-field' }, 'Name', h('input', { value: t.name, maxlength: 40, oninput: (e) => { t.name = e.target.value; } })),
      h('label', { class: 'crm-field' }, 'Subject', h('input', { value: t.subject, maxlength: 200, oninput: (e) => { t.subject = e.target.value; } })),
      h('label', { class: 'crm-field' }, 'Message', h('textarea', { rows: 8, oninput: (e) => { t.body = e.target.value; } }, t.body)),
      tpls.length > 1 ? button('Remove template', () => { tpls.splice(i, 1); drawTpls(); }, { kind: 'chip' }) : null)));
    drawTpls();
    const saveTpls = button('Save templates', async () => {
      await busy(saveTpls, () => api.setting('pitchTemplates', tpls));
      await reload();
      toast('Templates saved', { kind: 'ok', ms: 2500 });
    }, { kind: 'primary' });
    const mcpUrl = h('input', { type: 'text', readonly: true, value: `${API_BASE}/mcp`, 'aria-label': 'Connector URL' });
    const copyBtn = button('Copy', async () => { try { await navigator.clipboard.writeText(mcpUrl.value); toast('Copied', { kind: 'ok', ms: 1500 }); } catch { mcpUrl.select(); } }, { kind: 'chip' });
    const grantsEl = h('ul', { class: 'crm-mini-list' }, h('li', { class: 'crm-note is-muted' }, 'Loading…'));
    const drawGrants = async () => {
      try {
        const grants = await request('GET', 'claude/grants');
        grantsEl.replaceChildren(...(grants.length ? grants.map((g) => h('li', { class: 'crm-grant' },
          h('span', {}, h('strong', {}, g.client), h('span', { class: 'crm-muted' }, ` · connected ${new Date(g.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`)),
          button('Revoke', async () => {
            if (!window.confirm(`Disconnect ${g.client}? You’ll need to sign in with Google to connect it again.`)) return;
            try { await request('DELETE', `claude/grants/${encodeURIComponent(g.id)}`); toast('Disconnected'); drawGrants(); } catch (err) { toast(err.message, { kind: 'error' }); }
          }, { kind: 'chip' }))) : [h('li', { class: 'crm-note is-muted' }, 'No Claude sessions connected.')]));
      } catch (err) { grantsEl.replaceChildren(h('li', { class: 'crm-note is-error' }, err.message)); }
    };
    drawGrants();
    const inboxEl = h('div', {}, h('p', { class: 'crm-note is-muted' }, 'Loading…'));
    const drawInbox = async () => {
      try {
        const [m, c] = await Promise.all([request('GET', 'mail'), request('GET', 'claude')]);
        const level = h('select', {}, [['best', 'Best writing, about 2¢ an email'], ['middle', 'Good and faster, about 1¢ an email'], ['cheap', 'Cheapest, a tenth of a cent an email']].map(([v, t]) => h('option', { value: v }, t))); level.value = c.level;
        const limit = h('input', { type: 'number', min: 0, max: 100, step: 1, value: c.limit });
        const voice = h('textarea', { rows: 4, maxlength: 2000, placeholder: 'For example: I never write “kindly”. I sign with just my name.' }); voice.value = c.voice;
        const saveClaude = button('Save', async () => { await busy(saveClaude, () => api.setting('claude', { level: level.value, limit: Number(limit.value), voice: voice.value })); toast('Saved', { kind: 'ok', ms: 2500 }); });
        const cut = button('Disconnect Gmail', async () => { if (!window.confirm('Disconnect Gmail from the desk?')) return; await busy(cut, () => request('POST', 'mail/disconnect', {})); drawInbox(); }, { kind: 'chip' });
        inboxEl.replaceChildren(...[
          h('p', { class: 'crm-note' }, m.pretend ? 'Made-up emails, for trying it out.' : m.connected ? `Gmail is connected as ${m.address}. The desk reads it when you look and keeps no copy.` : 'Gmail isn’t connected. The studio’s Inbox shows how.'), m.connected && !m.pretend ? cut : null,
          h('p', { class: 'crm-note' }, c.away ? 'You’re offline. Changes here need a connection.' : c.on ? `Claude was used ${c.uses} ${c.uses === 1 ? 'time' : 'times'} this month, for $${c.used.toFixed(2)}.` : 'Claude isn’t switched on in the studio yet.'),
          h('div', { class: 'crm-form-grid' }, h('label', { class: 'crm-field' }, 'How Claude writes', level), h('label', { class: 'crm-field' }, 'Monthly limit ($)', limit), h('label', { class: 'crm-field is-wide' }, 'How you like your emails', voice)), h('div', { class: 'crm-row-actions' }, saveClaude)].filter(Boolean));
      } catch (err) { inboxEl.replaceChildren(h('p', { class: 'crm-note is-error' }, err.message)); }
    };
    drawInbox();
    const outAll = button('Sign out on every device', async () => {
      if (!mayLeave('Sign out everywhere, including here') || (!net.items.length && !window.confirm('Sign out everywhere, including here?'))) return;
      await busy(outAll, () => api.logoutAll()); await forget();
      clearSession();
      showLogin('everywhere');
    });
    const themes = [['auto', 'Match my computer'], ['light', 'Light'], ['dark', 'Dark']].map(([id, label]) => h('button', {
      type: 'button', class: 'crm-seg-btn', dataset: { themePick: id }, onclick: () => window.deskTheme.set(id),
    }, label));
    root.replaceChildren(
      h('div', { class: 'crm-view-head' }, h('h1', { class: 'crm-view-title' }, 'Settings', h('span', { class: 'crm-view-ja', lang: 'ja' }, '設定'))),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Appearance'),
        h('div', { class: 'crm-seg', role: 'group', 'aria-label': 'Theme' }, themes)),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Inbox and Claude'), inboxEl),
      h('section', { class: 'crm-section', id: 'desk-app' }, h('h2', { class: 'crm-section-title' }, 'Desktop app'), appSettings()),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Without a connection'), offlineSettings(button)),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Import'),
        h('p', { class: 'crm-note' }, 'Bring in your spreadsheet tracker. You’ll see how each column maps, and a preview, before anything is saved. Re-importing skips deals that are already here.'),
        button('Import a tracker…', () => openImport(), { kind: 'primary' })),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Plan'),
        h('p', { class: 'crm-note' }, 'Import your private plan file (.json) to put the plan’s objectives, weekly checklist, recurring blocks, publish dates, KPI gates and videos on the calendar. Importing again only adds what’s missing; it never overwrites your changes.'),
        planInput),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Channel hours'),
        h('p', { class: 'crm-note is-muted' }, 'The weekly budget for the capacity bar, and the day-job hours shaded on the calendar.'),
        h('div', { class: 'crm-form-grid is-narrow' },
          h('label', { class: 'crm-field' }, 'Budget from (h)', capMin), h('label', { class: 'crm-field' }, 'to (h)', capMax),
          h('label', { class: 'crm-field' }, 'Job starts', jobStart), h('label', { class: 'crm-field' }, 'Job ends', jobEnd)),
        h('div', { class: 'crm-chip-row' }, jobDays),
        h('div', { class: 'crm-row-actions' }, saveHours)),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Pitch templates'),
        h('p', { class: 'crm-note is-muted' }, 'Used by Write pitch on a deal, and by Claude when you ask it to draft one. Placeholders: {{first_name}} {{company}} {{video}} {{month}} {{subscribers}} {{monthly_views}} {{english_share}} {{package}} {{price}} {{kit}}. Text in [square brackets] is flagged until you replace it.'),
        tplBox,
        h('div', { class: 'crm-row-actions' }, saveTpls,
          button('Add template', () => { tpls.push({ name: 'New template', subject: '', body: '' }); drawTpls(); }, { kind: 'chip' }),
          button('Reset to defaults', () => { tpls.splice(0, tpls.length, ...DEFAULT_TEMPLATES.map((t) => ({ ...t }))); drawTpls(); }, { kind: 'chip' }))),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Avoid list'),
        h('p', { class: 'crm-note is-muted' }, `Brands and offers Claude skips when prospecting, and flags when they pitch you. One per line.${s.settings.avoid ? '' : ' (Showing the plan’s defaults.)'}`),
        avoidEl, h('div', { class: 'crm-row-actions' }, saveAvoid,
          button('Reset to defaults', () => { avoidEl.value = DEFAULT_AVOID.join('\n'); }, { kind: 'chip' }))),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Invoices'),
        h('p', { class: 'crm-note is-muted' }, 'Printed on every invoice. Private: stored only in the CRM database.'),
        h('div', { class: 'crm-form-grid' },
          h('label', { class: 'crm-field' }, 'Name', invF.name), h('label', { class: 'crm-field' }, 'Email', invF.email),
          h('label', { class: 'crm-field is-wide' }, 'Address', invF.address), h('label', { class: 'crm-field is-wide' }, 'How to pay you', invF.payment),
          h('label', { class: 'crm-field' }, 'Payment terms (days)', invF.termsDays), h('label', { class: 'crm-field' }, 'Number prefix', invF.prefix),
          h('label', { class: 'crm-field' }, 'First number', invF.startAt)),
        h('div', { class: 'crm-row-actions' }, saveInv)),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Export'),
        h('p', { class: 'crm-note' }, 'Everything, including archived records and the activity timeline.'),
        h('div', { class: 'crm-chip-row' }, exportBtns),
        h('p', { class: 'crm-note is-muted' }, 'One table as CSV:'),
        h('div', { class: 'crm-chip-row' }, csvBtns)),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Categories'),
        h('p', { class: 'crm-note is-muted' }, 'One per line. Used for company categories and the same-category conflict check.'),
        cats, h('div', { class: 'crm-row-actions' }, saveCats)),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Claude connector'),
        h('p', { class: 'crm-note' }, 'Add this address in Claude (Customize → Connectors → Add custom connector). It asks you to sign in with Google once.'),
        h('div', { class: 'crm-add-row' }, mcpUrl, copyBtn),
        h('h3', { class: 'crm-subhead' }, 'Connected sessions'),
        grantsEl),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Security'),
        h('p', { class: 'crm-note' }, 'Only your jareddesu.com Google account opens this desk. Sessions last 12 hours and end when you close this tab.'),
        outAll),
      h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Keyboard'),
        h('dl', { class: 'crm-keys' },
          [['n', 'New record in this section'], ['/', 'Search'], ['Esc', 'Close the panel'], ['g then s / d / r / k / p / c / v', 'Go to Studio, Dashboard, Review, Calendar, Pipeline, Companies, Videos']]
            .map(([k, d]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, d)]))),
    );
    markTheme(root);
  };
  render();
  return render;
}
function markTheme(root = document) {
  root.querySelectorAll('[data-theme-pick]').forEach((b) => {
    const on = b.dataset.themePick === window.deskTheme.pref();
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  });
}
window.addEventListener('desk-theme', () => markTheme());

// --- Keyboard ----------------------------------------------------------------------------
let gPressed = 0;
document.addEventListener('keydown', (e) => {
  if (!store.state || e.metaKey || e.ctrlKey || e.altKey) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (e.key === 'Escape' && panelOpen()) { e.preventDefault(); closePanel(); return; }
  if (typing || panelOpen()) return;
  if (e.key === '/') {
    const s = document.querySelector('[data-search]');
    if (s) { e.preventDefault(); s.focus(); }
  } else if (e.key === 'n') {
    const create = { pipeline: () => openDeal(null), companies: () => openCompany(null) }[current && current.id];
    const btn = document.querySelector('.crm-view-actions .crm-btn.is-primary');
    if (create) { e.preventDefault(); create(); } else if (btn) { e.preventDefault(); btn.click(); }
  } else if (e.key === 'g') {
    gPressed = Date.now();
  } else if (Date.now() - gPressed < 1200) {
    const to = { s: 'studio', d: 'dashboard', r: 'review', k: 'calendar', p: 'pipeline', c: 'companies', v: 'videos' }[e.key];
    if (to) { e.preventDefault(); location.hash = `#/${to}`; }
    gPressed = 0;
  }
});

// Leaving with unsaved edits in the panel
window.addEventListener('beforeunload', (e) => {
  if (panelDirty()) { e.preventDefault(); e.returnValue = ''; }
});

// The page itself, kept for when there's no connection (desk/sw.js). It never holds data, only code
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register(new URL('../../desk/sw.js', import.meta.url)).then(() => navigator.serviceWorker.ready).then((reg) => {
    // Twice, since the letters he sees load last
    const tell = () => { const used = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => !u.startsWith(API_BASE)); reg.active.postMessage({ keep: [location.href.split('#')[0], ...new Set(used)] }); };
    tell(); setTimeout(tell, 6000);
  }).catch(() => {});
}

begin().then(async () => {
  if (hasSession()) { start(); return; }
  // No session and no connection: his own copy opens, where he chose to keep one
  if (hasCopy() && !(await reachable())) { lost(); start(); } else showLogin(waitingItems().length ? 'saved' : undefined);
});
