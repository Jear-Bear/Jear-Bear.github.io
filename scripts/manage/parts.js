// parts.js — pieces the Traffic and Users tabs share: sections, number tiles, ranked lists and
// the little SVG helper their charts are drawn with.

import { h } from './dom.js';

export const num = new Intl.NumberFormat('en-US');
export const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const NS = 'http://www.w3.org/2000/svg';

export const section = (title, ...kids) => h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, title), ...kids);

export function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  kids.flat().forEach((c) => c != null && el.append(c instanceof Node ? c : document.createTextNode(String(c))));
  return el;
}
export const niceMax = (v) => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].find((n) => n * p >= v) * p;
};

// "+12%" / "−8%" / "new"
export function delta(change, { isNew = false } = {}) {
  if (isNew) return h('span', { class: 'crm-delta is-new' }, 'new');
  if (change == null) return null;
  const pct = Math.round(change * 100);
  if (!pct) return h('span', { class: 'crm-delta' }, '±0%');
  return h('span', { class: ['crm-delta', pct > 0 ? 'is-up' : 'is-down'] }, `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`);
}

export function tile(label, value, sub, change) {
  return h('div', { class: 'crm-tile' },
    h('span', { class: 'crm-tile-label' }, label),
    h('span', { class: 'crm-tile-value' }, value),
    h('span', { class: 'crm-tile-sub' }, delta(change), sub ? ` ${sub}` : ''));
}

// Ranked list with a share bar and the change vs the previous period
export function barList(rows, { limit = 8, label = (r) => r.key, sub = null, empty = 'No data yet.' } = {}) {
  if (!rows.length) return h('p', { class: 'crm-muted' }, empty);
  const max = Math.max(...rows.map((r) => r.views)) || 1;
  const list = (items) => h('ol', { class: 'crm-barlist' }, items.map((r) => {
    const fill = h('span', { class: 'crm-barlist-fill' });
    fill.style.width = `${Math.max(1, (r.views / max) * 100)}%`;
    return h('li', {},
      h('div', { class: 'crm-barlist-row' },
        h('span', { class: 'crm-barlist-name', title: r.key }, label(r), sub ? h('span', { class: 'crm-barlist-sub' }, sub(r)) : null),
        h('span', { class: 'crm-barlist-num crm-num' }, num.format(r.views), h('span', { class: 'crm-barlist-pct' }, ` ${Math.round(r.share * 100)}%`), delta(r.change, { isNew: r.isNew }))),
      h('div', { class: 'crm-barlist-track', 'aria-hidden': 'true' }, fill));
  }));
  const head = list(rows.slice(0, limit));
  if (rows.length <= limit) return head;
  const more = h('details', { class: 'crm-barlist-more' }, h('summary', {}, `All ${rows.length}`), list(rows.slice(limit)));
  return h('div', {}, head, more);
}
