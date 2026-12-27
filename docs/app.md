# The site as a phone app

On phones the site behaves like an app, and can be added to the Home Screen.

`<body data-app>` picks the layout: `page` (site pages, with the three main tabs: Home, Tools, Guide), `hub`
(`/tools/`), `tool` (a trainer or game) or `read` (a guide chapter: previous, chapters, next).

| File | What it does |
|---|---|
| `app.webmanifest`, `images/app/` | Name, icons, Android shortcuts. Opens at `/tools/`. |
| `styles/app.css` | Top bar, bottom tabs, bottom sheets (under 900px). Computers keep the normal page. |
| `scripts/app/shell.js` | Tabs, drag-to-close sheets, Add to Home Screen, registers the worker. |
| `scripts/app/hub.js` | "What's waiting today" on `/tools/`. Reads saved progress, never writes it. |
| `sw.js` | Offline. Network first, so deploys show up straight away; a tool opens offline once it has been opened online. |
| `scripts/ink.js` | Writes the big characters stroke by stroke (KanjiVG). |

**Tabs:** in the kana, kanji and nandoku trainers, each block in `#view-dashboard` has
`data-pane="study"`, `"progress"` or `"settings"`. A new block needs one too, or it shows on every tab.

**iPhone:** an app on the Home Screen has its own storage, separate from Safari. Progress
doesn't carry over by itself; the Add to Home Screen sheet tells people to export and import.

**The install sheet:** opens from the "Add to Home Screen" row, or once by itself on phones
after someone has looked around (`page` and `hub` only, never in a trainer, game or chapter).
"Not now" hides it for 30 days, then 180. Saved under `jareddesu.install.v1`.

# The homepage water

`scripts/hero.js` runs LiquidFun (`liquidfun.js`) and draws the water itself, so Babylon.js,
three.js and `testbed/` are no longer loaded. Text marked `data-solid` becomes solid: the
script reads the real letter shapes off the page, so the wording or font can change freely.
`.float` links bob on the water. Without WebGL it draws on a plain canvas; if the physics
can't load, `.no-sim` in `styles/home.css` shows a still version.

The chapter colours on the homepage shelf match `DYES` in `scripts/guide/build.py`. The shelf
itself is written in `index.html`: a new chapter needs a spine there too.

# Accounts, themes and offline (`/account/`)

One free account for the whole site: the crossword's (`docs/crossword-plus.md`). `/account/` is
where people sign in, see what's synced, pick a theme, download for offline and find help.

**Sync** (`scripts/app/sync.js`, `merge.js`): the three trainers, the guide and the theme are saved to
`tool_saves` on the Worker, gzipped. Everything still lives in the browser first. Two copies are
merged per card: whichever was answered last wins, so nothing is lost. Trainer settings stay on each
device. A new thing to sync needs its name in `TOOLS` in the Worker's `plussync.js`.

- **When:** right after signing in, importing a backup, resetting or finishing a session, and before signing
  out; every 45 seconds during a session; and when a page opens or comes back to the front. `[data-sync]` is the
  Sync button.
- The leaderboards (`/tools/leaderboard/`, `scripts/app/board.js`, Worker `board-site.js`) are opt-in and separate from the
  Discord one. After a sync, a page sends totals for the tools an account shares, only if they changed. Hide someone
  from the Sponsor desk's Crossword+ members list.
- Profiles (`/tools/profile/`, `profile-site.js`) don't need the leaderboards, and all their settings live on the profile page;
  the two share one name (`board_profiles.site_name`). `profile_games` NULL = no profile made. Off keeps everything. Pictures
  are base64 in D1 (`profile_media_parts`), 250 MB in all (`ROOM`), 2 MB a GIF. Three reports hide a profile's pictures until
  it's looked at in the Sponsor desk (Traffic → Crossword+ members). Removing a follower blocks them (`board_follows.blocked`).
  Search by name (`find`) is for signed-in people and only shows profiles with `findable` on.
- Importing a backup while signed in **adds** it (latest answer per card). `restoredAt` lets it outrank an earlier reset.
- A save carries the version it was merged with; if another device got there first the Worker answers 409 and it merges again.

- The email from `/account/` has a **six-digit code** as well as a link, because links open in Safari
  and never in an app on the iPhone Home Screen. Five tries an hour per address.
- An account made on `/account/` doesn't start the Crossword+ free week. They can start it later.
- Signing out leaves trainer progress in the browser. A second person signing in on the same browser
  starts clean, and the first person's copy is set aside until they come back.

**Themes** (`scripts/app/look.js`): each one is a paper and ink colour for light and dark plus three
water colours; the rest is worked out and nudged until it's readable. To add one, add a line to
`LOOKS`. The finished variables are saved in `jareddesu.look`, and the small script at the top of
every page applies them before the page draws. That script is copied into every page, so change them all together.

**Offline** (`scripts/app/offline.js`, `sw.js`): downloads go in their own cache. Run
`python3 scripts/app/build-offline.py` after adding data files to a tool.
