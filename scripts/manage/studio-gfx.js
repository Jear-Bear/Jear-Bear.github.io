// studio-gfx.js: how the 3D room is drawn. A preset (Automatic, Best, Light or Ultra) says it all; changing one thing on
// top of it makes it Custom, and picking a preset again clears that. Kept on this device only.

const LEVEL = 'crm.3d.level'; const OWN = 'crm.3d.custom';
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage blocked */ } };

// [value, name]. ultra: only does something with Ultra. usual: only without it
export const PICKS = [
  { id: 'res', name: 'Resolution', of: [[0, 'Auto'], [0.5, '50%'], [0.75, '75%'], [1, '100%'], [1.5, '150%']] },
  { id: 'smooth', name: 'Edge smoothing', of: [[0, 'Off'], [2, '2x'], [4, '4x'], [8, '8x']], usual: true },
  { id: 'shadows', name: 'Shadows', of: [[0, 'Off'], [1, 'Low'], [2, 'High'], [3, 'Highest']] },
  { id: 'mirror', name: 'Reflections', of: [[0, 'Off'], [1, 'Low'], [2, 'High'], [3, 'Highest']], ultra: true },
  { id: 'bounce', name: 'Bounced light', of: [[0, 'Off'], [1, 'Once'], [2, 'Twice']], ultra: true },
];
// [least, most, step], in percent
export const SLIDES = [
  { id: 'dof', name: 'Depth of field', of: [0, 100, 5] }, { id: 'motion', name: 'Motion blur', of: [0, 100, 5] }, { id: 'glow', name: 'Glow', of: [0, 250, 10] },
  { id: 'vignette', name: 'Vignette', of: [0, 100, 5] }, { id: 'grain', name: 'Film grain', of: [0, 100, 5] }, { id: 'bright', name: 'Brightness', of: [50, 150, 5] },
];
const PLAIN = { res: 0, smooth: 4, shadows: 2, mirror: 2, bounce: 1, dof: 0, motion: 0, glow: 100, vignette: 0, grain: 0, bright: 100 };
const LIGHT = { ...PLAIN, smooth: 0, glow: 0 };

export const level = () => { const x = get(LEVEL); return ['0', '1', '2', 'ultra'].includes(x) ? x : null; };
const known = new Map([...PICKS.map((o) => [o.id, (v) => o.of.some(([x]) => x === v)]), ...SLIDES.map((o) => [o.id, (v) => typeof v === 'number' && v >= o.of[0] && v <= o.of[1]])]);
export function own() { try { const x = JSON.parse(get(OWN) || '{}'); return Object.fromEntries(Object.entries(x || {}).filter(([k, v]) => known.has(k) && known.get(k)(v))); } catch { return {}; } }
export const custom = () => Object.keys(own()).length > 0;
export const preset = (x) => { put(LEVEL, x); put(OWN, null); };
export const base = (x = level()) => (x === '0' ? LIGHT : PLAIN);
export const values = () => ({ ...base(), ...own() });
// Automatic gets lighter by itself, which would undo what he picks: his own picture starts from Best
export function set(id, v) { const mine = own(); if (v === base(level() ?? '2')[id]) delete mine[id]; else mine[id] = v; if (level() === null && Object.keys(mine).length) put(LEVEL, '2'); put(OWN, Object.keys(mine).length ? JSON.stringify(mine) : null); }

// Why Ultra can't run here, in words, or null when it can
export async function whyNot() {
  if (!navigator.gpu) return 'Ultra can’t run in this browser. Chrome, Edge or the desktop app can.';
  try { const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); return !a || (a.info && a.info.isFallbackAdapter) ? 'Ultra can’t run here: no graphics card that it can use was found.' : null; } catch { return 'Ultra can’t run here: the graphics card didn’t answer.'; }
}
