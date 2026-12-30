// traffic-view.js — the Traffic tab: website visits from Cloudflare Web
// Analytics (cookieless, aggregated), stored by the Worker. Numbers come from
// traffic.js; Claude's weekly traffic report is shown as plain text. People with accounts are
// on the Users tab (users-view.js).

import { h, fmtDate, fmtDateTime } from './dom.js';
import { request } from './api.js';
import { button, busy, toast } from './ui.js';
import { num, compact, section, s, niceMax, delta, tile, barList } from './parts.js?v=1';
import { summarize, DIM_LABELS } from './traffic.js';
import { insightData, invalidateInsights } from './insights-view.js';

const RANGES = [[7, '7 days'], [28, '28 days'], [90, '90 days'], [365, '12 months']];
let range = 28;

// Daily page views (bars) with visits (line)
function dailyChart(daily) {
  const frame = h('div', { class: 'crm-chart-frame' });
  const draw = () => {
    const W = Math.max(300, frame.clientWidth || 640);
    const H = W < 520 ? 200 : 240;
    const pad = { l: 40, r: 8, t: 12, b: 24 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;
    const max = niceMax(Math.max(1, ...daily.map((d) => d.views)));
    const n = daily.length;
    const step = iw / Math.max(1, n);
    const bw = Math.max(1.5, Math.min(22, step * 0.7));
    const x = (i) => pad.l + step * i + step / 2;
    const y = (v) => pad.t + ih - (v / max) * ih;
    const total = daily.reduce((t, d) => t + d.views, 0);
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': `Daily page views and visits, ${n} days, ${num.format(total)} views in total.` });
    [0, max / 2, max].forEach((v) => {
      svg.append(s('line', { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: 'chart-gridline' }));
      svg.append(s('text', { x: pad.l - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'chart-axis' }, compact.format(v)));
    });
    const every = Math.ceil(n / (W < 520 ? 5 : 9));
    daily.forEach((d, i) => {
      if (d.views > 0) {
        svg.append(s('rect', { x: x(i) - bw / 2, y: y(d.views), width: bw, height: Math.max(0.5, y(0) - y(d.views)), class: 'crm-bar-views' },
          s('title', {}, `${fmtDate(d.day, { year: true })}: ${num.format(d.views)} views, ${num.format(d.visits)} visits`)));
      }
      if ((i % every === 0 && (i === n - 1 || n - 1 - i >= every * 0.7)) || i === n - 1) {
        svg.append(s('text', { x: x(i), y: H - 6, 'text-anchor': 'middle', class: 'chart-axis' }, fmtDate(d.day)));
      }
    });
    if (n > 1) svg.append(s('path', { d: `M${daily.map((d, i) => `${x(i).toFixed(1)},${y(d.visits).toFixed(1)}`).join(' L')}`, class: 'crm-line-visits' }));
    frame.replaceChildren(svg);
  };
  requestAnimationFrame(draw);
  let last = 0;
  new ResizeObserver(() => { const w = frame.clientWidth; if (Math.abs(w - last) > 8) { last = w; draw(); } }).observe(frame);
  return h('div', { class: 'crm-chart' }, frame,
    h('ul', { class: 'crm-legend' },
      h('li', {}, h('span', { class: 'crm-swatch is-views' }), 'Page views'),
      h('li', {}, h('span', { class: 'crm-swatch is-line-visits' }), 'Visits')));
}

// One stacked bar (devices)
function shareBar(rows) {
  const total = rows.reduce((t, r) => t + r.views, 0) || 1;
  const bar = h('div', { class: 'crm-sharebar', role: 'img', 'aria-label': rows.map((r) => `${r.key} ${Math.round((r.views / total) * 100)}%`).join(', ') });
  rows.forEach((r, i) => {
    const seg = h('span', { class: `crm-share-seg k${i % 4}`, title: `${r.key}: ${num.format(r.views)}` });
    seg.style.width = `${(r.views / total) * 100}%`;
    bar.append(seg);
  });
  return h('div', {}, bar, h('ul', { class: 'crm-legend' }, rows.map((r, i) => h('li', {}, h('span', { class: `crm-swatch crm-share-seg k${i % 4}` }), `${r.key} ${Math.round((r.views / total) * 100)}%`))));
}

function weekdayBars(avg) {
  const max = Math.max(1, ...avg.map((d) => d.views));
  return h('div', { class: 'crm-weekdays', role: 'img', 'aria-label': `Average views by weekday: ${avg.map((d) => `${d.name} ${d.views}`).join(', ')}` },
    avg.map((d) => {
      const col = h('span', { class: 'crm-weekday-col' });
      col.style.height = `${Math.max(2, (d.views / max) * 100)}%`;
      return h('div', { class: 'crm-weekday' }, h('div', { class: 'crm-weekday-track' }, col), h('span', { class: 'crm-weekday-label' }, d.name.slice(0, 3)), h('span', { class: 'crm-weekday-n crm-num' }, compact.format(d.views)));
    }));
}

function report(insights) {
  const list = (insights || []).filter((i) => i.kind === 'traffic');
  if (!list.length) return null;
  const [latest, ...past] = list;
  const para = (text) => text.split(/\n{2,}|\n(?=- )/).map((p) => h('p', { class: 'crm-insight-text' }, p.trim()));
  return h('section', { class: 'crm-insight', 'aria-label': 'Weekly traffic report from Claude' },
    h('p', { class: 'crm-insight-meta' }, `Traffic report · week of ${fmtDate(latest.week_of || latest.created_at.slice(0, 10), { year: true })} · Claude`),
    para(latest.text),
    past.length ? h('details', { class: 'crm-insight-past' }, h('summary', {}, `Earlier reports (${past.length})`),
      h('ul', {}, past.map((i) => h('li', {}, h('span', { class: 'crm-muted' }, `${fmtDate(i.week_of || i.created_at.slice(0, 10), { year: true })} · `), i.text)))) : null);
}

function setupNote(data) {
  if (data.configured) return null;
  return section('Connect Cloudflare',
    h('p', { class: 'crm-note' }, 'The tracking snippet is on every public page, so Cloudflare is already counting visits. To show them here, give the Worker read access once:'),
    h('ol', { class: 'crm-steps' },
      h('li', {}, 'Cloudflare → My Profile → API Tokens → Create Token → Custom token. Permission: Account → Account Analytics → Read. Nothing else.'),
      h('li', {}, 'GitHub → the site repo → Settings → Secrets and variables → Actions → New secret named CF_ANALYTICS_TOKEN with that token.'),
      h('li', {}, 'Actions → Deploy sponsor CRM → Run workflow. Then press Refresh here.')),
    h('p', { class: 'crm-method' }, 'The token can only read analytics. It lives in GitHub secrets and the Worker, never in the site or the browser.'));
}

// Sponsor cards on the site (scripts/partner.js): views, clicks and click-through rate by
// month, per place and in total. A view is a card at least half on screen for a second.
const CARD_PLACES = {
  crossword: 'Crossword page', 'crossword-solved': 'Crossword solved screen', wordle: 'Wordle page', 'wordle-solved': 'Wordle result',
  tools: 'Tools list', guide: 'Guide pages', 'guide-card': 'Guide cards',
};
const monthName = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const ctrText = (r) => (r.ctr == null ? '—' : `${r.ctr.toFixed(1)}%`);
function sponsorCardSection(c) {
  if (!c) return null;
  if (c.error) return section('Sponsor card', h('p', { class: 'crm-note is-error' }, `Couldn’t load the sponsor card numbers: ${c.error}`));
  const slugs = new Set(c.months.flatMap((m) => m.places.map((p) => p.slug)));
  const place = (p) => `${CARD_PLACES[p.via] || p.via}${slugs.size > 1 ? ` · ${p.slug}` : ''}`;
  return section('Sponsor card',
    c.months.length ? h('div', { class: 'crm-table-wrap' }, h('table', { class: 'crm-table is-compact crm-cards' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Month'), h('th', {}, 'Place'), h('th', {}, 'Views'), h('th', {}, 'Clicks'), h('th', {}, 'Click-through'))),
      h('tbody', {}, c.months.flatMap((m) => [
        ...m.places.map((p, i) => h('tr', {}, h('td', {}, i ? '' : monthName(m.month)), h('td', {}, place(p)), h('td', {}, num.format(p.views)), h('td', {}, num.format(p.clicks)), h('td', {}, ctrText(p)))),
        h('tr', { class: 'crm-cards-total' }, h('td', {}, m.places.length ? '' : monthName(m.month)), h('td', {}, h('strong', {}, 'Total')), h('td', {}, h('strong', {}, num.format(m.total.views))), h('td', {}, h('strong', {}, num.format(m.total.clicks))), h('td', {}, h('strong', {}, ctrText(m.total)))),
      ])))) : h('p', { class: 'crm-muted' }, 'No views counted yet. They start once the page change is live.'),
    h('p', { class: 'crm-method' }, 'A view is a sponsor card at least half on screen for a second, counted once per card per page load (never a Crossword+ member’s). Clicks are clicks on those cards. Click-through = clicks ÷ views. Counts only, nothing about who. Views only count from when they were added (Nov 2026): months before that show clicks with no views, and that first month’s rate runs high.'));
}

// --- The Traffic tab --------------------------------------------------------------------------
export function trafficView(root) {
  let data = null;
  let insights = [];
  let cards = null;
  let error = null;
  const load = async () => {
    try {
      const [d, ins] = await Promise.all([request('GET', `traffic?days=${range}`), insightData().catch(() => ({ insights: [] }))]);
      data = d; insights = ins.insights || []; error = null;
      cards = await request('GET', 'sponsor-cards?months=12').catch((err) => ({ error: err.message }));
    } catch (err) { error = err; }
    render();
  };
  const render = () => {
    const head = h('div', { class: 'crm-view-head' }, h('h1', { class: 'crm-view-title' }, 'Traffic', h('span', { class: 'crm-view-ja', lang: 'ja' }, '訪問')));
    if (error) { root.replaceChildren(head, h('p', { class: 'crm-note is-error' }, error.message)); return; }
    if (!data) { root.replaceChildren(head, h('p', { class: 'crm-muted' }, 'Loading…')); return; }
    const x = summarize(data);
    const t = x.totals;
    const refresh = button('Refresh', async () => {
      try {
        const r = await busy(refresh, () => request('POST', 'traffic/refresh'));
        toast(`Updated ${fmtDate(r.from)}–${fmtDate(r.to)}`, { kind: 'ok', ms: 2500 });
        invalidateInsights();
        await load();
      } catch (err) { toast(err.message, { kind: 'error', ms: 8000 }); }
    }, { kind: 'chip', disabled: !data.configured });
    const picker = h('div', { class: 'crm-seg', role: 'group', 'aria-label': 'Period' },
      RANGES.map(([d, l]) => h('button', { type: 'button', class: ['crm-seg-btn', d === range && 'is-on'], 'aria-pressed': String(d === range), onclick: () => { range = d; data = null; render(); load(); } }, l)));
    const st = data.status;
    const syncLine = h('p', { class: 'crm-note is-muted' },
      st ? (st.ok ? `Last updated ${fmtDateTime(st.last_run)}. ` : `Last update failed (${fmtDateTime(st.last_run)}): ${st.error} `) : 'Not updated yet. ',
      `Days are in UTC. ${data.since ? `Data since ${fmtDate(data.since, { year: true })}.` : ''}`);
    const hasData = t.views > 0 || t.prevViews > 0;
    const vs = `vs previous ${x.days} days`;

    root.replaceChildren(...[
      head,
      h('div', { class: 'crm-traffic-bar' }, picker, refresh),
      syncLine,
      setupNote(data),
      report(insights),
      hasData ? null : h('p', { class: 'crm-empty' }, data.configured ? 'No visits recorded in this period yet. Cloudflare starts counting when the snippet goes live, and the Worker pulls the numbers daily.' : 'Visits will show here once Cloudflare is connected.'),
      h('div', { class: 'crm-tiles' },
        tile('Page views', num.format(t.views), vs, t.viewsChange),
        tile('Visits', num.format(t.visits), vs, t.visitsChange),
        tile('Views per visit', t.viewsPerVisit ? t.viewsPerVisit.toFixed(2) : '—', 'pages seen per visit'),
        tile('From other sites', t.externalShare == null ? '—' : `${Math.round(t.externalShare * 100)}%`, 'of visits (YouTube, search, social…)')),
      section('Every day', dailyChart(x.daily),
        h('p', { class: 'crm-method' }, [
          `${num.format(Math.round(t.perDay * 10) / 10)} views a day on average.`,
          x.trendPerWeek != null ? ` Trend: ${x.trendPerWeek >= 0 ? 'up' : 'down'} about ${num.format(Math.abs(Math.round(x.trendPerWeek * 10) / 10))} views a day each week.` : '',
          x.peak ? ` Busiest day: ${fmtDate(x.peak.day, { year: true })} (${num.format(x.peak.views)} views).` : '',
        ].join(''))),
      h('div', { class: 'crm-traffic-grid' },
        section('Top pages', barList(x.pages, { limit: 10, label: (r) => r.name, sub: (r) => (r.name !== r.key ? r.key : null) })),
        section('Site sections', barList(x.sections, { limit: 8 }))),
      h('div', { class: 'crm-traffic-grid' },
        section(DIM_LABELS.referer, barList(x.referers, { limit: 10 }),
          h('p', { class: 'crm-method' }, 'Direct / unknown includes bookmarks, typed links and apps that hide where the visitor came from (many YouTube app taps land here).')),
        section('What’s moving',
          x.rising.length ? h('div', {}, h('h3', { class: 'crm-subhead' }, 'Growing faster than the site'), barList(x.rising, { limit: 5, label: (r) => r.name })) : null,
          x.newReferrers.length ? h('div', {}, h('h3', { class: 'crm-subhead' }, 'New sources this period'), barList(x.newReferrers, { limit: 8 })) : null,
          x.bestWeekday ? h('div', {}, h('h3', { class: 'crm-subhead' }, `Average views by weekday · busiest: ${x.bestWeekday}`), weekdayBars(x.avgByWeekday)) : null,
          !x.rising.length && !x.newReferrers.length && !x.bestWeekday ? h('p', { class: 'crm-muted' }, 'Needs a week or two of data.') : null)),
      h('div', { class: 'crm-traffic-grid' },
        section(DIM_LABELS.country, barList(x.country, { limit: 8 })),
        section(DIM_LABELS.device, x.device.length ? shareBar(x.device.slice(0, 4)) : h('p', { class: 'crm-muted' }, 'No data yet.'),
          h('h3', { class: 'crm-subhead' }, DIM_LABELS.browser), barList(x.browser, { limit: 5 }),
          h('h3', { class: 'crm-subhead' }, DIM_LABELS.os), barList(x.os, { limit: 5 }))),
      sponsorCardSection(cards),
      h('p', { class: 'crm-method' }, 'From Cloudflare Web Analytics: no cookies and no individual visitors, only totals. Cloudflare samples busy periods, so small numbers can be estimates. A visit is someone arriving from another site or typing the address; page views count every page they open. The private Sponsor desk isn’t tracked.'),
    ].filter(Boolean));
  };
  render();
  load();
  return render;
}
