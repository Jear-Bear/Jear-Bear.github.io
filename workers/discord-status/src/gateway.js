// gateway.js — the bot's one open connection to Discord, which is what makes it show as online.
// It asks for no events (intents 0), so it can't see messages, servers' members or anything else.
//
// tick() does the next thing that's due and says how many milliseconds to wait before the next:
// connect, send the heartbeat Discord wants, change the line when the day changes, or nothing.
// index.js calls it from the Durable Object's alarm.
//
// Discord lets a bot start 1000 sessions a day and resets its token after that, so a dropped
// connection is resumed (that doesn't count), retries wait longer each time, and there's a much
// lower limit of our own.

import { lineFor } from './lines.js';

const BEAT = 0.85;                                   // of Discord's interval, so a late alarm is still in time
const HELLO_WAIT = 20000;
const SETTINGS_EVERY = 5 * 60000;
const MAX_STARTS = 60;                               // new sessions in 24 hours
const FATAL = new Set([4004, 4010, 4011, 4012, 4013, 4014]);      // a wrong token or a mistake here: retrying won't help
const FATAL_WAIT = 6 * 3600000;
const LOST = new Set([4003, 4007, 4009]);            // the session can't be resumed
const START = 'wss://gateway.discord.gg';
const HOUR = 3600000;

export const chicagoDay = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
export const presence = (line) => ({ since: null, afk: false, status: 'online', activities: [{ name: 'Custom Status', type: 4, state: line }] });
// Only ever Discord's own hosts (local tests use the override)
const safeUrl = (url, local) => { try { const u = new URL(url); return (u.protocol === 'wss:' && u.hostname.endsWith('.discord.gg')) || (local && u.hostname === '127.0.0.1') ? u.origin : null; } catch { return null; } };

export class Gateway {
  // open(url) → a WebSocket (addEventListener, send, close); load/save: kept between restarts;
  // settings() → { on, … }, the rest for lines.js; report({ state, … }): for the dashboard; wake(ms): tick again in ms
  constructor({ token, open, load, save, settings, report = async () => {}, wake, startUrl = START, local = false, now = Date.now, random = Math.random }) {
    Object.assign(this, { token, open, load, save, settings, report, wake, startUrl, local, now, random });
    this.ws = null; this.ready = false; this.kept = null; this.conf = null; this.confAt = -Infinity;
  }

  async tick() {
    this.kept ||= { session: null, seq: null, fails: 0, retryAt: 0, starts: [], ...(await this.load()) };
    const t = this.now(), k = this.kept;
    if (t - this.confAt >= SETTINGS_EVERY) {
      try {
        this.conf = await this.settings(); this.confAt = t;
        if (this.conf.on && this.ready) await this.report({ state: 'online', line: this.today });      // still here
      } catch (e) { console.error('Status: settings', e.message); if (!this.conf) return 60000; }
    }
    if (!this.conf.on || !this.token) { await this.stop(); return null; }

    if (!this.ws) {
      if (t < k.retryAt) return k.retryAt - t;
      return this.connect();
    }
    if (!this.interval) {                            // Discord hasn't said hello yet
      if (t - this.openedAt < HELLO_WAIT) return HELLO_WAIT - (t - this.openedAt);
      return this.drop('no hello');
    }
    if (t < this.nextBeat) return this.nextBeat - t;
    if (!this.acked) return this.drop('no answer to the heartbeat');
    this.beat();
    if (this.ready) this.sayLine();
    await this.save(k);
    return (this.ws ? this.nextBeat : k.retryAt) - this.now();      // it may have closed meanwhile
  }

  async connect() {
    const k = this.kept, t = this.now();
    if (!k.session) {
      k.starts = k.starts.filter((x) => t - x < 24 * HOUR);
      if (k.starts.length >= MAX_STARTS) return this.later(HOUR, 'too many new sessions today');
    }
    const url = (k.session && safeUrl(k.session.url, this.local)) || this.startUrl;
    this.interval = 0; this.ready = false; this.acked = true; this.openedAt = t;
    let ws;
    try { ws = await this.open(`${url}/?v=10&encoding=json`); } catch (e) { return this.fail(e.message || 'could not connect'); }
    this.ws = ws;
    // Events run one at a time, and an old connection's late events are ignored
    let queue = Promise.resolve();
    const on = (name, fn) => ws.addEventListener(name, (e) => { queue = queue.then(() => (this.ws === ws ? fn(e) : null)).catch((err) => console.error('Status:', name, err.message)); return queue; });
    on('message', (e) => this.message(JSON.parse(e.data)));
    on('close', (e) => this.closed(e.code));
    on('error', () => this.closed(1006));
    if (ws.accept) ws.accept();
    return HELLO_WAIT;
  }

  send(op, d) { try { this.ws.send(JSON.stringify({ op, d })); } catch { /* the close event follows */ } }
  beat() { this.acked = false; this.send(1, this.kept.seq); this.nextBeat = this.now() + this.interval; }

  async message(m) {
    const k = this.kept;
    if (Number.isInteger(m.s)) k.seq = m.s;
    if (m.op === 10) {
      this.interval = Math.max(5000, m.d.heartbeat_interval * BEAT);
      this.nextBeat = this.now() + this.interval * this.random();
      if (k.session) this.send(6, { token: this.token, session_id: k.session.id, seq: k.seq });
      else {
        k.starts.push(this.now());                   // counted before it's sent
        await this.save(k);
        this.today = this.line();
        this.send(2, { token: this.token, intents: 0, properties: { os: 'linux', browser: 'madamadatan', device: 'madamadatan' }, presence: presence(this.today) });
      }
      await this.wake(Math.max(0, this.nextBeat - this.now()));
    } else if (m.op === 1) this.beat();
    else if (m.op === 11) this.acked = true;
    else if (m.op === 7) await this.wake(await this.drop('Discord asked for a new connection', 1000));
    else if (m.op === 9) {
      if (m.d !== true) { k.session = null; k.seq = null; }
      await this.wake(await this.drop('session ended', 1000 + this.random() * 4000));
    } else if (m.op === 0 && (m.t === 'READY' || m.t === 'RESUMED')) {
      if (m.t === 'READY') k.session = { id: m.d.session_id, url: m.d.resume_gateway_url };
      else this.today = null;                        // the line may have changed while it was away
      this.ready = true; k.fails = 0; k.retryAt = 0;
      await this.save(k);
      this.sayLine();
      await this.report({ state: 'online', line: this.today });
    }
  }

  line() { return lineFor(chicagoDay(this.now()), this.conf); }
  sayLine() {
    const line = this.line();
    if (line === this.today) return;
    this.today = line;
    this.send(3, presence(line));
    this.report({ state: 'online', line }).catch(() => {});
  }

  async closed(code) {
    this.ws = null; this.ready = false;
    const k = this.kept;
    if (LOST.has(code) || FATAL.has(code)) { k.session = null; k.seq = null; }
    await this.wake(FATAL.has(code) ? await this.later(FATAL_WAIT, `Discord refused the connection (${code})`) : await this.fail(`closed (${code})`));
  }
  // Ours to end, and to pick up again: any code but 1000 and 1001 keeps the session
  drop(why, wait) {
    const ws = this.ws; this.ws = null; this.ready = false;
    try { ws.close(4000, 'reconnecting'); } catch { /* already gone */ }
    return wait == null ? this.fail(why) : this.later(wait, why);
  }
  fail(why) {
    const k = this.kept;
    k.fails++;
    if (k.fails === 5) { k.session = null; k.seq = null; }                 // resuming isn't working: start over
    return this.later(Math.min(30 * 60000, 2000 * 2 ** Math.min(k.fails, 12)) * (0.75 + this.random() / 2), why);
  }
  async later(ms, why) {
    const k = this.kept;
    k.retryAt = this.now() + ms;
    console.error('Status: offline,', why);
    await this.save(k);
    if (ms > 30000) await this.report({ state: 'offline', why, retryAt: new Date(k.retryAt).toISOString() });      // a blip isn't news
    return ms;
  }
  async stop() {
    const k = this.kept, was = this.ws;
    if (was) { this.ws = null; this.ready = false; try { was.close(1000, 'off'); } catch { /* already gone */ } }
    if (was || k.session) { k.session = null; k.seq = null; k.retryAt = 0; k.fails = 0; await this.save(k); await this.report({ state: 'off' }); }
  }
}
