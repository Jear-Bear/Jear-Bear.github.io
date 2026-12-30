// tool.js — a tool in its own frame inside the hub (hub.js writes the frame). The connection to
// Discord is the hub's; activity.js sees the hub around it and goes through that.
import { startActivity } from './activity.js?v=10';

const { app, shell } = document.documentElement.dataset;
if (shell == null) import(app).catch((e) => window.parent.jdHost.failed(e));       // a game: its own script calls startActivity()
else {
  await startActivity({ load: () => import(app) });
  if (shell) { const s = document.createElement('script'); s.src = shell; document.body.append(s); }
  window.jdSave = () => window.jdStudy && import('../app/sync.js?v=6').then((m) => m.sync(window.jdStudy.app, { force: true })).catch(() => {});
}
