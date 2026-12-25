# The site as a phone app

On phones the site behaves like an app, and can be added to the Home Screen.

`<body data-app>` picks the layout: `page` (site pages, with the five main tabs), `hub`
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
