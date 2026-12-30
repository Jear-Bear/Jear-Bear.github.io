# Discord: account linking and the Activities

Players can link a Discord account to their site account. Linked players show up with their
Discord name and avatar on the leaderboard, can sign in with Discord, and can use the tools
inside Discord as **Activities** (from the App Launcher), with the same progress as on the site.
What they're doing shows on their Discord profile.

**The hub** (`activity/hub/`) is one Activity with a menu that opens every tool: Kana Wordle, both
crosswords, and the Kana, Kanji and Nandoku trainers. A Discord app has one Activity, one name
and one review by Discord, so one app for everything beats one per tool. JIS Grind (needs a
physical JIS keyboard) and Pitch Mirror (needs a microphone) aren't in it.

| Discord app | Client ID | Opens | Secret (GitHub) |
|---|---|---|---|
| まだまだ日本語 (was Kana Wordle) → the hub, once it's switched over (below) | `1572702904320659506` (`DISCORD_CLIENT_ID`) | `activity/hub/` (until then `activity/wordle/`) | `DISCORD_CLIENT_SECRET` |
| Kana Crossword | `1572762074424148198` (`DISCORD_KANA_CROSSWORD_CLIENT_ID`) | `activity/crossword/`, kana mode | `DISCORD_KANA_CROSSWORD_CLIENT_SECRET` |
| Kanji Crossword | `1572762280435650791` (`DISCORD_KANJI_CROSSWORD_CLIENT_ID`) | `activity/kanji/`, kanji mode | `DISCORD_KANJI_CROSSWORD_CLIENT_SECRET` |

The IDs are in `wrangler.toml`. That first app is also the one the website links accounts
and signs in with. A Discord account has the same ID in every app, so one link covers all
three. An Activity works once its app's secret is set (discord.js `apps`).

| Where | What |
|---|---|
| `workers/sponsor-crm/src/discord.js` | OAuth2 code exchange, link / unlink / sign-in, the Activity's endpoints |
| `workers/sponsor-crm/migrations/0026_discord_link.sql` | `board_profiles.discord_*`, `discord_states`, `activity_finishes` |
| `scripts/games/discord.js` | the site's side: start, finish, unlink, avatars |
| `link/index.html`, `scripts/link/link.js` | `/link/`: the one page that links, for an account someone has or a new one |
| `scripts/app/signin-form.js` | the sign-in form on `/account/` and `/link/` |
| `scripts/games/board.js` | Settings → **Discord account** (goes to `/link/`; Unlink) |
| `scripts/games/signin.js` | **Continue with Discord** in the sign-in popup |
| `discord/index.html` | where Discord sends people back (the OAuth2 redirect) |
| `scripts/app/account-page.js` | `/account/` → **Discord** (goes to `/link/`; Unlink). `?link=discord`, the old address, goes to `/link/` too |
| `activity/hub/`, `scripts/activity/hub.js` | the hub: the menu, and opening a tool's own page inside it |
| `activity/wordle/`, `activity/crossword/`, `activity/kanji/`, `scripts/activity/wordle.js`, `crossword.js`, `kanji.js` | the games' pages, on their own or in the hub |
| `scripts/activity/activity.js` | what they share: Discord sign-in, the channel list, linking, links out |
| `scripts/activity/presence.js`, `images/activity/` | the text and picture on a player's Discord profile |
| `scripts/activity/discord-sdk.js` | Discord's Embedded App SDK 2.5.0 (MIT), bundled |

## How it works

- **Scope:** `identify` on the site. An Activity also asks for `rpc.activities.write`, only for the
  profile text; someone who turns it down plays without it. The Worker keeps the Discord **ID, username and avatar hash**
  on `board_profiles`, and nothing else. Discord's access token is used once to read those
  three things. It's never stored. In the Activity it goes back to the SDK, because
  `authenticate()` needs it.
- **One Discord per account, and no merging.** A Discord account linked to someone else is
  refused ("Unlink it there first"). Signing in with a Discord that isn't linked yet is also
  refused: the person signs in with Google or email, then links Discord on `/link/`. No
  account is ever created from Discord, so Crossword+ (and Stripe) stay tied to the
  email account, unchanged.
- **Linking** is on `/link/`, which the Activities, both bots' replies (`linkButton`), the games'
  Settings and the account page all point to. Its steps are: sign in (Google, or an email with a
  code and a link; a new email makes an account), Discord's own page, then both accounts with a
  **Link them** button. `POST /public/board/discord/start {mode:'connect'}` (signed in) returns
  Discord's authorize URL. Discord sends the person to `/discord/?code&state`, and `discord/finish`
  checks the state (one use, 10 minutes, stored hashed) and returns who they are and a signed
  ticket. Nothing is saved until `discord/confirm {ticket}`.
- **Why nobody ends up linked to a stranger.** A link hands that Discord account the site
  account's progress in the Activity, so both sides have to be proven in the same browser. The
  address of `/link/` is the same for everyone and carries no code, so passing it on is harmless.
  Only the site account that started can finish or confirm (403 for anyone else), so sending
  someone the Discord page halfway through doesn't work either. `test/link.test.mjs` has each case.
- **Linking is the only setup.** A linked account's dailies are always recorded (`postResult`), so
  `/mystats` works right away, and `catchUp` (board.js) adds today's and yesterday's that were
  finished before linking, from the synced progress and the Activity. Nobody else sees them: every
  leaderboard and post reads `opt_in = 1` only. **Show me here** on `/leaderboard` (and Take me off)
  sets that in one press; someone not linked goes to `/link/?then=board`, where the last step has it
  ticked. Turning it off keeps the results for `/mystats`; unlinking deletes them (`PURGE`).
- **The Activity notices** (`activity/account`): after Link my account it asks when the person comes
  back, and every ten seconds for ten minutes, instead of signing in to Discord again.
- **Linked already:** the same pair says so. Another Discord on this account is replaced, after the
  question says which. A Discord that's on another site account is refused, showing that account's
  email partly hidden, with a button to sign in to it.
- **Coming back in another browser** (a phone can open Discord's app and return somewhere else):
  `finish` answers 401 without using the code up, and `/link/` asks them to sign in there too and
  carries on.
- **Sign-in** (sign-in popup): the same flow with `mode:'signin'`, which returns a normal site
  session for the linked account.
- **Unlink** clears the ID, username and avatar at once, and deletes that Discord account's
  Activity results. Deleting the account (Sponsor desk) deletes them too.
- **Names everywhere:** the daily post and its picture (board.js `displayName` / `avatarUrl`),
  Settings, and the Activity show the Discord username and avatar for linked players. The
  nickname becomes optional once Discord is linked.

### The hub

Discord connects to one page per Activity, **once**. A page that's loaded again never gets an answer
(the SDK then writes to the page's own address, and Discord takes one hello per frame), so nothing
here may reload or move to another address: the profile would stop changing and results wouldn't be
sent. `hub.js` gives each tool a frame of its own inside the hub: an empty page of ours
(`activity/tool/`), where `tool.js` and `mount.js` fetch the tool's page and add its `<main>`, dialogs,
tabs, styles and scripts, without the site's header, footer, web fonts or analytics. There are no
copies: a change to a trainer's page shows up in Discord by itself. **All tools** takes the frame away.

- **What Discord blocks:** `document.open()`, `write()` and `writeln()` throw ("disabled in embedded
  apps"; not in Discord's docs, seen on an iPhone on Dec 29, 2026). Its proxy only lets a page load what
  the URL Mappings cover (its content rules, `blocked:csp`), links and pop-ups need `openExternalLink`,
  and `localStorage` is this app's own. A frame of our own through the proxy is allowed.
- **If the frame can't be used**, the tool goes on the hub's own page. The profile still follows it.
  Going back then reloads the page, and `activity.js` carries on with the sign-in it kept for that frame.
  It does the same if a phone reloads the hub by itself.
- **On staging** the tag in the corner says what happened to the last profile update, and when.

- **A new tool:** add it to `TOOLS` in `hub.js`, `TOOL` in `presence.js`, a button in
  `activity/hub/index.html` and a picture in `images/activity/`. `npm test` in
  `workers/sponsor-crm` checks they match.
- **Progress:** linked players get their account's progress before the tool opens, and the
  site's own sync carries on from there. Without an account, progress stays in Discord's frame,
  and moves into the account when they link one.
- **Links** open in the player's browser through Discord, which asks first.
- **Hidden in there:** backup files and reset (a frame can't save files), Add to Home Screen.
- **A link to one tool:** `https://discord.com/activities/<app ID>?custom_id=wordle` (or `crossword`,
  `kanjicross`, `kana`, `kanji`, `nandoku`, `scores`) opens it straight away. Discord's own launch button
  can only open the menu, because an app has one Entry Point.
- **Loaded again:** if a phone drops the Activity in the background and loads it again, the tool that
  was open opens again. Going back to the menu, or closing the Activity, starts at the menu.

### Commands

The first app has its own commands, because Discord only lets an app's own commands open its
Activity. They work anywhere commands do: text channels, voice channels' chats and DMs.

| Command | |
|---|---|
| `/tools` | the menu |
| `/wordle` `/crossword` `/kanji-crossword` `/kana` `/kanji` `/nandoku` | that tool, straight away |
| `/leaderboard` | the results in the channel, and a button to the leaderboards inside |
| `/mystats` | your own day, only you see it, and the same button |

- **Where:** `POST /discord/tools` in the Worker (`src/discord-tools.js`). The results are the
  bot's own code (`bot.js`), so both say the same.
- **Which tool:** Discord's "open the Activity" answer can't carry one. The Worker notes it for that
  person (`activity_opens`, a few minutes at most), and their Activity gets it as it signs in.
- **Names:** players agreed to be shown in Jared's Discord. In any other server `/leaderboard`
  shows no names and points to the site's own leaderboards.
- **Two apps, one server:** the bot (まだまだたん) has `/leaderboard` and `/mystats`, so this app's own are
  built but not registered (`RESULTS` in `scripts/discord-tools.mjs`). To move them here, add `RESULTS`
  to `COMMANDS` and take them out of the bot's list. `/crossword` is in both: the bot posts the day's
  theme, this one opens the puzzle.

To turn them on, once this is deployed:

1. **Add the app to the server:** open
   <https://discord.com/oauth2/authorize?client_id=1572702904320659506&integration_type=0&scope=applications.commands>.
2. **Developer Portal → the app → General Information → Interactions Endpoint URL:**
   `https://sponsor-crm.jared-65b.workers.dev/discord/tools`. Discord checks it as it's saved.
3. **Run "Sponsor CRM deploy"** again. It registers the commands in the bot's server only
   (`scripts/discord-tools.mjs`). For every server and DM, set the GitHub variable
   `DISCORD_TOOLS_COMMANDS` to `everywhere` and run it once more. `off` leaves them as they are.

`/leaderboard` and `/mystats` can also come as a picture (`src/discord-pictures.js`, drawn by
`src/board-cards.js`, which any other post can use). The text goes out at once and the picture is put
on the same message, so the text stays if drawing fails. It's off (`DISCORD_CARDS` in
`wrangler.toml`): one picture takes 70 to 220 ms of CPU, and the free Workers plan gives 10 ms.
Workers Paid is $5 a month. The trainers' levels are only there for someone who shares them on the site.

### On a player's profile

Discord always shows the app's name and icon ("Playing まだまだ日本語"). That name comes from the
Developer Portal and can't be changed by code. `presence.js` adds two lines, the tool's picture
and a timer:

| Where | First line | Second line | Timer |
|---|---|---|---|
| Menu | Choosing what to study | Wordle, crosswords, kana, kanji, 難読 | since it opened |
| Kana Wordle | Kana Wordle · N5–N4 · 2/8 | 🟨🟩⬛🟦 🟨⬛⬛⬛ (newest guess first) | since it opened |
| Crosswords | Kana Crossword · Mini | N5–N4 · 6/17 squares | the puzzle's own; none when paused or solved |
| Trainers | Kanji Trainer | JLPT N5 · Daily review · 12 left | since it opened |

- Only words from fixed lists in `presence.js` go out, and a Wordle guess's colors: never an
  answer, a letter, the character being drilled or the name of someone's own list. Tested.
- Discord allows 128 characters a line, and a profile card cuts a long line off, so Wordle puts the
  newest guess first. Eight guesses of five kana still fit.
- It looks every second and sends at most one update every 5 seconds (Discord's gateway limit is 5 in
  20). Answers in between are skipped, the latest state always goes out, and one Discord refuses
  is tried again.
- "Show what I’m studying" in the hub's menu turns it off. Discord's own activity settings
  can hide the app altogether.
- Kana Crossword and Kanji Crossword, the two older apps, get this too once it's on the live site.

### The Activity

Discord loads each Activity's page in its own frame at `https://<its client id>.discordsays.com`
(the page reads its client ID from that address and sends it with its sign-in code, so the
Worker uses that app's secret). Every request goes through Discord's proxy, using the
**URL Mappings** below:

- Each game page's `<base href="/.proxy/site/tools/<game>/">` makes the game's own relative
  paths (scripts, styles, word lists, puzzles) load through `/site`.
- `patchUrlMappings` sends the Worker calls through `/api`.
- The Worker allows that origin (`index.js` `allowedOrigin`).

What happens when it opens:

1. `authorize()` (identify) gives a code, `POST /public/board/activity/token` exchanges it,
   then `authenticate()`.
2. **Linked** players play as their account: dailies sync, and results count on the
   leaderboard if it's on for them.
3. **Unlinked** players can still play. Their dailies are saved in that frame only, and the
   Activity shows a short note on how to link.
4. **Who in the channel finished today:** each finished daily goes to
   `activity/finish` (checked exactly like a leaderboard result). `activity/channel`
   lists the channel's finishes, plus site results from linked players in the
   Activity who have the leaderboard on. The Worker returns only Discord IDs and results.
   Names and avatars come from the SDK (`getInstanceConnectedParticipants`). "Today" is
   each player's local date. Rows are deleted after two days, and "Remove my results from
   this channel" deletes them at once.
5. **The crossword Activities** play today's and yesterday's puzzles (mini and daily, every
   level), Kana Crossword in kana and Kanji Crossword in kanji. There's no My deck, no older days and no Crossword+ there:
   `scripts/crossword/app.js` checks `window.jdActivity` and leaves all of that out, with the
   ads and the funnel counts.
6. **Nothing else is inside:**
   - no ads, analytics, web fonts or sponsor cards
   - no Crossword+ upgrade prompts, checkout links, sign-in popup or invite links
   - no scripts from anywhere else
   
   The only link out is "Open jareddesu.com", through Discord's `openExternalLink`,
   which asks the player first.

## Setup (Developer Portal)

1. <https://discord.com/developers/applications> → **New Application** (e.g. "Kana Wordle").
   Add the app icon, description, **Privacy Policy URL** `https://www.jareddesu.com/privacy/` and
   **Terms of Service URL** `https://www.jareddesu.com/terms/` (General Information).
2. **OAuth2:** copy the **Client ID** into `workers/sponsor-crm/wrangler.toml`
   (`DISCORD_CLIENT_ID`, public). Reset and copy the **Client Secret** into the repo's GitHub
   secrets as `DISCORD_CLIENT_SECRET` (optional: the deploy skips it when empty, and
   everything Discord stays off until both are set).
3. **OAuth2 → Redirects:** add `https://www.jareddesu.com/discord/` and
   `https://jareddesu.com/discord/`. Add `https://staging.jareddesu.com/discord/` and
   `http://localhost:8765/discord/` if you test there.
4. **Installation:** turn on **User Install** (and Guild Install if you want it on the server).
5. **Activities → URL Mappings** (each app; only the root differs):

   | Prefix | Target |
   |---|---|
   | `/` (root) | The hub: `www.jareddesu.com/activity/hub` (Kana Wordle on its own: `www.jareddesu.com/activity/wordle`) · Kana Crossword: `www.jareddesu.com/activity/crossword` · Kanji Crossword: `www.jareddesu.com/activity/kanji` |
   | `/site` | `www.jareddesu.com` |
   | `/api` | `sponsor-crm.jared-65b.workers.dev` |

   Every app needs at least one OAuth2 redirect (step 3), Activities included. An Activity never
   uses it, but without one Discord refuses the sign-in: `Missing "redirect_uri" in request`.

6. **Activities → Settings:** **Enable Activities**. This creates the default Entry Point
   command ("Launch"). Pick the supported platforms (web, desktop, iOS, Android).
7. Merge, let the deploy run, then open the App Launcher in any channel, text or voice, or in a DM →
   the app. See "Who can open it" below.

### Switching the first app to the hub

The Worker already knows this app, so there's no new app, secret or deploy.

1. **Try it before merging** (optional): with the pull request on staging, set this app's URL
   Mappings to `/` → `staging.jareddesu.com/activity/hub` and `/site` → `staging.jareddesu.com`. Leave `/api`.
2. **After merging:** `/` → `www.jareddesu.com/activity/hub`, `/site` → `www.jareddesu.com`.
3. **General Information:** the app's name and icon. This name shows on players' profiles, and on
   the consent screen when someone links Discord.
4. **Back:** `/` → `www.jareddesu.com/activity/wordle`.

The two crossword apps keep working. They can be retired once the hub has what people use.

**Not in the bot's app** (`docs/discord-bot.md`). Discord doesn't let a verified app turn Public
Bot off, and that bot is for one server. Turning on Activities also adds a "Launch" command to
the app, which the bot's deploy would try to replace with its own list.

### Who can open it

From Discord's developer help pages (December 2026):

- **Not verified:** servers with fewer than 25 members, plus the app's team and up to 50 App
  Testers. Testers must be your Discord friends, accept an emailed invitation, and turn on
  Application Test Mode with the app's ID.
- **Verified, with Discovery on:** everyone, through the App Launcher and App Directory. Both are
  in the Developer Portal, and verifying includes an identity check of the app's owner.

## Developer Terms of Service: what applies

From Discord's Developer Terms of Service (effective July 8, 2024), and how this follows them:

- **5(a): use API data only as your privacy policy, the law and the Terms allow; keep a
  privacy policy and link it in the Developer Portal.** The privacy page lists the Discord
  data, why it's kept, and how to delete it. Its link goes in the Portal (step 1).
- **5(b): don't share API data with third parties**, except service providers, where the law
  requires, or when the user expressly asks. Discord data is never sold or shared. It goes back
  into Discord only in the leaderboard's daily post, for players who turned the leaderboard on.
- **5(b): delete API data promptly when the user asks, and give users an easy way to ask.**
  Unlink (Settings), "Remove my results from this channel" (Activity), or email support. Each
  deletes at once.
- **9(b): delete cached or stored API data on termination.** If the app is shut down: set
  `DISCORD_CLIENT_ID` to empty, then run
  `UPDATE board_profiles SET discord_id = NULL, discord_username = NULL, discord_avatar = NULL; DELETE FROM activity_finishes;`
  on the D1 database.
- The Terms say nothing about ads or payments inside an app. The Activity stays on the safe
  side anyway: no ads, third-party scripts, sponsor cards, checkout links or upgrade prompts.
  Crossword+ isn't sold or advertised in Discord. That matters more now: since October 7, 2024,
  Discord's Developer Policy says an app that offers paid features has to sell them through
  Discord too, at no higher a price. Nothing in the Activities is paid, so keep it that way or
  add Discord's own purchases first.

## Developer Policy check (before launch)

Parts of Discord's **Developer Policy** (effective July 8, 2024) were read for the hub in December
2026: ads (no ads aimed at users, no Discord data to ad services), paid features (above), and
13 and over. The list below is still **unconfirmed**. Read the policy before launching widely:
<https://support-dev.discord.com/hc/en-us/articles/8563934450327>

Check, in particular:
- [ ] Showing Discord usernames and avatars in a public webhook post and its picture is OK
      for players who opted in.
- [ ] An Activity may honor a membership bought off Discord (Crossword+ isn't sold or shown in
      the Activity, but linked members still sync as themselves).
- [ ] Anything on data retention beyond the Terms (two days for Activity results, until
      unlink for the link).
- [ ] Requirements for apps that sign people in with Discord.

If a rule forbids part of this, turn it off before launch. Leave `DISCORD_CLIENT_ID` empty to
turn off all of Discord sign-in and the Activity, or remove the `/` URL Mapping to turn off
only the Activity.

## Limits and notes

- The Activity's frame (`discordsays.com`) keeps its own browser storage, separate from
  jareddesu.com. That's why unlinked players' dailies stay in the Discord app, and linked
  players get their account's saved dailies from the Worker.
- A daily is sent to the channel when it's finished. Games finished on the site before
  opening the Activity show only for linked players who have the leaderboard on.
- Each game starts at once; Discord sign-in runs alongside it, and each step has a time
  limit, so a stuck step never holds up the game. The status line says which one failed.
- Through Discord's proxy the Activity's requests are same-origin, so browsers send no
  `Origin` on GETs. The Worker's game routes accept those (index.js `sameSite`).
- Discord shows its own consent screen the first time someone authorizes. `prompt: 'none'`
  skips it after that.

- Not known until it's tried in Discord: whether `confirm()`
  boxes (used for "Mark as known") work in every Discord app, and how the trainers look on phones.

## The live card

Kana Wordle in a channel shows one card with everyone's colored grid, brought up to date with each
guess, never a letter (`workers/sponsor-crm/src/discord-card.js`, table `activity_cards`). It works like this:

- `/wordle`, `/tools` or a card's **Play** button opens the Activity, and Discord gives the Worker a
  token for that channel. The player's first guess posts the card with it, and later guesses edit it.
  The app doesn't have to be a member of the server, needs no channel permission, and a DM works the same.
- The token lasts 15 minutes. After that the card stays as it is, and the next command starts a new
  one. To keep one card going all day, the app would need its bot in the server and a bot token.
- Discord allows about five edits every few seconds. One guess is one edit, and a refusal waits and tries again.
- Opening it from the App Launcher gives the Worker no token, so that alone makes no card. Setting the
  Entry Point command's handler to 1 (`scripts/discord-tools.mjs`) changes that. Do it only once the
  Interactions Endpoint URL is set, or the App Launcher stops working.
- `DISCORD_LIVE_CARD` in `wrangler.toml`: `server` (only the bot's server), `everywhere` or `off`.
  Each player can turn theirs off in the menu.
- **Share** on the result opens Discord's own share window (`shareLink`) with the colors and a link that opens Kana Wordle.
- The day's results and the group's streak are the bot's morning post (`docs/discord-bot.md`), so this app posts no summary of its own.

## Testing locally

To see how the hub looks without Discord, open
`https://staging.jareddesu.com/activity/hub/?frame_id=preview` while its pull request is on staging. There's no
Discord sign-in, linking or profile text there, only the menu and the tools.

There's no Discord frame locally. `scripts/activity/discord-sdk.js` can be swapped for a
stub in a Playwright route, and a small server can stand in for Discord's proxy:
`/` → `activity/`, `/.proxy/site/*` → the repo, `/.proxy/api/*` → `wrangler dev` (pass the
browser's headers through as they are, so a missing `Origin` stays missing). Set `DISCORD_API_BASE` in
`.dev.vars` to a stub of `oauth2/token` and `users/@me`.

## Updating the SDK

```sh
npm i @discord/embedded-app-sdk@<version> esbuild
echo "export { DiscordSDK, patchUrlMappings } from '@discord/embedded-app-sdk';" > entry.mjs
npx esbuild entry.mjs --bundle --format=esm --minify --target=es2020 --outfile=scripts/activity/discord-sdk.js
```

Keep its MIT license next to it (`discord-sdk.LICENSE.md`), and bump `?v=` in
`scripts/activity/activity.js`.
