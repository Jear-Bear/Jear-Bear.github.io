// inbox.js: email and Claude inside the studio. Pick a move, Claude writes it, you change what you like and
// press Send. Nothing goes out by itself: Send waits a few seconds so it can be taken back. Without Gmail
// connected the last step opens Gmail instead, and without Claude switched on the moves fill in plain
// starting lines, or the Claude app writes it on your own plan (docs/studio-inbox.md).

import { h, fmtMoney, fmtDate } from './dom.js';
import { store, companyName, dealTitle } from './store.js';
import { request, stream } from './api.js';
import { floorFor } from './rules.js';
import { gmailComposeUrl } from './pitching.js';
import { preflight, careful } from './game.js';
import { openDeal, openCompany } from './panels.js';
import { toast, toastError } from './ui.js';
import { net } from './offline.js';

const HOLD_S = 6;                       // how long Send can be taken back
const live = (list) => list.filter((r) => !r.archived);
const deal = (id) => store.byId.deals.get(id) || null;
const first = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';
const WROTE = { answer: 'an answer to what they asked', hold: 'a reply that holds my price', counter: 'a counter offer', trim: 'a smaller package instead of a discount', ask: 'questions before we talk price', rights: 'a reply that prices ad rights apart', lock: 'a reply that locks in the price', follow: 'a light follow-up', pass: 'a kind no', pitch: 'a pitch', own: 'a reply' };

export const box = { mail: null, claude: null };
export const waitingMail = () => ((box.mail && box.mail.threads) || []).filter((t) => t.turn === 'you');

export function createInbox(ui) {
  const { press, acts, title, said, rows, session, render, go, price, link } = ui;
  const drafts = new Map(); const open = new Map(); let run = 0; let note = '';
  const sample = () => (box.mail && box.mail.pretend ? h('p', { class: 'stu-pretend' }, 'Made-up emails. Nothing here is really sent.') : null);
  const cost = () => { const c = box.claude; return c && c.on && !c.pretend ? h('p', { class: 'stu-cost' }, `Claude this month: ${fmtMoney(Math.ceil(c.used * 100) / 100)} of ${fmtMoney(c.limit)}`) : null; };
  const spend = (d) => { if (box.claude && d) { box.claude.used += d; box.claude.uses += 1; } };

  async function load() {
    const [m, c] = await Promise.all([request('GET', 'mail').catch((err) => ({ error: err.message, threads: (box.mail && box.mail.threads) || [], ready: true, connected: Boolean(box.mail && box.mail.connected) })), request('GET', 'claude').catch(() => box.claude)]);
    box.mail = m; box.claude = c;
    for (const t of m.threads) { const had = open.get(t.id); if (had && had.last !== t.last) open.delete(t.id); }
  }
  async function fetchThread(id) {
    if (open.has(id)) return; open.set(id, { loading: true, last: null });
    try { open.set(id, await request('GET', `mail/thread/${id}`)); } catch (err) { open.delete(id); session.thread = null; toastError(err); }
    if (ui.alive()) render();
  }

  // --- The list ---
  function listCard() {
    const m = box.mail;
    if (session.thread) { const t = open.get(session.thread); if (!t || t.loading) { fetchThread(session.thread); return [title('Opening it…')]; } return threadCard(t); }
    if (!m) return [title('Inbox'), h('p', { class: 'crm-muted' }, 'Loading…')];
    if (!m.connected) return setup(m);
    const you = waitingMail(); const them = m.threads.filter((t) => t.turn === 'them'); const rest = m.threads.filter((t) => ['info', 'done'].includes(t.turn));
    const line = (t) => [t.company_id ? companyName(t.company_id) : t.from.name, `${t.subject.slice(0, 60)}, ${fmtDate(t.at)}`, () => pick(t.id)];
    return [title(you.length ? (you.length === 1 ? 'One person is waiting on you' : `${you.length} people are waiting on you`) : 'Nobody is waiting on you', run > 1 ? `${run} answered in a row.` : null), said(), sample(), m.error ? h('p', { class: 'stu-hint is-maybe' }, m.error) : null,
      you.length ? h('div', { class: 'stu-jobs' }, you.slice(0, 9).map((t, i) => { const d = deal(t.deal_id); return press(t.company_id ? companyName(t.company_id) : t.from.name, () => pick(t.id), { key: String(i + 1), main: !i, small: `${t.company_id ? '' : 'New to you. '}${d && d.quoted != null ? `${fmtMoney(d.final ?? d.quoted)}, ` : ''}${t.subject}` }); })) : h('p', {}, 'Every conversation is in someone else’s hands.'),
      them.length ? h('details', { class: 'stu-recent' }, h('summary', {}, `${them.length} waiting on them`), rows(them.map(line))) : null,
      rest.length ? h('details', { class: 'stu-recent' }, h('summary', {}, `${rest.length} that need no answer`), rows(rest.map(line))) : null,
      acts(press('Look again', async (e) => { e.currentTarget.disabled = true; await load(); render(); }))];
  }
  function pick(id) { session.thread = id; session.said = ''; render(true); }
  function setup(m) {
    const word = { yes: 'Gmail is connected.', no: 'Google didn’t finish that. Try again.', part: 'Both boxes need a tick: reading your mail and sending it.', other: 'That was a different Google account. Pick your business address.', late: 'That took too long. Try again.', off: 'Gmail isn’t set up on the server yet.' }[session.gmail];
    return [title('Your inbox can live here', 'Read, answer and send without leaving the studio.'), word ? h('p', { class: 'stu-hint is-maybe' }, word) : null,
      h('ul', { class: 'stu-auto' }, ['It reads your inbox when you look, and keeps no copy.', 'An email goes out only when you press Send.', 'You can disconnect it in Settings at any time.'].map((t) => h('li', { class: 'is-good' }, t))),
      m.ready ? acts(press('Connect Gmail', async () => { try { const { url } = await request('POST', 'mail/connect', {}); if (window.studioApp) window.open(url, '_blank', 'noopener'); else location.assign(url); } catch (err) { toastError(err); } }, { main: true, key: '1' }))
        : h('p', { class: 'crm-muted' }, 'It needs a one-time setup first. Until then, the phone has every deal that waits on you, and writing opens in Gmail.'),
      acts(press('Go to the phone', () => go('phone')))];
  }

  // --- One conversation ---
  function threadCard(t) {
    const d = deal(t.deal_id); const warn = careful(t); const older = t.messages.slice(0, -1); const last = t.messages[t.messages.length - 1];
    const say = (m) => h('blockquote', { class: ['stu-say', m.mine && 'is-mine'] }, h('div', { class: 'stu-words' }, m.text || '(no text)'), m.cut ? h('p', { class: 'crm-muted' }, 'The rest is in Gmail.') : null, m.files.length ? h('p', { class: 'crm-muted' }, `Files, open them in Gmail: ${m.files.join(', ')}`) : null, h('cite', {}, m.queued ? 'You, saved here and not sent yet' : `${m.mine ? 'You' : m.from.name}, ${fmtDate(m.at)}`));
    const target = { key: `t:${t.id}`, thread: t, deal: d, to: t.reply.to, name: t.from.name, subject: t.reply.subject, known: Boolean(t.company_id) || t.messages.some((m) => m.mine), turn: t.turn };
    return [title(t.company_id ? companyName(t.company_id) : t.from.name, t.subject), said(), sample(),
      warn.length ? h('ul', { class: 'stu-auto' }, warn.map((w) => h('li', { class: 'is-bad' }, w))) : null,
      older.length ? h('details', { class: 'stu-recent' }, h('summary', {}, older.length === 1 ? 'One earlier email' : `${older.length} earlier emails`), older.map(say)) : null, say(last),
      d ? price(d.quoted, floorFor(d.package, store.state.rateCard), standard(d)) : null, ...composer(target, { risky: warn.length > 0 }),
      acts(t.turn === 'you' ? press('No answer needed', () => finish(t), { key: 'N' }) : null, d ? press('Open the deal', () => openDeal(d)) : t.company_id ? press('Open the company', () => openCompany(store.byId.companies.get(t.company_id))) : null, press('All emails', () => { session.thread = null; session.said = ''; render(true); }))];
  }
  async function finish(t) {
    try { await request('POST', 'mail/done', { thread: t.id, message: t.last }); } catch (err) { toastError(err); return; }
    const row = box.mail.threads.find((x) => x.id === t.id); if (row) row.turn = 'done'; open.delete(t.id); onward('Put away.');
  }
  // Straight on to whoever waits next
  function onward(words) { const next = waitingMail()[0]; session.thread = next ? next.id : null; session.said = next ? `${words} Next up:` : words; render(true); }

  const card = (d) => live(store.state.rateCard).find((r) => d && r.package === d.package) || live(store.state.rateCard).find((r) => r.package === 'Integration') || null;
  const standard = (d) => { const c = d && d.package ? live(store.state.rateCard).find((r) => r.package === d.package) : null; return c ? c.standard : null; };
  const smaller = (d) => { const c = card(d); return c ? live(store.state.rateCard).filter((r) => r.standard != null && r !== c && r.standard < c.standard).sort((a, b) => b.standard - a.standard)[0] : null; };

  // --- Moves: what an answer can do. Claude writes them; without Claude these are the starting lines ---
  function moves(x) {
    const d = x.deal; const std = standard(d); const now = d ? d.final ?? d.quoted : null; const good = now != null && std != null && now >= std; const small = d ? smaller(d) : null; const what = d && d.package ? `the ${d.package.toLowerCase()}` : 'the work'; const out = [];
    const add = (id, name, text) => out.push({ id, name, text });
    const lock = now != null ? ['lock', `Lock in ${fmtMoney(now)}`, `Great, so we’re agreed: ${what} for ${fmtMoney(now)}${d.publish_date ? `, going up on ${fmtDate(d.publish_date, { year: true })}` : ''}.\n\nCould you reply to confirm the price? I’ll start as soon as I have that.`] : null;
    if (d && !d.pitched_on && !x.thread) add('pitch', 'Pitch them');
    if (x.thread && x.turn === 'you') add('answer', 'Answer what they asked');
    if (good) add(...lock);
    if (std != null && !good) add('hold', `Hold at ${fmtMoney(std)}`, `Thanks for getting back to me. My price for ${what} is ${fmtMoney(std)}, and that covers everything we talked about.\n\nIf that works for you, I’ll hold the date and send over the next steps.`);
    if (std != null && now != null && !good) add('counter', 'Counter with a number');
    if (small && !good) add('trim', 'Cut the work, not the price', `Thanks for being open about the budget. I’d rather make the work smaller than rush it, so how about ${small.package.toLowerCase()} for ${fmtMoney(small.standard)} instead?\n\nIt still reaches the same viewers, and we can do the bigger one next time.`);
    if (d && d.pitched_on && (x.turn === 'them' || !x.thread)) add('follow', 'Follow up', 'One thought on timing: the slot is still open, and I’d like to give it to someone who fits the video.\n\nIs it still of interest, or should I check back in a few months?');
    add('ask', 'Ask what they need first', 'Before we settle the price, what does this need to do for you? A date, a goal, and anything that has to be shown would help me suggest the right thing.');
    add('rights', 'Price the ad rights apart', 'We can talk about using the clip in your ads. My price covers the video itself, so ad use is separate and depends on where it runs and for how long.\n\nCould you send me both? I’ll come back with a number.');
    if (lock && !good) add(...lock);
    add('pass', 'Say no kindly', 'Thanks for thinking of me. I’m going to pass on this one, because it isn’t the right fit for my viewers.\n\nI hope it goes well.');
    return out;
  }
  const state = (x) => { if (!drafts.has(x.key)) drafts.set(x.key, { text: '', move: null, busy: false, more: false, tell: '', id: null }); return drafts.get(x.key); };
  const claude = () => Boolean(box.claude && box.claude.on && !net.off);

  function composer(x, { risky = false } = {}) {
    const s = state(x); const list = moves(x).filter((m) => claude() || m.text).sort((a, b) => (risky ? (b.id === 'pass') - (a.id === 'pass') : 0));
    if (s.sending) return [h('div', { class: 'stu-sheet stu-sending stu-here' }, h('p', {}, h('b', {}, `Sending to ${x.to}`)), h('span', { class: 'stu-bar' }, bar(s)), acts(press('Take it back', () => stopSend(s), { main: true, key: 'U' })))];
    if (s.plan) return planCard(x, s);
    if (s.text || s.busy || s.wrote) return editor(x, s);
    const shown = s.more ? list : list.slice(0, 5);
    const tell = h('input', { type: 'text', value: s.tell, maxlength: 1000, placeholder: 'Or tell Claude what to say', 'aria-label': 'Tell Claude what to say', oninput: (e) => { s.tell = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter' && s.tell.trim()) { e.preventDefault(); write(x, 'own', { say: s.tell }); } } });
    return [risky ? h('p', { class: 'stu-hint is-pass' }, 'I’d leave this one alone, or say no.') : null,
      s.counter ? counter(x, s) : h('div', { class: 'stu-jobs is-tight stu-moves' }, shown.map((m, i) => press(m.name, () => (m.id === 'counter' ? (s.counter = suggest(x), render(true)) : write(x, m.id, { text: m.text })), { key: String(i + 1), main: !i && !risky })), list.length > shown.length ? press('More moves', () => { s.more = true; render(); }, { key: 'M' }) : null),
      claude() ? tell : null, acts(claude() ? press('Plan it with Claude', () => plan(x), { key: 'L' }) : null, press('Write it myself', () => { s.text = `Hi ${first(x.name)},\n\n\n\nJared`; s.move = 'mine'; render(true); }, { key: 'W' }),
        !claude() && x.deal && !net.off ? press('Write it in the Claude app', () => viaApp(x, s), { small: 'Uses your own plan' }) : null), cost()];
  }
  const suggest = (x) => { const std = standard(x.deal), now = x.deal ? x.deal.final ?? x.deal.quoted : null; const floor = floorFor(x.deal && x.deal.package, store.state.rateCard) || 0; return Math.max(floor, Math.round(((std + now) / 2) / 25) * 25); };
  function counter(x, s) {
    const n = h('input', { type: 'number', min: 1, max: 100000, step: 5, value: s.counter, 'aria-label': 'Your counter offer in dollars', oninput: (e) => { s.counter = e.target.value; } });
    return h('div', { class: 'stu-counter stu-here' }, h('label', {}, 'Counter at $', n), acts(press('Write it', () => { const amount = Number(s.counter); if (amount > 0) { s.counter = null; write(x, 'counter', { amount }); } }, { main: true, key: '1' }), press('Back', () => { s.counter = null; render(true); })));
  }

  async function write(x, move, { say = '', amount = null, text = '', keep = false } = {}) {
    const s = state(x); if (s.busy) return; const before = s.text;
    if (!claude()) { s.text = `Hi ${first(x.name)},\n\n${text}\n\nJared`; s.move = move; render(true); return; }
    s.busy = true; s.move = keep ? s.move : move; s.error = ''; s.stop = new AbortController(); if (!keep) s.text = ''; render(true); ui.think(true);
    try {
      const out = await stream('claude/write', { thread: x.thread ? x.thread.id : undefined, deal_id: x.deal ? x.deal.id : undefined, move: s.move === 'mine' ? 'own' : s.move, say, amount: amount ?? undefined, draft: keep ? before : undefined }, (t) => { s.text = t; if (s.el && s.el.isConnected) { s.el.value = t; s.el.scrollTop = s.el.scrollHeight; } }, s.stop.signal);
      s.text = out.text; s.wrote = true; s.amount = amount ?? s.amount; spend(out.dollars); if (out.cut) s.error = 'It was cut off at the end. Check the last line.';
    } catch (err) { if (s.stop.signal.aborted) { if (keep) s.text = before; } else { s.text = keep ? before : ''; s.error = ''; toastError(err); } }
    s.busy = false; ui.think(false); if (ui.alive()) render(true);
  }

  function editor(x, s) {
    const checks = h('ul', { class: 'stu-auto', 'aria-live': 'polite' }); const go1 = {}; const std = standard(x.deal);
    const look = () => { const list = s.busy ? [] : preflight(s.text, { floor: floorFor(x.deal && x.deal.package, store.state.rateCard), price: std, offer: x.deal ? x.deal.quoted : null, move: s.move, to: x.to, known: x.known }); checks.replaceChildren(...list.map((c) => h('li', { class: `is-${c.state}` }, c.text))); if (go1.el) go1.el.disabled = s.busy || !s.text.trim() || list.some((c) => c.text.startsWith('Fill in') || c.text.startsWith('No address')); };
    s.el = h('textarea', { rows: 10, 'aria-label': 'Your email', readonly: s.busy, oninput: (e) => { s.text = e.target.value; look(); }, onkeydown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && go1.el && !go1.el.disabled) { e.preventDefault(); go1.el.click(); } } }); s.el.value = s.text;
    const tweak = h('input', { type: 'text', maxlength: 1000, placeholder: 'Change something: “mention March”', 'aria-label': 'What should Claude change?', onkeydown: (e) => { if (e.key === 'Enter' && e.target.value.trim()) { e.preventDefault(); write(x, s.move, { say: e.target.value, keep: true }); } } });
    const inGmail = !(box.mail && box.mail.connected); const mail = x.thread || !inGmail;
    go1.el = !mail && net.off ? press('Save it for later', () => setAside(x, s), { main: true, small: 'It opens in Gmail when you’re back' }) : mail ? press('Send', () => startSend(x, s), { main: true, small: net.off ? 'Goes out when you’re back online' : null }) : press('Open in Gmail', () => window.open(gmailComposeUrl({ to: x.to, subject: x.subject, body: s.text }), '_blank', 'noopener'), { main: true, small: 'You press Send there' }); go1.el.append(h('kbd', {}, /Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘↵' : 'Ctrl ↵')); go1.el.dataset.send = '1';
    look();
    return [h('p', { class: 'stu-sub stu-here' }, s.busy ? 'Claude is writing…' : `To ${x.to || 'nobody yet'}`), x.thread && x.thread.reply.also.length ? h('p', { class: 'crm-muted' }, `Goes to ${first(x.name)} alone. Also on theirs: ${x.thread.reply.also.join(', ')}`) : null, s.el, s.error ? h('p', { class: 'stu-hint is-maybe' }, s.error) : null, checks,
      s.busy ? acts(press('Stop', () => s.stop.abort(), { key: 'S' })) : [claude() ? [h('div', { class: 'stu-tweaks' }, ['Shorter', 'Warmer', 'Firmer'].map((w) => press(w, () => write(x, s.move, { say: `Make it ${w.toLowerCase()}.`, keep: true })))), tweak] : null,
        acts(go1.el, press('Start over', () => { drafts.delete(x.key); render(true); }), press('Copy', async () => { try { await navigator.clipboard.writeText(s.text); toast('Copied', { kind: 'ok', ms: 1500 }); } catch { s.el.select(); } }))], cost()];
  }

  // --- Sending: a few seconds to take it back, then once ---
  function bar(s) { const i = h('i'); const left = Math.max(0, s.sending - Date.now()); i.style.width = `${(left / (HOLD_S * 1000)) * 100}%`; i.style.transition = `width ${left}ms linear`; requestAnimationFrame(() => requestAnimationFrame(() => { i.style.width = '0%'; })); return i; }
  const leaving = (e) => { e.preventDefault(); };
  function startSend(x, s) {
    s.id = s.id && s.idText === s.text ? s.id : crypto.randomUUID(); s.idText = s.text; s.sending = Date.now() + HOLD_S * 1000; window.addEventListener('beforeunload', leaving);
    s.timer = setTimeout(() => deliver(x, s), HOLD_S * 1000); render(true);
  }
  function stopSend(s) { clearTimeout(s.timer); s.sending = null; window.removeEventListener('beforeunload', leaving); render(true); }
  async function setAside(x, s) {
    try { await request('POST', 'mail/later', { key: crypto.randomUUID(), to: x.to, subject: x.subject, text: s.text, deal_id: x.deal.id }); } catch (err) { toastError(err); return; }
    drafts.delete(x.key); session.call = null; session.said = 'Saved here. When you’re back online it’s checked, then you open it in Gmail.'; render(true);
  }
  // From the Outbox: his words back in the box, under the conversation as it is now
  function draft(i) {
    const key = i.thread ? `t:${i.thread}` : `d:${i.deal_id}`; const s = state({ key }); Object.assign(s, { text: i.text, move: 'mine', plan: null, sending: null, id: null });
    if (i.thread) { open.delete(i.thread); go('mail'); pick(i.thread); } else { go('phone'); session.call = i.deal_id; render(true); }
  }
  async function deliver(x, s) {
    window.removeEventListener('beforeunload', leaving); let res;
    try {
      res = await request('POST', 'mail/send', { key: s.id, to: x.to, subject: x.subject, text: s.text, ...(x.thread ? { thread: x.thread.id, last: x.thread.last } : { deal_id: x.deal.id }) });
    } catch (err) { s.sending = null; toastError(err); if (x.thread) open.delete(x.thread.id); if (ui.alive()) render(true); return; }
    drafts.delete(x.key); run += 1; const kept = res && res.queued; const done = kept ? 'Saved.' : 'Sent.'; if (!kept) ui.fly(); toast(kept ? 'Saved. It goes out when you’re back online, if nothing has changed.' : `Sent to ${first(x.name)}`, { kind: 'ok', ms: kept ? 5000 : 2500 });
    if (x.thread) { const row = box.mail.threads.find((t) => t.id === x.thread.id); if (row) row.turn = 'them'; open.delete(x.thread.id); }
    if (!ui.alive()) return;
    const here = (x.thread && session.thread === x.thread.id) || (!x.thread && session.call === (x.deal && x.deal.id));
    if (here && x.thread) onward(run > 1 ? `${done} ${run} in a row.` : done); else if (here) { session.call = null; session.said = done; render(true); }
    ui.reload();
    if (box.mail.pretend && !kept) setTimeout(async () => { await load(); if (ui.alive()) render(); }, 17000);
  }

  // --- Planning a deal ---
  async function plan(x) {
    const s = state(x); s.plan = { busy: true }; render(true); ui.think(true);
    try { s.plan = await request('POST', 'claude/plan', { thread: x.thread ? x.thread.id : undefined, deal_id: x.deal ? x.deal.id : undefined }); spend(s.plan.dollars); } catch (err) { s.plan = null; toastError(err); }
    ui.think(false); if (ui.alive()) render(true);
  }
  function planCard(x, s) {
    const p = s.plan; if (p.busy) return [h('p', { class: 'stu-sub stu-here' }, 'Claude is thinking it through…')];
    const list = (name, items, kind) => (items.length ? [h('h3', {}, name), h('ul', { class: 'stu-auto' }, items.map((t) => h('li', { class: `is-${kind}` }, t)))] : null);
    return [h('div', { class: 'stu-found stu-here' }, h('h3', {}, 'The plan'), h('p', {}, p.read), p.open_at != null ? h('p', {}, h('b', {}, `Ask for ${fmtMoney(p.open_at)}`), p.aim_for != null && p.aim_for !== p.open_at ? `, and ${fmtMoney(p.aim_for)} is a good result. ` : '. ', p.numbers_why) : null, list('What they want', p.they_want, 'none'), list('On your side', p.your_edge, 'good'), list('Watch out for', p.watch, 'warn')),
      h('div', { class: 'stu-jobs' }, p.moves.slice(0, 3).map((m, i) => press(m.name, () => { s.plan = null; write(x, m.move === 'counter' && p.open_at == null ? 'own' : m.move, { say: m.say, amount: m.move === 'counter' ? p.open_at : null }); }, { key: String(i + 1), main: !i, small: m.why }))), acts(press('Back to the moves', () => { s.plan = null; render(true); })), cost()];
  }

  // --- The Claude app, on his own plan: the desk notes what he wants, and the words come back here ---
  async function viaApp(x, s) {
    window.open(`https://claude.ai/new?${new URLSearchParams({ q: 'Use my Sponsor Desk connector: get my open draft requests, read the email each one answers in Gmail, write it the way I write, save it as a Gmail draft without sending, then complete the request with the text so it shows in my studio.' })}`, '_blank', 'noopener');
    try { s.asked = (await request('POST', 'drafts', { kind: 'reply', deal_id: x.deal.id, thread: x.thread ? x.thread.id : undefined, notes: s.tell || `Write ${WROTE[moves(x)[0].id]}.` })).id; } catch (err) { toastError(err); return; }
    session.said = 'Send the message in Claude, then come back. The draft shows up here.'; render(true);
    const until = Date.now() + 10 * 60000;
    const look = async () => {
      if (!ui.alive() || !s.asked || Date.now() > until) return;
      const mine = (await request('GET', 'drafts').catch(() => [])).find((r) => r.id === s.asked);
      if (mine && mine.status !== 'open') { s.asked = null; if (mine.body && !s.text) { s.text = mine.body; s.move = 'mine'; session.said = ''; render(true); } return; }
      setTimeout(look, 8000);
    };
    setTimeout(look, 12000);
  }

  // --- Ask Claude about the desk ---
  const talk = [];
  function askCard() {
    const c = box.claude;
    if (!c) return [title('Ask Claude'), h('p', { class: 'crm-muted' }, 'Loading…')];
    if (c.away || net.off) return [title('Claude needs a connection', 'You’re offline right now.'), h('p', {}, 'Starting lines and everything else still work. Claude is back when you are.')];
    if (!c.on) return [title('Claude can sit at this desk', 'Drafts in seconds, plans for a deal, and answers about your numbers.'), h('p', {}, 'It isn’t switched on yet. It needs an API key, which is billed by use and apart from your Claude plan.'), h('p', { class: 'crm-muted' }, 'Until then, “Write it in the Claude app” on any deal uses your own plan.')];
    const busy = talk.length && talk[talk.length - 1].busy;
    const ask = async (q) => {
      if (busy || !q.trim()) return; const x = { q: q.trim(), a: '', busy: true }; const before = talk.filter((t) => t.a).slice(-3).map(({ q: a1, a }) => ({ q: a1, a })); talk.push(x); session.ask = ''; render(true); ui.think(true);
      try { const out = await stream('claude/ask', { question: x.q, before }, (t) => { x.a = t; if (x.el && x.el.isConnected) x.el.textContent = t; }); x.a = out.text; spend(out.dollars); } catch (err) { if (!x.a) talk.pop(); toastError(err); }
      x.busy = false; ui.think(false); if (ui.alive()) render(true);
    };
    const field = h('input', { type: 'text', value: session.ask || '', maxlength: 1500, placeholder: 'Ask about your deals or numbers', 'aria-label': 'Ask Claude', oninput: (e) => { session.ask = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); ask(e.target.value); } } });
    const quick = ['What should I do first tonight?', 'Who should get my next open slot?', 'Which deal is worth pushing?'];
    return [title('Ask Claude', 'It knows your deals, prices and videos. It can’t change or send anything.'), sample(),
      talk.slice(-4).map((x) => h('div', { class: 'stu-talk' }, h('p', {}, h('b', {}, x.q)), x.el = h('div', { class: 'stu-words', 'aria-live': 'polite' }, x.a || 'Thinking…'))),
      field, busy ? null : h('div', { class: 'stu-jobs is-tight' }, quick.map((q, i) => press(q, () => ask(q), { key: String(i + 1) }))), cost()];
  }

  // The phone: the same moves for a deal, with or without an email to answer
  function dealCard(d, mailed) {
    const who = live(store.state.contacts).find((c) => c.id === d.contact_id) || live(store.state.contacts).find((c) => c.company_id === d.company_id && c.email) || {};
    const subject = mailed && mailed.subject ? `Re: ${mailed.subject.replace(/^(re:\s*)+/i, '')}` : `${companyName(d.company_id)} and まだまだJared`;
    return [title(companyName(d.company_id), dealTitle(d) === companyName(d.company_id) ? d.stage : dealTitle(d).split(' · ')[1]), said(),
      mailed ? h('blockquote', { class: 'stu-say' }, mailed.snippet || mailed.subject, h('cite', {}, `${mailed.email_from || 'Them'}, ${fmtDate(mailed.occurred_at)}`)) : d.next_action ? h('p', {}, d.next_action) : null,
      price(d.quoted, floorFor(d.package, store.state.rateCard), standard(d)), ...composer({ key: `d:${d.id}`, thread: null, deal: d, to: who.email || '', name: who.name, subject, known: Boolean(d.pitched_on), turn: 'you' }),
      acts(press('Update the deal', () => openDeal(d)), press('All calls', () => { session.call = null; render(true); }))];
  }
  return { load, listCard, askCard, dealCard, pick, draft, note, forDeal: (d) => waitingMail().find((t) => t.deal_id === d.id) || null, link };
}
