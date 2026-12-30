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

## Getting it

GitHub → Actions → **Studio app** → the newest run → Artifacts. Runs start when `desktop/` changes, and each
build is opened once on a Mac and on Windows before it's kept.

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
