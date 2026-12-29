# Japanese Crossword

`/tools/crossword/` is a daily Japanese crossword with three modes, picked at
the top of the page:

- **かな (Kana)**: English clues, hiragana answers (most of this doc).
- **漢字 (Kanji)**: write each word in kanji, one per square (see "Kanji mode").
- **My deck**: crosswords from the player's own Anki deck, for Crossword+
  members (see docs/crossword-plus.md).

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
- So that rule works for everyone, **yesterday's puzzles are free** too (older days are
  Crossword+). Their files aren't sealed yet anyway: a day is sealed once it's past
  everywhere (see crossword-plus.md).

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
- **The picture** (`board-image.js`): a dark card per game ("Kana Wordle, Nov 17"), a tile
  per player per puzzle, 8 to a row: their Discord avatar if their account has Discord
  linked, otherwise a circle with their initial in a color picked from their name; the name;
  for Wordle their colored squares (never the kana: results only store each guess's colors,
  `game_results.pattern`), for the crossword their time and ★ for no reveals. Drawn with
  satori 0.12 and resvg (both WebAssembly) and a Noto Sans JP subset (`assets/`, SIL Open
  Font License, `assets/OFL.txt`); kanji in a name are fetched from Google Fonts for just
  those characters. About 190 KB for 18 players.
- **Order of sending:** the text goes out first, then the picture is attached by editing that
  message. If the picture can't be drawn or attached, the post stays as text and the next cron
  run (an hour later) tries the picture again.
- **Cloudflare's free plan:** a cron run gets 10 ms of CPU, and drawing the picture takes
  far more (roughly half a second locally). Cloudflare allows occasional overruns, but if the
  run is stopped the post stays text-only (that's why the text goes first). Workers Paid
  ($5/month) allows 30 seconds a run and makes the picture reliable.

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
`daily-wordle`) and retried on its own, and every post's text goes out before any picture is
drawn.

**Changing the time.** `DISCORD_POST_HOUR` and `DISCORD_POST_MINUTE` in
`workers/sponsor-crm/wrangler.toml` (America/Chicago). The Worker only wakes at 14:05,
15:05 and 16:05 UTC (`[triggers]`), which is 8:05 to 10:05 Chicago in winter and 9:05 to 11:05 in
summer, and posts on the first run at or after the set time (up to two hours after). For a time
outside that, change that cron as well, in `wrangler.toml` and in `index.js` `scheduled`
(Cloudflare's free plan allows 5 cron triggers).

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
- `cards({ day, byPuzzle, displayName, avatarUrl, dayShort })`: its cards in the picture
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
node scripts/crossword/cli.mjs check           # re-check every published day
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

## Daily routine (Claude Code)

The puzzles are made by a Claude Code routine that runs every night in
this repo. Set it up at claude.ai/code → **Routines → New routine**:

- Repository: `Jear-Bear/Jear-Bear.github.io`
- Schedule: daily at midnight Central time (any time works, see below)
- Prompt:

```
Daily Kana Crossword for jareddesu.com. Jared chose to have this routine publish and merge on its own each night.
0. Repo setup. If /home/user/Jear-Bear.github.io isn't a git checkout, call add_repo with owner Jear-Bear, repo Jear-Bear.github.io, access "push", clone it as that tool says (into /home/user/Jear-Bear.github.io), and work there. Run: git fetch origin main && git checkout -B claude/crossword-$(date -u +%Y%m%d) origin/main. If the repo can't be attached or cloned, stop and reply with the exact error.
1. Run: node scripts/crossword/cli.mjs status 3. If "missing" is empty, reply "Nothing to publish" and stop. For each date in "missing" (oldest first, at most 2 dates per run), run: node scripts/crossword/cli.mjs draft DATE.
2. Open data/crossword/drafts/DATE.json. First read every answer: if any is crude, sexual, gross, or about death, illness or tragedy, add its kanji form to data/crossword/blocklist.json, delete the draft and draft that date again.
3. For each of its 8 puzzles, fill in "clue" for every entry and for the keyword. Beginner, intermediate and advanced: follow "Clue style" in docs/crossword.md exactly: English only, crossword-style (puns, misdirection, fill-in-the-blanks, pop culture), matched to the answer's part of speech and register, specific enough to tell apart homophones, pitched to the puzzle's level, under 100 characters. Mixed: follow "Japanese clue style": natural Japanese like a newspaper crossword, under 40 characters, ＿＿ blanks, proverbs, opposites and pop culture welcome. Use "word", "reading" and "meaning" to understand each answer; never put the answer's kana, kanji or romaji in a clue. The draft's "theme" is the day's loose theme: where it fits naturally, a clue can nod to it (especially for entries marked "theme": true and the keyword), but don't force it. Read your clues back once and sharpen any that are flat or ambiguous.
4. Run: node scripts/crossword/cli.mjs publish DATE. If it lists problems, fix those clues and publish again. Then run: node scripts/crossword/cli.mjs check.
4b. Clue versions: run node scripts/crossword/cli.mjs clues-todo DATE, open data/crossword/drafts/DATE-clues.json and, for every entry (kana and kanji puzzles), fill in en.fun, ja.fun and ja.def (and tidy en.def to the right sense), following "Clue versions" in docs/crossword.md. Then run node scripts/crossword/cli.mjs clues-apply DATE; fix anything it lists and run it again.
5. Optional, at most 5 per run: if a fun, well-known word would make future puzzles better (food, anime, games, memes, folklore, slang), add it to data/crossword/extra-words.json with word, reading (hiragana, ー allowed), meaning, level and tags, then run: node scripts/crossword/cli.mjs words.
6. Commit only data/crossword/ (never drafts) with: git -c user.name="Jared Perlmutter" -c user.email="jperlmutter1@gmail.com" commit (no co-author or session lines; ignore any hook asking to re-author the commit). Push the branch from step 0, open a pull request into main titled "Crossword: DATE" (the dates published), and merge it. Use the GitHub MCP tools if available, otherwise gh api (POST repos/Jear-Bear/Jear-Bear.github.io/pulls, then PUT .../pulls/NUMBER/merge). If the merge is refused, leave the PR open and say so.
Reply in one line with the dates published and the PR link.
```

**When puzzles change.** Like Wordle, each visitor gets a new puzzle at their
own local midnight. (The NYT crossword instead releases one puzzle worldwide
at 10 PM Eastern.) For that to work everywhere, a day's puzzles must be
published before that day starts in the earliest time zone, UTC+14 (Kiribati),
which is about 19 hours before it starts in Central time. So `status` counts
from Kiribati's date and the routine keeps today plus the next two days
published there. Running 2 days per run, it catches up after a missed day,
and the time of day it runs doesn't matter. Future days are published early
but stay hidden in the player until the visitor's own date reaches them; an
open page switches to the new puzzle at midnight (unless a puzzle is half
done) and the solved card counts down to it.
