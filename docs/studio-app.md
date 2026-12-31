# The studio as a desktop app

`desktop/` is a small Electron app for Mac and Windows. It's a window onto
`https://www.jareddesu.com/desk/`, not a copy: a change to the desk shows up in the app the next time it
loads, and what you do in it is on every other device, because it all lives in the desk's own server.

It also opens and plays without a connection, from an encrypted copy (docs/studio-offline.md).

What it adds to the page:

- its own window, icon and place in the Dock or taskbar, with the page's top bar as its title bar
- a number on the icon for the brands waiting on you, and a silent note from the computer when a new one
  is waiting or a payment lands (it looks every 15 minutes while it's in the background)
- **Go** menu shortcuts to the places in the room, and **Open when the computer starts** (off at first)
- staying signed in for 30 days

Closing the window leaves it running so the notes still come. Quit from the menu (or the tray icon on Windows).

## Walking around

The arrow keys or WASD walk him around the room, and around the furniture (`ground` in studio-art.js). What he's
next to lights up: **E** or **Enter** opens it, **Esc** steps away. While a card or panel is open, or someone is
typing, the keys belong to that, so A, S and P still work the review stack. Pressing on the picture works as before.

## The room in 3D

**2D / 3D** at the top right of the room switches it; 2D is the start, and what a device without WebGL 2 keeps.
The same places, keys and game: `studio-3d-room.js` is the model, `studio-3d.js` the light, the camera and the
walking (the furniture blocks him, and a press finds a way around it). Dragging turns the room, a press on the
floor walks there. Nothing of it is loaded until it's switched on; then the desk keeps it for offline play too.

- Everything is boxes and round shapes with surfaces drawn on a canvas when it opens: no image files, nothing
  copied, and the window is only a plain sky.
- One library file, `vendor/three/three.min.js` (three.js, MIT), about 150 KB on the way.
- Light: a lamp overhead with soft shadows, the paper screen, desk lamp and screens; by day the sun through the
  window. A soft glow on what's bright, and smoothed edges. A device that can't keep up loses the fine edges,
  then the glow, then the shadows, by itself.
- `.github/workflows/studio-3d.yml` opens it with made-up data after each change, walks, opens things and prints
  its pictures into the log as `PIC name base64…` lines (JPEG).

### Through his own eyes

**First person**, next to 3D: the same room at eye height. A press on the picture gives the room the mouse to look
around with, and Esc gives it back; without that, or on a phone, a drag looks around. WASD walks where he looks, the
left and right arrows turn, and E (or a click) opens what's in the middle of the picture. Opening something always
frees the mouse. The inbox sits him down in front of the screens. `buildRest` in `studio-3d-room.js` adds the two walls,
the door, the ceiling and its fan, which the picture from outside leaves out.

### Picking things up

35 small things are loose (`thing()` in `studio-3d-room.js`, `studio-3d-things.js`, cannon-es). **F** or a click takes one by
the spot he looks at, a click throws it, the wheel brings it nearer, **R** stands it up. Where things lie is kept on the
device (`crm.3d.things`), and **Clean up the room** in the pause menu puts them back.

### The Ultra picture

`crm.3d.level` = `ultra` (pause menu, Settings, 3D picture). `studio-3d-ultra.js` draws the same model by following rays with
WebGPU (`studio-3d-rays.js`): one from the eye, one shadow ray to a lamp, one that bounces on and one for a reflection, per
pixel and picture, then added up over time and smoothed along surfaces. The lamps and how shiny each surface is are in
`studio-3d-ultra-look.js`.

- These are real rays, but a browser can't use a card's ray tracing units, so its ordinary cores do the work.
- The readout shows the frame rate, the card's time for a picture, and how finely it draws. It starts coarse, gets finer while
  a picture takes under 5.5 ms and coarser over 13 ms. When the coarsest is too slow too, the usual picture comes back.
- No WebGPU, or no graphics card: the usual picture, with a line saying so.
- Checks (`studio-3d.yml`): the shaders on Windows, a Mac and Linux, and the page itself on a Mac with its own graphics.
  Nobody has tried it on a strong card yet.

### Picture options

Pause menu, Settings, More picture options (`studio-gfx.js`, kept on the device). A preset sets everything; a change on top of
it is kept in `crm.3d.custom` and shows as Custom, and picking a preset clears it. Changing something from Automatic starts
from Best, because Automatic takes things off by itself.

- Resolution, shadows, depth of field, motion blur, glow, vignette, film grain and brightness work with every preset.
- Reflections and bounced light need Ultra. Edge smoothing is for the others, since Ultra smooths by itself.
- The usual picture's camera effects are `studio-3d-lens.js`; Ultra's are the LENS shader in `studio-3d-rays.js`.

## Getting it

On the desk: **Settings → Desktop app**. The files sit in the repository's release `studio-app` (they hold no data and
open only with his sign-in). `studio-app.yml` builds them on main when `desktop/` changes, opens each once on a Mac and on
Windows, and only then puts them there.

**Updates.** The app shows the live desk, so a change to the site needs no new app: an open desk looks for one every 20
minutes and loads it when nothing is being typed. For a change to the app itself, raise `version` in
`desktop/package.json`: Windows fetches it and asks to restart, a Mac says there's a new one and opens the download
(it can't replace itself without Apple's signature).

The builds aren't signed by Apple or Microsoft (that costs money each year), so the first start asks:

- **Mac:** open the .dmg and drag the app to Applications. Open it once, then System Settings → Privacy &
  Security → **Open Anyway**.
- **Windows:** run the .exe. On "Windows protected your PC", **More info → Run anyway**.

## Signing in

Google doesn't allow its sign-in inside an app's window. **Sign in with your browser** opens the desk's
sign-in page in the normal browser with the hash of a secret only the app knows. After Google says who it is,
the server gives that page a pass, and the page hands it over with a `jareddesu-studio://` link. The pass
works once, for five minutes, and only with the app's secret (`src/owner.js`, `loginApp`). The session is kept
encrypted by the computer (Keychain, or Windows' own protection). **Settings → Sign out on every device** ends
it like any other.

## What the page can and can't do

The page runs sandboxed, with no access to the computer beyond the seven calls in `preload.js`, which only answer
the desk's own pages. The window can't leave `/desk/`; every other link opens in the browser. Camera,
microphone, location and the rest are refused.

**Studio → Use the test desk** switches to staging's desk and its made-up data, with its own sign-in.

## The computer on the desk

Sitting down at the desk (a press on the right monitor, **E** next to it, or the Computer button) leans in until the
monitor fills the picture, and まだまだOS starts on it (`studio-os.js`, drawn by `studio-os-art.js`, styled by
`styles/studio-os.css`).

- It holds nothing of its own. Its windows show the same cards as the phone and the room (`studio.js` puts the one side
  panel into the front window; the ones behind it are still pictures), so everything agrees and sending still takes his
  press. A window's foot, and the Desk tabs program, lead to the same in full.
- In 2D, or when the monitor would be too small to read, it comes up with a monitor of its own around it, and on a phone
  it fills the screen, one window at a time.
- **Quests** (`studio-quests.js`): main ones are where somebody waits or money is due, plus the next video's step. Sorting
  and vetting can always wait, so they're side quests. Points stay as they were.
- **Arrows** in the room point to what the main quests need, and go when that's done. In first person the first one also
  shows at the edge of the picture when it's out of view (`edge()` in studio-3d.js).
- The monitor shows the system small, with an envelope over it when a main quest or a present has come up since he last
  sat down (`crm.os.seen`, kept on the device). A present for a new level waits there too.
- Esc closes the front window, and on the empty desktop he gets up. Its colors follow the room, or `crm.os.theme`.

## Sound

`studio-sound.js` plays everything, from numbers: there is no recording in the repository and none is loaded, so
nobody else holds a right to any of it and it can go on a stream.

- **Rain** is shaped noise and drops. In first person it comes from the window: louder and clearer close by, and from
  the side the window is on. From outside the room it is a plain quiet mix. The window shows it (`rainOn` in
  `studio-art.js`) whenever Rain is on.
- **Music** is a small sequencer: eight bars at a time over fixed chords with a new tune each round, from the two
  speakers on the desk, also when he has carried them off.
- **Effects** are the small beeps and the knock when something lands.
- Each has a switch and a volume (`crm.sounds`), in the pause menu and in the computer's Settings. **M** turns it all
  off and on. A browser lets nothing play before the first press, a hidden page is silent, and so is the pause menu,
  except on its Settings, where he has to hear what he sets.

## In his hands

In first person **F** takes a thing, **F** puts it down, a click throws it and the wheel moves it nearer or farther.
Holding **R** looks it over: the mouse turns the thing and the view stays still. A short press of **R** stands it up.
On a touch screen a button does the same and a finger turns it.

## Played like a game

- **Full screen** (`body.is-game`, `crm.play`): "Play full screen" lets the room fill the window and tucks the tabs and
  the side panel away. It is on from the start in the app, and a choice on the site.
- **The title** shows once each time the app opens: Continue, Settings, Quit. Continue goes back to 2D, 3D or first
  person, whichever was played last (`crm.3d`). The app's window opens full screen unless he left it that way, and F11
  still switches it.
- **Esc** closes what's open, then the phone, then pauses. The pause menu's Settings hold the room (2D, 3D, first
  person), mouse speed, field of view, 3D picture, rain, music, effects and time of day, each remembered on the device.
- **The phone** (Q): the side panel moves into its screen, so every app uses the desk's own cards and buttons, and
  sending still takes his press.
- **The album**: a selfie for each milestone and anniversary, from days the desk holds (`milestones()` in
  `scripts/manage/game.js`: payments, videos with a won deal, full pitch weeks, then levels and room sizes as they
  happen). Each is written down once in the `studio` setting with its date and the room as it was. Moments older than
  a week when first found get the first room. He can take his own and remove those. The pictures are drawn by the 3D
  room when looked at and never stored.
- **What he can open** is outlined along its own edges, from the same parts that are pressed.
