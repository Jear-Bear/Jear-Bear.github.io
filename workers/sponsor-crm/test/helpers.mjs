// helpers.mjs — runs the Worker's own code in Node with nothing installed and nothing real
// behind it: D1 is an in-memory SQLite with every migration applied, and fetch only reaches a
// pretend Discord and a pretend site. A call to anywhere else throws.

import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

// Not needed here, and they come from npm: the picture's renderer and the Claude connector
const STUBS = {
  './card-room.js': 'export class CardRoom {}',
  '@cloudflare/workers-oauth-provider': 'export class OAuthProvider {} export class AuthorizationError extends Error {}',
  'agents/mcp/server': 'export const createMcpHandler = () => () => new Response();',
  './mcp.js': 'export const createServer = () => null;',
};
registerHooks({
  resolve: (id, ctx, next) => (STUBS[id] ? { url: `data:text/javascript,${encodeURIComponent(STUBS[id])}`, shortCircuit: true } : next(id, ctx)),
});

export const GUILD = '900000000000000001';
export const CHANNEL = '900000000000000002';
export const ROLE = '900000000000000003';
export const WORDLE_CHANNEL = '900000000000000004';
export const OWNER = '700000000000000777';
export const HOOK = 'https://discord.com/api/webhooks/123456/abc-DEF';

export function d1() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().forEach((f) => db.exec(fs.readFileSync(new URL(f, dir), 'utf8')));
  const reads = (sql) => /^\s*(SELECT|WITH)\b|\bRETURNING\b/i.test(sql);
  const stmt = (sql, args = []) => ({
    sql,
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args), meta: {} }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => { const out = []; for (const s of list) out.push(await (reads(s.sql) ? s.all() : s.run())); return out; }, raw: db };
}

const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const PUBLIC_KEY = hex(await crypto.subtle.exportKey('raw', pair.publicKey));

// The card room, without drawing: remembers what it was asked for in world().cards
const room = (cards, state) => ({ idFromName: (n) => n, get: () => ({ fetch: async (url, init) => { if (state.fails) throw new Error('no picture'); cards.push(JSON.parse(init.body)); return Response.json({ ok: !state.refused }); } }) });

export function world({ day = '2026-12-29', token = 'test-token', hook = HOOK } = {}) {
  const env = {
    DB: d1(), DISCORD_BOT_TOKEN: token, DISCORD_BOT_PUBLIC_KEY: PUBLIC_KEY, DISCORD_BOT_GUILD_ID: GUILD, DISCORD_BOT_OWNER_ID: OWNER, DISCORD_CROSSWORD_WEBHOOK: hook,
    DISCORD_POST_HOUR: '9', DISCORD_POST_MINUTE: '5', DISCORD_MIN_PLAYERS: '1', SPONSOR_MANAGEMENT_PASSWORD: 'x'.repeat(20), CRM_SESSION_KEY: 'k'.repeat(40),
  };
  const calls = [], cards = [], drawing = {};
  env.CARDS = room(cards, drawing); env.DISCORD_CARDS = 'off';       // a test turns them on
  const answers = {};                  // 'POST /channels/…/messages' → a Response, or a function that gives one
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url), method = init.method || 'GET';
    if (u.hostname === 'www.jareddesu.com') {
      const f = new URL(`../../..${u.pathname}`, import.meta.url);
      if (u.pathname.startsWith('/images/') && method === 'HEAD') return new Response(null, { status: answers.picture ? 200 : 404 });
      return !answers.noPuzzle && fs.existsSync(f) ? new Response(fs.readFileSync(f)) : new Response('', { status: 404 });
    }
    if (u.hostname !== 'discord.com') throw new Error(`A test tried to reach ${u.hostname}`);
    const path = u.pathname.replace('/api/v10', ''), key = `${method} ${path}`;
    calls.push({ key, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body || null, auth: (init.headers || {}).Authorization || null });
    const a = answers[key];
    if (a) return typeof a === 'function' ? a() : a.clone();
    return Response.json({ id: '910000000000000009' });
  };
  return { env, calls, answers, day, cards, drawing, posts: () => calls.filter((c) => c.key.startsWith('POST ')) };
}

let n = 0;
export function player(env, { name, discord = null, member = null, optIn = 1 }) {
  const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  env.DB.raw.prepare('INSERT INTO plus_users (id, email, created_at) VALUES (?, ?, ?)').run(id, `${id}@example.com`, '2026-01-01');
  env.DB.raw.prepare('INSERT INTO board_profiles (user_id, nickname, opt_in, updated_at, discord_id, discord_username, discord_member) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, name, optIn, '2026-01-01', discord, discord ? name : null, member);
  return id;
}
export function solve(env, user, puzzle, { seconds = 100, revealed = 0, points = 15, guesses = null, won = 1 } = {}) {
  const day = /\d{4}-\d{2}-\d{2}/.exec(puzzle)[0];
  env.DB.raw.prepare('INSERT INTO game_results (game, puzzle_id, day, user_id, seconds, revealed, hints, guesses, won, solved_at, points) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)')
    .run(puzzle.startsWith('wordle') ? 'wordle' : 'crossword', puzzle, day, user, seconds, revealed, guesses, won, `${day}T15:00:00Z`, points);
}

// A command as Discord sends it: signed, from someone in the server
export async function command(app, env, name, options = [], { user = '700000000000000001', guild = GUILD, dm = false, permissions = '0', type = 2, at = Date.now(), sign = true, path = '/discord/interactions', data = null, member = null, extra = {} } = {}) {
  const body = JSON.stringify({ type, ...extra, ...(dm ? { context: 1, user: { id: user } } : { context: 0, guild_id: guild, member: { user: { id: user }, permissions, ...member } }), data: data || { name, options } });
  const ts = String(Math.floor(at / 1000));
  const sig = hex(await crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, new TextEncoder().encode(ts + body)));
  const later = [];
  const res = await app.fetch(new Request(`https://worker.test${path}`, { method: 'POST', body, headers: { 'X-Signature-Ed25519': sign ? sig : '0'.repeat(128), 'X-Signature-Timestamp': ts } }), env, { waitUntil: (p) => later.push(p) });
  await Promise.all(later);
  return { status: res.status, ...(res.ok ? await res.json() : {}) };
}
export async function cron(app, env, when) {
  const later = [];
  app.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.parse(when) }, env, { waitUntil: (p) => later.push(p) });
  await Promise.all(later);
}
