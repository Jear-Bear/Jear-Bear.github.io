// tool.js — a tool in its own frame inside the hub (activity/tool/, opened by hub.js). The connection
// to Discord is the hub's; activity.js sees the hub around it and goes through that.
import { mount, saveNow } from './mount.js?v=3';

const hub = window.parent.jdHost;
try {
  hub.hello();
  // The room Discord keeps at the edges of a phone, except the top, where the hub's bar is
  const edge = window.parent.getComputedStyle(window.parent.document.documentElement);
  const root = document.documentElement.style;
  ['right', 'bottom', 'left'].forEach((side) => { const v = edge.getPropertyValue(`--discord-safe-area-inset-${side}`); if (v) root.setProperty(`--discord-safe-area-inset-${side}`, v); });
  root.setProperty('--discord-safe-area-inset-top', '0px');
  window.jdSave = saveNow;
  await mount(hub.wants());
} catch (e) { hub.failed(e); }
