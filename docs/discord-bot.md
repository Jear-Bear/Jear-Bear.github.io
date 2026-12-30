# The Discord bot, まだまだたん

The site's own bot, for one server: Jared's. It posts the daily crossword and the results each
morning and answers a few commands, all from the same database and puzzles as the web app. It
starts in **test mode**, where it posts nothing.

## What it does

| | |
|---|---|
| **Each morning, 9:05 Chicago** | Yesterday's results as a drawn card, then "Today's crossword is up!" with a banner (the date, the theme and the empty grid), one clue from that grid and Play buttons. It can ping one role |
| `/crossword` | The same card for today, any time |
| `/leaderboard` | A card with everyone's profile banner. Crossword, Kana Wordle or both · today, this week or this month · this server or everyone |
| `/mystats` | Your card: level, place, points and streaks, with today's results. Only you see it |
| **All day** | It shows as online, with a new line of Japanese under its name each day |
| `/bot status · setup · preview · live` | For people with Manage Server. Only you see the replies |

## Where it runs, and what it costs

In the site's existing Cloudflare Worker (`workers/sponsor-crm`), so nothing new to host and
**$0**. Discord sends each command to the Worker (`POST /discord/interactions`) and the reply goes
back in the response, so no program has to stay connected. The pictures are drawn
outside it, in GitHub Actions, which is free for a public repository.

## Pictures

Drawing one takes far more than the 10 ms of CPU the free Workers plan gives a run, so
`.github/workflows/discord-pictures.yml` draws them ahead of time (`workers/sponsor-crm/scripts/pictures/`,
satori and resvg, in the site's own fonts):

- **Crossword:** when puzzles are pushed, a banner for each coming day goes to
  `images/discord/crossword/{date}.png`. It shows the Beginner daily's grid, never a letter in it,
  and the post's clue is the first one across in that same grid. About 60 KB a day.
- **Results:** twice a night, yesterday's card is drawn from the live results and kept in the
  Worker's database (`bot_pictures`, the last 3 days). It shows who was fastest on the minis and on
  the full crosswords (each person's best, clean solves first) and the best Kana Wordle games.
  The repository and its logs are public, so names never go there.
- **Only people on the Discord leaderboard are on it.** A card is saved with a fingerprint of its
  data, and used only if that still matches when it's time to post. If someone left the leaderboard
  after it was drawn, or a result came in late, it isn't used.
- **No picture?** The crossword goes out as the embed it used to be, and the results as text lists.
  If a card turns up within the hour, it takes the lists' place.
- **By hand:** in Actions, "Discord pictures", Run workflow. On your computer, in
  `workers/sponsor-crm`: `npm ci`, then `node scripts/pictures/run.mjs crossword`. To see sample
  results cards: `PICTURES_OUT=/some/folder npm test`.

The crossword post uses Discord's newer layout ("Components V2"), where text, picture and buttons
can go in any order. Discord draws every link button gray, so the main one has a row to itself.

## The dashboard

The **Bot** tab in Sponsor desk (`/desk/#/bot`), behind the same sign-in and
12-hour session as the rest of it. The page itself is public code, but it's empty until the Worker
accepts the session: every `/api/bot` route answers 401 without one.

- **Go live / Back to test mode:** the same switch as `/bot live`. Going live is refused while a
  post that's on has no channel.
- **Daily posts:** today's crossword, the crossword results and the Kana Wordle results, each with
  its own on/off and channel. The crossword and the results have their own times (Chicago, in
  5-minute steps; the results' time counts once the bot is live), and Preview shows the real post
  without sending it.
- **Minimum players:** results are posted only if at least this many people played (3 to start with).
  It covers the results post, through the webhook too, and scheduled messages with results or points
  in them; each counts the people it would show. A day that's left out is decided once, at the usual
  time: its row in `discord_posts` says why (`skipped`, like `2/3`), the tab shows it, and its podium
  points still count. Commands always answer.
- **Pings:** every post, daily or scheduled, can ping one role, and starts with nobody. Discord is
  told with each post to notify that role and nothing else, so `@everyone` in a message or a
  player's name does nothing. A role that isn't set to be mentioned by anyone needs the bot to have
  Mention Everyone; the tab says so when that's missing, and never changes it.
- **Scheduled messages:** once, every day or on the days you pick. Channels and roles come from
  the servers the bot is in. A message is shown filled in before it can be scheduled. They only go
  out while the bot is live. One that's more than two hours late is skipped, and one that may have
  gone out isn't repeated.
- **Live data:** inserts like `{{week_top3}}` and one card per message (`src/bot-data.js`), read
  from the site when the message goes out: the day's crossword, yesterday's results, points for
  this week, last week or this month, the server's member count. Only players on the Discord
  leaderboard are named. If something isn't there at that moment, the message is skipped, never
  posted with a gap, and its row says why.
- **Online status:** on/off, the lines, the special dates, and what's coming in the next 14 days.

`/bot setup` still works and changes the same settings; it puts the crossword and the results in
one channel. The timer that sends everything runs every 5 minutes.

## Player cards

`/leaderboard` and `/mystats` answer with a picture made of one template: a player's picture, name,
level and numbers over their banner.

- **What's on it:** `src/discord-pictures.js`. The numbers come from the same queries as the text.
  Picture, banner and colors are the ones from someone's jareddesu.com profile, while it's on. With
  no banner it's one of the site's patterns, always the same one for that person. With the profile
  off, hidden or its pictures held after reports, it's a pattern and their Discord picture. A GIF
  shows as its still.
- **Levels:** `src/levels.js`: 50 points for level 2, then 25 more for each level. Change it there.
- **How it looks:** `src/player-card.js`. The left edge is a little darker for depth. Each piece of text
  picks light or dark from what's right behind it, with a soft glow where neither reads. `test/player-card.test.mjs`
  draws it on hard banners and fails under 4.5 to 1 (3 to 1 for the big numbers).
- **Where it's drawn:** `src/card-room.js`, a Durable Object, because a card takes up to a second of
  computing. That's in the free plan. A card is kept under what's on it, so a new result or banner
  makes a new one. After 600 cards in a day, replies are text until 00:00 UTC, which leaves the
  online status its share of the free allowance.
- **If it can't be drawn,** the reply is the text. `DISCORD_CARDS = "off"` in `wrangler.toml` makes
  it always the text.
- **Names** are what people go by in the server: their nickname there, or else their display name.

## Showing as online

Discord shows a bot as online only while something holds a connection to it open, so that part is
a second, very small Worker, `workers/discord-status`. Updating the site doesn't touch it. It asks
Discord for no events, so it can't see messages or members, and it posts nothing. Discord only
shows it to people who share a server with the bot, so it can't be seen in a DM before then.

- **The line** changes at midnight in Chicago. The list and the special dates (New Year, the JLPT
  and so on) it starts with are in `src/lines.js`; edit them on the dashboard, not there. Each day
  it's picked at random from the eighth of the list that has waited longest, lines never shown
  first. With 64 lines, the same one is back after 57 days at the earliest, 66 on average.
- **After an edit** nothing shown lately comes back: saving stores when each line was last shown
  and carries on from there. A line that's only reworded keeps its place. Special dates work with
  any list, and each can be reworded or turned off.
- **Cost: $0.** It's one Durable Object that's always on: about 11,060 of the free plan's 13,000
  GB-s a day, an allowance nothing else here uses. Over it, Cloudflare stops the object until
  00:00 UTC and the bot shows as offline, while commands and posts carry on. Workers Paid ($5 a
  month) covers it with room to spare.
- **If the connection drops** it picks up the same session, waiting longer after each failure. It
  starts at most 60 new sessions a day, because Discord resets a bot's token at 1000.
- **Off switch and lines:** the dashboard, which writes the row `status` in `discord_bot`:
  `on`, his own `lines` and `dates` if he changed them, and `start` and `seen` (when each line was
  last shown). It takes up to 5 minutes. The row `status-now` is what it's doing. Removing it for
  good: `wrangler delete` in `workers/discord-status`.
- **Deploying:** `.github/workflows/discord-status-deploy.yml`, on a change to that folder.
  It uses the same `DISCORD_BOT_TOKEN` secret. The bot is online within 5 minutes.

## How it stays in sync

There's no copy to sync: the bot reads what the site reads.

- **Puzzles:** the day's published file (`data/crossword/puzzles/DATE.json`). If the site has no
  crossword for the day, nothing is announced.
- **Scores:** `game_results`, the rows the crossword and Wordle pages already send when someone
  finishes. Weeks start on Monday and a season is a calendar month, as on the site.
- **Accounts:** the Discord link people make on `/link/` (`board_profiles.discord_id`); replies to someone who hasn't get a **Link my account** button.
  Only players who pressed **Show me here** (or turned on **Discord leaderboard** in a game's Settings) appear, by the name they go by in the server. `/mystats` needs only the link. Nobody
  signs up for the bot.
- **"This server"** means linked players whose Discord is in the server. The bot looks each one up
  about once a day (up to 25 a day) and when they run a command. It keeps a yes or no on their
  profile, which goes when they unlink or delete the account.

The site's own [leaderboards](../tools/leaderboard/) stay as they are, with their own opt-in.

## Nothing gets posted twice

`/bot live` is one switch for two things:

| | Results post | Today's crossword |
|---|---|---|
| **Test mode** (default) | the channel webhook, as before | nobody (Sapphire, as before) |
| **Live** | the bot, and the webhook isn't used | the bot |

Every post is one row in `discord_posts` for that day, whoever sent it, so switching in the
middle of a morning can't repeat it. If Discord refuses a post, a later run tries
again within two hours. The crossword post can ping, so if a send *might* have gone through, it isn't repeated.

**Sapphire is outside this**: its daily crossword message has to be turned off by hand when the
bot goes live.

## Setting it up

Steps 1 to 3 need Jared's Discord and GitHub accounts. It can be tried in DMs first, before it's
in any server.

1. **Make the bot.** <https://discord.com/developers/applications> → New Application (this accepts
   Discord's developer terms). On **Bot**: turn off **Public Bot** (first set **Installation →
   Install Link** to None), and leave the three privileged intents off. On **General
   Information**: the icon, and the site's privacy and terms pages.
2. **Store its token.** Bot → Reset Token → copy it straight into GitHub: the site's repository →
   Settings → Secrets and variables → Actions → New repository secret, named
   `DISCORD_BOT_TOKEN`. That's the only place to put it; the deploy hands it to the Worker. Never
   paste it in a chat or a file.
3. **Run "Sponsor CRM deploy"** (Actions tab, on main). It looks up the bot's public key and
   owner, points Discord at the Worker and registers the commands (`scripts/discord-bot.mjs`). If
   something's missing, the run shows a warning that says what.
4. **Try it in DMs.** Add it to your own account, not a server: the deploy's notice has the link
   (`integration_type=1`, scope `applications.commands`). Then DM it `/crossword`, `/leaderboard`,
   `/mystats`, `/bot status` or `/bot preview`. In DMs it answers its owner only, and typed messages get no answer.
5. **Add it to the server.** OAuth2 → URL Generator → scopes `bot` and `applications.commands` → permissions
   View Channels, Send Messages, Embed Links, Attach Files, Read Message History, and Mention
   Everyone (Discord needs that one to ping a role; the bot only ever allows the one role you
   pick). Open the link and pick the server, then run the deploy once more so it learns which one.
6. **In Discord:** `/bot setup` (channel, and a role to ping if wanted), then `/bot preview` for
   each post. Nothing has been posted yet.
7. **Go live:** `/bot live on:True`, and turn off Sapphire's daily crossword message.

To stop: `/bot live on:False` puts the webhook back. To remove the bot, also delete the GitHub
secret and the Worker's `DISCORD_BOT_TOKEN`, and take the bot out of the server.

## Safety

- Every request has to carry Discord's signature for this bot, less than 5 minutes old.
- It answers in one server (`DISCORD_BOT_GUILD_ID`) and in its owner's DMs, because players agreed to be shown in
  Jared's Discord. If the bot is ever in more than one server, set the GitHub **variable** of that
  name, or the deploy won't pick one.
- Replies can't ping anyone. Names are plain text.
- `/bot` checks Manage Server itself, besides Discord hiding it.

## Code

| Where | What |
|---|---|
| `src/bot.js` | the commands |
| `src/bot-daily.js` | settings, the day's crossword post, where posts go, who's in the server |
| `src/bot-admin.js`, `scripts/manage/bot-view.js` | the dashboard, and sending scheduled messages |
| `src/bot-data.js` | the live data they can hold |
| `src/board.js` | the results post, shared with the webhook: `activeRoutes` picks one or the other |
| `migrations/0034_discord_bot.sql`, `0037_bot_messages.sql` | the bot's settings, the server flag on `board_profiles`, scheduled messages |
| `scripts/discord-bot.mjs` | connects the bot during the deploy |
| `test/` | `npm test` in `workers/sponsor-crm` (Node 22.15+, nothing to install, reaches nothing real) |

(All in `workers/sponsor-crm/`. The online status is `workers/discord-status/`, with its own `npm test`.) Pull request #150 was an earlier `/leaderboard` for the three
Activity apps. This replaces it: they use the same address, so don't merge both.
