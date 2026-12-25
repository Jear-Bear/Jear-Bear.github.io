# The tools as a phone app

On phones the practice tools behave like an app, and can be added to the Home Screen.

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
