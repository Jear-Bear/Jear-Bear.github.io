// studio-3d-ultra-look.js: the lamps of the studio for the Ultra picture (studio-3d-ultra.js). In the other picture
// settings a lamp is a point; here each one is as big as it is in the room, which is what makes a shadow soft.

import * as T from '../../vendor/three/three.min.js?v=190';
import { materials } from './studio-3d-room.js?v=13';

const C = new T.Color(); const rgb = (hex, k) => { C.set(hex); return [C.r * k, C.g * k, C.b * k]; };
const way = (a, b) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...d); return d.map((x) => x / l); };

// lamp: where the paper lamp on the desk stands
export function lampsFor({ day, inside, rec, lamp }) {
  const list = []; const at = lamp ? [lamp.x, lamp.y, lamp.z] : [4.75, 2.0, 0.76];
  // Overhead: the ceiling light when he's in the room, a big soft one when the room is seen from outside
  if (inside) list.push({ at: [5.4, 5.72, 4.9], r: 0.24, color: rgb(day ? '#fff6e6' : '#ffdcae', day ? 62 : 78), decay: 2 });
  else { const p = [7.4, 11.5, 8.6]; list.push({ at: p, r: 0.7, color: rgb(day ? '#fff6e6' : '#ffdcae', day ? 210 : 270), dir: way(p, [4.6, 0.6, 2.8]), outer: Math.cos(0.72), inner: Math.cos(0.72 * 0.45), decay: 2 }); }
  if (day) { const p = [-5.2, 9.7, 9.4]; list.push({ at: p, r: 0.16, color: rgb('#fff0d2', 7), dir: way(p, [0, 4, 7.2]), outer: Math.cos(0.3), inner: Math.cos(0.264), decay: 0 }); }
  list.push({ at, r: 0.2, color: rgb('#ffb765', day ? 1.5 : 7), decay: 2, cut: 9 });
  list.push({ at: [0.86, 2.75, 3.55], u: [0, 0, 2.0], v: [0, 1.95, 0], dir: [1, 0, 0], color: rgb(day ? '#fff2d8' : '#ffa850', day ? 3 : 15), decay: 2, cut: 12 });
  list.push({ at: [-0.12, 3.95, 7.25], u: [0, 0, 0.88], v: [0, 1.55, 0], dir: [1, 0, 0], color: rgb(day ? '#dcebf5' : '#8f9dff', day ? 26 : 6), decay: 2, cut: 14 });
  if (rec) list.push({ at: [4, 2.9, 5], r: 0.5, color: rgb('#fff1d0', 26), decay: 2, cut: 9 });
  // What has bounced more than once is only an even glow: inside the walls it has their color, outside it's the sky's
  const k = (inside ? (day ? 1.1 : 0.95) : day ? 1.35 : 0.75) / Math.PI;
  return {
    lamps: list, up: rgb(inside ? (day ? '#f1ead8' : '#e9cfa6') : day ? '#eaf3fb' : '#9a9cc0', k), down: rgb(inside ? (day ? '#b5a88e' : '#9a7c5c') : day ? '#bba98c' : '#6a5240', k), back: day ? [rgb('#e9e3d4', 1), rgb('#cfc6b2', 1)] : [rgb('#2a2230', 1), rgb('#0f0c14', 1)],
    main: inside ? [5.4, 5.72, 4.9] : [7.4, 11.5, 8.6], fill: 1, exposure: day ? 0.86 : 0.98, glow: day ? 0.05 : 0.2, grain: 1,
  };
}

// How rough a surface is when it's really lit: the simpler pictures need it duller than it is
const SHINE = { wood: 0.36, lacquer: 0.26, plastic: 0.33, metal: 0.2, leather: 0.46 }; const by = new Map();
export function polish(room) {
  if (!by.size) { const all = materials(); Object.entries(SHINE).forEach(([k, r]) => by.set(all[k], r)); } const glass = new Set(['left', 'right', 'grid', 'cut', 'play'].map((k) => room.live[k] && room.live[k].mat).filter(Boolean));
  return (m, rough) => (glass.has(m) ? 0.05 : by.get(m) ?? rough);
}

// What turns, moves, comes or goes by itself: it gets boxes of its own. The rest of the room is one still block
export function movers(room, him, more = []) {
  const all = new Set(more); const add = (o) => { if (!o) return; if (o.isObject3D) all.add(o); else if (Array.isArray(o)) o.forEach(add); else if (o.constructor === Object && !o.map) Object.values(o).forEach(add); };
  Object.values(room.live).forEach(add); room.loose.forEach((l) => all.add(l.group)); if (him) him.group.traverse((o) => { if (!o.geometry) all.add(o); }); return all;
}
