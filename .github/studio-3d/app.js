// The page as the desktop app opens it, without the app: enough of its bridge for the title screen's picture
const { contextBridge } = require('electron'); const none = () => {};
contextBridge.exposeInMainWorld('studioApp', { session: () => null, keep: none, offlineKey: () => `${'A'.repeat(43)}=`, signIn: none, onPass: none, badge: none, notify: none, play: none, quit: none });
