// The only things the desk's page can ask the app for. Nothing here gives the page the computer.
const { contextBridge, ipcRenderer } = require('electron');

const desk = (process.argv.find((a) => a.startsWith('--desk=')) || '').slice(7);
if (desk && location.href.startsWith(desk)) {
  const on = (name, fn) => ipcRenderer.on(name, (_e, value) => fn(value));
  contextBridge.exposeInMainWorld('studioApp', {
    session: () => ipcRenderer.sendSync('session'),
    keep: (s) => ipcRenderer.send('keep', s && { token: s.token, expiresAt: s.expiresAt }),
    offlineKey: () => ipcRenderer.sendSync('offline-key'),
    signIn: (challenge) => ipcRenderer.send('sign-in', String(challenge)),
    onPass: (fn) => { on('pass', fn); ipcRenderer.send('ready-for-pass'); },
    play: (on) => ipcRenderer.send('play', Boolean(on)),
    quit: () => ipcRenderer.send('quit'),
    onUpdate: (fn) => { on('update', (u) => fn({ version: String(u.version), how: String(u.how) })); ipcRenderer.send('ready-for-update'); },
    update: () => ipcRenderer.send('update'),
    badge: (n) => ipcRenderer.send('badge', Number(n)),
    notify: (n) => ipcRenderer.send('notify', { title: String(n.title), body: String(n.body), go: String(n.go) }),
  });
  on('go', (hash) => { location.hash = hash; });
  window.addEventListener('DOMContentLoaded', () => {
    const tell = () => ipcRenderer.send('theme', document.documentElement.dataset.theme === 'dark');
    tell(); new MutationObserver(tell).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  });
} else if (location.protocol === 'file:') {
  window.addEventListener('DOMContentLoaded', () => { document.querySelector('button').onclick = () => location.replace(desk); });
}
