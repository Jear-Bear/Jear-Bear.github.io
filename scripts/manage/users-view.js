// users-view.js — the Users tab: everyone with an account on the site, whether they support
// the site or not, and what each one uses. The numbers come from users.js, the accounts from GET /api/plus
// (workers/sponsor-crm/src/plus.js). Supporting is the second half: money, Stripe, the old
// Crossword+ subscriptions, and the funnel.

import { h, fmtDate } from './dom.js';
import { request } from './api.js';
import { button, busy, toast, openPanel, closePanel, panelOpen } from './ui.js';
import { num, compact, section, s, niceMax, tile, barList } from './parts.js?v=1';
import { PLANS, ACTIVE_DAYS, planOf, dayOf, summarizeUsers, filterUsers } from './users.js?v=2';

const PAGE = 50;                      // rows drawn at a time, so a long list stays quick
const list = { q: '', plan: 'all', shown: PAGE };
const RANGES = [[7, '7 days'], [28, '28 days'], [90, '90 days'], [365, '12 months']];
let range = 28;
let cache = null;                     // what was last loaded, so coming back to the tab isn't blank

const part = (title, ...kids) => h('section', { class: 'crm-part' }, h('h3', { class: 'crm-part-title' }, title), ...kids);
const day = (at) => (at ? fmtDate(dayOf(at), { year: dayOf(at).slice(0, 4) !== dayOf(Date.now()).slice(0, 4) }) : '');
const usd = (cents) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
const profileUrl = (u) => `https://www.jareddesu.com/tools/profile/?id=${u.profile.id}`;

// --- Sign-ups per week --------------------------------------------------------------------------
function weekChart(weeks) {
  const frame = h('div', { class: 'crm-chart-frame is-small' });
  const draw = () => {
    const W = Math.max(280, frame.clientWidth || 640), H = 160;
    const pad = { l: 8, r: 8, t: 20, b: 24 };
    const step = (W - pad.l - pad.r) / weeks.length, bw = Math.min(40, step * 0.62), ih = H - pad.t - pad.b;
    const max = Math.max(1, ...weeks.map((w) => w.n));
    const x = (i) => pad.l + step * i + step / 2, y = (v) => pad.t + ih - (v / max) * ih;
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': `New users per week: ${weeks.map((w) => `${fmtDate(w.week)} ${w.n}`).join(', ')}` });
    svg.append(s('line', { x1: pad.l, x2: W - pad.r, y1: y(0), y2: y(0), class: 'chart-gridline' }));
    const every = Math.ceil(weeks.length / (W < 520 ? 4 : 12));
    weeks.forEach((w, i) => {
      if (w.n) svg.append(s('rect', { x: x(i) - bw / 2, y: y(w.n), width: bw, height: y(0) - y(w.n), class: `crm-bar-views${w.now ? ' is-now' : ''}` },
        s('title', {}, `Week of ${fmtDate(w.week, { year: true })}: ${num.format(w.n)} new`)));
      svg.append(s('text', { x: x(i), y: y(w.n) - 5, 'text-anchor': 'middle', class: 'chart-axis' }, compact.format(w.n)));
      if ((weeks.length - 1 - i) % every === 0) svg.append(s('text', { x: x(i), y: H - 6, 'text-anchor': 'middle', class: 'chart-axis' }, fmtDate(w.week)));
    });
    frame.replaceChildren(svg);
  };
  requestAnimationFrame(draw);
  let last = 0;
  new ResizeObserver(() => { const w = frame.clientWidth; if (Math.abs(w - last) > 8) { last = w; draw(); } }).observe(frame);
  return h('div', { class: 'crm-chart' }, frame);
}

// --- One person -----------------------------------------------------------------------------------
const planText = { month: 'Monthly', once: 'One time', given: 'Given by you', old: 'Old Crossword+', none: 'No', invited: 'Given by you' };
// The short answer in the list, and the whole one on their panel
const supportShort = (u) => (u.revoked ? 'Turned off' : planOf(u) === 'month' && u.sub.amount ? `${usd(u.sub.amount)} a month` : planText[planOf(u)]);
function supportLong(u) {
  const s = u.sub, out = [];
  if (u.revoked) out.push('Turned off by you');
  if (s && s.live) out.push(`${s.old ? 'Old Crossword+ subscription' : 'Every month'}${s.amount ? `, ${usd(s.amount)}${s.old && s.plan === 'year' ? ' a year' : ' a month'}` : s.old && s.plan ? `, ${s.plan}ly` : ''}${s.status === 'past_due' ? ', last payment failed' : ''}${s.period_end ? `, ${s.ends ? 'ends' : 'renews'} ${day(s.period_end)}` : ''}`);
  if (u.once && u.once.n) out.push(`${usd(u.once.total)} one time${u.once.n > 1 ? `, in ${u.once.n} payments` : ''}`);
  if (u.granted) out.push(`Made a supporter by you${u.grant_note ? `: ${u.grant_note}` : ''}`);
  if (s && !s.live) out.push(`${s.old ? 'Had Crossword+' : 'Used to support monthly'}${s.period_end ? `, until ${day(s.period_end)}` : ''}`);
  if (u.supporter && u.since) out.push(`No ads since ${day(u.since)}`);
  return out.join('. ') || 'No';
}
const signsIn = (u) => (u.google ? 'Google' : u.last_login ? 'Email' : '');
const boards = (u) => [u.board_name ? `Site, as ${u.board_name}` : null, u.discord_board ? 'Discord' : null].filter(Boolean);

function openUser(u, reload) {
  // Every action closes the panel or draws it again with what's true now
  const act = (label, body, done) => button(label, async (ev) => {
    await busy(ev.currentTarget, () => request('PATCH', `plus/${u.id}`, body));
    toast(done, { kind: 'ok', ms: 2500 });
    const fresh = (await reload()).find((x) => x.id === u.id);
    if (!panelOpen()) return;
    if (fresh) openUser(fresh, reload); else closePanel();
  }, { kind: 'chip' });
  const row = (label, value) => [h('dt', {}, label), h('dd', {}, value)];
  const on = boards(u);
  openPanel({
    label: 'User', title: u.name || u.email, subtitle: u.name ? u.email : null,
    body: h('div', {},
      h('dl', { class: 'crm-user-facts' },
        row(u.last_login ? 'Joined' : 'Invited', day(u.created_at)),
        row('Signs in with', u.last_login ? (u.google ? 'Google' : 'An email link or code') : 'Hasn’t signed in yet'),
        u.last_login ? row('Last sign-in', day(u.last_login)) : null,
        u.active_at ? row('Last active', day(u.active_at)) : null,
        row('Supporting', supportLong(u)),
        row('Discord', u.discord ? 'Linked' : 'Not linked'),
        row('Leaderboards', on.length ? `${on.join(' and ')}${u.board_hidden ? ' (hidden by you)' : ''}` : 'Not on them'),
        u.profile ? row('Profile', u.profile.on ? h('a', { href: profileUrl(u), target: '_blank', rel: 'noopener' }, `${u.profile.name || 'Open it'}`) : 'Made one, turned off') : null),
      h('h3', { class: 'crm-subhead' }, 'Actions'),
      h('div', { class: 'crm-chip-row' },
        u.granted && !u.revoked ? act('Stop making them a supporter', { granted: false }, 'Done') : null,
        act(u.revoked ? 'Turn their perks back on' : 'Turn their perks off', { revoked: !u.revoked }, u.revoked ? 'Turned back on' : 'Turned off'),
        act('Sign out everywhere', { signOut: true }, 'Signed out everywhere'),
        u.board_name || u.profile ? act(u.board_hidden ? 'Show on leaderboard and profile' : 'Hide from leaderboard and profile', { boardHidden: !u.board_hidden }, u.board_hidden ? 'Showing again' : 'Hidden') : null,
        button('Delete', async (ev) => {
          if (!window.confirm(`Delete ${u.email}? Their account and saved progress go for good. (They can still sign in again later as a new account.)`)) return;
          await busy(ev.currentTarget, () => request('DELETE', `plus/${u.id}`));
          toast('Deleted', { kind: 'ok', ms: 2000 });
          closePanel();
          reload();
        }, { kind: 'chip' })),
      h('p', { class: 'crm-method' }, 'Turning perks off brings ads back for them and hides their profile extras. It doesn’t cancel or refund anything; do that in Stripe. Delete removes the account and its saved progress; one with a live subscription has to be cancelled in Stripe first.')),
  });
}

function reportedSection(users, reload) {
  const reported = users.filter((u) => u.profile && (u.profile.reports || u.profile.held));
  if (!reported.length) return null;
  const act = (u, label, body) => button(label, async (ev) => { await busy(ev.currentTarget, () => request('PATCH', `plus/${u.id}`, body)); reload(); }, { kind: 'chip' });
  return section('Reported profiles', h('ul', { class: 'crm-reports' }, reported.map((u) => h('li', {},
    h('a', { href: profileUrl(u), target: '_blank', rel: 'noopener' }, u.profile.name),
    h('span', { class: 'crm-muted' }, ` · ${u.profile.reports} ${u.profile.reports === 1 ? 'person' : 'people'}: ${u.profile.reasons || 'other'}${u.profile.held ? ' · pictures hidden for now' : ''} `),
    act(u, 'It’s fine', { profile: 'ok' }),
    act(u, 'Clear pictures and words', { profile: 'clear' }),
    act(u, u.board_hidden ? 'Unhide' : 'Hide', { boardHidden: !u.board_hidden })))));
}

// --- Everyone ---------------------------------------------------------------------------------------
function everyone(users, sum, reload) {
  const rows = h('div', { class: 'crm-rows' });
  const more = h('div', { class: 'crm-row-actions' });
  const count = h('p', { class: 'crm-note is-muted', 'aria-live': 'polite' });
  const picks = h('div', { class: 'crm-chip-row crm-picks', role: 'group', 'aria-label': 'Show' });
  const draw = () => {
    const found = filterUsers(users, list);
    const flag = (t) => h('span', { class: 'crm-vstatus' }, t);
    rows.replaceChildren(...(found.length ? [
      h('div', { class: 'crm-row is-head is-user', 'aria-hidden': 'true' }, ['Person', 'Supporting', 'Signs in with', 'Last sign-in', 'Joined', ''].map((t) => h('span', {}, t))),
      ...found.slice(0, list.shown).map((u) => h('button', { type: 'button', class: 'crm-row is-user', onclick: () => openUser(u, reload) },
        h('span', { class: 'crm-row-main' }, h('strong', {}, u.email), u.name || u.board_name ? h('span', { class: 'crm-muted' }, u.name || u.board_name) : null),
        h('span', { class: 'crm-plan', dataset: { plan: u.revoked ? 'off' : planOf(u) } }, supportShort(u)),
        h('span', { dataset: { label: 'Signs in with ' } }, signsIn(u)),
        h('span', { dataset: { label: 'Last sign-in ' } }, u.last_login ? day(u.last_login) : 'Not yet'),
        h('span', { dataset: { label: 'Joined ' } }, day(u.created_at)),
        h('span', { class: 'crm-flags' }, u.discord ? flag('Discord') : null, u.board_name || u.discord_board ? flag('Leaderboard') : null))),
    ] : [h('div', { class: 'crm-empty' }, h('p', {}, users.length ? 'No one matches.' : 'No accounts yet.'))]));
    const left = found.length - list.shown;
    more.replaceChildren(...(left > 0 ? [button(`Show ${num.format(Math.min(PAGE, left))} more`, () => { list.shown += PAGE; draw(); }), button(`Show all ${num.format(found.length)}`, () => { list.shown = found.length; draw(); }, { kind: 'chip' })] : []));
    count.textContent = list.q ? `${num.format(found.length)} found` : '';
    count.hidden = !list.q;
    picks.replaceChildren(...PLANS.filter(([id]) => id !== 'invited' || sum.invited).map(([id, label]) => h('button', {
      type: 'button', class: ['crm-btn', 'is-chip', list.plan === id && 'is-on'], 'aria-pressed': String(list.plan === id),
      onclick: () => { list.plan = id; list.shown = PAGE; draw(); const b = picks.querySelector('.is-on'); if (b) b.focus(); },
    }, `${label} `, h('span', { class: 'crm-pick-n' }, num.format(sum.plans[id])))));
  };
  draw();
  const search = h('input', { type: 'search', class: 'crm-search', placeholder: 'Search by email or name', 'aria-label': 'Search users', value: list.q, dataset: { search: '' }, oninput: (e) => { list.q = e.target.value; list.shown = PAGE; draw(); } });
  return section('Everyone', h('div', { class: 'crm-toolbar' }, search), picks, count, rows, more);
}

// --- Supporting the site ------------------------------------------------------------------------------
// People sign in, then pay any amount from $3 on Stripe, once or every month (/support/). "Connect
// Stripe" sets up the product, the page for receipts and cancelling, and the webhook (safe to press again).
const FUNNEL_STEPS = {
  visit: ['Visited the crossword', 'browsers a day, summed', null, 'visits'],
  solve: ['Finished a puzzle', '', null, 'visits'],
  account: ['Made an account', 'first sign-in, anywhere on the site', 'visit', 'visits'],
  offer: ['Opened the support page', '', 'visit', 'visits'],
  plan: ['Picked an amount', 'changed the amount, or one time to monthly', 'offer', 'support pages opened'],
  checkout: ['Opened the payment form', 'after signing in', 'offer', 'support pages opened'],
  paid: ['Paid', 'one time, or the first month', 'checkout', 'payment forms opened'],
};
function funnelSection(f, pick) {
  if (!f) return part('From visit to support', h('p', { class: 'crm-muted' }, 'Loading…'));
  if (f.error) return part('From visit to support', h('p', { class: 'crm-note is-error' }, `Couldn’t load the counts: ${f.error}`));
  const steps = f.steps || [];
  const count = Object.fromEntries(steps.map((s) => [s.event, s.n]));
  const pct = (a, b) => (b ? `${Math.round((a / b) * 1000) / 10}%` : '—');
  const about = (s) => FUNNEL_STEPS[s.event] || [s.event, '', null, 'visits'];
  return part(`From visit to support · last ${f.days} days`, pick,
    h('div', { class: 'crm-table-wrap' }, h('table', { class: 'crm-table is-compact crm-funnel' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Step'), h('th', {}, 'Count'), h('th', {}, 'Of the step it follows'))),
      h('tbody', {}, steps.map((s, i) => h('tr', {},
        h('td', {}, about(s)[0], about(s)[1] ? h('span', { class: 'crm-muted' }, ` · ${about(s)[1]}`) : null),
        h('td', {}, num.format(s.n)),
        h('td', {}, i ? [pct(s.n, count[about(s)[2] || 'visit'] || 0), h('span', { class: 'crm-muted' }, ` of ${about(s)[3]}`)] : '')))))),
    h('p', { class: 'crm-method' }, 'Counts only, nothing about who: a browser counts once a day for each step, and the rest come from sign-ins and Stripe. Before the support page existed, “Opened the support page” counted people who saw a Crossword+ offer and “Picked an amount” counted plans.'));
}

// Crossword+ was sold as a subscription until everything became free. This looks first, and only
// changes anything after its numbers have been confirmed
function oldPlans(m, sum, reload) {
  const old = (m.users || []).filter((u) => u.sub && u.sub.old && u.sub.live), going = old.filter((u) => !u.sub.ends);
  if (!old.length) return null;
  const stop = button('Stop the renewals', async () => {
    const x = await busy(stop, () => request('POST', 'plus/retire', {}));
    const people = `${x.renewing} ${x.renewing === 1 ? 'subscription' : 'subscriptions'}`;
    if (!window.confirm(`Stop ${people} from renewing (${x.month} monthly, ${x.year} yearly are running now)? Nobody is charged again, and each one ends when what they’ve paid for runs out${x.last ? `, the last on ${day(x.last)}` : ''}. Everyone who ever paid for Crossword+ sees no ads from now on. No emails are sent and nothing is refunded.`)) return;
    const r = await busy(stop, () => request('POST', 'plus/retire', { go: true }));
    toast(r.left ? `${r.stopped} stopped, ${r.left} left. Press it again.` : `Done. ${r.stopped} won’t renew.`, { kind: 'ok', ms: 5000 });
    reload();
  }, { kind: 'chip', disabled: !(m.stripe && m.stripe.key) || !going.length });
  return part('Old Crossword+ subscriptions',
    h('p', { class: 'crm-muted' }, going.length ? `${num.format(old.length)} still running, and ${num.format(going.length)} will renew. Everything they pay for is free now.` : `${num.format(old.length)} still running. None will renew.`),
    h('div', { class: 'crm-row-actions' }, stop));
}

function supportSection(m, sum, bonus, funnel, picker, reload) {
  const st = m.stripe || {};
  const connect = button(st.connected ? 'Reconnect Stripe' : 'Connect Stripe', async () => {
    const r = await busy(connect, () => request('POST', 'plus/stripe-setup'));
    toast(`Stripe connected (${r.mode} mode)`, { kind: 'ok', ms: 3000 });
    reload();
  }, { kind: st.connected ? 'chip' : 'primary', disabled: !st.key });
  // Read every subscription from Stripe again (in case a webhook was missed)
  const resync = button('Update from Stripe', async () => {
    const r = await busy(resync, async () => {
      let offset = 0; let checked = 0; let updated = 0;
      for (;;) {
        const x = await request('POST', 'plus/stripe-sync', { offset });
        checked += x.checked; updated += x.updated;
        if (x.next == null) break;
        offset = x.next;
      }
      return { checked, updated };
    });
    toast(`Checked ${r.checked} with Stripe · ${r.updated} with a subscription`, { kind: 'ok', ms: 3000 });
    reload();
  }, { kind: 'chip', disabled: !st.connected });
  const email = h('input', { type: 'email', placeholder: 'Email', 'aria-label': 'Email', maxlength: '254' });
  const note = h('input', { type: 'text', placeholder: 'Note (optional)', 'aria-label': 'Note', maxlength: '120' });
  const give = button('Make them a supporter', async () => {
    const r = await busy(give, () => request('POST', 'plus', { email: email.value.trim(), note: note.value.trim() }));
    toast(r.emailed ? 'Done, and they’ve been emailed. It works as soon as they sign in with that email.' : 'Done. It works as soon as they sign in with that email.', { kind: 'ok', ms: 4000 });
    email.value = ''; note.value = '';
    reload();
  }, { kind: 'chip' });
  const users = m.users || [], p = sum.plans, broken = bonus && !bonus.error ? bonus.count - bonus.readable : 0;
  return section('Supporting the site',
    h('div', { class: 'crm-tiles' },
      tile('Every month', num.format(p.month), sum.monthly ? `${usd(sum.monthly)} a month, before Stripe’s fees` : 'nobody yet'),
      tile('One time', num.format(sum.onceN), sum.once ? `payments, ${usd(sum.once)} in all, before fees` : 'payments'),
      tile('Given by you', num.format(users.filter((u) => u.granted && !u.revoked).length), 'no ads and the profile extras, for free'),
      tile('Opened the payment form, didn’t pay', num.format(users.filter((u) => u.checkout && !u.sub && !(u.once && u.once.n)).length), 'Stripe lists them as customers too')),
    broken ? h('p', { class: 'crm-note is-error' }, `${num.format(broken)} bonus ${broken === 1 ? 'puzzle' : 'puzzles'} won’t open on the site.`) : null,
    h('div', { class: 'crm-traffic-bar' },
      h('span', { class: st.connected ? 'crm-muted' : 'crm-note is-error' }, !st.key ? 'Stripe: add the STRIPE_SECRET_KEY GitHub secret, then run the deploy.' : st.connected ? `Stripe: connected (${st.mode} mode)` : `Stripe: key found (${st.mode} mode). The support page says “not open yet” until you press Connect Stripe.`),
      h('div', { class: 'crm-row-actions' }, connect, resync)),
    oldPlans(m, sum, reload),
    part('Make someone a supporter for free', h('div', { class: 'crm-toolbar crm-give' }, email, note, give)),
    funnelSection(funnel, picker));
}

// --- The Users tab ---------------------------------------------------------------------------------------
export function usersView(root) {
  // Redrawn while someone is typing in the search (the desk refreshes itself): keep the cursor there
  const typing = () => { const a = document.activeElement; return a && a.matches('.crm-search[data-search]') ? [a.selectionStart, a.selectionEnd] : null; };
  let data = cache;
  let error = null;
  const fail = (err) => ({ error: err.message });
  const loadUsers = async () => {
    data = { ...(data || {}), plus: await request('GET', 'plus') };
    cache = data; render();
    return data.plus.users;
  };
  const loadFunnel = async () => {
    const want = range, funnel = await request('GET', `plus/funnel?days=${want}`).catch(fail);
    if (want !== range) return;
    data = { ...(data || {}), funnel }; cache = data; render();
  };
  const load = async () => {
    try {
      const [plus, bonus, funnel] = await Promise.all([request('GET', 'plus'), request('GET', 'crossword-bonus').catch(fail), request('GET', `plus/funnel?days=${range}`).catch(fail)]);
      data = { plus, bonus, funnel }; cache = data; error = null;
    } catch (err) { error = err; }
    render();
  };
  const render = () => {
    if (!/^#\/?users\b/.test(location.hash)) return;        // an answer that came back after they went to another tab
    const head = h('div', { class: 'crm-view-head' }, h('h1', { class: 'crm-view-title' }, 'Users', h('span', { class: 'crm-view-ja', lang: 'ja' }, '利用者')));
    if (error && !data) { root.replaceChildren(head, h('p', { class: 'crm-note is-error' }, `Couldn’t load the accounts: ${error.message}`), button('Try again', () => { error = null; render(); load(); })); return; }
    if (!data || !data.plus) { root.replaceChildren(head, h('p', { class: 'crm-muted' }, 'Loading…')); return; }
    const users = data.plus.users || [], sum = summarizeUsers(users), p = sum.plans;
    const picker = h('div', { class: 'crm-seg', role: 'group', 'aria-label': 'Period' },
      RANGES.map(([d, l]) => h('button', { type: 'button', class: ['crm-seg-btn', d === range && 'is-on'], 'aria-pressed': String(d === range), onclick: () => { range = d; loadFunnel(); } }, l)));
    const at = typing();
    root.replaceChildren(...[
      head,
      h('div', { class: 'crm-tiles' },
        tile('Users', num.format(sum.total), `have signed in at least once${sum.invited ? ` · ${num.format(sum.invited)} more invited` : ''}`),
        tile('New this week', num.format(sum.thisWeek), `since Monday · ${num.format(sum.lastWeek)} last week`),
        tile(`Active in the last ${ACTIVE_DAYS} days`, num.format(sum.active), 'signed in or saved progress'),
        tile('Supporters', num.format(sum.supporters), `${num.format(p.month)} monthly · ${num.format(p.once)} one time · ${num.format(p.given)} given by you`)),
      section('New users per week', weekChart(sum.weeks),
        h('p', { class: 'crm-method' }, 'Each week starts on Monday, and the faded bar is this week so far. “Active” is anyone who signed in, or whose progress was saved, in the last 30 days. People stay signed in for up to 90 days, so someone who only looked around isn’t counted.')),
      reportedSection(users, loadUsers),
      everyone(users, sum, loadUsers),
      supportSection(data.plus, sum, data.bonus, data.funnel, picker, loadUsers),
    ].filter(Boolean));
    if (at) { const el = root.querySelector('.crm-search[data-search]'); if (el) { el.focus({ preventScroll: true }); el.setSelectionRange(...at); } }
  };
  render();
  load();
  return render;
}
