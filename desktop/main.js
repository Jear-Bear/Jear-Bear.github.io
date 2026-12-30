// The studio as a desktop app. It's a window onto the desk's own page (https://www.jareddesu.com/desk/),
// so it always has the newest version and the same data as every other device; there's no copy of either
// in here. What it adds: its own window and icon, a number on the icon, notes from the computer, and
// staying signed in. docs/studio-app.md

const { app, BrowserWindow, Menu, Tray, Notification, ipcMain, net, shell, safeStorage, session, nativeImage, nativeTheme } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DESKS = { live: 'https://www.jareddesu.com/desk/', test: 'https://staging.jareddesu.com/desk/' };
const SCHEME = 'jareddesu-studio';
const mac = process.platform === 'darwin';
const smoke = process.argv.includes('--smoke');               // the build's own check (.github/workflows/studio-app.yml)

const file = () => path.join(app.getPath('userData'), 'studio.json');
let saved = {};
const load = () => { try { saved = JSON.parse(fs.readFileSync(file(), 'utf8')) || {}; } catch { saved = {}; } };
const save = (changes) => {
  Object.assign(saved, changes);
  try { fs.writeFileSync(`${file()}.new`, JSON.stringify(saved), { mode: 0o600 }); fs.renameSync(`${file()}.new`, file()); } catch (err) { console.error('Not saved:', err.message); }
};
const FIRST = 'live';                      // the desk a new install opens: 'live' once the studio is released
const which = () => (DESKS[saved.desk] ? saved.desk : FIRST);
const home = () => DESKS[which()];
// The only pages this window ever shows
const ours = (url) => { try { const u = new URL(url), h = new URL(home()); return u.origin === h.origin && u.pathname.startsWith(h.pathname); } catch { return false; } };
const fromUs = (e) => Boolean(win && e.sender === win.webContents && e.senderFrame && !e.senderFrame.parent && ours(e.senderFrame.url));

let win = null; let tray = null; let quitting = false; let pendingPass = null;

// Everything else opens in the normal browser, and only as a web page or a mail
function outside(url) {
  if (smoke) return;
  try { const u = new URL(url); if (['https:', 'mailto:'].includes(u.protocol)) shell.openExternal(u.href); } catch { /* not an address */ }
}

function show() {
  if (!win) { create(); return; }
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}

function create() {
  const b = saved.bounds || {};
  win = new BrowserWindow({
    width: b.width || 1480, height: b.height || 920, x: b.x, y: b.y, minWidth: 420, minHeight: 560, show: false,
    title: 'jareddesu Studio', backgroundColor: nativeTheme.shouldUseDarkColors ? '#171512' : '#f4efe4',
    titleBarStyle: mac ? 'hiddenInset' : 'hidden', trafficLightPosition: { x: 16, y: 18 },
    ...(mac ? {} : { titleBarOverlay: overlay(nativeTheme.shouldUseDarkColors), icon: path.join(__dirname, 'tray.png') }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, backgroundThrottling: false, spellcheck: true, additionalArguments: [`--desk=${home()}`] },
  });
  // It opens the way it was last played: the whole screen, unless he went back to the normal desk
  if (saved.full) win.maximize(); if (!smoke && saved.play !== false) win.setFullScreen(true);
  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
  const stay = (e, url) => { if (!ours(url)) { e.preventDefault(); outside(url); } };
  wc.on('will-navigate', (e) => stay(e, e.url));
  wc.on('will-redirect', (e) => { if (e.isMainFrame) stay(e, e.url); });
  wc.on('will-attach-webview', (e) => e.preventDefault());
  wc.on('dom-ready', () => { if (ours(wc.getURL())) wc.insertCSS(fs.readFileSync(path.join(__dirname, 'titlebar.css'), 'utf8') + (mac ? '.crm-top { padding-left: 92px !important; } @media not (display-mode: fullscreen) { .is-game .stu-hud { top: 46px !important; } .is-game .stu-quests { top: 166px !important; } }' : '.crm-top { padding-right: 156px !important; }')); });
  wc.on('did-fail-load', (_e, code, _text, _url, main) => { if (main && code !== -3) win.loadFile('offline.html', { query: { to: home() } }); });
  wc.on('render-process-gone', () => { if (!quitting) setTimeout(() => win && win.loadURL(home()), 1000); });
  win.once('ready-to-show', () => { if (!smoke) win.show(); });
  const keep = () => { if (win && win.isFullScreen()) return; if (win && !win.isMaximized() && !win.isMinimized()) save({ bounds: win.getBounds(), full: false }); else if (win) save({ full: win.isMaximized() }); };
  // Closing the window leaves it running, so the notes still come. Quit is in the menu
  win.on('close', (e) => { keep(); if (!quitting) { e.preventDefault(); win.hide(); } });
  win.on('closed', () => { win = null; });
  win.loadURL(home());
}

const overlay = (dark) => ({ color: dark ? '#171512' : '#f4efe4', symbolColor: dark ? '#ece5d8' : '#1f1c18', height: 50 });

// --- Signing in: the browser sends jareddesu-studio://signed-in?pass=… here (scripts/manage/sign-in.js) ---
function arrived(url) {
  let pass = null;
  try { const u = new URL(url); if (u.protocol === `${SCHEME}:` && u.hostname === 'signed-in') pass = u.searchParams.get('pass'); } catch { /* not ours */ }
  if (app.isReady()) show();
  if (!pass || !/^[\w.-]{20,1000}$/.test(pass)) return;
  if (win && ours(win.webContents.getURL())) win.webContents.send('pass', pass); else pendingPass = pass;
}

// --- What the page can ask for (preload.js) ---
function handlers() {
  // An answer the page waits for. It can be given only once, and it always has to be given
  const answer = (name, fn) => ipcMain.on(name, (e) => { let v = null; try { if (fromUs(e) && safeStorage.isEncryptionAvailable()) v = fn(); } catch (err) { console.error(`${name}:`, err.message); } e.returnValue = v; });
  const open = (kept) => { try { return safeStorage.decryptString(Buffer.from(kept, 'base64')); } catch { return null; } };      // another computer's, or a new key
  answer('session', () => { const kept = saved.session && saved.session[which()]; const s = kept ? JSON.parse(open(kept) || 'null') : null; return s && s.expiresAt > Date.now() ? s : null; });
  ipcMain.on('keep', (e, s) => {
    if (!fromUs(e)) return;
    const good = s && typeof s.token === 'string' && s.token.length < 700 && Number.isFinite(s.expiresAt);
    // With no way to encrypt it, it isn't kept, and the next start asks to sign in again
    save({ session: { ...saved.session, [which()]: good && safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(JSON.stringify({ token: s.token, expiresAt: s.expiresAt })).toString('base64') : null } });
  });
  // What the page keeps for playing offline is encrypted with this key, and the key by the computer
  answer('offline-key', () => {
    const kept = saved.offline && saved.offline[which()]; const had = kept && open(kept); if (had) return had;
    const key = crypto.randomBytes(32).toString('base64'); save({ offline: { ...saved.offline, [which()]: safeStorage.encryptString(key).toString('base64') } }); return key;
  });
  ipcMain.on('sign-in', (e, challenge) => { if (fromUs(e) && /^[\w-]{43}$/.test(String(challenge))) shell.openExternal(`${home()}sign-in/#app=${challenge}`); });
  ipcMain.on('ready-for-update', (e) => { if (fromUs(e) && ready) e.sender.send('update', ready); });
  ipcMain.on('ready-for-pass', (e) => { if (fromUs(e) && pendingPass) { e.sender.send('pass', pendingPass); pendingPass = null; } });
  ipcMain.on('play', (e, on) => { if (!fromUs(e) || smoke) return; save({ play: Boolean(on) }); if (win.isFullScreen() !== Boolean(on)) win.setFullScreen(Boolean(on)); });
  ipcMain.on('quit', (e) => { if (fromUs(e)) { quitting = true; app.quit(); } });
  ipcMain.on('update', (e) => { if (fromUs(e)) update(); });
  ipcMain.on('badge', (e, n) => {
    if (!fromUs(e)) return; const count = Math.max(0, Math.min(99, Math.floor(Number(n) || 0)));
    if (mac) app.setBadgeCount(count);
    else if (win) win.setOverlayIcon(count ? dot() : null, count ? `${count} waiting` : '');
  });
  ipcMain.on('notify', (e, n) => {
    if (!fromUs(e) || !Notification.isSupported() || (win.isFocused() && win.isVisible())) return;
    const note = new Notification({ title: String(n.title || '').slice(0, 100), body: String(n.body || '').slice(0, 200), silent: true });
    const go = /^#\/[a-z]+(\?at=[a-z]+)?$/.test(String(n.go)) ? n.go : '#/studio';
    note.on('click', () => { show(); win.webContents.send('go', go); });
    note.show();
  });
  ipcMain.on('theme', (e, dark) => { if (fromUs(e) && !mac) win.setTitleBarOverlay(overlay(Boolean(dark))); });
}
function dot() {
  const s = 16, px = Buffer.alloc(s * s * 4);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) if ((x - 7.5) ** 2 + (y - 7.5) ** 2 < 52) px.set([0x3b, 0x48, 0xd9, 0xff], (y * s + x) * 4);      // BGRA
  return nativeImage.createFromBitmap(px, { width: s, height: s });
}

function menu() {
  const place = (label, at, key) => ({ label, accelerator: `CmdOrCtrl+${key}`, click: () => { show(); win.webContents.send('go', at ? `#/studio?at=${at}` : '#/studio'); } });
  const login = { label: 'Open when the computer starts', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked }) };
  const test = { label: 'Use the test desk (made-up data)', type: 'checkbox', checked: which() === 'test', click: (i) => { save({ desk: i.checked ? 'test' : 'live' }); quitting = true; app.relaunch(); app.quit(); } };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu', submenu: [{ role: 'about' }, { type: 'separator' }, login, test, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { type: 'separator' }, { role: 'quit' }] }]
      : [{ label: 'Studio', submenu: [login, test, { type: 'separator' }, { role: 'quit' }] }]),
    { role: 'editMenu' },
    { label: 'Go', submenu: [place('Room', null, '0'), place('Paper pile', 'desk', '1'), place('Phone', 'phone', '2'), place('Camera', 'camera', '3'), place('Research corner', 'research', '4'), place('Coin cat', 'bank', '5'), place('Calendar', 'week', '6')] },
    { role: 'viewMenu', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]));
  if (!mac) {
    tray = new Tray(path.join(__dirname, 'tray.png'));
    tray.setToolTip('jareddesu Studio');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open', click: show }, { type: 'separator' }, { role: 'quit' }]));
    tray.on('click', show);
  }
}

// --- Keeping up ---
// The desk itself is the site's own page, so it's always the newest. This is for the app around it. Windows gets the new
// one by itself and changes over when the app is quit, or at once when he says so. A Mac only lets a signed app replace
// itself, so there it says that a new one is ready and opens the download.
const FEED = 'https://github.com/Jear-Bear/Jear-Bear.github.io/releases/download/studio-app/'; const DMG = 'jareddesu-studio-mac.dmg';
let ready = null;                                                 // { version, how: 'restart' or 'download' }
const newer = (a, b) => { const [x, y] = [a, b].map((v) => String(v).split('.').map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const offered = (text) => { const v = /^version: ['"]?(\d+\.\d+\.\d+)/m.exec(text); return v ? v[1] : null; };
function tellReady(version, how) { if (ready && ready.version === version) return; ready = { version, how }; if (win && ours(win.webContents.getURL())) win.webContents.send('update', ready); }
function update() { if (!ready) return; if (ready.how === 'download') { shell.openExternal(FEED + DMG); return; } quitting = true; require('electron-updater').autoUpdater.quitAndInstall(true, true); }
function updates() {
  if (!app.isPackaged) return; let look;
  if (mac) look = async () => { const r = await net.fetch(`${FEED}latest-mac.yml`, { cache: 'no-store' }); const v = r.ok && offered(await r.text()); if (v && newer(v, app.getVersion())) tellReady(v, 'download'); };
  else { const { autoUpdater } = require('electron-updater'); autoUpdater.logger = null; autoUpdater.autoInstallOnAppQuit = true; autoUpdater.disableDifferentialDownload = true; autoUpdater.on('error', () => {}); autoUpdater.on('update-downloaded', (i) => tellReady(i.version, 'restart')); look = () => autoUpdater.checkForUpdates(); }
  const go = () => Promise.resolve().then(look).catch(() => { /* no connection: next time */ }); setTimeout(go, 15000); setInterval(go, 4 * 3600 * 1000);
}

// --- Start ---
if (!smoke && !app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId('com.jareddesu.studio');
  if (app.isPackaged) app.setAsDefaultProtocolClient(SCHEME);
  app.on('open-url', (e, url) => { e.preventDefault(); arrived(url); });                                                   // Mac
  app.on('second-instance', (_e, argv) => { const url = argv.find((a) => a.startsWith(`${SCHEME}://`)); if (url) arrived(url); else show(); });       // Windows
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { if (!mac) app.quit(); });
  app.on('activate', show);
  app.whenReady().then(() => {
    load(); handlers();
    // Nothing on the page needs the camera, the microphone or a place. It may copy text, and take the mouse for looking around
    const allow = (what) => ['clipboard-sanitized-write', 'pointerLock', 'fullscreen', 'keyboardLock'].includes(what);
    session.defaultSession.setPermissionRequestHandler((_wc, what, done) => done(allow(what)));
    session.defaultSession.setPermissionCheckHandler((_wc, what) => allow(what));
    if (smoke) { check(); return; }
    menu(); create(); updates();
    const url = process.argv.find((a) => a.startsWith(`${SCHEME}://`)); if (url) arrived(url);
  });
}

// --smoke: opens the test desk's sample (made-up data, no sign-in), checks the room is drawn, saves a picture
async function check() {
  saved = { desk: 'test' }; const out = process.env.SMOKE_OUT || '.'; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const fail = (why) => { console.error(`SMOKE FAILED: ${why}`); app.exit(1); };
  const late = setTimeout(() => fail('took too long'), 300000);
  try {
    process.on('uncaughtException', (err) => fail(err.stack)); create();
    const js = (code) => win.webContents.executeJavaScript(code);
    for (const [page, ready, name] of [['sample/#/studio', "document.querySelectorAll('.stu-chip').length >= 10 && document.querySelector('.stu-plate b')?.textContent", 'studio'], ['sign-in/', "document.querySelector('.crm-login button')?.textContent", 'sign-in']]) {
      await win.loadURL(home() + page);
      let got = null; for (let i = 0; i < 40 && !got; i++) { await wait(500); got = await js(ready); }
      if (!got) throw new Error(`${name} didn't open`);
      const bridge = await js("[typeof window.studioApp, typeof window.require, typeof window.process].join()");
      if (bridge !== 'object,undefined,undefined') throw new Error(`the page sees ${bridge}`);
      win.showInactive(); await wait(1200);
      fs.writeFileSync(path.join(out, `${process.platform}-${name}.png`), (await win.webContents.capturePage()).toPNG());
      console.log(`${name}: ${got}`);
    }
    const click = (text) => `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.startsWith(${JSON.stringify(text)})); if (b) b.click(); return Boolean(b); })()`;
    // It opens on its title. Continue goes into the room, Q pulls the phone out and Esc puts it away and then pauses
    await win.loadURL(`${home()}sample/#/studio`); await wait(12000); if (!(await js("Boolean(document.querySelector('.pau.is-title:not([hidden])'))"))) throw new Error('no title screen'); fs.writeFileSync(path.join(out, `${process.platform}-title.png`), (await win.webContents.capturePage()).toPNG()); await js(click('Continue')); await wait(4000); if (!newer('1.0.1', '1.0.0') || newer('1.0.0', '1.0.0') || newer('0.9.9', '1.0.0') || offered('version: 1.2.3\nfiles:') !== '1.2.3') throw new Error('versions are compared wrong'); win.show(); win.focus(); await wait(500); console.log(`mouse for looking around: ${await win.webContents.executeJavaScript("new Promise((r) => { const c = document.querySelector('.stu-3d'); if (!c) { r('no 3D here'); return; } const done = (x) => { if (document.pointerLockElement) document.exitPointerLock(); r(x); }; Promise.resolve(c.requestPointerLock()).then(() => done('yes'), (e) => done(e.name)); })", true)}`);
    const key = async (k, ms = 900) => { win.focus(); win.webContents.sendInputEvent({ type: 'keyDown', keyCode: k }); await wait(60); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(ms); };
    await js(click('Later')); await key('Q', 1500); if (!(await js("Boolean(document.querySelector('.pho.is-out .pho-apps'))"))) throw new Error('no phone'); await js(click('写')); await wait(9000); fs.writeFileSync(path.join(out, `${process.platform}-phone.png`), (await win.webContents.capturePage()).toPNG()); console.log(`selfies: ${await js("document.querySelectorAll('.alb-photo canvas').length")}`);
    await key('Escape'); await key('Escape'); await key('Escape'); if (!(await js("Boolean(document.querySelector('.pau:not([hidden])'))"))) throw new Error('Esc doesn’t pause'); await js(click('Back to the normal desk')); await wait(800); await js("[...document.querySelectorAll('.stu-mode button')][0].click()"); await wait(800);
    // The room is drawn, the title bar leaves room for the window's buttons, and nothing sticks out when it's narrow
    await win.loadURL(`${home()}sample/#/studio`); await wait(3000);
    const look = `(() => { const c = document.querySelector('.stu canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, colors = new Set(); for (let i = 0; i < d.length; i += 40) colors.add(d[i] << 16 | d[i + 1] << 8 | d[i + 2]);
      const s = getComputedStyle(document.querySelector('.crm-top')); return { colors: colors.size, left: parseInt(s.paddingLeft), right: parseInt(s.paddingRight), over: document.documentElement.scrollWidth - innerWidth, wide: innerWidth }; })()`;
    for (const w of [1480, 900, 420]) {
      win.setSize(w, 800); await wait(1200); const l = await js(look); console.log(JSON.stringify(l));
      if (l.colors < 30) throw new Error('the room is empty');
      if ((mac ? l.left : l.right) < 80) throw new Error('the title bar covers the page');
      if (l.over > 0) throw new Error(`${l.over}px sticks out at ${w}`);
    }
    // Without a connection: a press is saved, the app opens again from what it kept, and the press is done once it's back
    const until = async (code, what) => { for (let i = 0; i < 40; i++) { const got = await js(code).catch(() => null); if (got) return got; await wait(500); } throw new Error(what); };
    win.setSize(1480, 920); await win.loadURL(`${home()}sample/#/studio`); await until("document.querySelector('.stu-plate b')", 'the studio didn’t open again'); await wait(8000);
    if (!(await js("(() => { const a = window.studioApp.offlineKey(); return typeof a === 'string' && a === window.studioApp.offlineKey(); })()"))) throw new Error('no key for the offline copy');
    // Staying signed in goes through the same door
    if (!(await js("(() => { const s = { token: 'smoke', expiresAt: Date.now() + 60000 }; window.studioApp.keep(s); const got = window.studioApp.session(); window.studioApp.keep(null); return Boolean(got && got.token === 'smoke' && window.studioApp.session() === null); })()"))) throw new Error('a session isn’t kept');
    // Walking with the keys, then the 3D room, which has to open again from what was kept
    await js(click('Later')); const says = "document.querySelector('.stu-tip:not([hidden])')?.textContent || ''"; const was = await js(says); win.focus(); win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'D' }); await wait(700); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'D' }); await wait(300); const near = await js(says); console.log(`walked from ${was} to ${near}`); if (near === was) throw new Error('the keys don’t walk');
    const solid = async () => { for (let i = 0; i < 40; i++) { const got = await js("document.querySelector('.stu-3d') ? '3D' : /3D/.test([...document.querySelectorAll('.crm-toast')].map((x) => x.textContent).join()) ? 'stays 2D here' : ''"); if (got) return got; await wait(500); } throw new Error('the 3D room didn’t answer'); };
    await js("[...document.querySelectorAll('.stu-mode button')][1].click()"); const deep = await solid(); console.log(`3D: ${deep}`); await wait(7000); if (deep === '3D') fs.writeFileSync(path.join(out, `${process.platform}-3d.png`), (await win.webContents.capturePage()).toPNG());
    await js(click('Pretend the connection')); await wait(500); session.defaultSession.enableNetworkEmulation({ offline: true });
    await js(click('Camera')); await until(click('Film'), 'no Film step'); await until("/1 saved/.test(document.querySelector('.crm-sync').textContent)", 'the press wasn’t saved');
    win.reload(); await wait(2500); console.log(`offline: ${await until("/1 saved/.test(document.querySelector('.crm-sync')?.textContent) && document.querySelector('.stu-line p')?.textContent", 'it didn’t open offline')}`);
    if (deep === '3D') { console.log(`3D offline: ${await solid()}`); await js("[...document.querySelectorAll('.stu-mode button')][0].click()"); await wait(1500); }
    const drawn = await js(look); if (drawn.colors < 30) throw new Error('the room is empty offline');
    fs.writeFileSync(path.join(out, `${process.platform}-offline.png`), (await win.webContents.capturePage()).toPNG());
    session.defaultSession.disableNetworkEmulation(); await js(click('Bring the connection')); console.log(`back: ${await until("[...document.querySelectorAll('.crm-toast')].map((t) => t.textContent).find((t) => /1 thing is done/.test(t))", 'the press wasn’t done')}`);
    await js("location.href = 'https://example.com/'").catch(() => {}); await wait(1500);
    if (!ours(win.webContents.getURL())) throw new Error('the window left the desk');
    clearTimeout(late); console.log('SMOKE OK'); app.exit(0);
  } catch (err) { fail(err.message); }
}
