// What a player's Discord profile says while an Activity is open (scripts/activity/presence.js),
// and that the pages the hub opens still have what it needs (scripts/activity/mount.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, kanjiSets, nandokuLevels, payload, sender, startOf, TOOL } from '../../../scripts/activity/presence.js';

const state = (tool, s) => describe(tool, s).state;

const C = 'correct', P = 'present', O = 'close', A = 'absent';

test('says the tool, the level and how far along', () => {
  assert.deepEqual(describe('wordle', { mode: 'daily', len: '5', level: 'intermediate' }), { details: 'Kana Wordle', state: 'Daily · 5 kana · N3–N2' });
  assert.equal(state('wordle', { mode: 'practice', len: '4', level: 'mixed' }), 'Practice · 4 kana · all levels');
  assert.deepEqual(describe('crossword', { size: 'mini', level: 'beginner', filled: 6, of: 17, time: 40 }), { details: 'Kana Crossword · Mini', state: 'N5–N4 · 6/17 squares' });
  assert.equal(state('crossword', { size: 'mini', level: 'beginner', filled: 17, of: 17, done: true, time: 83 }), 'N5–N4 · solved in 1:23');
  assert.equal(state('kanjicross', { size: 'daily', level: 'advanced', filled: 2, of: 50, paused: true, time: 9 }), 'N1+ · paused');
  assert.equal(state('kana', { busy: true, mode: 'Smart review', count: '12 left' }), 'Daily review · 12 left');
  assert.equal(state('kana', { waiting: '20' }), '20 left today');
  assert.equal(state('kanji', { busy: true, mode: 'Review', count: '1,204 left', selection: ['jlpt:5'] }), 'JLPT N5 · Daily review · 1,204 left');
  assert.equal(state('kanji', { busy: true, mode: 'Quiz', count: '34 answered', selection: ['jlpt:5'] }), 'JLPT N5 · Quiz · 34 answered');
  assert.equal(state('kanji', { waiting: '20', selection: ['jlpt:5'] }), 'JLPT N5 · 20 left today');
  assert.equal(state('nandoku', { busy: true, mode: 'Challenge', count: 'Score 14', levels: ['06', '05', '07'] }), 'Levels 5–7 · Challenge run · Score 14');
  assert.equal(kanjiSets(['joyo', 'jlpt:1', 'jlpt:2', 'kanken:2']), 'Jōyō, JLPT N1 +2');
  assert.equal(nandokuLevels(['01', '08']), '2 levels');
  assert.equal(describe('menu', {}).details, 'Choosing what to study');
});

test('Wordle: a square per kana, the newest guess first, and it always fits', () => {
  const one = [P, A, A, A], two = [P, C, A, O], three = [C, C, C, C];
  assert.deepEqual(describe('wordle', { level: 'beginner', rows: [one, two] }), { details: 'Kana Wordle · N5–N4 · 2/8', state: '🟨🟩⬛🟦 🟨⬛⬛⬛' });
  assert.equal(describe('wordle', { level: 'beginner', rows: [one, two, three], won: true }).details, 'Kana Wordle · N5–N4 · solved in 3/8');
  const lost = describe('wordle', { level: 'intermediate', rows: Array(8).fill([P, P, P, P, P]) });
  assert.equal(lost.details, 'Kana Wordle · N3–N2 · X/8');
  assert.equal(lost.state.split(' ').length, 8);
  assert.ok(lost.state.length <= 128 && lost.details.length <= 128);
});

test('the crossword’s timer is the puzzle’s own, and stands still when it does', () => {
  const now = 1e12;
  assert.equal(startOf('crossword', { time: 90 }, 0, null, now), now - 90000);
  assert.equal(startOf('crossword', { time: 91 }, 0, now - 90000, now + 1900), now - 90000);      // no new update for a second of drift
  assert.equal(startOf('crossword', { time: 91 }, 0, now - 90000, now + 60000), now + 60000 - 91000); // after a pause
  assert.equal(startOf('crossword', { time: 91, paused: true }, 0, now, now), null);
  assert.equal(startOf('kanji', {}, 5, null, now), 5);
  assert.ok(!('timestamps' in payload('crossword', { done: true }, null)));
});

test('never an answer, a character being drilled or the name of someone’s own list', () => {
  const said = JSON.stringify([
    describe('wordle', { mode: 'daily', len: '5', level: 'beginner', rows: [[C, 'さ', P, A, A]], word: 'さくらんぼ' }),
    describe('crossword', { size: 'mini', level: 'beginner', filled: 3, of: 9, letters: 'さくら' }),
    describe('kana', { busy: true, mode: 'シ and ツ', count: 'ぬ' }),
    describe('kanji', { busy: true, mode: '学', count: '学校', selection: ['custom:my-secret-list'] }),
    describe('nandoku', { busy: true, mode: '魑魅', count: 'ちみ', levels: ['05'] }),
  ]);
  assert.match(said, /1\/8/);
  assert.doesNotMatch(said, /[ぁ-ゖ]|シ|ツ|学|魑魅|secret/);
});

test('the pictures it points to exist', () => {
  Object.keys(TOOL).forEach((tool) => {
    const { large_image: url } = payload(tool, {}, 0).assets;
    assert.ok(fs.existsSync(new URL(`../../..${new URL(url).pathname}`, import.meta.url)), url);
  });
});

test('sends a change at most every few seconds, the latest one, and nothing twice', async () => {
  let t = 0; const queue = [], sent = [];
  const show = sender(async (a) => { sent.push(a && a.state); }, { gap: 5000, now: () => t, later: (f, ms) => queue.push([t + ms, f]) });
  const run = async (to) => { t = to; for (const q of queue.splice(0)) { if (q[0] <= t) await q[1](); else queue.push(q); } };
  const kana = (n) => ({ tool: 'kana', s: { busy: true, mode: 'Speed', count: `${n} left` }, start: 0 });
  show(kana(3)); await run(0);
  show(kana(2)); show(kana(1)); await run(1000);
  assert.deepEqual(sent, ['Speed round · 3 left']);
  await run(5000); show(kana(1)); await run(20000);
  assert.deepEqual(sent, ['Speed round · 3 left', 'Speed round · 1 left']);
  show(null); await run(30000);
  assert.equal(sent.at(-1), null);
});

test('a Discord that refuses the links still gets the text', async () => {
  const sent = []; const jobs = [];
  const show = sender(async (a) => { sent.push(a); if (a.details_url) throw new Error('invalid payload'); }, { later: (f) => jobs.push(f) });
  show({ tool: 'kanji', s: {}, start: 0 });
  while (jobs.length) await jobs.pop()();
  assert.equal(sent.length, 2);
  assert.ok(!('details_url' in sent[1]) && !('large_url' in sent[1].assets));
});

test('an update Discord refuses is tried again, slower, and the newest one is what stays', async () => {
  let ok = false; const sent = [], jobs = [], waits = [];
  const show = sender(async (a) => { if (!ok) throw new Error('rate limited'); sent.push(a.state); }, { now: () => 0, later: (f, ms) => { waits.push(ms); jobs.push(f); } });
  show({ tool: 'kana', s: { waiting: '3' }, start: 0 });
  await jobs.pop()(); await jobs.pop()(); await jobs.pop()();
  assert.deepEqual(waits, [0, 5000, 10000, 20000]);
  show({ tool: 'kana', s: { waiting: '2' }, start: 0 }); ok = true;
  assert.equal(jobs.length, 1);
  await jobs.pop()();
  assert.deepEqual(sent, ['2 left today']);
  assert.equal(jobs.length, 0);
});

test('turning it off isn’t sent forever when the SDK dislikes Discord’s empty answer', async () => {
  let n = 0; const jobs = [];
  const show = sender(async () => { n += 1; throw new Error('Expected object, received null'); }, { later: (f) => jobs.push(f) });
  show(null);
  while (jobs.length) await jobs.pop()();
  assert.equal(n, 3);
});

test('every page the hub opens has a <main>, one script of ours to start it, and relative styles', () => {
  const hub = fs.readFileSync(new URL('../../../scripts/activity/mount.js', import.meta.url), 'utf8');
  const pages = [...hub.matchAll(/^ {2}(\w+): `\$\{SITE\}(\/[\w/]+\/)`/gm)];
  assert.deepEqual(pages.map((p) => p[1]).sort(), Object.keys(TOOL).filter((t) => t !== 'menu').sort());
  pages.forEach(([, tool, path]) => {
    const html = fs.readFileSync(new URL(`../../..${path}index.html`, import.meta.url), 'utf8');
    assert.match(html, /<main id="main">/, tool);
    const modules = [...html.matchAll(/<script type="module" src="([^"]+)"/g)].map((m) => m[1]).filter((s) => !s.startsWith('http'));
    assert.equal(modules.length, 1, `${tool}: ${modules}`);
    if (path.startsWith('/tools/')) assert.match(html, /<script src="\.\.\/\.\.\/scripts\/app\/shell\.js\?v=\d+" defer>/, tool);
  });
});

test('no page of the Activity reloads by itself or moves away (Discord connects a frame only once), or uses what Discord blocks', () => {
  const dir = new URL('../../../scripts/activity/', import.meta.url);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js') && x !== 'discord-sdk.js')) {
    // hub.js may, in one place: the way back from a tool that couldn't have a frame
    const js = fs.readFileSync(new URL(f, dir), 'utf8').replace(f === 'hub.js' ? 'if (onPage) { await Promise.race([Promise.resolve(saveNow()), wait(2500)]); location.reload(); return; }' : '\0', '');
    assert.doesNotMatch(js, /location\.(?:reload|assign|replace)\(|location(?:\.href)?\s*=[^=]/, f);
    // "document.open, write, and writeln are disabled in embedded apps"
    assert.doesNotMatch(js.replace(/\/\/.*$/gm, ''), /(?:document|doc|contentDocument)\.(?:open|write|writeln)\(/, f);
  }
});

test('each update says what became of it, for the tag on staging', async () => {
  const told = [], later = [];
  let no = true;
  const send = sender(async () => { if (no) { no = false; throw new Error('Invalid activity'); } }, { later: (f) => later.push(f), tell: (a, e) => told.push([a.details, e && e.message]) });
  send({ tool: 'wordle', s: {}, start: null });
  while (later.length) await later.shift()();
  assert.deepEqual(told, [['Kana Wordle', 'Invalid activity'], ['Kana Wordle', undefined]]);
});

test('a full Wordle board, 8 guesses of 4 or 5 kana, fits on the line', () => {
  for (const len of [4, 5]) {
    const rows = Array.from({ length: 8 }, () => Array(len).fill('present'));
    const { details, state } = describe('wordle', { mode: 'daily', len: String(len), level: 'mixed', rows });
    assert.equal(state.split(' ').length, 8);
    assert.ok(state.length <= 128 && /X\/8/.test(details));
  }
});
