// desktop.js: what the desktop app adds (desktop/): the number on its icon, and a note from the
// computer when a brand is waiting or a payment lands. In a browser it does nothing.

import { store, subscribe, companyName } from './store.js';
import { toast } from './ui.js';
import { h } from './dom.js';
import { turns } from './studio.js?v=33';
import { waitingMail } from './inbox.js?v=4';
import { net, whenNet } from './offline.js';
import { summed } from './outbox.js?v=1';

// The downloads (made by .github/workflows/studio-app.yml, kept beside the repository's releases). Nothing of his is in them
const FILES = 'https://github.com/Jear-Bear/Jear-Bear.github.io/releases/download/studio-app/';
export function appSettings() {
  if (window.studioApp) return h('p', { class: 'crm-note' }, 'You’re in the app. The desk in it is always the newest, and the app says so when it has a new version of itself.');
  const get = (label, file) => h('a', { class: 'crm-btn is-primary', href: FILES + file, rel: 'noopener' }, label);
  return h('div', {},
    h('p', { class: 'crm-note' }, 'Your desk as an app that opens like a game: full screen, with a title screen and notes from your computer. It’s empty until you sign in with Google, and it updates with the desk.'),
    h('div', { class: 'crm-row-actions' }, get('Download for Mac', 'jareddesu-studio-mac.dmg'), get('Download for Windows 11', 'jareddesu-studio-windows.exe')),
    h('p', { class: 'crm-note' }, h('b', {}, 'First start on Windows: '), 'run the file. If it says “Windows protected your PC”, press More info, then Run anyway.'),
    h('p', { class: 'crm-note' }, h('b', {}, 'First start on a Mac: '), 'open the file and drag the app to Applications. Open it once and close the warning. Then in System Settings, under Privacy & Security, press Open Anyway.'),
    h('p', { class: 'crm-note is-muted' }, 'The warnings show because the app isn’t signed with Apple or Microsoft, which costs money every year.'));
}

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
  if (app.onUpdate) app.onUpdate((u) => toast(u.how === 'restart' ? 'A new version of the app is ready.' : 'A new version of the app is ready to download.', { kind: 'info', ms: 60000, action: u.how === 'restart' ? 'Restart now' : 'Download', onAction: () => app.update() }));
  whenNet((what) => { if (what === 'done' && net.report && (net.report.done.length || net.report.held)) app.notify({ title: 'You’re back online', body: `${summed(net.report)}.`, go: '#/studio?at=out' }); });
  subscribe(look);
  look(store);
}
