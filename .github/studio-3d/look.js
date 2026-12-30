// Opens the studio's sample page (made-up data) from this checkout, switches it to 3D, walks around and opens
// things, and saves pictures. Run by .github/workflows/studio-3d.yml: electron look.js <pictures folder>
const { app, BrowserWindow } = require('electron'); const http = require('http'); const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const root = path.join(__dirname, '../..'); const out = path.resolve(process.argv[process.argv.length - 1]); fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const problems = []; let grown = false;
// The same steps as staging.yml
const page = fs.readFileSync(`${root}/desk/index.html`, 'utf8').replaceAll('../', '../../').replaceAll('<script type="module"', '<script src="sample-data.js"></script><script src="sample.js"></script><script type="module"');
const data = `window.deskSample = ${execFileSync('node', ['.github/staging/desk-data.mjs', 'json'], { cwd: root, maxBuffer: 1e8 })}`;
const made = { 'index.html': () => page, 'sample-data.js': () => `${data};${grown ? "Object.assign(window.deskSample.game, { items: ['cat','onair','soda','bonsai','neon','fish','turntable','arcade'], picks: 0 }); window.deskSample.game.room.stage = 4;" : ''}`, 'sample.js': () => fs.readFileSync(`${root}/.github/staging/desk-sample.js`), 'pretend.js': () => fs.readFileSync(`${root}/workers/sponsor-crm/src/pretend.js`) };
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', json: 'application/json', svg: 'image/svg+xml' };
const server = http.createServer((q, s) => {
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html'; const own = p.startsWith('/desk/sample/') && made[p.slice(13)]; const file = path.join(root, p);
  if (!own && (!file.startsWith(root) || !fs.existsSync(file))) { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'Content-Type': TYPES[p.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); s.end(own ? own() : fs.readFileSync(file));
});
app.commandLine.appendSwitch('ignore-gpu-blocklist'); if (process.env.CALM) app.commandLine.appendSwitch('force-prefers-reduced-motion');      // no idle movement: far fewer pictures to draw without a graphics card
const t0 = Date.now(); app.commandLine.appendSwitch('enable-unsafe-swiftshader'); app.commandLine.appendSwitch('use-angle', 'swiftshader');
app.whenReady().then(async () => {
  try {
    await new Promise((r) => server.listen(8123, '127.0.0.1', r)); const win = new BrowserWindow({ width: 1200, height: 760, show: true, useContentSize: true });
    win.webContents.on('console-message', (e) => { if (/error|warning/.test(e.level) && !/Autofill|Content-Security|Security Warning/.test(e.message)) { console.log(`[${e.level}] ${e.message.slice(0, 400)}`); if (e.level === 'error' && !/Failed to load resource|fonts|ERR_/.test(e.message)) problems.push(e.message.slice(0, 200)); } });
    const js = (code) => win.webContents.executeJavaScript(code); const until = async (code, what, n = 80) => { for (let i = 0; i < n; i++) { if (await js(code)) return; await wait(250); } problems.push(what); console.log(`NOT SEEN: ${what}`); };
    const shot = async (name) => { const pic = await win.webContents.capturePage(); fs.writeFileSync(path.join(out, `${name}.png`), pic.toPNG()); if (process.env.IN_LOG) (pic.toJPEG(82).toString('base64').match(/.{1,6000}/g) || []).forEach((l) => console.log(`PIC ${name} ${l}`)); console.log(`${Math.round((Date.now() - t0) / 1000)}s ${name}: ${await js("(document.querySelector('.stu-tip:not([hidden])')?.textContent || '-') + ' / ' + (document.querySelector('.stu-chip.is-on')?.textContent || 'room') + ' / level ' + document.querySelector('.stu-3d')?.dataset.level")}`); };
    const press = (text, sel = 'button') => js(`(() => { const b = [...document.querySelectorAll('${sel}')].find((x) => x.textContent.startsWith(${JSON.stringify(text)})); if (b) b.click(); return Boolean(b); })()`);
    const hold = async (key, ms) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: key }); await wait(ms); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: key }); };
    const open = async (theme) => { await js(`localStorage.setItem('crm.3d', 'off'); ${process.env.AUTO ? "localStorage.removeItem('crm.3d.level')" : "localStorage.setItem('crm.3d.level', '2')"}`).catch(() => {}); await win.loadURL(`http://127.0.0.1:8123/desk/sample/?${Date.now()}#/studio`); await until("document.querySelector('.stu-plate b')", 'the studio'); if (theme) await js(`if (window.deskTheme.now() !== '${theme}') document.querySelector('.crm-top button').click()`); await press('Later'); await js("if (!document.querySelector('.stu-3d')) [...document.querySelectorAll('.stu-mode button')][1].click()"); const from = Date.now(); await until("document.querySelector('.stu-3d')", '3D', 60); console.log(`3D: ready in ${Date.now() - from} ms`); console.log('3D:', await js("document.querySelectorAll('.stu-mode button')[1].title || 'open'")); await wait(5000); };
    const all = !process.env.QUICK;
    await win.loadURL('http://127.0.0.1:8123/desk/sample/'); await open('dark'); await shot('1-night');
    await hold('D', 1500); await wait(1500); await shot('2-walked'); await hold('W', 1200); await wait(1200); await shot('3-walked-up'); await hold('E', 60); await wait(2500); await shot('4-opened');
    if (all) { await hold('Escape', 60); await press('Inbox', '.stu-chip'); await wait(6000); await shot('5-inbox'); await press('Camera', '.stu-chip'); await wait(7000); await shot('6-camera'); await hold('Escape', 60); }
    // Through his own eyes: the mouse is his after a press on the room, looks around, and comes back when something opens
    if (all) {
      await press('First person'); await wait(4000); await shot('11-eyes'); const mid = await js("(() => { const r = document.querySelector('.stu-3d').getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()"); const [x, y] = mid; const held = () => js("Boolean(document.pointerLockElement)");
      win.focus(); win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); await wait(1200); const took = await held(); console.log(`mouse held: ${took}`); if (!took) problems.push('a press didn’t give the room the mouse');
      const look = async (dx, dy = 0) => { for (let i = 0; i < Math.abs(dx) / 100; i++) await js(`document.querySelector('.stu-3d').dispatchEvent(new PointerEvent('pointermove', { movementX: ${Math.sign(dx) * 100}, movementY: ${i ? 0 : dy} }))`); await wait(1500); };
      await look(700); await shot('12-eyes-right'); await look(700); await shot('13-eyes-behind'); await look(1000); await hold('W', 900); await wait(1200); await shot('14-eyes-walked'); await press('Inbox', '.stu-chip'); await wait(6000); const kept = await held(); console.log(`mouse held with something open: ${kept}`); if (kept) problems.push('it kept the mouse'); await shot('15-eyes-desk');
      await hold('Escape', 60); await wait(2500); await shot('16-eyes-up'); await press('3D'); await wait(1500);
    }
    if (process.env.AUTO && Number(await js("document.querySelector('.stu-3d').dataset.level")) > 0) problems.push('it didn’t get lighter on a slow computer');
    await open('light'); await shot('7-day'); if (process.env.AUTO && !(Number(await js("document.querySelector('.stu-3d').dataset.level")) <= 2)) problems.push('no level');
    if (all) { grown = true; await open('dark'); await shot('8-grown-night'); await open('light'); await shot('9-grown-day'); grown = false; win.setContentSize(430, 860); await open('dark'); await shot('10-phone'); }
    console.log(problems.length ? `PROBLEMS: ${problems.join(' | ')}` : 'LOOK OK'); app.exit(problems.length ? 1 : 0);
  } catch (err) { console.log(`FAILED: ${err.stack}`); app.exit(1); }
});
