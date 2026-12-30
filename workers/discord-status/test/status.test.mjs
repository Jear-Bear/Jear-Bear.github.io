// The connection and the daily line, with a pretend Discord and a clock that's moved by hand.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Gateway, chicagoDay } from '../src/gateway.js';
import { LINES, DATES, MAX_LENGTH, change, cleanDates, cleanLines, lineFor, linesFrom, plus, soonest } from '../src/lines.js';

console.error = () => {};
const MIN = 60000, HOUR = 60 * MIN;

function world({ conf = { on: true }, kept, start = '2026-12-30T18:00:00Z' } = {}) {
  const w = { now: Date.parse(start), sockets: [], kept, reports: [], conf, next: null };
  w.make = () => new Gateway({
    token: 'test-token', now: () => w.now, random: () => 0.5,
    open: async (url) => {
      if (w.down) throw new Error('no connection (503)');
      const on = {};
      const ws = { url, sent: [], on, addEventListener: (n, f) => { on[n] = f; }, send: (s) => ws.sent.push(JSON.parse(s)), close: (code) => { ws.closed = code; } };
      w.sockets.push(ws);
      return ws;
    },
    load: async () => structuredClone(w.kept), save: async (k) => { w.kept = structuredClone(k); },
    settings: async () => { if (w.dbDown) throw new Error('D1'); return w.conf; },
    report: async (r) => { w.reports.push(r); }, wake: async (ms) => { w.next = ms; },
  });
  w.g = w.make();
  w.tick = async () => { w.next = await w.g.tick(); return w.next; };
  w.say = (m, ws = w.sockets.at(-1)) => ws.on.message({ data: JSON.stringify(m) });
  w.hello = () => w.say({ op: 10, d: { heartbeat_interval: 41250 } });
  w.online = async () => { await w.tick(); await w.hello(); await w.say({ op: 0, s: 1, t: 'READY', d: { session_id: 'abc', resume_gateway_url: 'wss://gateway-us-east1-b.discord.gg' } }); };
  // Runs the clock like the alarm does, with Discord answering every heartbeat
  w.run = async (ms, answer = true) => {
    const end = w.now + ms;
    while (w.next != null && w.now + w.next <= end) { w.now += Math.max(1, w.next); await w.tick(); if (answer && w.sockets.at(-1).sent.at(-1)?.op === 1 || answer && w.sockets.at(-1).sent.at(-1)?.op === 3) await w.say({ op: 11 }); }
    w.now = end;
  };
  return w;
}

test('it comes online with the day’s line and asks for no events', async () => {
  const w = world();
  await w.online();
  const [ws] = w.sockets, id = ws.sent[0];
  assert.equal(ws.url, 'wss://gateway.discord.gg/?v=10&encoding=json');
  assert.equal(id.op, 2);
  assert.equal(id.d.intents, 0);
  assert.equal(id.d.presence.status, 'online');
  assert.deepEqual(id.d.presence.activities, [{ name: 'Custom Status', type: 4, state: lineFor('2026-12-30') }]);
  assert.deepEqual(w.reports.at(-1), { state: 'online', line: lineFor('2026-12-30') });
  assert.ok(!JSON.stringify([w.reports, w.kept]).includes('test-token'));
});

test('it stays on one connection for days, in time with Discord, with a new line at midnight in Chicago', async () => {
  const w = world();
  await w.online();
  await w.run(72 * HOUR);
  assert.equal(w.sockets.length, 1);
  const beats = w.sockets[0].sent.filter((m) => m.op === 1).length;
  assert.ok(beats >= 72 * HOUR / 41250 && beats < 72 * HOUR / 30000, `${beats} heartbeats`);
  assert.deepEqual(w.sockets[0].sent.filter((m) => m.op === 3).map((m) => m.d.activities[0].state), ['2026-12-31', '2027-01-01', '2027-01-02'].map((d) => lineFor(d)));
});

test('a dropped connection is picked up again without a new session', async () => {
  const w = world();
  await w.online();
  await w.say({ op: 0, s: 7, t: 'X', d: {} });
  await w.sockets[0].on.close({ code: 1006 });
  assert.ok(w.next > 0 && w.next < 10000);
  w.now += w.next; await w.tick(); await w.hello();
  assert.equal(w.sockets[1].url, 'wss://gateway-us-east1-b.discord.gg/?v=10&encoding=json');
  assert.deepEqual(w.sockets[1].sent[0], { op: 6, d: { token: 'test-token', session_id: 'abc', seq: 7 } });
  await w.say({ op: 0, s: 8, t: 'RESUMED', d: {} });
  assert.equal(w.sockets[1].sent.at(-1).op, 3);
  assert.equal(w.kept.starts.length, 1);
});

test('restarted by Cloudflare: it resumes from what was kept', async () => {
  const w = world();
  await w.online();
  w.g = w.make();
  await w.tick(); await w.hello();
  assert.equal(w.sockets[1].sent[0].op, 6);
});

test('no answer to a heartbeat: it reconnects', async () => {
  const w = world();
  await w.online();
  await w.run(3 * MIN, false);
  assert.equal(w.sockets[0].closed, 4000);
  assert.ok(w.sockets.length > 1);
});

test('Discord’s own requests: reconnect, or start over', async () => {
  const w = world();
  await w.online();
  await w.say({ op: 7 });
  assert.equal(w.next, 1000);
  w.now += w.next; await w.tick(); await w.hello();
  assert.equal(w.sockets[1].sent[0].op, 6);
  await w.say({ op: 9, d: false });
  w.now += w.next; await w.tick(); await w.hello();
  assert.equal(w.sockets[2].sent[0].op, 2);
  await w.sockets[1].on.close({ code: 1006 });       // an old connection's late news
  assert.ok(w.g.ws);
});

test('it never gets near Discord’s limit on new sessions', async () => {
  const w = world();
  w.next = 0;
  for (const end = w.now + 24 * HOUR; w.now < end;) {        // every session is thrown out straight away
    w.now += Math.max(1, w.next); if (w.now >= end) break;
    await w.tick();
    if (!w.g.ws) continue;
    await w.hello();
    if (w.g.ws) await w.say({ op: 9, d: false });
  }
  assert.ok(w.sockets.filter((s) => s.sent.some((m) => m.op === 2)).length <= 60);
});

test('Discord down: it waits longer each time, up to half an hour or so', async () => {
  const w = world();
  w.down = true; await w.tick();
  const waits = [];
  for (let i = 0; i < 14; i++) { waits.push(w.next); w.now += w.next; await w.tick(); }
  assert.ok(waits[0] < 5000 && waits[3] > waits[0] && waits.at(-1) === 30 * MIN);
});

test('a refused token isn’t tried again and again', async () => {
  const w = world();
  await w.tick(); await w.hello();
  await w.sockets[0].on.close({ code: 4004 });
  assert.equal(w.next, 6 * HOUR);
  assert.equal(w.reports.at(-1).state, 'offline');
});

test('switched off: it goes offline within 5 minutes and stays off; the database being down changes nothing', async () => {
  const w = world();
  await w.online();
  w.dbDown = true; await w.run(10 * MIN);
  assert.equal(w.sockets.length, 1);
  assert.equal(w.sockets[0].closed, undefined);
  w.dbDown = false; w.conf = { on: false }; await w.run(6 * MIN);
  assert.equal(w.sockets[0].closed, 1000);
  assert.equal(w.next, null);
  assert.deepEqual(w.reports.at(-1), { state: 'off' });
});

test('the lines: all usable, and special dates have their own', () => {
  assert.equal(new Set(LINES).size, LINES.length);
  assert.deepEqual(cleanLines(LINES), LINES);
  assert.ok(LINES.every((l) => [...l].length <= MAX_LENGTH));
  assert.equal(lineFor('2027-01-01'), '今年もまだまだよろしくお願いします');
  assert.equal(lineFor('2027-07-04'), '鉛筆よし、受験票よし、実力まだまだ');
  assert.equal(lineFor('2027-07-03'), 'JLPTは明日。今夜は寝よう');
  assert.equal(lineFor('2027-12-05'), '鉛筆よし、受験票よし、実力まだまだ');
  assert.deepEqual(cleanLines([' あ ', 'あ', '', 5, 'x'.repeat(129)]), ['あ']);
  assert.equal(chicagoDay(Date.parse('2027-01-01T05:59:00Z')), '2026-12-31');
});

// The fewest days between two showings of the same line, out of the ordinary days
const gap = (days) => { const last = new Map(); let least = Infinity; days.forEach((x, i) => { if (x.special) return; if (last.has(x.text)) least = Math.min(least, i - last.get(x.text)); last.set(x.text, i); }); return least; };

test('over 20 years, no line is back sooner than it should be, and none is left out', () => {
  const days = linesFrom('2026-12-29', 7300, null);
  assert.equal(soonest(LINES.length), 57);
  assert.ok(gap(days) >= 57, `${gap(days)} days`);
  for (let i = 0; i + 200 <= days.length; i += 100) assert.equal(new Set(days.slice(i, i + 200).filter((x) => !x.special).map((x) => x.text)).size, LINES.length, `all shown from day ${i}`);
  assert.notDeepEqual(days.slice(64, 128).map((x) => x.text), days.slice(128, 192).map((x) => x.text), 'the order changes');
  assert.deepEqual(days.slice(0, 4).map((x) => x.text), ['今日の復習：848枚。助けて', 'かなワードル、6回目に賭けている', '年越しそばと年越し復習', '今年もまだまだよろしくお願いします'], 'carries on from what was already shown');
  for (const n of [1, 2, 3, 5, 9, 30]) {
    const own = linesFrom('2027-01-01', 1500, { lines: Array.from({ length: n }, (_, i) => `その${i}`), dates: [] });
    assert.ok(gap(own) >= soonest(n), `${n} lines: ${gap(own)}`);
  }
  assert.equal(lineFor('2030-05-05'), linesFrom('2030-05-01', 9)[4].text, 'the same however it’s asked');
});

test('changing the list over and over never brings back a line shown lately', () => {
  let set = null, day = '2027-01-05', n = 0;
  const shown = [], lines = [...LINES];
  for (let edit = 0; edit < 60; edit++) {
    for (let i = 0; i < 1 + (edit * 7) % 12; i++) { shown.push({ text: lineFor(day, set), special: Boolean(linesFrom(day, 1, set)[0].special) }); day = plus(day, 1); }
    const today = lineFor(day, set);
    if (edit % 3 === 0) lines.splice((edit * 11) % lines.length, 0, `新しいひとこと、その${++n}番目`);
    if (edit % 3 === 1) { const at = (edit * 5) % lines.length; if (lines[at] !== today) lines.splice(at, 1); }
    if (edit % 3 === 2) lines.reverse();
    set = change(set, { lines: [...lines] }, day);
    assert.equal(lineFor(day, set), today, 'today’s line stays');
  }
  assert.ok(gap(shown) >= 55, `${gap(shown)} days`);
});

test('taking lines off, putting them back and rewording them', () => {
  const day = '2027-01-20', today = lineFor(day), yesterday = lineFor('2027-01-19');
  const without = change(null, { lines: LINES.filter((l) => l !== today) }, day);
  assert.notEqual(lineFor(day, without), today, 'taken off today: another one right away');
  const back = change(without, { lines: LINES }, '2027-01-22');
  assert.equal(back.lines, undefined, 'the built-in list again');
  assert.ok(!linesFrom('2027-01-22', 50, back).some((x) => x.text === today));
  const reworded = `${yesterday}！`, edited = change(null, { lines: LINES.map((l) => (l === yesterday ? reworded : l)) }, day);
  assert.ok(!linesFrom(day, 50, edited).some((x) => x.text === reworded), 'still counts as shown yesterday');
  const fresh = change(null, { lines: [...LINES, 'まったく別の話です'] }, '2027-06-10');
  assert.ok(linesFrom('2027-06-10', 30, fresh).some((x) => x.text === 'まったく別の話です'), 'a new one doesn’t wait for the rest');
});

test('special dates stay with his own list, and can be changed or turned off', () => {
  const lines = ['あれこれ', 'それこれ', 'どれこれ'];
  assert.equal(lineFor('2027-12-04', { lines }), 'JLPTは明日。今夜は寝よう');
  assert.equal(lineFor('2027-10-31', change(null, { lines }, '2027-01-01')), '仮装のテーマは「敬語が完璧な人」');
  const dates = DATES.map((x) => (x.when === '10-31' ? { ...x, on: false } : x.when === 'jlpt' ? { ...x, text: 'がんばれ' } : x)).concat({ when: '01-20', text: 'おめでとう' });
  const set = change(null, { dates }, '2027-01-05');
  assert.ok(LINES.includes(lineFor('2027-10-31', set)));
  assert.equal(lineFor('2027-07-04', set), 'がんばれ');
  assert.equal(lineFor('2028-01-20', set), 'おめでとう');
  assert.equal(change(set, { dates: DATES }, '2027-01-06').dates, undefined);
  assert.ok(LINES.includes(lineFor('2027-01-01', change(null, { dates: DATES.map((x) => ({ ...x, on: false })) }, '2027-01-01'))), 'turned off on the day');
  assert.deepEqual(cleanDates([{ when: '02-30', text: 'x' }, { when: '02-29', text: 'うるう日' }, { when: '02-29', text: 'y' }, { when: '05-01', text: ' ' }, null]), [{ when: '02-29', text: 'うるう日' }]);
});
