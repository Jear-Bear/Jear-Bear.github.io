// offline.js: what was done in the studio without a connection, checked and then really done (/api/offline).
// The page saves each press with what the desk showed at that moment (scripts/manage/offline.js). Here it's
// held against how things are now, by the rules in scripts/manage/offline-rules.js.
//
//   POST /api/offline/check  { items }   does each one still hold? Claude reads the emails too, when it's on
//   POST /api/offline/do     { item }    looks once more, then does that one, once
//
// Each change can only happen once: an email by its press's key (mail_sent), a new record by its id, and the
// rest because doing it again would change nothing, which look() sees as already done.

import { HttpError, loadState, createRecord, updateRecord, setArchived, getSetting } from './data.js';
import { passProposal, dismissProposal, decideIdea } from './claude.js';
import { createItem, updateItem, editOccurrence, decideSuggestion } from './calendar.js';
import { setStep, pickItem, saveVet, askResearch } from './game.js';
import { mailVia, readVia, checkVia } from './inbox.js';
import { isUuid, isIsoDate } from '../../../scripts/manage/schema.js';
import { ITEMS, levelFor } from '../../../scripts/manage/game.js';
import { lookAll, look, TYPES } from '../../../scripts/manage/offline-rules.js';

const MAX = 20;
const KINDS = ['mail', 'gmail', 'put-away', 'step', 'item', 'vet', 'research', 'decide', 'edit', 'new', 'archive', 'occurrence'];
const parse = (s) => { try { return JSON.parse(s) || {}; } catch { return {}; } };

function clean(raw) {
  const i = raw && typeof raw === 'object' ? { ...raw } : {};
  const ids = { step: ['video_id'], decide: ['id'], edit: ['id'], new: ['id'], archive: ['id'], occurrence: ['id'] }[i.kind] || [];
  if (!KINDS.includes(i.kind) || !/^[\w-]{16,64}$/.test(String(i.key)) || ids.some((k) => !isUuid(i[k])) || (['edit', 'new', 'archive'].includes(i.kind) && !Object.hasOwn(TYPES, String(i.type)))
    || (i.kind === 'occurrence' && !isIsoDate(i.date)) || (['edit', 'new', 'occurrence'].includes(i.kind) && (!i.data || typeof i.data !== 'object')) || (i.deal_id && !isUuid(i.deal_id))) throw new HttpError(400, 'The desk doesn’t know this change');
  i.at = Math.min(Date.now(), Number(i.at) || 0); i.base = i.base && typeof i.base === 'object' ? i.base : null;
  i.checks = i.checks && typeof i.checks === 'object' ? i.checks : {};
  return i;
}

// Everything the rules look at, in as few trips as the free plan wants
async function facts(env, items) {
  const db = env.DB; const of = (...kinds) => items.filter((i) => kinds.includes(i.kind)); const marks = (list) => list.map(() => '?').join(', ');
  const rows = (sql, list) => (list.length ? db.prepare(sql.replace('??', marks(list))).bind(...list) : null);
  const decided = of('decide').map((i) => i.id); const calIds = items.filter((i) => i.type === 'cal-items').map((i) => i.id); const notes = items.filter((i) => i.kind === 'new' && i.type === 'activities').map((i) => i.id);
  const asks = [
    rows('SELECT id, status, kind, proposed FROM proposals WHERE id IN (??)', decided), rows('SELECT id, status, title FROM video_ideas WHERE id IN (??)', decided), rows('SELECT id, suggested, title FROM cal_items WHERE id IN (??)', decided),
    rows('SELECT * FROM cal_items WHERE id IN (??)', calIds), rows('SELECT id FROM activities WHERE id IN (??)', notes),
    rows('SELECT * FROM cal_items WHERE series_id IN (??) AND original_date IS NOT NULL', of('occurrence').map((i) => i.id)),
    rows('SELECT key, status FROM mail_sent WHERE key IN (??)', of('mail', 'gmail').map((i) => i.key)), rows('SELECT * FROM brand_files WHERE brand IN (??)', of('vet', 'research').map((i) => String(i.brand))),
    of('step').length ? db.prepare("SELECT key FROM game_events WHERE key LIKE 'step:%'") : null, of('item').length ? db.prepare('SELECT COALESCE(SUM(points), 0) AS n FROM game_events') : null,
  ];
  const asked = asks.filter(Boolean); const [state, answers, studio] = await Promise.all([loadState(db), asked.length ? db.batch(asked) : [], getSetting(db, 'studio', {})]);
  let n = 0; const [props, ideas, tasks, cal, acts, occ, sent, files, steps, points] = asks.map((a) => (a ? answers[n++].results : []));
  const row = (r) => ({ ...r, all_day: Boolean(r.all_day), hidden: Boolean(r.hidden), counts_hours: Boolean(r.counts_hours), checklist: r.checklist ? JSON.parse(r.checklist) : [] });
  const now = {
    ms: Date.now(), state, items: studio.items || [], room: Math.min(ITEMS.length, points[0] ? levelFor(points[0].n).level - 1 : 0) - (studio.items || []).length, steps: new Set(steps.map((r) => r.key.slice(5))),
    decided: Object.fromEntries([
      ...props.map((r) => [r.id, { status: { pending: 'open', passed: 'yes' }[r.status] || 'no', brand: r.kind === 'new_company_deal' ? (parse(r.proposed).company || {}).name : null }]),
      ...ideas.map((r) => [r.id, { status: { new: 'open', kept: 'yes' }[r.status] || 'no' }]), ...tasks.map((r) => [r.id, { status: { 1: 'open', 0: 'yes' }[r.suggested] || 'no' }]),
    ]),
    cal: Object.fromEntries(cal.map((r) => [r.id, row(r)])), ids: new Set([...acts, ...cal].map((r) => r.id)), occurrences: Object.fromEntries(occ.map((r) => [`${r.series_id}:${r.original_date}`, row(r)])),
    sent: Object.fromEntries(sent.map((r) => [r.key, r.status])),
    files: Object.fromEntries(files.map((r) => [r.brand, { ...r, checks: parse(r.checks), waiting: Boolean(r.asked_at && (!r.researched_at || r.researched_at < r.asked_at)) }])),
    threads: {},
  };
  await Promise.all([...new Set(of('mail', 'gmail', 'put-away').map((i) => i.thread).filter(Boolean))].map(async (id) => {
    try { now.threads[id] = await readVia(env, id); } catch (err) { if (err.status === 404 || err.status === 400) now.threads[id] = { gone: true }; else if (err.status === 409 || err.status === 401) now.threads[id] = { off: true }; else throw err; }
  }));
  return now;
}

export async function checkOffline(env, body) {
  const items = (Array.isArray(body && body.items) ? body.items : []).map(clean);
  if (!items.length || items.length > MAX) throw new HttpError(400, `Send 1 to ${MAX} changes at a time`);
  const now = await facts(env, items); const results = lookAll(items, now);
  // The rules see what changed. Claude reads what was written: a date that has passed, a price that no longer fits.
  // It can only hold an email back, never change or send one, and not one he has already said to send anyway
  const emails = items.filter((i, n) => ['ok', 'yours'].includes(results[n].state) && ['mail', 'gmail'].includes(i.kind) && !i.sure);
  const claude = emails.length ? await checkVia(env, emails, items, now) : { on: false, read: 0 };
  for (const [key, why] of Object.entries(claude.hold || {})) { const r = results.find((x) => x.key === key); if (r) Object.assign(r, { state: 'changed', why, can: 'accept', by: 'claude' }); }
  return { results, claude: { on: claude.on, read: claude.read || 0, failed: claude.failed || null } };
}

const RUN = {
  mail: (env, i) => mailVia(env, { key: i.key, to: i.to, subject: i.subject, text: i.text, ...(i.thread ? { thread: i.thread, last: i.last } : { deal_id: i.deal_id }) }),
  step: (env, i) => setStep(env.DB, { video_id: i.video_id, step: i.step, done: Boolean(i.done) }),
  item: (env, i) => pickItem(env.DB, { id: i.id }), vet: (env, i) => saveVet(env.DB, i), research: (env, i) => askResearch(env.DB, i),
  decide: (env, i) => (i.of === 'idea' ? decideIdea(env.DB, i.id, Boolean(i.yes)) : i.of === 'task' ? decideSuggestion(env.DB, i.id, Boolean(i.yes)) : i.yes ? passProposal(env.DB, i.id, i.values || null) : dismissProposal(env.DB, i.id, i.reason)),
  edit: (env, i) => (i.type === 'cal-items' ? updateItem(env.DB, i.id, i.data) : updateRecord(env.DB, TYPES[i.type][0], i.id, i.data)),
  new: (env, i) => (i.type === 'cal-items' ? createItem(env.DB, { ...i.data, id: undefined }, { id: i.id }) : createRecord(env.DB, TYPES[i.type][0], { ...i.data, id: i.id })),
  archive: (env, i) => setArchived(env.DB, TYPES[i.type][0], i.id, Boolean(i.archived)), occurrence: (env, i) => editOccurrence(env.DB, i.id, i.date, i.data),
};
export async function doOffline(env, body, putAway) {
  const i = clean(body && body.item); const r = look(i, await facts(env, [i]));
  if (r.state !== 'ok') return { key: i.key, ...r };
  if (i.kind === 'put-away') await putAway({ thread: i.thread, message: i.message }); else await RUN[i.kind](env, i);
  return { key: i.key, state: 'done' };
}
