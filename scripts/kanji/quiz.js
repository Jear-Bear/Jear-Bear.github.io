// quiz.js — quiz rounds for the Kanji Trainer: any kanji, any time, as often as you like.
//
// Kept apart from the schedule on purpose. A quiz never touches the trainer's store: no due
// dates, memory strength, trouble spots, answer counts, XP or rank. All it keeps is your last
// options and your best run, in a key of its own that isn't synced.
//
// round() has no DOM and knows nothing about the page, so something else can ask the questions.

const KEY = 'jareddesu.kanji.quiz.v1';
export const TYPES = ['meaning', 'reading', 'reverse', 'typed', 'writing'];
export const LENGTHS = [10, 25, 50, 0];          // 0: until you stop
const BACK_IN = 4;                               // a miss is asked again this many questions later
const TRIES = 2;                                 // at most this many more times

const mix = (list, rand) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

// pool: kanji to draw from. types: question types. can(kanji, type): false if it can't be asked.
// length: questions that count, or 0 for no end. Only first tries count towards the score.
export function round({ pool, types, length = 0, can = () => true, rand = Math.random }) {
  const kinds = (c) => types.filter((t) => can(c, t));
  const chars = [...new Set(pool)].filter((c) => kinds(c).length);
  let bag = [], turn = 0, last = null;
  const again = [];
  const s = {
    length, chars, asked: 0, right: 0, run: 0, best: 0, missed: new Set(),
    // The next question, { char, type, retry }, or null when the round is over
    next() {
      const over = length && s.asked >= length;
      const i = again.findIndex((q) => over || q.at <= turn);
      if (i >= 0) { const [q] = again.splice(i, 1); last = q.char; return { char: q.char, type: q.type, retry: q.tries }; }
      if (over || !chars.length) return null;
      if (!bag.length) {                         // everything once before anything twice
        bag = mix(chars, rand);
        if (bag.length > 1 && bag[bag.length - 1] === last) bag.unshift(bag.pop());
      }
      last = bag.pop();
      const k = kinds(last);
      return { char: last, type: k[Math.floor(rand() * k.length)], retry: 0 };
    },
    answer(q, ok) {
      turn++;
      if (!q.retry) {
        s.asked++;
        if (ok) { s.right++; s.run++; s.best = Math.max(s.best, s.run); } else { s.run = 0; s.missed.add(q.char); }
      }
      if (!ok && q.retry < TRIES) again.push({ char: q.char, type: q.type, tries: q.retry + 1, at: turn + BACK_IN - 1 });
    },
  };
  return s;
}

// ---------------------------------------------------------------- what's remembered
const clean = (x) => {
  const o = (x && x.options) || {};
  const types = TYPES.filter((t) => (o.types || []).includes(t));
  return {
    options: { from: typeof o.from === 'string' ? o.from : 'lists', types: types.length ? types : ['meaning', 'reading'], length: LENGTHS.includes(o.length) ? o.length : 25 },
    best: Math.max(0, Math.floor(Number(x && x.best)) || 0),
  };
};
export function load() { try { return clean(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { return clean(null); } }
export function save(x) { try { localStorage.setItem(KEY, JSON.stringify(x)); } catch { /* private mode: only this visit */ } }
export function forget() { try { localStorage.removeItem(KEY); } catch { /* private mode */ } }
