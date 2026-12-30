// outbox.js: the studio's Outbox. What was done without a connection, what came of it, and what changed in the
// meantime and waits for him. offline.js does the work; this only shows it.

import { h } from './dom.js';
import { net, takeBack, goAhead, keepHere, waitingItems, heldItems, clearReport } from './offline.js';
import { gmailComposeUrl } from './pitching.js';
import { hasSession } from './api.js';

const app = window.studioApp || null;
const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
export const outboxCount = () => net.items.length;
export const outboxOpen = () => Boolean(net.items.length || net.report);
export const looked = (r) => (!r.emails ? null : r.claude.failed ? `Claude couldn’t look: ${r.claude.failed} The desk’s own checks were done.` : r.claude.on ? `Claude read ${many(r.claude.read, 'email', 'emails')} before anything went out.` : 'The desk checked them by itself, since Claude isn’t switched on.');
export const summed = (r) => [r.done.length ? many(r.done.length, 'thing is done', 'things are done') : null, r.held ? many(r.held, 'waits for you', 'wait for you') : null].filter(Boolean).join(', ') || 'Nothing left to do';

export function createOutbox(ui) {
  const { press, acts, title, rows, go, draft, signIn, render } = ui;

  // The line over the room
  function strip() {
    const n = waitingItems().length; const saved = n ? ` ${many(n, 'thing is saved', 'things are saved')}.` : '';
    const line = (cls, words, ...more) => h('div', { class: ['stu-line', cls], role: 'status' }, h('p', {}, words), more);
    if (net.off && net.back) return line('is-off', `The connection is back.${saved} Sign in, and it’s checked and done.`, press('Sign in', signIn, { main: true }));
    if (net.off) return line('is-off', `You’re offline, and the studio keeps working.${saved} What you do is checked and done when you’re back.`);
    if (net.working) return line('', 'You’re back. Checking what you did…');
    if (n && hasSession()) return line('', `${many(n, 'thing is', 'things are')} still waiting to go out.`, press('Try now', () => ui.sync()));
    if (!net.asked) return line('', 'Want to play without a connection here? The desk would keep an encrypted copy of your deals and open emails in this browser. Anyone who can use this browser could open it, so only do this on a computer of yours.', press('Keep a copy here', async () => { await keepHere(true); render(); }, { main: true }), press('Not here', async () => { await keepHere(false); render(); }));
    return null;
  }

  const words = (i) => (i.kind === 'mail' || i.kind === 'gmail' ? h('details', { class: 'stu-recent' }, h('summary', {}, 'Your email'), h('div', { class: 'stu-words' }, i.text)) : null);
  const back = async (i) => { await takeBack(i.key); if (i.kind === 'mail' || i.kind === 'gmail') draft(i); else ui.reload(); };
  function held(i, first) {
    const k = first ? (n) => ({ key: n }) : () => ({}); const mail = i.kind === 'mail' || i.kind === 'gmail'; const drop = press(i.can === 'drop' ? 'OK, leave it' : 'Drop it', async () => { await takeBack(i.key); ui.reload(); }, { ...k('P'), main: i.can === 'drop' });
    return h('div', { class: 'stu-sheet' }, h('h3', {}, i.about ? `${i.what}: ${i.about}` : i.what), h('p', { class: ['stu-hint', i.can === 'open' ? 'is-keep' : 'is-maybe'] }, i.why, i.by === 'claude' ? h('small', { class: 'crm-muted' }, ' That’s from Claude.') : null),
      i.saw ? h('blockquote', { class: 'stu-say' }, h('div', { class: 'stu-words' }, i.saw)) : null, words(i),
      acts(i.can === 'accept' ? press(mail ? 'Send it anyway' : 'Do it anyway', () => goAhead(i.key), { ...k('A'), main: true }) : null,
        i.can === 'read' || (mail && i.can === 'accept') ? press('Change my email', () => back(i), { ...k('C'), main: i.can === 'read' }) : null,
        i.can === 'open' ? press('Open in Gmail', () => window.open(gmailComposeUrl({ to: i.to, subject: i.subject, body: i.text }), '_blank', 'noopener'), { ...k('A'), main: true, small: 'You press Send there' }) : null,
        i.can === 'open' ? press('It’s sent', async () => { await takeBack(i.key); ui.reload(); }) : drop));
  }
  function card() {
    const stuck = heldItems(); const wait = waitingItems(); const r = net.report;
    return [title('Outbox', stuck.length ? `${many(stuck.length, 'thing changed', 'things changed')} while you were away. You decide.` : wait.length ? (net.off ? 'Saved on this device. Each one is checked, then done, when you’re back online.' : 'On its way.') : 'Everything you did is done.'),
      stuck.map((i, n) => held(i, !n)),
      wait.length ? [stuck.length ? h('h3', {}, 'Still saved here') : null, h('div', { class: 'stu-out' }, wait.map((i) => h('div', {}, h('p', {}, h('b', {}, i.what), i.about ? h('span', {}, i.about) : null, h('small', { class: 'crm-muted' }, `Pressed ${new Date(i.at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`)), net.working ? null : press('Take it back', () => back(i)))))] : null,
      r ? [r.done.length ? [h('h3', {}, 'Done'), rows(r.done.map((x) => [x.what, x.about || '']))] : null, r.notes.length ? h('ul', { class: 'stu-auto' }, r.notes.map((t) => h('li', {}, t))) : null, looked(r) ? h('p', { class: 'crm-muted' }, looked(r)) : null, r.stopped ? h('p', { class: 'stu-hint is-maybe' }, 'The connection dropped again. The rest is still saved here.') : null] : null,
      acts(press('Back to the room', () => { if (!net.items.length) clearReport(); go(null); }, { main: !stuck.length }))];
  }
  return { strip, card };
}

// Settings: what's on this device
export function offlineSettings(button) {
  const draw = () => {
    const n = net.items.length; const where = app ? 'this computer' : 'this browser';
    box.replaceChildren(h('p', { class: 'crm-note' }, net.keep ? `The desk keeps a copy on ${where}, so the studio opens and works without a connection.` : `No copy of the desk is kept on ${where}. If the connection drops while it’s open it keeps working, but it won’t open without one.`),
      h('p', { class: 'crm-note is-muted' }, `The copy holds your deals, contacts, calendar and the emails you’ve opened or that wait on you. It’s encrypted${app ? ' with a key your computer keeps' : ', but anyone who can use this browser could open it'}. Your payment details and address are left out. It’s deleted when you sign out${app ? ' or after 30 days unused' : ' or after a week unused'}.`),
      n ? h('p', { class: 'crm-note' }, `${many(n, 'thing', 'things')} you did offline ${n === 1 ? 'is' : 'are'} still here. `, h('a', { href: '#/studio?at=out' }, 'Open the Outbox')) : null,
      h('div', { class: 'crm-row-actions' }, button(net.keep ? 'Stop keeping a copy' : 'Keep a copy here', async () => { await keepHere(!net.keep); draw(); }, net.keep ? { kind: 'chip' } : { kind: 'primary' })));
  };
  const box = h('div', {}); draw(); return box;
}
