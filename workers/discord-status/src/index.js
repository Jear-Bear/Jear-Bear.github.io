// index.js — keeps the Discord bot online. One Durable Object holds the connection (gateway.js);
// its alarm is the heartbeat, and the timer in wrangler.toml starts it again if it ever stops.
//
// Free plan: one object that's always on uses about 11,060 of the 13,000 GB-s a day. Over that,
// Cloudflare stops it until 00:00 UTC and the bot shows as offline; its commands and posts are
// in the site's Worker and don't notice.
//
// Needs DISCORD_BOT_TOKEN (a secret). Off: the switch in discord_bot, key 'status'.

import { DurableObject } from 'cloudflare:workers';
import { Gateway } from './gateway.js';

export class BotStatus extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const local = Boolean(env.LOCAL_GATEWAY);        // local tests only: a pretend Discord on 127.0.0.1
    this.gateway = new Gateway({
      token: env.DISCORD_BOT_TOKEN,
      local,
      ...(local ? { startUrl: env.LOCAL_GATEWAY } : {}),
      open: async (url) => {
        const giveUp = new AbortController(), timer = setTimeout(() => giveUp.abort(), 15000);
        try {
          const res = await fetch(url.replace(/^ws/, 'http'), { headers: { Upgrade: 'websocket', 'User-Agent': 'DiscordBot (https://www.jareddesu.com, 1.0)' }, signal: giveUp.signal });
          if (!res.webSocket) { res.body?.cancel().catch(() => {}); throw new Error(`no connection (${res.status})`); }
          return res.webSocket;
        } finally { clearTimeout(timer); }           // left running, it would cut the open connection
      },
      load: () => ctx.storage.get('kept'),
      save: (kept) => ctx.storage.put('kept', kept),
      wake: (ms) => ctx.storage.setAlarm(Date.now() + ms),
      settings: async () => {
        const r = await env.DB.prepare("SELECT value FROM discord_bot WHERE key = 'status'").first();
        const s = r ? JSON.parse(r.value) || {} : {};
        return { on: s.on !== false, lines: s.lines };
      },
      report: async (r) => {
        await env.DB.prepare('INSERT INTO discord_bot (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
          .bind('status-now', JSON.stringify(r), new Date().toISOString()).run().catch((e) => console.error('Status: report', e.message));
      },
    });
  }

  async alarm() {
    let next = 60000;
    try { next = await this.gateway.tick(); } catch (e) { console.error('Status: tick', e.message); }
    if (next != null) await this.ctx.storage.setAlarm(Date.now() + Math.max(0, next));
  }
  // From the timer. Everything happens in the alarm, so there's only ever one thing going on
  async ensure() {
    const due = await this.ctx.storage.getAlarm();
    if (due == null) await this.ctx.storage.setAlarm(Date.now());
  }
}

export default {
  async scheduled(event, env, ctx) {
    if (!env.DISCORD_BOT_TOKEN) return;
    ctx.waitUntil(env.BOT.get(env.BOT.idFromName('bot')).ensure());
  },
};
