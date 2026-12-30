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
