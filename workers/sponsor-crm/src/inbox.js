// inbox.js: the studio's inbox and Claude routes (mail.js, claude-api.js), and on staging the made-up ones
// (pretend.js, with DESK_PRETEND = "on" in wrangler.staging.toml only).

import { HttpError, getSetting, loadState } from './data.js';
import { listMail, readThread, sendMail, markDone, connect, disconnect } from './mail.js';
import { claudeState, writeEmail, planDeal, askClaude, checkEmails, claudeReady, MOVES } from './claude-api.js';
import { conversations, listed, pretendEmail, pretendPlan, pretendAnswer, pretendCheck, spoken } from './pretend.js';

export const pretending = (env) => env.DESK_PRETEND === 'on' && !env.GMAIL_CLIENT_ID;
const KEY = 'pretend_mail';
const kept = (db) => getSetting(db, KEY, { sent: {}, done: {} });
const keep = (db, v) => db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').bind(KEY, JSON.stringify(v), new Date().toISOString()).run();
async function stage(env) { const [desk, saved] = await Promise.all([loadState(env.DB), kept(env.DB)]); return { desk, saved, threads: conversations(desk, saved) }; }
async function pretendThread(env, id) {
  const t = (await stage(env)).threads.find((x) => x.id === id); if (!t) throw new HttpError(404, 'That email is gone'); return t;
}

export const readVia = (env, id) => (pretending(env) ? pretendThread(env, id) : readThread(env, id));
export const mailVia = (env, letter) => sendMail(env, letter, pretending(env) ? {
  read: pretendThread,
  post: async ({ text, thread }) => {
    const saved = await kept(env.DB); const at = Date.now();
    if (thread) { saved.sent[thread.id] = [...(saved.sent[thread.id] || []), { text: text.slice(0, 4000), at }].slice(-6); await keep(env.DB, saved); }
    return { id: `pretend-sent-${at}`, threadId: thread ? thread.id : null };
  },
} : {});
// Emails written offline, read once more by Claude before they go (offline.js). Off, or out of its month's money: the rules alone
export async function checkVia(env, emails, all, now) {
  if (env.DESK_PRETEND === 'on' && !env.ANTHROPIC_API_KEY) return { on: true, read: emails.length, hold: pretendCheck(emails) };
  return claudeReady(env) ? checkEmails(env, emails, all, now) : { on: false, read: 0 };
}

export async function mailRoute(env, m, b, c, body) {
  const fake = pretending(env);
  if (m === 'GET' && !b) return fake ? { ready: true, connected: true, pretend: true, address: env.DESK_OWNER_EMAIL, threads: listed((await stage(env)).threads) } : listMail(env);
  if (m === 'GET' && b === 'thread' && c) return fake ? pretendThread(env, c) : readThread(env, c);
  if (m === 'POST' && !c) {
    if (b === 'send') return mailVia(env, await body());
    if (b === 'done') {
      const x = await body();
      if (!fake) return markDone(env, x);
      const saved = await kept(env.DB); if (x.undo) delete saved.done[x.thread]; else saved.done[String(x.thread).slice(0, 64)] = String(x.message).slice(0, 64);
      await keep(env.DB, saved); return { thread: x.thread, done: !x.undo };
    }
    if (b === 'connect') return connect(env);
    if (b === 'disconnect') return disconnect(env);
  }
  return null;
}

export async function claudeRoute(env, ctx, m, b, body) {
  if (m === 'GET' && !b) return claudeState(env);
  if (m !== 'POST' || !['write', 'plan', 'ask'].includes(b)) return null;
  const x = (await body()) || {};
  if (env.DESK_PRETEND === 'on' && !env.ANTHROPIC_API_KEY) {
    const { desk, threads } = await stage(env); const t = x.thread ? threads.find((q) => q.id === x.thread) : null;
    if (b === 'write') { if (!Object.hasOwn(MOVES, String(x.move))) throw new HttpError(400, 'Pick what to say'); return spoken(pretendEmail(desk, x, t)); }
    if (b === 'plan') return pretendPlan(desk, x, t);
    return spoken(pretendAnswer(desk, String(x.question || '')));
  }
  const read = readVia;
  return b === 'write' ? writeEmail(env, ctx, x, { read }) : b === 'plan' ? planDeal(env, ctx, x, { read }) : askClaude(env, ctx, x);
}
