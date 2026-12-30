// plussync.js — progress saved to a signed-in account (any account):
//   POST /public/plus/load                     this account's saved progress
//   POST /public/plus/save      { data }       replace it (the page merges before saving)
//   POST /public/tool/load      { game }       another tool's saved progress: Kana Wordle, the trainers,
//                                              the guide and the colour theme (scripts/app/sync.js)
//   POST /public/tool/save      { game, data, was } replace it, like plus/save (table tool_saves). was: the
//                                              updated_at it was merged with (null: nothing yet). If another
//                                              device saved since, 409, and the page merges again
//   POST /public/tool/versions                 when each tool was last saved, so a page only loads what changed

import { needUser } from './plus.js';
import { HttpError } from './data.js';
import { siteProfile } from './board-site.js';

const MAX_SAVE = 700 * 1024;          // about 60 deck puzzles plus every solve, with room to spare

async function body(request, max) {
  const t = await request.text();
  if (t.length > max) throw new HttpError(413, 'That’s too much to save. Try deleting some deck puzzles.');
  try { return JSON.parse(t) || {}; } catch { return {}; }
}

export async function loadSave(request, env) {
  const u = await needUser(request, env);
  const r = await env.DB.prepare('SELECT data, updated_at FROM plus_saves WHERE user_id = ?').bind(u.id).first();
  if (!r) return { data: null };
  try { return { data: JSON.parse(r.data), updated_at: r.updated_at }; } catch { return { data: null }; }
}

export async function putSave(request, env) {
  const u = await needUser(request, env);
  const b = await body(request, MAX_SAVE);
  if (!b.data || typeof b.data !== 'object' || Array.isArray(b.data)) throw new HttpError(400, 'Nothing to save');
  const data = JSON.stringify(b.data);
  if (data.length > MAX_SAVE) throw new HttpError(413, 'That’s too much to save. Try deleting some deck puzzles.');
  const at = new Date().toISOString();
  await env.DB.prepare('INSERT INTO plus_saves (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at').bind(u.id, data, at).run();
  return { ok: true, updated_at: at };
}

// The other games (tool_saves): same account, same size cap, one row per game
const TOOLS = new Set(['wordle', 'kana', 'kanji', 'nandoku', 'guide', 'look']);
async function toolBody(request) {
  const b = await body(request, MAX_SAVE);
  if (!TOOLS.has(b.game)) throw new HttpError(400, 'Unknown game');
  return b;
}

export async function loadTool(request, env) {
  const u = await needUser(request, env);
  const b = await toolBody(request);
  const r = await env.DB.prepare('SELECT data, updated_at FROM tool_saves WHERE user_id = ? AND game = ?').bind(u.id, b.game).first();
  if (!r) return { data: null };
  try { return { data: JSON.parse(r.data), updated_at: r.updated_at }; } catch { return { data: null }; }
}

export async function putTool(request, env) {
  const u = await needUser(request, env);
  const b = await toolBody(request);
  if (!b.data || typeof b.data !== 'object' || Array.isArray(b.data)) throw new HttpError(400, 'Nothing to save');
  const data = JSON.stringify(b.data);
  if (data.length > MAX_SAVE) throw new HttpError(413, 'That’s too much to save.');
  const at = new Date().toISOString();
  if (b.was !== undefined) {
    const done = b.was === null
      ? await env.DB.prepare('INSERT INTO tool_saves (user_id, game, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, game) DO NOTHING RETURNING updated_at').bind(u.id, b.game, data, at).first()
      : await env.DB.prepare('UPDATE tool_saves SET data = ?, updated_at = ? WHERE user_id = ? AND game = ? AND updated_at = ? RETURNING updated_at').bind(data, at, u.id, b.game, String(b.was)).first();
    if (!done) throw new HttpError(409, 'Another device saved first');
    return { ok: true, updated_at: at };
  }
  await env.DB.prepare('INSERT INTO tool_saves (user_id, game, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, game) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at').bind(u.id, b.game, data, at).run();
  return { ok: true, updated_at: at };
}

export async function toolVersions(request, env) {
  const u = await needUser(request, env);
  const { results } = await env.DB.prepare('SELECT game, updated_at FROM tool_saves WHERE user_id = ?').bind(u.id).all();
  // And what this account shares on the leaderboards, so a page knows whether to send its totals
  return { versions: Object.fromEntries((results || []).map((r) => [r.game, r.updated_at])), board: await siteProfile(env.DB, u.id) };
}
