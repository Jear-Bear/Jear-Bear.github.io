// The Kanji Trainer's quiz rounds (scripts/kanji/quiz.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { round, load, TYPES } from '../../../scripts/kanji/quiz.js';

const play = (r, right, max = 1000) => { const seen = []; for (let i = 0; i < max; i++) { const q = r.next(); if (!q) break; seen.push(q); r.answer(q, right(q, i)); } return seen; };

test('a round asks as many as it says, each kanji once before any twice', () => {
  const r = round({ pool: '一二三四五六七八九十', types: ['meaning', 'reading'], length: 10 });
  const seen = play(r, () => true);
  assert.equal(seen.length, 10);
  assert.equal(new Set(seen.map((q) => q.char)).size, 10);
  assert.deepEqual([r.asked, r.right, r.best, r.missed.size], [10, 10, 10, 0]);
});

test('misses come back, a few questions later and at most twice, and only the first try counts', () => {
  const r = round({ pool: '一二三四五六七八九十', types: ['meaning'], length: 10 });
  let bad = null;
  const seen = play(r, (q) => { bad ||= q.char; return q.char !== bad; });
  assert.deepEqual([r.asked, r.right, [...r.missed].length], [10, 9, 1]);
  const at = seen.map((q, i) => (q.char === bad ? i : -1)).filter((i) => i >= 0);
  assert.equal(at.length, 3);
  assert.ok(at[1] - at[0] >= 4);
});

test('a small list can be ground for as long as you like, never the same kanji twice in a row', () => {
  const r = round({ pool: '一二三', types: ['meaning'] });
  const seen = play(r, () => true, 500);
  assert.equal(seen.length, 500);
  assert.ok(seen.every((q, i) => !i || q.char !== seen[i - 1].char));
});

test('kanji that can’t be asked are left out, and an empty round ends at once', () => {
  const can = (c, t) => c !== '二' && t !== 'writing';
  const r = round({ pool: '一二三', types: ['meaning', 'writing'], length: 20, can });
  assert.ok(play(r, () => true).every((q) => q.char !== '二' && q.type === 'meaning'));
  assert.equal(round({ pool: '一', types: ['writing'], can }).next(), null);
});

test('options from an older or broken save fall back to something that works', () => {
  globalThis.localStorage = { getItem: () => '{"options":{"types":["nope"],"length":7},"best":"x"}' };
  assert.deepEqual(load(), { options: { from: 'lists', types: ['meaning', 'reading'], length: 25 }, best: 0 });
  delete globalThis.localStorage;
  assert.equal(load().options.length, 25);
  assert.equal(TYPES.length, 5);
});
