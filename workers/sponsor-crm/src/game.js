// game.js: the studio's points and the brand files behind the research corner. The rules are in
// scripts/manage/game.js. Points are found by reading what the desk already holds, written down once
// under the event's own key, and never taken back.

import { HttpError, loadState, getSetting } from './data.js';
import { loadInsights } from './stats.js';
import { isUuid } from '../../../scripts/manage/schema.js';
import { todayIn, weekStart, monthOf, addDays } from '../../../scripts/manage/rules.js';
import { fullTime, stamps } from '../../../scripts/manage/insights.js';
import {
  earned, milestones, levelFor, rankFor, roomStage, threeMonthAverage, brandKey, autoChecks, POINTS, ITEMS, CHECKS, ANSWERS, VERDICTS, VETS_THAT_COUNT, STAGE_AT,
} from '../../../scripts/manage/game.js';

const START = '2026-12-01';            // work from before this fills in the history but earns nothing
const STEPS = { script: 'Script ready', filmed: 'Filmed', edited: 'Edited' };
const nowIso = () => new Date().toISOString();
const clip = (v, n) => (v == null ? null : String(v).replace(/\u0000/g, '').trim().slice(0, n) || null);
const parse = (s, fallback) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
const https = (v) => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && u.href.length <= 500 ? u.href : null; } catch { return null; } };
const list = (v, n, len) => (Array.isArray(v) ? v.map((x) => clip(x, len)).filter(Boolean).slice(0, n) : []);

const settings = async (db) => ({ since: START, items: [], ...(await getSetting(db, 'studio', {})) });
const saveSettings = (db, value) => db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
  .bind('studio', JSON.stringify(value), nowIso()).run();
const insert = (db, e) => db.prepare('INSERT OR IGNORE INTO game_events (key, kind, points, label, on_day) VALUES (?, ?, ?, ?, ?)').bind(e.key, e.kind, e.points, clip(e.label, 160), e.on);
const fileRow = (r) => ({ ...r, checks: parse(r.checks, {}), research: parse(r.research, null), waiting: Boolean(r.asked_at && (!r.researched_at || r.researched_at < r.asked_at)) });

export async function getGame(db) {
  const [state, data, mine, rows] = await Promise.all([loadState(db), loadInsights(db), settings(db), db.batch([
    db.prepare('SELECT youtube_id, published_at, duration_s, privacy, views_30d FROM uploads'),
    db.prepare("SELECT id, decided_at FROM proposals WHERE status IN ('passed', 'dismissed') UNION ALL SELECT id, decided_at FROM video_ideas WHERE status IN ('kept', 'dismissed') UNION ALL SELECT id, updated_at FROM cal_items WHERE source = 'claude' AND suggested IN (0, 2)"),
    db.prepare("SELECT (SELECT COUNT(*) FROM proposals WHERE status = 'pending') + (SELECT COUNT(*) FROM video_ideas WHERE status = 'new') + (SELECT COUNT(*) FROM cal_items WHERE suggested = 1) AS n"),
    db.prepare('SELECT key FROM game_events'),
    db.prepare('SELECT * FROM brand_files ORDER BY updated_at DESC LIMIT 1000'),
    db.prepare('SELECT COUNT(*) AS n FROM plus_users WHERE last_login IS NOT NULL'),
    db.prepare("SELECT s.answers, s.at, c.name FROM mail_sent s LEFT JOIN companies c ON c.id = s.company_id WHERE s.status = 'sent' AND s.answers IS NOT NULL ORDER BY s.at"),
  ])]);
  const [uploads, decided, waiting, known, files, people, answers] = rows.map((r) => r.results);
  const today = todayIn(state.settings.tz);
  const seen = new Set(known.map((r) => r.key));

  const events = earned({ ...state, uploads, decided, answers: answers.map((a) => ({ ...a, on: todayIn(state.settings.tz, new Date(a.at)) })) });
  if (!waiting[0].n && decided.some((d) => d.decided_at && todayIn(state.settings.tz, new Date(d.decided_at)) === today)) events.push({ key: `clear:${today}`, kind: 'clear', points: POINTS.clear, label: 'Inbox clear', on: today });
  // Old work found late is written down at nothing. On the very first look, so is anything without a sure date
  const fresh = events.filter((e) => !seen.has(e.key)).map((e) => {
    const old = e.on ? e.on < mine.since : !mine.opened;
    return { ...e, points: old || (e.loose && !mine.opened && !e.on) ? 0 : e.points, on: !e.on || e.on > today || (e.loose && mine.opened && !old) ? today : e.on };
  });
  for (let i = 0; i < fresh.length; i += 80) await db.batch(fresh.slice(i, i + 80).map((e) => insert(db, e)));

  const [sum, week, recent, steps] = (await db.batch([
    db.prepare('SELECT COALESCE(SUM(points), 0) AS n FROM game_events'),
    db.prepare('SELECT COALESCE(SUM(points), 0) AS n FROM game_events WHERE on_day >= ?').bind(weekStart(today)),
    db.prepare('SELECT key, kind, points, label, on_day FROM game_events WHERE points > 0 ORDER BY on_day DESC, rowid DESC LIMIT 12'),
    db.prepare("SELECT key FROM game_events WHERE key LIKE 'step:%'"),
  ])).map((r) => r.results);

  const ft = fullTime(state, { income: data.income, finance: data.finance, today });
  const average = threeMonthAverage(ft.months); const level = levelFor(sum[0].n); const room = roomStage(average, ft.target);
  if (room.stage > (mine.best || 0) || !mine.opened) await saveSettings(db, { ...mine, opened: mine.opened || today, best: Math.max(mine.best || 0, room.stage) });
  const best = Math.max(mine.best || 0, room.stage);         // a slow month never takes the room back
  // A selfie for every moment worth one, with the room as it is that day. Moments from before the studio get the first room
  const marks = stamps(state, { today, targets: state.settings.targets, income: data.income, weeklyTarget: state.settings.targets.weeklyPitches ?? 5 }); const shots = Array.isArray(mine.shots) ? mine.shots : []; const taken = new Set(shots.map((x) => x.key));
  const moments = milestones(state, { today, stamps: marks }); if (mine.shots) { if (level.level % 5 === 0) moments.push({ key: `level:${level.level}`, on: today, label: `Level ${level.level}` }); if (best > 0) moments.push({ key: `room:${best}`, on: today, label: best === 4 ? 'The full-time room' : 'A bigger room' }); }
  const news = moments.filter((x) => !taken.has(x.key)).map((x) => ({ ...x, stage: x.on >= addDays(today, -7) ? best : 0, items: x.on >= addDays(today, -7) ? mine.items : [] })); if (news.length || !mine.shots) { const now = await settings(db); const has = new Set((now.shots || []).map((x) => x.key)); shots.push(...news); await saveSettings(db, { ...now, shots: [...(now.shots || []), ...news.filter((x) => !has.has(x.key))] }); }
  const isFullTime = ft.checks.some((c) => c.id === 'income' && c.done);
  const sumOf = (rowsIn, f) => Math.round(rowsIn.reduce((n, r) => n + (Number(f(r)) || 0), 0) * 100) / 100;
  const pays = state.payments.filter((p) => !p.archived); const covered = new Set(pays.map((p) => p.deal_id));
  return {
    today, total: sum[0].n, week: week[0].n, ...level, rank: rankFor(level.level, isFullTime), recent,
    items: mine.items, picks: Math.max(0, Math.min(ITEMS.length, level.level - 1) - mine.items.length),
    steps: steps.map((r) => r.key.slice(5)),
    money: {
      received: sumOf(pays.filter((p) => monthOf(p.paid_on) === today.slice(0, 7)), (p) => p.amount),
      agreed: sumOf(pays.filter((p) => !p.paid_on), (p) => p.amount) + sumOf(state.deals.filter((d) => !d.archived && ['Won', 'Delivered'].includes(d.stage) && !covered.has(d.id)), (d) => d.final ?? d.quoted),
    },
    room: { average, goal: ft.target, ...room, stage: best, next: best < 4 && ft.target ? ft.target * (STAGE_AT[best + 1] / 100) : null, atGoal: ft.atTarget },
    stamps: marks, shots: [...shots].sort((a, b) => (b.at || b.on).localeCompare(a.at || a.on)),
    channel: data.channel ? { subscribers: data.channel.subscribers, asOf: data.channel.asOf } : null,
    people: people[0].n,
    views30: data.daily.slice(-30).reduce((n, d) => n + (d.views || 0), 0),
    files: files.map(fileRow),
  };
}

// The steps of a video that nothing but him can see. A press by mistake can be taken back
export async function setStep(db, body) {
  const { video_id: id, step, done } = body || {};
  if (!isUuid(id) || !Object.hasOwn(STEPS, step)) throw new HttpError(400, 'Pick a video and a step');
  const v = await db.prepare('SELECT title FROM videos WHERE id = ? AND archived = 0').bind(id).first();
  if (!v) throw new HttpError(404, 'Not found');
  const key = `step:${id}:${step}`;
  if (done === false) { await db.prepare('DELETE FROM game_events WHERE key = ?').bind(key).run(); return { key, points: 0 }; }
  const r = await insert(db, { key, kind: step, points: POINTS[step], label: `${STEPS[step]}: ${v.title}`, on: todayIn() }).run();
  return { key, points: r.meta.changes ? POINTS[step] : 0 };
}

// One he takes himself, whenever he likes
export async function takeSelfie(db) {
  const mine = await settings(db); const shots = Array.isArray(mine.shots) ? mine.shots : []; const own = shots.filter((x) => x.key.startsWith('me:')); const at = nowIso();
  if (own.length >= 200) throw new HttpError(409, 'The album holds 200 of your own selfies. Remove one first');
  const shot = { key: `me:${at}`, at, on: todayIn(), label: 'Selfie', stage: mine.best || 0, items: mine.items }; await saveSettings(db, { ...mine, shots: [...shots, shot] }); return shot;
}
export async function dropSelfie(db, body) {
  const mine = await settings(db); const key = String((body && body.key) || ''); if (!key.startsWith('me:')) throw new HttpError(400, 'Only your own selfies can go');
  await saveSettings(db, { ...mine, shots: (mine.shots || []).filter((x) => x.key !== key) }); return { ok: true };
}

export async function pickItem(db, body) {
  const id = body && body.id;
  if (!ITEMS.some((i) => i.id === id)) throw new HttpError(400, 'Not something for the room');
  const [mine, sum] = await Promise.all([settings(db), db.prepare('SELECT COALESCE(SUM(points), 0) AS n FROM game_events').first()]);
  if (mine.items.includes(id)) return { items: mine.items };
  if (mine.items.length >= levelFor(sum.n).level - 1) throw new HttpError(409, 'Nothing to pick until the next level');
  const items = [...mine.items, id];
  await saveSettings(db, { ...mine, items });
  return { items };
}

// --- Brand files ------------------------------------------------------------------------------------
async function file(db, body) {
  const name = clip(body && body.name, 120); const brand = brandKey(name);
  if (!brand) throw new HttpError(400, 'Which brand?');
  await db.prepare('INSERT OR IGNORE INTO brand_files (brand, name, updated_at) VALUES (?, ?, ?)').bind(brand, name, nowIso()).run();
  const site = https(body.website);
  if (site) await db.prepare('UPDATE brand_files SET website = ? WHERE brand = ?').bind(site, brand).run();
  return brand;
}
const readFile = async (db, brand) => fileRow(await db.prepare('SELECT * FROM brand_files WHERE brand = ?').bind(brand).first());

export async function saveVet(db, body) {
  const checks = {};
  for (const [k, v] of Object.entries((body && body.checks) || {})) {
    if (!CHECKS.some((c) => c.id === k)) throw new HttpError(400, `Unknown check: ${clip(k, 40)}`);
    if (v != null && !ANSWERS.includes(v)) throw new HttpError(400, 'Answer yes, no or unsure');
    if (v) checks[k] = v;
  }
  const verdict = (body && body.verdict) || null;
  if (verdict && !VERDICTS.includes(verdict)) throw new HttpError(400, 'verdict must be keep, maybe or pass');
  const brand = await file(db, body); const now = nowIso(); const today = todayIn();
  await db.prepare('UPDATE brand_files SET checks = ?, notes = ?, verdict = ?, decided_at = ?, updated_at = ? WHERE brand = ?')
    .bind(JSON.stringify(checks), clip(body.notes, 2000), verdict, verdict ? now : null, now, brand).run();
  let points = 0;
  if ((verdict === 'keep' || verdict === 'pass') && Object.values(checks).filter((a) => a !== 'unsure').length >= 1) {
    const n = (await db.prepare("SELECT COUNT(*) AS n FROM game_events WHERE kind = 'vet' AND on_day = ? AND points = ?").bind(today, POINTS.vet).first()).n;
    const full = n < VETS_THAT_COUNT && Object.keys(checks).length >= 3; const worth = full ? POINTS.vet : POINTS.item;
    const r = await insert(db, { key: `vet:${brand}`, kind: 'vet', points: worth, label: `${verdict === 'keep' ? 'Good fit' : 'Turned down'}: ${clip(body.name, 80)}`, on: today }).run();
    points = r.meta.changes ? worth : 0;
  }
  return { ...(await readFile(db, brand)), points };
}

// Asks Claude to look into a brand. His connector's next run picks it up (mcp.js, get_research_requests)
export async function askResearch(db, body) {
  const brand = await file(db, body);
  if (body.cancel) await db.prepare('UPDATE brand_files SET asked_at = NULL, ask = NULL, updated_at = ? WHERE brand = ?').bind(nowIso(), brand).run();
  else await db.prepare('UPDATE brand_files SET asked_at = ?, ask = ?, updated_at = ? WHERE brand = ?').bind(nowIso(), clip(body.ask, 500), nowIso(), brand).run();
  return readFile(db, brand);
}

export async function researchRequests(db) {
  const [state, open, pending] = await Promise.all([
    loadState(db),
    db.prepare('SELECT * FROM brand_files WHERE asked_at IS NOT NULL AND (researched_at IS NULL OR researched_at < asked_at) ORDER BY asked_at LIMIT 10').all(),
    db.prepare("SELECT proposed, evidence, reason FROM proposals WHERE status = 'pending' AND kind = 'new_company_deal'").all(),
  ]);
  const today = todayIn(state.settings.tz);
  return open.results.map((r) => {
    const c = state.companies.find((x) => !x.archived && brandKey(x.name) === r.brand);
    const p = pending.results.map((x) => ({ ...x, proposed: parse(x.proposed, {}) })).find((x) => x.proposed.company && brandKey(x.proposed.company.name) === r.brand);
    const known = c ? { ...c, company_id: c.id } : (p && p.proposed.company) || { name: r.name };
    return {
      brand: r.brand, name: r.name, asked: r.asked_at, jared_wants_to_know: r.ask, website: r.website || known.website || null,
      known: { category: known.category || null, fit: known.fit || null, notes: known.notes || null, why_filed: p ? p.reason : null },
      desk_says: autoChecks(state, known, today).map((a) => a.text), answer_these: CHECKS.map((q) => ({ id: q.id, question: q.ask })), his_answers: parse(r.checks, {}),
    };
  });
}

export async function saveResearch(db, input) {
  const r = await db.prepare('SELECT brand FROM brand_files WHERE brand = ?').bind(String(input.brand || '')).first();
  if (!r) throw new HttpError(404, 'No such brand file (use the brand from get_research_requests)');
  const summary = clip(input.summary, 800);
  if (!summary) throw new HttpError(400, 'A summary is needed');
  const suggests = Object.fromEntries(Object.entries(input.suggests || {}).filter(([k, v]) => CHECKS.some((c) => c.id === k) && ANSWERS.includes(v)));
  const sources = (Array.isArray(input.sources) ? input.sources : []).map((s) => ({ title: clip(s && s.title, 120), url: https(s && s.url) })).filter((s) => s.url).slice(0, 8);
  const now = nowIso();
  await db.prepare('UPDATE brand_files SET research = ?, researched_at = ?, updated_at = ? WHERE brand = ?').bind(JSON.stringify({
    summary, pays: clip(input.pays, 300), sponsored: list(input.sponsored, 8, 160), good: list(input.good, 6, 200), flags: list(input.flags, 6, 200), sources, suggests,
  }), now, now, r.brand).run();
  return { saved: r.brand };
}
