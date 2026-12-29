// What a player's Discord profile says while an Activity is open (scripts/activity/presence.js),
// and that the pages the hub opens still have what it needs (scripts/activity/hub.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, kanjiSets, nandokuLevels, payload, sender, TOOL } from '../../../scripts/activity/presence.js';

const state = (tool, s) => describe(tool, s).state;

test('says the tool, the level and how far along', () => {
  assert.deepEqual(describe('wordle', { mode: 'daily', len: '5', level: 'intermediate' }), { details: 'Kana Wordle', state: 'Daily · 5 kana · N3–N2' });
  assert.equal(state('wordle', { mode: 'practice', len: '4', level: 'mixed' }), 'Practice · 4 kana · all levels');
  assert.equal(state('crossword', { size: 'mini', level: 'beginner', finish: { seconds: 83 } }), 'Mini · N5–N4 · solved in 1:23');
  assert.equal(state('kana', { busy: true, mode: 'Smart review', count: '12 left' }), 'Daily review · 12 left');
  assert.equal(state('kanji', { busy: true, mode: 'Review', count: '1,204 left', selection: ['jlpt:5'] }), 'JLPT N5 · Daily review · 1,204 left');
  assert.equal(state('nandoku', { busy: true, mode: 'Challenge', count: 'Score 14', levels: ['06', '05', '07'] }), 'Levels 5–7 · Challenge run · Score 14');
  assert.equal(kanjiSets(['joyo', 'jlpt:1', 'jlpt:2', 'kanken:2']), 'Jōyō, JLPT N1 +2');
  assert.equal(nandokuLevels(['01', '08']), '2 levels');
  assert.equal(state('menu', {}), 'Choosing what to study');
});

test('never an answer, a character being drilled or the name of someone’s own list', () => {
  const said = JSON.stringify([
    describe('wordle', { mode: 'daily', len: '5', level: 'beginner', finish: { won: true, guesses: 3, word: 'さくらんぼ', pattern: 'ccccc' } }),
    describe('kana', { busy: true, mode: 'シ and ツ', count: 'ぬ' }),
    describe('kanji', { busy: true, mode: '学', count: '学校', selection: ['custom:my-secret-list'] }),
    describe('nandoku', { busy: true, mode: '魑魅', count: 'ちみ', levels: ['05'] }),
  ]);
  assert.match(said, /solved in 3\/8/);
  assert.doesNotMatch(said, /さくらんぼ|ccccc|シ|ツ|ぬ|学|魑魅|ちみ|secret/);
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
  show({ tool: 'kanji', s: {}, start: 0 }); await jobs.pop()();
  assert.equal(sent.length, 2);
  assert.ok(!('details_url' in sent[1]) && !('large_url' in sent[1].assets));
});

test('every page the hub opens has a <main>, one script of ours to start it, and relative styles', () => {
  const hub = fs.readFileSync(new URL('../../../scripts/activity/hub.js', import.meta.url), 'utf8');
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
