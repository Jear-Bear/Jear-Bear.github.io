# Scheduling, stats and XP in the trainers

Shared by the Kana, Kanji and Nandoku trainers.

| File | What it does |
|---|---|
| `scripts/fsrs.js` | FSRS-6 with the published default weights, due dates, the review log, today's cleared count. No DOM. |
| `scripts/kanji/srs.js` | Card model and today's queue for Kanji and Nandoku. FSRS by default, or fixed steps. |
| `scripts/kana/engine.js` | Kana. FSRS picks the day; inside a session, repeats are spaced by number of cards. |
| `scripts/study-stats.js` | The stats page: calendar, forecast, true retention, memory strength. |
| `scripts/study-finish.js` | The end-of-session XP and level-up card, and the "Today" bar. |

**Target retention** (80–95%, default 90) is in each trainer's settings. A change applies as each
card comes up for review; nothing is rescheduled in bulk.

**Older progress** keeps its due dates. Memory strength starts from the old box (a card waiting 30
days gets about 30 days), then follows your answers.

**Today's queue** is everything due plus the new-per-day allowance. There are no batches. Every
answer saves straight away, so leaving is always safe and the rest is still there. Missed cards stay
in today's queue until you get them right.

**True retention** counts only cards last seen on an earlier day (`global.ret`). The last 4,000
answers are kept in `store.log`, enough to tune the FSRS weights to a person later.

**XP** is mastery XP plus 2 for each right answer in the queue (1 in practice). It never goes down.

## Extra practice and writing

- Extra practice (Kanji, Nandoku) and Custom study (Kana) only use what's already been started. New items come from
  the daily queue, where they're introduced first. A single kanji opened from its detail card is introduced too.
- Writing questions (`scripts/study-writing.js`) are answered on screen or on paper: `settings.writeOn` is `screen`,
  `paper` or unset (ask the first time). On paper you grade yourself: pass counts as good, again as again.
- Kana writing is its own Custom study mode. It keeps its own records in `store.write` (same shape as `store.kana`),
  so it never moves a kana's reading schedule, mastery or stage unlocks.

## Quizzes (Kanji Trainer)

`scripts/kanji/quiz.js` runs a round (which kanji, what to ask, the score) with no page code in it; `scripts/kanji/app.js`
asks the questions with the same cards as a review. A quiz writes nothing to the trainer's store: no due dates, memory
strength, trouble spots, answer counts, streak, XP or rank, so nobody can grind their level or upset their schedule.
Only the last options and the best run are kept, in `jareddesu.kanji.quiz.v1`, in this browser. Any list can be
quizzed, started or not. Only first tries count; a miss comes back a few questions later, up to twice.
