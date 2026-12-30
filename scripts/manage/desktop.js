// desktop.js: what the desktop app adds (desktop/): the number on its icon, and a note from the
// computer when a brand is waiting or a payment lands. In a browser it does nothing.

import { store, subscribe, companyName } from './store.js';
import { turns } from './studio.js?v=22';
import { waitingMail } from './inbox.js?v=4';
import { net, whenNet } from './offline.js';
import { summed } from './outbox.js?v=1';

export function desktop() {
  const app = window.studioApp;
  if (!app) return;
  let seen = null; let paid = null;
  const look = (s) => {
    if (s.loading || !s.state) return;
    const now = turns(); const pays = s.state.payments.filter((p) => !p.archived && p.paid_on);
    app.badge(Math.max(now.length, waitingMail().length));
    // The first look only learns what's already there
    if (seen) now.filter((t) => !seen.has(t.d.id)).slice(0, 3).forEach((t) => app.notify({ title: companyName(t.d.company_id), body: t.note, go: '#/studio?at=phone' }));
    if (paid) pays.filter((p) => !paid.has(p.id)).slice(0, 3).forEach((p) => { const d = s.byId.deals.get(p.deal_id); app.notify({ title: 'A payment arrived', body: d ? `From ${companyName(d.company_id)}` : 'It’s in the coin cat', go: '#/studio?at=bank' }); });
    seen = new Set(now.map((t) => t.d.id)); paid = new Set(pays.map((p) => p.id));
  };
  whenNet((what) => { if (what === 'done' && net.report && (net.report.done.length || net.report.held)) app.notify({ title: 'You’re back online', body: `${summed(net.report)}.`, go: '#/studio?at=out' }); });
  subscribe(look);
  look(store);
}
