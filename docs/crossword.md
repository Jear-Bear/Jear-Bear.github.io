# Japanese Crossword

`/tools/crossword/` is a daily Japanese crossword with three modes, picked at
the top of the page:

- **かな (Kana)**: English clues, hiragana answers (most of this doc).
- **漢字 (Kanji)**: write each word in kanji, one per square (see "Kanji mode").
- **More**: crosswords from the player's own Anki deck, and bonus puzzles (see
  docs/supporting.md). Everything is free, past days included.

It was called Kana Crossword until the kanji mode arrived (Oct 2026); the
address didn't change. The kana puzzles follow the conventions of Japanese newspaper puzzles
(Yomiuri, Nikkei, the House of Representatives' quiz sheets):

- **One kana per square.** Small kana are written full size (きゃ → きや,
  っ → つ), dakuten stay (が is its own letter), and ー takes a square.
- **Black squares never touch side by side**, the four corners are white,
  and some squares belong to only one word. (Except on shape days, below.)
- **Numbering** is shared by across (ヨコのカギ) and down (タテのカギ).
- **Keyword (二重マス):** double-boxed squares, read in order A, B, C…, spell
  a bonus word with its own clue.

Every day has eight puzzles: a **Mini** (5×5) and a **Daily** (9×9) at four
levels.

| Level | Answers from | Clues |
|---|---|---|
| Beginner | JLPT N5–N4, plus beginner fun words | English |
| Intermediate | JLPT N3–N2, plus intermediate fun words | English |
| Advanced | JLPT N1, plus slang, idioms and pop culture | English |
| Mixed (一般) | Every level, like a newspaper crossword | Japanese |

Every answer comes from the puzzle's own level. (Until Oct 6, 2026, up to
40% could come from the level below to help the fill, and solvers noticed
N5 words like さむい in Intermediate.) Each puzzle includes at least one word
from `data/crossword/extra-words.json` (food, pop culture, slang, folklore)
when the fill allows. Mixed was added on Oct 2, 2026 and back-filled for
Oct 1–4.

An answer of 3+ kana isn't reused at the same level for 7 days (Beginner,
Mixed) or 14 days (Intermediate, Advanced), and no answer appears twice on
the same day. The beginner list is only about 1,300 words, so a longer window
would run it dry. Two-kana answers may repeat: N1 has only ~150 of them and a
9×9 uses about ten, so blocking them made Advanced grids fail to fill.

Beginner and Advanced 9×9s keep entries to 5 kana (Intermediate and Mixed go
up to 7). Each level has only ~10–45 words of seven kana, and long slots were
the main reason those grids failed to fill.

## Daily streak

One streak for the whole page (`scripts/crossword/streak.js`): a day counts when at
least one of that day's puzzles (any mode, level or size) is finished **within 48 hours
of its release**, the New York Times rule. Puzzles come out at the player's midnight, so
a day's puzzles count until midnight at the end of the next day; order doesn't matter.
Finishing later is still a solve, just not for the streak. It's worked out from the
saved progress (each solve's `solvedAt`), so it follows a signed-in player between
devices.

- Above the puzzle: "🔥 3-day streak". When yesterday's puzzle is still open and the
  streak depends on it: "Solve yesterday's puzzle before midnight to keep your 3-day
  streak. Play yesterday's →".
- The solved screen shows the new streak; the stats line under How to play says
  "daily streak N (longest M)".

## Discord leaderboard

An opt-in leaderboard: each morning one message in a Discord channel lists the day's
finishers per puzzle. The results post never pings anyone (`allowed_mentions: { parse: [] }`).
It goes out through a channel webhook until the site's own bot is switched on, and then as the
bot, which also posts the day's crossword and has commands ([discord-bot.md](discord-bot.md)).

**Who's on it.** Signed-in players only, and only after they turn it on: Settings →
**Discord leaderboard** (a switch and a nickname, 2–20 letters, numbers, spaces, dots,
dashes or apostrophes; no @, links, mentions or Discord markdown). The nickname and the
switch belong to the account, so they cover every game. Turning it off deletes their
results. While it's off, the solved screen shows one line inviting them, at most once per
account per browser. Signed-out players see nothing new, and the daily puzzles stay free
with no account.

**What's sent.** When an opted-in player finishes a daily (kana or kanji, inside its 48
hours, the streak's rule), the page sends it once: `POST /public/board/result`
`{ game: 'crossword', puzzleId, seconds, revealed, checked }`. The Worker checks the
puzzle is a real published one (sealed days are opened with its key), that it's still
inside the 48 hours, and that the time isn't impossibly fast (8 s for a mini, 25 s for a
daily). The first result per puzzle counts. Deleting the account in the Sponsor desk also
deletes its profile and results.

**Points.**

| | Points |
|---|---|
| Finish a mini / a daily | 10 / 15 |
| No revealed squares | +5 |
| Streak | +1 per day of the current streak, up to +5 |
| Fastest three on a puzzle | +3 / +2 / +1, added when the daily post goes out |

The fastest are ranked with clean solves (no reveals) ahead of ones with reveals, then by
time, then by who finished first. A season is a calendar month, totalled across every game.

**The post.** At 9:05 Chicago time it posts yesterday's (Chicago date) results, laid out
like the Wordle app's group summary:

```
**Your group is on a 22 day crossword streak! 🔥**
**Your group is on a 5 day Wordle streak! 🔥**
Daily results for Wed, Nov 18 · 12 players, 31 solves
[Crossword · kana]  Beginner mini: 🥇 name 2:36 ✨ 👑  🥈 name 3:10  🥉 name 3:42
                    +4 more finished
[Kana Wordle]       Beginner · 4 kana:  👑 2/8: name, name · 3/8: name · X/8: name
[picture]
```

- **Group streak:** one per game, days in a row (up to the day posted) with at least one
  result from someone on the leaderboard.
- **Crossword:** per puzzle, the top three with medals and times (✨ no reveals), then
  "+N more finished". The day's fastest solve gets 👑.
- **Kana Wordle:** a block per daily (level and length), players grouped by score, best first
  (👑), losses last as X/8; 💡 used a hint. (Kana Wordle allows 8 guesses, so it's /8.)
- **The picture:** one card with the fastest crosswords and the best Kana Wordle games, drawn overnight
  by a GitHub workflow. When it's ready it replaces the lists above; otherwise they go out as text
  and the run an hour later looks again. A player shows with their Discord avatar if their account
  has Discord linked, otherwise a circle with their initial. For Wordle it has their colored squares
  (never the kana: results only store each guess's colors, `game_results.pattern`). Details:
  `docs/discord-bot.md`, "Pictures".

Puzzles nobody finished are left out, and a day nobody played gets no post. Mondays add
**Last week's points** (top 10, Monday to Sunday), and the 1st adds **Season winners**
(last month's top 3).
Each post is recorded in `discord_posts` (with Discord's message ID, and when its picture was
added), so it's never sent twice. If Discord answers with an error, it's logged and not
recorded, and the next cron run an hour later tries again.

**Turning it on.** In Discord: Server Settings → Integrations → Webhooks → New Webhook,
pick the results channel, Copy Webhook URL. In GitHub: add it as the secret
`DISCORD_CROSSWORD_WEBHOOK`, then run **Sponsor CRM deploy**. Without the secret nothing is
posted (results are still collected).

**A channel per game.** With only `DISCORD_CROSSWORD_WEBHOOK`, one post covers every game.
Add the secret `DISCORD_WORDLE_WEBHOOK` (a webhook in the Wordle channel) and Kana Wordle gets
its own post there, with its own weekly and monthly points; the crossword post then has only
the crossword (board.js `routes`). Each is recorded in `discord_posts` (`daily`,
`daily-wordle`) and retried on its own, and a missing picture never
holds a post up.

**Changing the time.** Once the Discord bot is live: the Bot tab in Sponsor desk
(`docs/discord-bot.md`). Until then: `DISCORD_POST_HOUR` and `DISCORD_POST_MINUTE` in
`workers/sponsor-crm/wrangler.toml` (America/Chicago, in steps of 5 minutes). The Worker checks
every 5 minutes, posts in the first 5 minutes from the set time and tries once more an hour later.

**Checking a post first.** `GET /api/board/preview?day=YYYY-MM-DD[&game=crossword|wordle]` on the Worker, with the
Sponsor desk's sign-in token, returns the message JSON exactly as it would be sent (nothing
is sent or saved). Without `day`, it's yesterday in Chicago. Add `&format=png` for the picture.

**Adding a game.** Make `workers/sponsor-crm/src/board-<game>.js` exporting one entry and add
it to `GAMES` in `board.js`:

- `id`: the game's name in `game_results` (e.g. `wordle`)
- `check(body, env)`: validate a result, return `{ puzzleId, day, seconds?, guesses?, hints?, revealed?, checked?, won }` or throw an `HttpError(400, …)`
- `points(row, streak)`: the points at insert time (`streak`: the current daily streak in that game)
- `compare(a, b)`: ranks a puzzle's finishers; `podium`: bonus points for the top places, or `null`
- `embeds({ day, byPuzzle, name, medal, fmtSeconds })`: the post's embeds for that game (`name(r)`: the player's name, escaped)
- `streakName`: the game in the group-streak line
- `streakWonOnly`: count only won games toward the streak

On the page, `scripts/games/board.js` has the Settings section (`mountBoardSettings`), the
invite (`boardInvite`) and `sendResult({ game, puzzleId, … })`.
Kana Wordle is the second game (`board-wordle.js`, docs/wordle.md); its embed comes after the
crossword's.
Code: `workers/sponsor-crm/src/board.js`, `board-crossword.js`, `board-wordle.js`, migration `0022_board.sql`.

## Search and link previews

The page's `<title>` and description are written for search ("Free Daily Japanese
Crossword (Kana and Kanji, JLPT N5 to N1)"). When the page is in Japanese, `app.js`
(`setMeta`, strings `meta.title` / `meta.desc`) swaps both to the Japanese version.
Search engines read the English in the HTML, since the language is a setting, not a
separate address. Links posted anywhere show `images/og/crossword.jpg` (1200×630) via
the Open Graph and X tags, and a WebApplication JSON-LD block describes the game.
`jareddesu.com/crossword` (the address printed on that image) is a short link that
redirects to the page.

## Sharing a result

The solved screen has **Share** (the phone's share sheet where there is one, otherwise
it copies) and **Copy result**. Both give a small grid of emoji squares, like Wordle's,
that shows how it went without giving away any answers:

```
Japanese Crossword · Beginner Mini · Wed, Nov 18, 2026
⏱️ 2:36  🔥 3
🟨🟩⬛🟩🟩
🟩🟧🟩🟩⬛
...
https://www.jareddesu.com/tools/crossword/
```

🟩 right first time, 🟧 right after Check (or auto-check) marked it wrong, 🟨 revealed,
⬛ black square (⬜ for the empty squares of kanji and deck puzzles). The streak shows
from 2 days. Squares Check marked wrong are remembered in each puzzle's progress as
`fixed`, so the 🟧 squares survive a reload and follow a signed-in account.

## Kanji mode

Answers are words written entirely in kanji (2–4 characters) from the same
JLPT lists, one kanji per square. Nearly every one is two characters, which
newspaper-style grids can't fill, so these are **freeform** grids
(`scripts/crossword/freeform.mjs`): each word is placed where it crosses a
word already in the grid, and words only touch where they cross. The empty
squares show as paper, not black squares. Mini fits in 5×5, Daily in 8×8.

- **Clues** come straight from the word list: the meaning and the reading
  (`student · がくせい`), or just the reading for Mixed (a 漢字の書き取り
  test). No clue-writing step, so `publish` adds the day's 8 kanji puzzles
  by itself and the nightly task needs no change.
- **Typing:** a Japanese IME (convert to kanji, then Enter), or the **tiles**
  under the grid: the current word's kanji mixed with others from the puzzle.
- **Left out:** する on readings, words in `blocklist.json`, and meanings
  about death, illness, war, bodily functions and the like.
- Answers aren't reused at the same level for 7 days when the list allows
  (Beginner's is small, about 400 words, so it sometimes can't).
- The keyword is a word hidden in the grid; a few small grids have none.

## Unchecked squares

An unchecked square ("unch") belongs to only one entry, so the solver gets
just one clue for it. Japanese-style patterns make a lot of them, so the
builder now generates up to 40 candidate patterns and keeps the one with the
fewest unches (then 10, then any, if a level struggles to fill). Unches also
count against a grid when picking among finished fills. Result: about 1–4
per Mini (was ~6) and 4–12 per Daily (was ~17), with every level still
filling in a few minutes a day.

## Shape days

Starting Oct 10, 2026, about one day in three the Mini or the Daily (sometimes
both) gets a fun NYT-style shape: black squares that touch and make a picture.
Daily shapes: stairs, gem, plus, X, pinwheel, heart and corners, plus
lopsided, quirky ones (tetris pieces, a snake, a bite out of one corner, a
staircase, a blob). Mini shapes: stairs, diagonal, pinwheel, window, tetris,
zigzag. They're defined in `SHAPES` in `scripts/crossword/construct.mjs` as a
motif of `#` squares; the rest of the grid is filled in around the motif.
Half the time the extra black squares come in mirrored pairs (a tidy,
designed look), the other half they're scattered (quirkier). Shapes can
appear mirrored or turned (the heart stays upright), and their entries stay
at 5 kana or less. To add a shape, add a motif: it must leave the white
squares connected.

A fully-crossed shaped grid like the NYT Mini rarely fills from kana word
lists, so if a shape won't fill at some level (usually the Beginner Mini),
that puzzle quietly gets a normal grid. The shape for a date is fixed
(`shapeFor` in `cli.mjs`), so every level shares it. Draft output says which
shape each puzzle got, and published puzzles carry a `shape` field.

## Twists

From Jan 8, 2027, just under two days a week the Mini or the Daily gets an NYT-style twist, at every
level (`scripts/crossword/twists.mjs`). It's worked out from the date (`twistFor`): each week has one
day of each kind, never two days in a row, and never on a size that has a shape that day. A note above
the puzzle says what the twist is.

- **Picture clues** (`pictures`): two drawings in a Mini, three in a Daily (two if three won't fit).
  A drawing is the clue for both words that cross in its square, and the answers differ: a sun is あつい
  across and あさ down. What each drawing can clue is in `data/crossword/pictures.json`, with a short
  nudge in English and Japanese for each word; the drawings are in `scripts/crossword/pictures.js`.
  Advanced words are too abstract to draw, so that level gets same kana on those days.
- **Same kana** (`same`): every ★ hides one kana, and every ◆ another. All of a kana's squares are
  marked, at least 4 in a Mini and 6 in a Daily, and never い, う or ん if the grid has something better.

If a twist won't fill, the puzzle gets a normal grid. Nothing about writing clues changes: every
entry still gets its ordinary clue and versions, and on a picture entry those are the **words** the
player can ask for.

**In the player.** A drawing or mark is large while its square is empty and moves to the corner once
there's a kana in it.

- A picture is never the only way in. The nudge is always beside it, "Clue in words" shows the
  ordinary clue, and screen readers hear what the picture is ("picture of the sun").
- Typing, deleting, Check, Autocheck and Reveal on a marked square do the same to all of its mates.
  Someone typing a whole word types through a square that just filled itself, and that letter is let
  go rather than landing in the next square.
- Points, streaks, sharing and the Discord leaderboard work as on any other puzzle. In the Discord
  Activity it's the same player. The daily Discord post uses the ordinary clue.

**In the data.** A published puzzle has `twist: { kind: 'pictures', squares: [{ at: [row, col], pic }] }`
or `twist: { kind: 'same', marks: { '★': [[row, col], …], '◆': […] } }`, and a pictured clue has
`pic: { id, en, ja }`. `check` makes sure they match the answers.

**Adding a picture:** draw it in `pictures.js`, then list its words in `pictures.json`. It needs two
words at a level that share a kana. `word` is the written form in `words.json`, so 熱い and 暑い stay
apart. A nudge never has the answer in it, and neither does the picture's own name.

**Trying one:** https://staging.jareddesu.com/tools/crossword/?date=2026-09-01 (picture clues) and
`?date=2026-09-02` (same kana). Those two dates exist only on staging
(`.github/staging/crossword-twists/`).

## Daily theme

Since Oct 6, 2026, each day has a loose theme (食べ物 Food & drink, 学校 School
days, 動物 Animals…), shown above the puzzle. The 24 themes are in
`data/crossword/themes.json` and come round in a fixed shuffled order, once
every 24 days. A word fits a theme when one of the theme's `words` appears in
the first two senses of its English meaning (none of `not` does), or, for
extra words, by tag. In each puzzle:

- one theme word is placed in the empty grid before the rest fills in,
- the bonus keyword is a theme word whenever the letters allow (almost always),
- of the first few grids that fill, the one with the most theme answers wins.

It's loose on purpose: favoring theme words throughout the search makes
grids fail to fill, so most answers are still ordinary words. Clues can nod
to the theme, but don't force it. Days before Oct 6 have no theme.

## Where the words and clues come from

- **Words:** JLPT vocabulary from
  [open-anki-jlpt-decks](https://github.com/jamsinclair/open-anki-jlpt-decks)
  (MIT; based on Jonathan Waller's JLPT lists, CC BY), pinned to a commit, plus
  the hand-picked `extra-words.json`. `blocklist.json` keeps grim or crude
  words out.
- **Clues:** there's no public database of crossword-style English clues
  for Japanese words (dictionaries only have plain definitions), so Claude
  writes them every day, following the style guide below.

The grid itself is built by code (`scripts/crossword/construct.mjs`), not
by Claude: a random Japanese-style pattern is filled by backtracking search
over the word list, then a keyword is picked from the fill's letters. The
same date always produces the same grids.

## Commands

```
node scripts/crossword/cli.mjs words           # rebuild data/crossword/words.json (after editing extra-words.json)
node scripts/crossword/cli.mjs status 3        # which of the next 3 days (from the earliest time zone) have no puzzles
node scripts/crossword/cli.mjs draft DATE      # build DATE's 8 puzzles (and pick its theme) into data/crossword/drafts/DATE.json
                                               # (for a day that's already published: only the levels it's missing)
node scripts/crossword/cli.mjs publish DATE    # check the clues, write data/crossword/puzzles/DATE.json
node scripts/crossword/cli.mjs seal            # encrypt the days more than 8 off (run it before committing)
node scripts/crossword/cli.mjs release         # open the ones that are close now, through the Worker (the daily Action runs it)
node scripts/crossword/cli.mjs check           # re-check every published day, and that none is readable too early
node scripts/crossword/cli.mjs kanji DATE      # add the kanji puzzles to a published day (publish does this itself)
node scripts/crossword/cli.mjs kanji all       # add them to every published day that has none
```

A daily 9×9 can take a minute or two to build. Drafts have the answers in
plain text and are git-ignored. Published files keep answers lightly encoded
so they don't show in view-source. `publish` refuses missing clues and
clues that give the answer away. English clues: over 140 characters, any
kana or kanji, or the answer's romaji. Japanese clues (Mixed): over 60
characters, no Japanese at all, the answer's kana inside a run of kana (for
two-kana answers, a run that is exactly the answer), or the answer's
written form (so 以外 can't clue 外).

## Clue style

The clues should read like a crossword's, not like a dictionary:

1. **English only.** No kana, kanji or romaji of the answer (the checker
   rejects them). Explaining a related Japanese word in English is fine:
   "Bow to it at a shrine".
2. **Match the answer's form.** A verb gets a verb clue ("Slice, or hang up
   on someone"), an adjective an adjective clue ("Like ghost-pepper
   ramen"). Flag register and grammar in parentheses: (humble), (honorific),
   (casual), (counter), (loanword), (onomatopoeia), (prefix).
3. **Be specific.** Japanese has many homophones and most English glosses
   fit several words, so add the detail that points to this one:
   "Ice, or shaved-ice dessert base", not just "Ice".
4. **Have fun.** Use puns, misdirection, fill-in-the-blanks ("Super ___
   Bros."), pop culture (anime, games, J-pop, memes, konbini life), and a
   wink when the word is funny. Keep it kind: nothing mean, crude or about
   real tragedies.
5. **Pitch it to the level.**
   - Beginner: friendly and direct. The definition comes first, with one fun
     hook.
   - Intermediate: some wordplay. Expect the solver to know common
     expressions.
   - Advanced: misdirection and cultural knowledge. Still fair.
6. **Keep it short:** under about 100 characters (140 at most).
7. **Keyword clue:** clue the bonus word itself. The solver also sees the
   letters fill in from the double-boxed squares.

Examples:

| Answer | Clue |
|---|---|
| すし (寿司) | Conveyor-belt cuisine |
| まりお (マリオ) | Plumber who'd rather stomp a goomba than fix your sink (loanword) |
| きる (切る) | Slice, or hang up the phone |
| まいる (参る) | Humble way to say "go" or "come" |
| まずい | Yuck! (about food) |
| しやちよう (社長) | Big boss with the corner office |
| ゆるきやら (ゆるキャラ) | Kumamon, for one |
| つんどく (積ん読) | Your to-read pile, as a lifestyle |

## Clue versions (Settings → Clues)

Players choose the clue **language** (Auto: English, Japanese for Mixed; or
always English, or always Japanese) and **style** (fun hints like a real
crossword, or plain definitions). So each clue of a published day has four
versions in `alt: { en: { fun, def }, ja: { fun, def } }`; `clue` stays as the
fallback (older days, deck puzzles):

- **en.def**: filled in from the word list's meaning by `clues-todo`; tidy it to
  the sense that fits the answer.
- **en.fun**: like "Clue style" below.
- **ja.fun**: like "Japanese clue style" below: playful, natural Japanese.
- **ja.def**: a short, plain Japanese definition (辞書のような説明), like
  「日本の首都」 for 東京.
- Japanese versions never contain the answer's reading (in kana) or, for kanji
  answers, any of its kanji. English ones never contain kana, kanji or the
  answer's romaji. Kanji answers' readings are added by the page when the
  player asks for them, so leave them out.

```
node scripts/crossword/cli.mjs clues-todo DATE    # lists the clues without versions → data/crossword/drafts/DATE-clues.json
node scripts/crossword/cli.mjs clues-apply DATE   # checks them and adds them to the day
```

## Japanese clue style (Mixed)

Write them like a Japanese newspaper crossword (読売・日経のクロスワード):

1. **Japanese only**, natural and short (under about 40 characters, 60 at
   most). Never the answer's kana or its kanji, even inside another word.
2. **Fill-in-the-blank with ＿＿** works well: 『猫に＿＿』, 『＿＿は友を呼ぶ』,
   『交通＿＿』. Proverbs, set phrases and compounds are fair game.
3. **Opposites and definitions:** 「有利の反対」, 「種から芽が出ること」.
4. **Match the form:** a verb clue for a verb (「肩を＿＿。気を＿＿」), an
   adjective clue for an adjective (「おいしくない」).
5. **Have fun:** anime, games, konbini life, Japanese culture
   (「メイとサツキが森で出会う、大きなもふもふ」). Keep it kind.
6. **Katakana words** are clued in Japanese too: 「お昼ごはんのカタカナ語」.

| Answer | Clue |
|---|---|
| ぼう (棒) | 犬も歩けば＿＿に当たる |
| かわら (瓦) | 日本家屋の屋根に並ぶ、焼き物の板 |
| ねこじた (猫舌) | 熱いものが苦手な口 |
| ととろ (トトロ) | メイとサツキが森で出会う、大きなもふもふ |

## Puzzles made ahead of time

Four weeks of puzzles are kept ready, so a missed week never leaves a day without one. The
repo is public, so a day more than 8 days off is **sealed**: its file is encrypted with the
sponsor Worker's public key (`data/crossword/bonus/key.json`; the private half lives only in
the Worker's database), and its answers are kept as salted hashes in `sealed-answers.json`
so later drafts can still avoid them. Eight days stay readable because the page's offline
download takes that many (`scripts/crossword/ahead.mjs`).

Every day at 10:17 UTC the **Crossword release** Action (`crossword-release.yml`) opens the days that
are now 8 off or closer, through the Worker (`POST /public/crossword/day`, which refuses a
later day), checks them and commits them as ordinary files. If it misses a day there's a
week to spare, and the page asks the Worker itself for a day that's still sealed.

## Weekly routine (Claude Code)

A Claude Code routine ("Weekly Kana Crossword", Mondays 9:10 AM Central) makes the puzzles.
It makes at most 14 days in one run, so from ten days ready it takes two or three runs to
reach four weeks; after that each run makes the seven that are missing. Its prompt:

```
Weekly Kana Crossword for jareddesu.com. This runs every Monday and keeps about four weeks of puzzles ready, so a missed week never leaves a day without one. Jared chose to have this routine publish and merge on its own.
0. Repo setup. If /home/user/Jear-Bear.github.io isn't a git checkout, call add_repo with owner Jear-Bear, repo Jear-Bear.github.io, access "push", clone it as that tool says (into /home/user/Jear-Bear.github.io), and work there. Run: git fetch origin main && git checkout -B claude/crossword-$(date -u +%Y%m%d) origin/main. If the repo can't be attached or cloned, stop and reply with the exact error.
1. Make the list of dates to publish.
   a. Run: node scripts/crossword/cli.mjs status 28. Every date in "missing" (today in Kiribati, UTC+14, and the 27 days after it) goes on the list.
   b. Missed days: run this, which prints any of the 7 days before status's "today" that have no puzzles: node -e 'const fs=require("fs"),t=JSON.parse(require("child_process").execSync("node scripts/crossword/cli.mjs status 1")).today;for(let i=7;i>0;i--){const d=new Date(Date.parse(t)-i*864e5).toISOString().slice(0,10);if(!fs.existsSync("data/crossword/puzzles/"+d+".json"))console.log(d)}'  Add those dates to the list.
   Sort the list oldest first and keep only the first 14 dates: that's the most for one run, and the rest wait for next Monday. If the list is empty, skip to step 7. Read "Clue style", "Japanese clue style" and "Clue versions" in docs/crossword.md once now; you don't need to read them again. Then do steps 2 to 4b for one date at a time, oldest first (each draft avoids the answers of the days before it, so the order matters).
2. Run: node scripts/crossword/cli.mjs draft DATE. Open data/crossword/drafts/DATE.json. First read every answer: if any is crude, sexual, gross, or about death, illness or tragedy, add its kanji form to data/crossword/blocklist.json, delete the draft and draft that date again. If the output has a "Twist:" line, that day has a twist ("Twists" in docs/crossword.md) and the draft already has everything for it: leave every "twist" and "pic" field as it is.
3. For each of its 8 puzzles, fill in "clue" for every entry and for the keyword. Beginner, intermediate and advanced: follow "Clue style" exactly: English only, crossword-style (puns, misdirection, fill-in-the-blanks, pop culture), matched to the answer's part of speech and register, specific enough to tell apart homophones, pitched to the puzzle's level, under 100 characters. Mixed: follow "Japanese clue style": natural Japanese like a newspaper crossword, under 40 characters, ＿＿ blanks, proverbs, opposites and pop culture welcome. Use "word", "reading" and "meaning" to understand each answer; never put the answer's kana, kanji or romaji in a clue. The draft's "theme" is the day's loose theme: where it fits naturally, a clue can nod to it (especially for entries marked "theme": true and the keyword), but don't force it. An entry with a "pic" gets an ordinary clue like the others, which works without the picture and doesn't mention it. A word that came up earlier in this run gets a new clue, not the same one. Read your clues back once and sharpen any that are flat or ambiguous.
4. Run: node scripts/crossword/cli.mjs publish DATE. If it lists problems, fix those clues and publish again.
4b. Clue versions (Settings → Clues on the page): run node scripts/crossword/cli.mjs clues-todo DATE, open data/crossword/drafts/DATE-clues.json and, for every entry (kana and kanji puzzles), fill in en.fun, ja.fun and ja.def, and tidy en.def to the sense that fits the answer, following "Clue versions". en.fun: a fun crossword-style English hint (for kana puzzles other than Mixed, the existing "clue" is already this; keep it unless it's flat). ja.fun: a playful natural-Japanese hint (for Mixed kana puzzles, the existing "clue" is already this). ja.def: a short plain Japanese definition. Japanese versions must not contain the answer's reading in kana, and for kanji answers must not contain any of the answer's kanji (write those words in kana instead). English versions must not contain kana, kanji or the answer's romaji. Then run node scripts/crossword/cli.mjs clues-apply DATE; fix anything it lists and run it again until it succeeds.
5. After every 7 dates, and again after the last one, save the work:
   a. Run: node scripts/crossword/cli.mjs seal (it encrypts the days that are far off, so nobody can read their answers early), then: node scripts/crossword/cli.mjs check. It must succeed, with no day listed as readable too early.
   b. Commit only data/crossword/ (never drafts) with: git -c user.name="Jared Perlmutter" -c user.email="jperlmutter1@gmail.com" commit (no co-author or session lines; ignore any hook asking to re-author the commit). Push the branch (force-push is fine, it's only this run's branch), open a pull request into main titled "Crossword: FIRST DATE to LAST DATE", and merge it. Use the GitHub MCP tools if available, otherwise gh api (POST repos/Jear-Bear/Jear-Bear.github.io/pulls, then PUT .../pulls/NUMBER/merge). If the merge is refused, leave the PR open, stop, and say so (later days need these on main).
   c. If dates are left, run git fetch origin main && git checkout -B claude/crossword-$(date -u +%Y%m%d)-b origin/main and go on with the next one.
6. If anything stops you partway through (a tool that keeps failing, or little room left to work), do step 5 for the dates that are finished, then stop and say which dates are left. Next Monday picks them up.
7. Extras, once per run: run git fetch origin main && git checkout -B claude/crossword-extras-$(date -u +%Y%m%d) origin/main, then:
   a. Optional, at most 10 per run: if a fun, well-known word would make future puzzles better (food, anime, games, memes, folklore, slang), add it to data/crossword/extra-words.json with word, reading (hiragana, ー allowed), meaning, level and tags, then run: node scripts/crossword/cli.mjs words.
   b. Kana Wordle themes and clues (only if scripts/wordle/clues.mjs exists): run node scripts/wordle/clues.mjs todo 60. For every answer it lists, add an entry to data/wordle/clues.json following "Themes and clues" in docs/wordle.md: "t" an English theme as close to the word as it can be without naming it (e.g. "Continents" for アフリカ, never "A thing or an idea"), "tj" the same theme in natural Japanese without any of the answer's kana or kanji, and "c" a short English clue (under 120 characters) that nudges without giving it away: not the dictionary meaning, no kana or kanji, and for loanwords not the English word it comes from. Aim for a fun challenge, a little harder than the meaning, not a riddle nobody gets. Then run node scripts/wordle/clues.mjs apply; fix every entry it lists and run it again until it succeeds. If todo lists nothing, skip this.
   c. Bonus puzzles (the page promises new ones every week): if the newest "made" date in data/crossword/bonus/index.json is 7 or more days before today, run: node scripts/crossword/cli.mjs bonus-draft 2. For each draft (data/crossword/drafts/bonus-NNN.json): first read every answer and apply the same safety check as step 2 (if one fails, add its kanji form to data/crossword/blocklist.json, delete that draft and run node scripts/crossword/cli.mjs bonus-draft 1 to replace it); then fill in "clue" for every entry and for the keyword the same way as step 3 (the draft's level and theme are in it; mixed gets Japanese clues); then run: node scripts/crossword/cli.mjs bonus-publish bonus-NNN, fixing any clues it lists and running it again until it succeeds. If the newest one is less than 7 days old, skip this.
   If anything changed, commit only data/crossword/ (never drafts) and data/wordle/ the same way as step 5, push, open a pull request titled "Crossword extras, bonus puzzles and Wordle clues", and merge it. If no dates were published and nothing changed here, reply "Nothing to publish" and stop.
Reply in one line with the dates published, the last day that now has puzzles, how many bonus puzzles and Wordle clues were added, and the PR links.
```

**When puzzles change.** Like Wordle, each visitor gets a new puzzle at their own local
midnight. The earliest time zone is UTC+14 (Kiribati), about 19 hours ahead of Central, so
`status` counts from Kiribati's date. Future days stay hidden in the player until the
visitor's own date reaches them; an open page switches to the new puzzle at midnight
(unless a puzzle is half done) and the solved card counts down to it.
