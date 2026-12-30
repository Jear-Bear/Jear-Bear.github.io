// offline-rules.js: what can be done without a connection, and what has to hold before it's done for real.
// Pure functions, shared by the page (offline.js), the Worker (workers/sponsor-crm/src/offline.js) and
// staging's sample desk, so all three agree.
//
//   toItem   a request that couldn't be made → a saved change, with what the desk showed at that moment
//   fold     adds it to the saved ones: two changes to the same thing become one, a change taken back is gone
//   overlay  the desk's answers with the saved changes on top
//   look     back online: does it still hold? { state: ok | already | skip | changed, why, base, can }

import { validate, ENTITIES } from './schema.js';
import { brandKey, ITEMS } from './game.js';

export const OLD_MS = 3 * 86400000;                   // an email pressed longer ago than this asks again
const DEAL_FACTS = ['stage', 'quoted', 'final', 'publish_date'];
// address → [entity, the list in the desk's state]
export const TYPES = { companies: ['companies', 'companies'], contacts: ['contacts', 'contacts'], deals: ['deals', 'deals'], payments: ['payments', 'payments'], videos: ['videos', 'videos'], activities: ['activities', null], 'cal-items': ['cal_items', null] };
const STEP = { script: 'Script ready', filmed: 'Filmed', edited: 'Edited' };

const norm = (v) => (v === undefined || v === '' ? null : v);
export const same = (a, b) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));
const pickOf = (row, keys) => Object.fromEntries(keys.map((k) => [k, norm(row ? row[k] : null)]));
const find = (list, id) => (list || []).find((x) => x.id === id) || null;
const first = (name) => String(name || '').trim().split(/\s+/)[0];
const copy = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
export const dealFacts = (d) => (d ? { ...pickOf(d, DEAL_FACTS), archived: Boolean(d.archived) } : null);
const WORD = { stage: 'stage', quoted: 'offer', final: 'price', publish_date: 'date', archived: 'archive' };
const say = (v) => (v == null ? 'nothing' : v === true ? 'yes' : v === false ? 'no' : typeof v === 'number' ? String(v) : typeof v === 'string' ? v.slice(0, 60) : 'something else');

// --- A request → a saved change. null: it needs a connection --------------------------------------------------
// view: { state, game, review, mail, thread(id), calItem(id), occurrence(series, date) } as the desk shows them now
export function toItem(method, path, body, view, { key, at }) {
  const [a, b, c, d] = path.split('?')[0].split('/'); const s = view.state || {}; const x = body || {};
  const make = (kind, what, about, rest) => [{ key, at, kind, what, about: about || '', ...rest }];
  const nameOf = (id) => (find(s.companies, id) || {}).name || '';
  if (method === 'POST' && a === 'mail' && (b === 'send' || b === 'later')) {
    const t = x.thread ? view.thread(x.thread) : null; const deal = x.deal_id || (t && t.deal_id) || null; const dl = find(s.deals, deal);
    return [{ key: x.key || key, at, kind: b === 'send' ? 'mail' : 'gmail', what: `Email to ${first(t && t.from && t.from.name) || x.to}`, about: (t && nameOf(t.company_id)) || (dl && nameOf(dl.company_id)) || x.subject || '', to: x.to, subject: x.subject, text: x.text, thread: x.thread || null, last: x.last || null, deal_id: deal, base: dealFacts(dl) }];
  }
  if (method === 'POST' && a === 'mail' && b === 'done') { const t = view.thread(x.thread) || find((view.mail || {}).threads, x.thread); return x.undo ? null : make('put-away', 'No answer needed', t ? t.subject : '', { thread: x.thread, message: x.message }); }
  if (method === 'POST' && a === 'game') {
    if (b === 'step') { const v = find(s.videos, x.video_id); const done = x.done !== false; return make('step', done ? STEP[x.step] : `Not ${STEP[x.step].toLowerCase()} after all`, v ? v.title : '', { video_id: x.video_id, step: x.step, done, base: { done: ((view.game || {}).steps || []).includes(`${x.video_id}:${x.step}`) } }); }
    if (b === 'item') return make('item', 'For the room', (ITEMS.find((i) => i.id === x.id) || {}).name, { id: x.id });
    const brand = brandKey(x.name); const f = ((view.game || {}).files || []).find((q) => q.brand === brand) || null;
    if (b === 'vet') return make('vet', { keep: 'Good fit', maybe: 'Maybe', pass: 'Turned down' }[x.verdict] || 'Your notes', x.name, { brand, name: x.name, website: x.website || null, checks: clean(x.checks), notes: x.notes || null, verdict: x.verdict || null, base: vetFacts(f) });
    if (b === 'research') return make('research', x.cancel ? 'Stop the research' : 'Ask Claude to look into them', x.name, { brand, name: x.name, website: x.website || null, ask: x.ask || null, cancel: Boolean(x.cancel), base: { waiting: Boolean(f && f.waiting) } });
    return null;
  }
  if (method === 'POST' && a === 'proposals' && b === 'pass-batch') return (x.ids || []).flatMap((id, i) => toItem('POST', `proposals/${id}/pass`, {}, view, { key: `${key}-${i}`, at }));
  const pick = { proposals: ['proposal', { pass: true, dismiss: false }], ideas: ['idea', { keep: true, dismiss: false }], 'cal-items': ['task', { accept: true, dismiss: false }] }[a];
  if (method === 'POST' && pick && b && c && c in pick[1]) {
    const r = view.review || {}; const yes = pick[1][c]; const p = find(r[{ proposal: 'proposals', idea: 'ideas', task: 'suggestions' }[pick[0]]], b); const v = (p && p.proposed) || {};
    const name = p && (pick[0] === 'proposal' ? (v.company || {}).name || nameOf(p.company_id) : p.title);
    return make('decide', { proposal: yes ? 'Keep' : 'Turn down', idea: yes ? 'Add the idea' : 'Skip the idea', task: yes ? 'Add the task' : 'Skip the task' }[pick[0]], name, { of: pick[0], id: b, yes, values: x.values || null, reason: x.reason || null });
  }
  if (method === 'PUT' && a === 'cal-series' && c === 'occurrences' && d) { const now = view.occurrence(b, d); return make('occurrence', 'Change on your calendar', (now && now.title) || x.title || d, { id: b, date: d, data: copy(x), base: now ? pickOf(now, Object.keys(x)) : null }); }
  const type = TYPES[a]; if (!type) return null;
  const row = b ? (a === 'cal-items' ? view.calItem(b) : type[1] ? find(s[type[1]], b) : null) : null;
  const what = { companies: 'company', contacts: 'contact', deals: 'deal', payments: 'payment', videos: 'video', activities: 'note', 'cal-items': 'calendar item' }[a];
  const about = (r) => (r ? r.title || r.name || nameOf(r.company_id) || nameOf((find(s.deals, r.deal_id) || {}).company_id) || '' : '');
  if (method === 'PATCH' && b && !c && row) {
    if (!validate(type[0], x, { partial: true }).ok) throw Object.assign(new Error('Some fields need fixing'), { status: 400 });
    return make('edit', `Change the ${what}`, about(row), { type: a, id: b, data: copy(x), base: pickOf(row, Object.keys(x)) });
  }
  if (method === 'POST' && b && c === 'archive' && row && a !== 'cal-items') return make('archive', x.archived ? `Archive the ${what}` : `Bring back the ${what}`, about(row), { type: a, id: b, archived: Boolean(x.archived), base: { archived: Boolean(row.archived) } });
  if (method === 'POST' && !b) {
    const v = validate(type[0], x); if (!v.ok) throw Object.assign(new Error('Some fields need fixing'), { status: 400, details: v.errors });
    return make('new', `New ${what}`, about(x), { type: a, id: x.id || key, data: copy(x) });
  }
  return null;
}
const clean = (checks) => Object.fromEntries(Object.entries(checks || {}).filter(([, v]) => v));
const vetFacts = (f) => ({ verdict: norm(f && f.verdict), notes: norm(f && f.notes), checks: clean(f && f.checks) });

// --- Two changes to the same thing are one ----------------------------------------------------------------------
const targetOf = (i) => ({ step: `${i.video_id}:${i.step}`, edit: `${i.type}:${i.id}`, archive: `${i.type}:${i.id}`, occurrence: `${i.id}:${i.date}`, decide: i.id, vet: i.brand, research: i.brand, item: i.id, 'put-away': i.thread, new: i.id, mail: i.key, gmail: i.key }[i.kind]);
export function fold(saved, item) {
  // One that's waiting for him over there is settled by doing it again here, except where it may hold more than this one
  const out = saved.filter((i) => !(i.status === 'held' && i.kind === item.kind && targetOf(i) === targetOf(item) && !['edit', 'occurrence', 'new'].includes(i.kind)));
  if (item.kind === 'edit') { const n = out.findIndex((i) => i.kind === 'new' && i.id === item.id && i.status !== 'held'); if (n >= 0) { out[n] = { ...out[n], data: { ...out[n].data, ...item.data } }; return out; } }
  const at = out.findIndex((i) => i.status !== 'held' && i.kind === item.kind && targetOf(i) === targetOf(item)); if (at < 0) return [...out, item];
  const old = out[at]; const next = { ...item, key: old.key, base: old.base };
  if (item.kind === 'mail' || item.kind === 'gmail') { out[at] = item; return out; }
  if (item.kind === 'edit' || item.kind === 'occurrence') {
    next.data = { ...old.data, ...item.data }; next.base = old.base && { ...item.base, ...old.base };
    if (item.kind === 'edit') for (const k of Object.keys(next.data)) if (same(next.data[k], next.base[k])) { delete next.data[k]; delete next.base[k]; }
    if (!Object.keys(next.data).length) { out.splice(at, 1); return out; }
  }
  if ((item.kind === 'step' && item.done === old.base.done) || (item.kind === 'archive' && item.archived === old.base.archived) || (item.kind === 'research' && !item.cancel === old.base.waiting)) { out.splice(at, 1); return out; }
  out[at] = next; return out;
}

// --- The desk with the saved changes on top -----------------------------------------------------------------------
export function overlay(path, data, saved) {
  const list = saved.filter((i) => i.status !== 'held');
  if (!list.length || !data) return data;
  const out = copy(data); const [a, b, c] = path.split('?')[0].split('/'); const each = (kind, fn) => list.filter((i) => i.kind === kind).forEach(fn);
  if (path === 'state') {
    each('new', (i) => { const l = TYPES[i.type][1]; if (l && !find(out[l], i.id)) out[l].push(blank(i)); });
    each('edit', (i) => { const l = TYPES[i.type][1]; const r = l && find(out[l], i.id); if (r) Object.assign(r, i.data); });
    each('archive', (i) => { const l = TYPES[i.type][1]; const r = l && find(out[l], i.id); if (r) r.archived = i.archived; });
  } else if (path === 'game') {
    each('step', (i) => { const k = `${i.video_id}:${i.step}`; out.steps = out.steps.filter((x) => x !== k); if (i.done) out.steps.push(k); });
    each('item', (i) => { if (!out.items.includes(i.id)) { out.items.push(i.id); out.picks = Math.max(0, out.picks - 1); } });
    const file = (i) => { let f = out.files.find((x) => x.brand === i.brand); if (!f) { f = { brand: i.brand, name: i.name, website: i.website, checks: {}, research: null, waiting: false }; out.files.unshift(f); } return f; };
    each('vet', (i) => Object.assign(file(i), { checks: i.checks, notes: i.notes, verdict: i.verdict }));
    each('research', (i) => Object.assign(file(i), { waiting: !i.cancel }));
  } else if (path === 'review') {
    const gone = new Set(list.filter((i) => i.kind === 'decide').map((i) => i.id));
    for (const k of ['proposals', 'ideas', 'suggestions']) out[k] = (out[k] || []).filter((x) => !gone.has(x.id));
  } else if (path === 'mail') {
    const turn = (id, v, more) => { const t = find(out.threads, id); if (t) Object.assign(t, { turn: v }, more); };
    each('put-away', (i) => { const t = find(out.threads, i.thread); if (t && t.last === i.message) t.turn = 'done'; });
    each('mail', (i) => { turn(i.thread, 'them', { queued: true }); }); each('gmail', (i) => turn(i.thread, 'them', { queued: true }));
  } else if (a === 'mail' && b === 'thread') {
    list.filter((i) => ['mail', 'gmail'].includes(i.kind) && i.thread === c).forEach((i) => out.messages.push({ id: `saved-${i.key}`, mine: true, from: { name: 'Jared', email: '' }, at: new Date(i.at).toISOString(), text: i.text, cut: false, files: [], queued: true }));
    if (out.messages.some((m) => m.queued)) out.turn = 'them';
  } else if (a === 'calendar') {
    each('edit', (i) => { const r = i.type === 'cal-items' && find(out.items, i.id); if (r) Object.assign(r, i.data); });
    each('new', (i) => { if (i.type === 'cal-items' && !find(out.items, i.id)) out.items.push({ checklist: [], status: 'not_started', all_day: String(i.data.start || '').length <= 10, hidden: false, suggested: 0, source: 'me', ...i.data, id: i.id }); });
    each('occurrence', (i) => { const r = out.items.find((x) => x.series_id === i.id && x.original_date === i.date); if (r) Object.assign(r, i.data); else { const s = find(out.series, i.id); if (s) out.items.push({ ...s, id: `saved-${i.key}`, series_id: i.id, original_date: i.date, start: s.start_time ? `${i.date}T${s.start_time}` : i.date, end: null, all_day: !s.start_time, status: 'not_started', hidden: false, suggested: 0, ...i.data }); } });
    each('decide', (i) => { const r = i.of === 'task' && find(out.items, i.id); if (r) Object.assign(r, { suggested: i.yes ? 0 : 2, hidden: !i.yes }); });
  } else if (path.startsWith('activities')) {
    const q = new URLSearchParams(path.split('?')[1]);
    each('new', (i) => { if (i.type === 'activities' && ['company_id', 'deal_id'].every((k) => !q.get(k) || i.data[k] === q.get(k)) && !find(out, i.id)) out.unshift({ source: 'me', archived: false, occurred_at: new Date(i.at).toISOString(), ...i.data, id: i.id }); });
  }
  return out;
}
function blank(i) {
  const fields = Object.keys(ENTITIES[TYPES[i.type][0]].fields); const at = new Date(i.at).toISOString();
  return { ...Object.fromEntries(fields.map((k) => [k, null])), ...(i.type === 'companies' ? { domains: [] } : {}), archived: false, created_at: at, updated_at: at, ...i.data, id: i.id };
}
export const recordOf = (i) => blank(i);

// --- Back online: does it still hold? ---------------------------------------------------------------------------------
// now: { ms, state, steps, items, room, files, decided: { id: { status, title } }, cal: { id: row }, occurrences: { 'series:date': row | null },
//        ids: Set of activity and calendar ids that exist, sent: { key: status }, threads: { id: thread | { gone } | { off } } }
export function look(i, now) {
  const ok = { state: 'ok' }; const already = { state: 'already' }; const s = now.state;
  const changed = (why, more = {}) => ({ state: 'changed', why, ...more });
  if (i.kind === 'mail' || i.kind === 'gmail') {
    const was = now.sent[i.key]; if (was === 'sent') return already;
    if (was) return changed('This one may have gone out already. Check Sent in Gmail.', { can: 'drop' });
    if (i.thread) {
      const t = now.threads[i.thread];
      if (!t || t.gone) return changed('That conversation is gone from your inbox.', { can: 'drop' });
      if (t.off) return changed('Gmail isn’t connected any more. Connect it, then send this.', { can: 'accept' });
      if (t.last !== i.last) { const m = t.messages[t.messages.length - 1]; return m.mine ? changed('You already answered this from somewhere else.', { can: 'read', saw: clip(m.text) }) : changed(`${first(t.from.name) || 'They'} wrote again while you were offline.`, { can: 'read', saw: clip(m.text) }); }
      if (t.reply.to !== i.to) return changed(`Their address is ${t.reply.to} now.`, { can: 'read' });
    }
    if (i.deal_id) {
      const d = find(s.deals, i.deal_id); if (!d) return changed('That deal is gone.', { can: 'accept', base: null });
      const facts = dealFacts(d); const diff = i.base ? Object.keys(facts).filter((k) => !same(facts[k], i.base[k])) : [];
      if (diff.length) return changed(`The deal changed: ${diff.map((k) => `${WORD[k]} was ${say(i.base[k])}, now ${say(facts[k])}`).join('; ')}.`, { can: 'accept', base: facts });
    }
    if (now.ms - i.at > OLD_MS) return changed('You wrote this more than three days ago.', { can: 'accept' });
    return i.kind === 'gmail' ? { state: 'yours', why: 'It still holds. You press Send in Gmail.', can: 'open' } : ok;
  }
  if (i.kind === 'put-away') { const t = now.threads[i.thread]; return !t || t.gone || t.off ? { state: 'skip' } : t.last !== i.message ? { state: 'skip', why: 'They wrote again, so it’s back in your inbox.' } : t.turn === 'done' ? already : ok; }
  if (i.kind === 'step') { const v = find(s.videos, i.video_id); if (!v || v.archived) return changed('That video is gone.', { can: 'drop' }); return now.steps.has(`${i.video_id}:${i.step}`) === i.done ? already : ok; }
  if (i.kind === 'item') return now.items.includes(i.id) ? already : now.room > 0 ? ok : changed('You already picked something for this level on another device.', { can: 'drop' });
  if (i.kind === 'vet') {
    const f = vetFacts(now.files[i.brand]); const mine = { verdict: i.verdict, notes: norm(i.notes), checks: i.checks };
    if (sameVet(f, mine)) return already;
    return sameVet(f, i.base) ? ok : changed(`You decided on them somewhere else: ${{ keep: 'a good fit', maybe: 'maybe', pass: 'turned down' }[f.verdict] || 'no verdict yet'}.`, { can: 'accept', base: f });
  }
  if (i.kind === 'research') { const w = Boolean((now.files[i.brand] || {}).waiting); return w === !i.cancel ? already : ok; }
  if (i.kind === 'decide') {
    const d = now.decided[i.id]; if (!d) return changed('It isn’t in the pile any more.', { can: 'drop' });
    if (d.status !== 'open') return (d.status === 'yes') === i.yes ? already : changed(d.status === 'yes' ? 'You kept it on another device.' : 'You turned it down on another device.', { can: 'drop' });
    const brand = i.of === 'proposal' && i.yes && d.brand; const twin = brand && s.companies.find((c) => !c.archived && brandKey(c.name) === brandKey(brand));
    return twin ? changed(`${twin.name} is already one of your companies.`, { can: 'drop' }) : ok;
  }
  if (i.kind === 'new') {
    const l = TYPES[i.type][1]; if (l ? find(s[l], i.id) : now.ids.has(i.id)) return already;
    const twin = i.type === 'companies' && s.companies.find((c) => !c.archived && brandKey(c.name) === brandKey(i.data.name));
    return twin ? changed(`${twin.name} is already one of your companies.`, { can: 'drop' }) : ok;
  }
  if (i.kind === 'archive') { const l = TYPES[i.type][1]; const r = l && find(s[l], i.id); return !r ? changed('It’s gone.', { can: 'drop' }) : Boolean(r.archived) === i.archived ? already : ok; }
  if (i.kind === 'edit' || i.kind === 'occurrence') {
    const l = i.kind === 'edit' ? TYPES[i.type][1] : null; const r = i.kind === 'occurrence' ? now.occurrences[`${i.id}:${i.date}`] : l ? find(s[l], i.id) : now.cal[i.id] || null;
    if (!r) return i.kind === 'occurrence' && !i.base ? ok : changed('It’s gone.', { can: 'drop' });
    const keys = Object.keys(i.data); const cur = pickOf(r, keys); if (keys.every((k) => same(cur[k], i.data[k]))) return already;
    const diff = keys.filter((k) => !same(cur[k], i.data[k]) && !same(cur[k], i.base ? i.base[k] : null));
    return diff.length && (i.base || i.kind === 'edit') ? changed(`It changed somewhere else: ${diff.map((k) => `${label(i, k)} is ${say(cur[k])} now, you set ${say(i.data[k])}`).join('; ')}.`, { can: 'accept', base: cur }) : diff.length ? changed('That day was changed somewhere else.', { can: 'accept', base: cur }) : ok;
  }
  return changed('The desk doesn’t know this change.', { can: 'drop' });
}
const sameVet = (a, b) => same(a.verdict, b.verdict) && same(a.notes, b.notes) && JSON.stringify(Object.entries(a.checks).sort()) === JSON.stringify(Object.entries(b.checks).sort());
const clip = (t) => { const x = String(t || '').trim(); return x.length > 500 ? `${x.slice(0, 500)}…` : x; };
const label = (i, k) => { const f = (ENTITIES[TYPES[i.type || 'cal-items'][0]] || { fields: {} }).fields[k]; return ((f && f.label) || k).toLowerCase(); };

// The facts after the changes ahead of it in the list, so his own earlier change isn't taken for someone else's
export function lookAll(list, now) {
  const out = []; let state = now.state;
  list.forEach((i) => { const r = look(i, { ...now, state }); out.push({ key: i.key, ...r }); if (r.state === 'ok') state = overlay('state', state, [i]); });
  return out;
}
