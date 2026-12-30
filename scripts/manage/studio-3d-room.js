// studio-3d-room.js: the studio's room as a 3D model. The same room as studio-art.js draws flat, folded
// back into its corner: the window and the paper screen on the left wall, the shelves and the desk on the
// right one. Everything is built here from boxes and round shapes, and every surface (wood grain, plaster,
// carpet, cloth) is drawn on a canvas when it opens, so there are no image files and nothing is copied.
// x runs along the right wall, z along the left one, y is up. One unit is about a step.

import * as T from '../../vendor/three/three.min.js?v=190';
import { FROG, LITTLE } from './studio-art.js?v=5';

export const ROOM = { x: 10.8, z: 8.6, y: 6.6 };
export const CHAIR = [8, 3.35];

// Where he stands to open each place (at), what lights up (box: x, y, z, then width, height, depth), and where its mark hangs
export const SPOTS = {
  mail: { at: [8, 4.55], box: [7.5, 1.75, 0.45, 2.3, 1.5, 0.5], sit: true, reach: 1.15 },
  ask: { aim: [6.95, 2.5, 0.75], at: [6.15, 3.2], box: [5.35, 1.75, 0.45, 2, 1.35, 0.5] },
  desk: { aim: [10.05, 1.66, 1.62], at: [9.75, 3.25], box: [9.65, 1.6, 1.2, 0.85, 1.1, 0.85] },
  phone: { at: [2.2, 2.05], box: [1.6, 1.32, 0.3, 1.3, 0.75, 0.9] },
  camera: { at: [3.55, 3.05], box: [3.05, 1.7, 1.55, 1.25, 0.95, 0.85], reach: 1.15 },
  research: { at: [1.55, 1.6], box: [0.05, 0.75, 0.05, 1.05, 4.5, 1.05] },
  bank: { at: [6.9, 3.2], box: [7.1, 3.5, 0.1, 0.8, 1, 0.75] },
  week: { at: [4.6, 3.2], box: [4, 3.5, 0.15, 1.05, 0.95, 0.5] },
  shelf: { at: [5.4, 3.2], box: [5.3, 5, 0.15, 2.05, 0.9, 0.5] },
  city: { at: [2.05, 7.25], box: [-0.05, 2.25, 6.25, 0.25, 3.4, 2], reach: 1.7 },
  out: { at: [9.05, 3.6], box: [7.5, 1.75, 0.45, 2.3, 1.5, 0.5], sit: true },
};

// --- Surfaces: a height map becomes the shading, the bumps and the roughness ------------------------
function noise(seed) {
  const p = new Float32Array(4096); let s = seed; for (let i = 0; i < 4096; i++) { s = (s * 16807) % 2147483647; p[i] = s / 2147483647; }
  const at = (x, y, n) => p[(((x % n) + n) % n) * 61 + (((y % n) + n) % n) * 7 + n * 13 & 4095]; const ease = (t) => t * t * (3 - 2 * t);
  const one = (x, y, n) => { const i = Math.floor(x); const j = Math.floor(y); const a = ease(x - i); const b = ease(y - j); return (at(i, j, n) * (1 - a) + at(i + 1, j, n) * a) * (1 - b) + (at(i, j + 1, n) * (1 - a) + at(i + 1, j + 1, n) * a) * b; };
  return (u, v, n, oct) => { let out = 0; let amp = 0.5; let f = n; for (let o = 0; o < oct; o++) { out += amp * one(u * f, v * f, f); f *= 2; amp *= 0.5; } return out / (1 - 0.5 ** oct); };
}
const KINDS = {
  wood: { size: 512, bump: 2.2, dark: 0.42, make: (n) => (u, v) => { const warp = n(u, v, 3, 3) * 0.16; const g = n(u * 0.25, v + warp, 28, 3); const ring = 0.5 + 0.5 * Math.sin((v + warp) * Math.PI * 22); const pore = n(u * 0.5, v, 128, 1); return g * 0.55 + ring * 0.28 + (pore > 0.82 ? -0.35 : 0.17); } },
  plaster: { size: 256, bump: 0.55, dark: 0.07, make: (n) => (u, v) => n(u, v, 6, 5) * 0.5 + n(v, u, 90, 2) * 0.5 },
  carpet: { size: 512, bump: 5, dark: 0.55, make: (n) => (u, v) => { const loop = Math.abs(Math.sin(u * Math.PI * 64 + n(u, v, 16, 1) * 3) * Math.sin(v * Math.PI * 64 + n(v, u, 16, 1) * 3)); return loop * 0.55 + n(u, v, 128, 1) * 0.45; } },
  cloth: { size: 256, bump: 2, dark: 0.22, make: (n) => (u, v) => 0.5 + 0.25 * (Math.sin(u * Math.PI * 80) * Math.sign(Math.sin(v * Math.PI * 40)) + Math.sin(v * Math.PI * 80) * Math.sign(Math.sin(u * Math.PI * 40))) * 0.8 + (n(u, v, 24, 2) - 0.5) * 0.4 },
  leather: { size: 256, bump: 1.1, dark: 0.18, make: (n) => (u, v) => { const a = n(u, v, 22, 2); return Math.abs(a - 0.5) * 1.6 + n(v, u, 40, 1) * 0.2; } },
  paper: { size: 256, bump: 0.8, dark: 0.1, make: (n) => (u, v) => n(u * 0.4, v, 40, 2) * 0.6 + n(u, v * 0.4, 30, 2) * 0.4 },
  plain: { size: 256, bump: 0.5, dark: 0.07, make: (n) => (u, v) => n(u, v, 48, 3) },
};
let surfaces = null;
function skins() {
  if (surfaces) return surfaces; surfaces = {};
  Object.entries(KINDS).forEach(([kind, k], seed) => {
    const N = k.size; const h = new Float32Array(N * N); const f = k.make(noise(7919 * (seed + 3))); let lo = Infinity; let hi = -Infinity;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = f(i / N, j / N); h[j * N + i] = q; if (q < lo) lo = q; if (q > hi) hi = q; }
    const span = hi - lo || 1; for (let i = 0; i < h.length; i++) h[i] = (h[i] - lo) / span;
    const [color, bumps, rough] = [0, 1, 2].map(() => { const c = document.createElement('canvas'); c.width = N; c.height = N; const x = c.getContext('2d'); return { c, x, d: x.createImageData(N, N) }; }); const m = N - 1;
    for (let j = 0, o = 0; j < N; j++) for (let i = 0; i < N; i++, o += 4) {
      const q = h[j * N + i]; const a = color.d.data; const b = bumps.d.data; const r = rough.d.data; a[o] = a[o + 1] = a[o + 2] = 255 * (1 - k.dark * (1 - q)); r[o] = r[o + 1] = r[o + 2] = 255 * (1 - 0.3 * q); a[o + 3] = b[o + 3] = r[o + 3] = 255;
      const dx = (h[j * N + ((i - 1) & m)] - h[j * N + ((i + 1) & m)]) * k.bump; const dy = (h[((j - 1) & m) * N + i] - h[((j + 1) & m) * N + i]) * k.bump; const l = 127.5 / Math.sqrt(dx * dx + dy * dy + 1); b[o] = dx * l + 127.5; b[o + 1] = -dy * l + 127.5; b[o + 2] = l + 127.5;
    }
    const [map, normalMap, roughnessMap] = [color, bumps, rough].map(({ c, x, d }, n) => { x.putImageData(d, 0, 0); const t = new T.CanvasTexture(c); t.wrapS = T.RepeatWrapping; t.wrapT = T.RepeatWrapping; t.anisotropy = 8; t.colorSpace = n ? T.NoColorSpace : T.SRGBColorSpace; return t; });
    surfaces[kind] = { map, normalMap, roughnessMap };
  });
  return surfaces;
}
// name: [surface, how rough, how metallic, how many times it repeats in one unit]
const FINISH = {
  wood: ['wood', 0.72, 0, 0.42], lacquer: ['wood', 0.46, 0, 0.3], wall: ['plaster', 0.98, 0, 0.3], carpet: ['carpet', 1, 0, 0.34], cloth: ['cloth', 0.95, 0, 0.9], leather: ['leather', 0.62, 0, 0.8], paper: ['paper', 0.92, 0, 0.6],
  matte: ['plain', 0.8, 0, 0.7], plastic: ['plain', 0.42, 0, 0.7], metal: ['plain', 0.34, 0.85, 0.7],
};
let finishes = null;
export function materials() {
  if (finishes) return finishes; const s = skins(); finishes = {};
  Object.entries(FINISH).forEach(([name, [skin, roughness, metalness]]) => { finishes[name] = new T.MeshStandardMaterial({ ...s[skin], roughness, metalness, vertexColors: true }); if (name === 'lacquer') finishes[name].normalScale.setScalar(0.3); });
  finishes.glow = new T.MeshBasicMaterial({ vertexColors: true });
  return finishes;
}

// --- Building: every part goes into one pile for its material, so a whole room is a dozen things to draw ---
const unit = { box: null, cyl: new Map(), ball: null };
// While Kit.owner is set, every part also counts as that place: what lights up and what a press or a look can hit is
// then exactly the thing itself (Kit.shapes: { id, geo, on: the object it moves with })
export class Kit {
  constructor() { this.piles = new Map(); this.n = 0; }

  add(finish, color, geo, matrix, glow = 1) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone(); const pos = g.attributes.position; const nor = g.attributes.normal; const uv = new Float32Array(pos.count * 2); const col = new Float32Array(pos.count * 3);
    g.computeBoundingBox(); const size = g.boundingBox.getSize(new T.Vector3()); const long = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2; const rep = (FINISH[finish] || [])[3] || 1;
    this.n += 1; const ou = (this.n * 0.377) % 1; const ov = (this.n * 0.713) % 1; const c = new T.Color(color); const p = [0, 0, 0];
    for (let i = 0; i < pos.count; i++) {
      p[0] = pos.getX(i); p[1] = pos.getY(i); p[2] = pos.getZ(i); const nx = Math.abs(nor.getX(i)); const ny = Math.abs(nor.getY(i)); const nz = Math.abs(nor.getZ(i));
      const flat = nx >= ny && nx >= nz ? 0 : ny >= nz ? 1 : 2; let [a, b] = [[2, 1], [0, 2], [0, 1]][flat]; if (b === long) [a, b] = [b, a];      // the grain runs the long way
      uv[i * 2] = p[a] * rep + ou; uv[i * 2 + 1] = p[b] * rep + ov; col[i * 3] = c.r * glow; col[i * 3 + 1] = c.g * glow; col[i * 3 + 2] = c.b * glow;
    }
    g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setAttribute('color', new T.BufferAttribute(col, 3)); g.applyMatrix4(matrix);
    if (!this.piles.has(finish)) this.piles.set(finish, []); this.piles.get(finish).push(g);
    if (Kit.owner) { this.owned ??= new Map(); if (!this.owned.has(Kit.owner)) this.owned.set(Kit.owner, []); this.owned.get(Kit.owner).push(g); }
    return this;
  }

  // While Kit.hard is a list, what's big enough to stop something also counts as solid (studio-3d-things.js)
  solid(finish, x, y, z, w, h, d, o) { if (!Kit.hard || finish === 'glow' || finish === 'wall' || finish === 'carpet' || y + h <= 0) return; const [, b] = [w, h, d].sort((p, q) => q - p); if (b < 0.1) return; (this.stops ??= []).push({ shape: ['box', w / 2, h / 2, d / 2], at: place(x + w / 2, y + h / 2, z + d / 2, { rx: o.rx, ry: o.ry, rz: o.rz }) }); }

  // From its lowest corner. o: round (corner), rx ry rz (turned about its middle), glow
  box(finish, color, x, y, z, w, h, d, o = {}) {
    this.solid(finish, x, y, z, w, h, d, o);
    const low = Math.min(w, h, d); const r = o.round ?? Math.min(0.035, low * 0.3);
    const geo = low < 0.07 || r <= 0 ? new T.BoxGeometry(w, h, d) : new T.RoundedBoxGeometry(w, h, d, 2, r);
    this.add(finish, color, geo, place(x + w / 2, y + h / 2, z + d / 2, o), o.glow); return this;
  }

  // Standing on (x, y, z)
  tube(finish, color, x, y, z, r, h, o = {}) { if (r > 0.04) this.solid(finish, x - r * 0.9, y, z - r * 0.9 * (o.sz || 1), r * 1.8, h, r * 1.8 * (o.sz || 1), o); this.add(finish, color, new T.CylinderGeometry(o.top ?? r, r, h, o.sides || 20), place(x, y + h / 2, z, o), o.glow); return this; }

  ball(finish, color, x, y, z, r, o = {}) { if (Kit.hard && r > 0.09 && finish !== 'glow') (this.stops ??= []).push({ shape: ['ball', r * 0.95 * Math.min(o.sx || 1, o.sy || 1, o.sz || 1)], at: place(x, y, z, {}) }); this.add(finish, color, new T.SphereGeometry(r, o.sides || 20, Math.round((o.sides || 20) * 0.7)), place(x, y, z, o), o.glow); return this; }

  // A rod from a to b
  rod(finish, color, a, b, r) {
    const A = new T.Vector3(...a); const B = new T.Vector3(...b); const way = B.clone().sub(A); const m = new T.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), way.clone().normalize()), new T.Vector3(1, 1, 1));
    this.add(finish, color, new T.CylinderGeometry(r, r, way.length(), 10), m); return this;
  }

  // A key: narrower at the top, standing on (x, y, z), its lowest corner
  cap(finish, color, x, y, z, w, h, d) {
    const g = new T.BoxGeometry(w, h, d).toNonIndexed(); const p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * (1 - 0.026 / w)); p.setZ(i, p.getZ(i) * (1 - 0.026 / d) - 0.003); }
    g.computeVertexNormals(); this.add(finish, color, g, place(x + w / 2, y + h / 2, z + d / 2, {})); return this;
  }

  // A cable or a line through these points
  wire(finish, color, points, r, o = {}) { this.add(finish, color, new T.TubeGeometry(new T.CatmullRomCurve3(points.map((q) => new T.Vector3(...q))), points.length * 8, r, 6), place(0, 0, 0, o), o.glow); return this; }

  done(group = new T.Group(), { cast = true } = {}) {
    const mats = materials(); if (this.stops && Kit.hard) this.stops.forEach((q) => Kit.hard.push({ ...q, on: group })); this.stops = null;
    if (this.owned) { this.owned.forEach((list, id) => Kit.shapes.push({ id, geo: T.mergeGeometries(list), on: group })); this.owned = null; }
    this.piles.forEach((list, finish) => { const m = new T.Mesh(T.mergeGeometries(list), mats[finish]); list.forEach((g) => g.dispose()); m.castShadow = cast && finish !== 'glow'; m.receiveShadow = finish !== 'glow'; group.add(m); });
    this.piles.clear(); return group;
  }
}
Kit.owner = null; Kit.shapes = []; Kit.hard = null; const mine = (id) => { Kit.owner = id; };
function place(x, y, z, o) { return new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(o.rx || 0, o.ry || 0, o.rz || 0)), new T.Vector3(o.sx || 1, o.sy || 1, o.sz || 1)); }

// A small picture drawn on a canvas: prints, screens, signs
function picture(w, h, draw, { glow = 0, crisp = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); draw(x, c);
  const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace; if (crisp) map.magFilter = T.NearestFilter; map.anisotropy = 4;
  const mat = glow ? new T.MeshBasicMaterial({ map, color: new T.Color(glow, glow, glow) }) : new T.MeshStandardMaterial({ map, roughness: 0.85 });
  return { mat, map, x, c };
}
function hang(group, pic, x, y, z, w, h, o = {}) { const m = new T.Mesh(new T.PlaneGeometry(w, h), pic.mat); m.position.set(x, y, z); m.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0); m.receiveShadow = true; group.add(m); if (Kit.owner) Kit.shapes.push({ id: Kit.owner, geo: m.geometry, on: m }); return m; }
const frog = (rows, ink, sheet) => picture(20, 27, (x) => { x.fillStyle = sheet; x.fillRect(0, 0, 20, 27); const ox = Math.floor((20 - rows[0].length) / 2); const oy = 24 - rows.length; rows.forEach((r, j) => [...r].forEach((c, i) => { if (c !== '.') { x.fillStyle = c === 'G' ? ink : '#fffaf0'; x.fillRect(ox + i, oy + j, 1, 1); } })); x.fillStyle = '#d9483b'; x.fillRect(16, 2, 2, 3); });

// The game controller, in the colors of his: teal with magenta underneath, yellow squiggles, magenta sticks. No logo.
// Seen from above, front (the bumpers) away from him; one unit across is about half of it
function controller(k) {
  const outline = (q) => { const half = [[0, 0.3], [0.2, 0.31], [0.42, 0.35], [0.6, 0.24], [0.72, -0.06], [0.79, -0.4], [0.72, -0.63], [0.57, -0.62], [0.43, -0.36], [0.28, -0.2], [0, -0.19]]; const all = [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])]; const curve = new T.CatmullRomCurve3(all.map(([x, y]) => new T.Vector3(x * q, y * q, 0)), true); return new T.Shape(curve.getPoints(72).map((v) => new T.Vector2(v.x, v.y))); };
  const slab = (q, depth, bevel) => new T.ExtrudeGeometry(outline(q), { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 5, curveSegments: 4 }); const flat = (y) => place(0, y, 0, { rx: -Math.PI / 2 }); const TOP = 0.35;
  k.add('plastic', '#b3245f', slab(0.93, 0.06, 0.07), flat(0.1)); k.add('plastic', '#2f9fae', slab(0.93, 0.05, 0.06), flat(0.24));
  k.box('plastic', '#d8dade', -0.3, 0.13, 0.16, 0.6, 0.1, 0.05, { round: 0.02 });                                                                             // the pale strip along the front edge
  const stick = (x, z) => k.tube('plastic', '#17323a', x, TOP - 0.02, z, 0.17, 0.035).tube('plastic', '#141218', x, TOP + 0.01, z, 0.135, 0.02).tube('plastic', '#141218', x, TOP + 0.02, z, 0.05, 0.1).tube('plastic', '#d92a73', x, TOP + 0.11, z, 0.115, 0.045, { top: 0.125 }).tube('plastic', '#a81e57', x, TOP + 0.153, z, 0.082, 0.006);
  stick(-0.44, -0.1); stick(0.19, 0.11);
  k.tube('plastic', '#17323a', -0.23, TOP - 0.02, 0.08, 0.15, 0.03).box('plastic', '#111016', -0.36, TOP, 0.045, 0.26, 0.05, 0.075, { round: 0.012 }).box('plastic', '#111016', -0.2675, TOP, -0.05, 0.075, 0.05, 0.26, { round: 0.012 });      // the direction pad
  [['#59b84a', 0, 0.1], ['#d9443a', 0.1, 0], ['#3f7fd0', -0.1, 0], ['#e8bd3a', 0, -0.1]].forEach(([c, x, z]) => k.tube('plastic', '#141218', 0.46 + x, TOP - 0.012, -0.1 + z, 0.057, 0.02).tube('plastic', c, 0.46 + x, TOP, -0.1 + z, 0.046, 0.045));
  k.tube('metal', '#e8eaee', 0, TOP - 0.01, -0.17, 0.075, 0.03).tube('glow', '#ffffff', 0, TOP + 0.018, -0.17, 0.05, 0.006, { glow: 0.95 }); [-0.13, 0.13].forEach((x) => k.tube('plastic', '#111016', x, TOP - 0.01, -0.06, 0.03, 0.03)); k.box('plastic', '#111016', -0.045, TOP - 0.005, 0.0, 0.09, 0.02, 0.035, { round: 0.008 });
  [-1, 1].forEach((s) => k.box('plastic', '#1b2a30', s * 0.4 - 0.2, 0.24, -0.4, 0.4, 0.1, 0.1, { round: 0.04, ry: s * -0.16 }).box('plastic', '#141218', s * 0.43 - 0.13, 0.08, -0.45, 0.26, 0.16, 0.16, { round: 0.06, ry: s * -0.16, rx: 0.3 }));      // bumpers and triggers
  const line = (pts) => k.wire('plastic', '#e6e04a', pts.map(([x, z]) => [x, TOP + 0.004, z]), 0.012); line([[-0.62, 0.12], [-0.55, 0.2], [-0.62, 0.28], [-0.55, 0.36], [-0.64, 0.42]]); line([[0.55, 0.14], [0.64, 0.2], [0.56, 0.28], [0.66, 0.34], [0.6, 0.44]]); line([[-0.2, -0.2], [-0.12, -0.24], [-0.06, -0.19]].map(([x, z]) => [x - 0.1, z]));
}

// --- Him ----------------------------------------------------------------------------------------------------
export function person() {
  const g = new T.Group(); const part = (x, y, z, make) => { const p = new T.Group(); p.position.set(x, y, z); const k = new Kit(); make(k); k.done(p); g.add(p); return p; };
  const SKIN = '#f0bd94'; const HAIR = '#33241f'; const SHIRT = '#3c628f'; const PANTS = '#33353f';
  const leg = (s) => part(0.24 * s, 0.82, 0, (k) => { k.box('cloth', PANTS, -0.19, -0.66, -0.2, 0.38, 0.72, 0.4, { round: 0.06 }).box('matte', '#eceae2', -0.2, -0.82, -0.2, 0.4, 0.18, 0.56, { round: 0.07 }).box('matte', '#c9c5b8', -0.2, -0.82, -0.2, 0.4, 0.05, 0.56); });
  const legs = [leg(-1), leg(1)];
  const body = part(0, 0.8, 0, (k) => {
    k.box('cloth', '#f2efe6', -0.4, 0, -0.24, 0.8, 0.86, 0.5, { round: 0.1 });
    [-1, 1].forEach((s) => { k.box('cloth', SHIRT, s < 0 ? -0.52 : 0.2, -0.06, -0.3, 0.32, 0.94, 0.62, { round: 0.07 }); for (let i = 0; i < 3; i++) k.box('cloth', i === 1 ? '#a9c0d6' : '#28466b', s < 0 ? -0.525 : 0.195, 0.12 + i * 0.26, -0.305, 0.33, 0.07, 0.63, { round: 0 }); k.box('cloth', '#28466b', s < 0 ? -0.4 : 0.32, -0.055, -0.306, 0.07, 0.92, 0.632, { round: 0 }); });
    k.box('cloth', SHIRT, -0.5, -0.06, -0.33, 1, 0.94, 0.2, { round: 0.07 }).box('cloth', SHIRT, -0.3, 0.8, -0.26, 0.6, 0.13, 0.34, { round: 0.05 }).box('matte', SKIN, -0.17, 0.82, -0.14, 0.34, 0.16, 0.3, { round: 0.05 });
  });
  const arm = (s) => part(0.62 * s, 1.58, 0, (k) => { k.box('cloth', SHIRT, -0.15, -0.56, -0.17, 0.3, 0.64, 0.34, { round: 0.09 }).box('cloth', '#a9c0d6', -0.155, -0.3, -0.175, 0.31, 0.07, 0.35, { round: 0 }).box('cloth', '#28466b', -0.155, -0.56, -0.175, 0.31, 0.08, 0.35, { round: 0 }).box('matte', SKIN, -0.12, -0.78, -0.13, 0.24, 0.26, 0.26, { round: 0.07 }); });
  const arms = [arm(-1), arm(1)];
  const head = part(0, 1.72, 0, (k) => {
    k.box('matte', SKIN, -0.52, 0, -0.44, 1.04, 0.92, 0.92, { round: 0.16 }).box('matte', '#e3ab84', -0.07, 0.3, 0.45, 0.14, 0.12, 0.09, { round: 0.03 });
    [-1, 1].forEach((s) => { k.box('plastic', '#1c1426', s * 0.24 - 0.065, 0.36, 0.45, 0.13, 0.21, 0.045, { round: 0.02 }).box('glow', '#ffffff', s * 0.24 - 0.01, 0.49, 0.482, 0.045, 0.05, 0.02, { round: 0, glow: 0.9 }).box('matte', HAIR, s * 0.24 - 0.1, 0.63, 0.45, 0.2, 0.05, 0.045, { round: 0, rz: -s * 0.1 }).box('matte', '#eb9c82', s * 0.37 - 0.08, 0.21, 0.46, 0.16, 0.08, 0.025, { round: 0 }); });
    k.box('matte', '#8c4640', -0.115, 0.125, 0.462, 0.23, 0.045, 0.025, { round: 0 }).box('matte', '#8c4640', -0.165, 0.165, 0.462, 0.055, 0.05, 0.025, { round: 0 }).box('matte', '#8c4640', 0.11, 0.165, 0.462, 0.055, 0.045, 0.025, { round: 0 });
    // Shaggy hair, in tufts
    k.box('cloth', HAIR, -0.58, 0.62, -0.53, 1.16, 0.46, 0.94, { round: 0.17 }).box('cloth', HAIR, -0.57, 0.12, -0.54, 1.14, 0.72, 0.42, { round: 0.14 });
    [[-0.5, 0.66, 0.34, 0.26, -0.2], [-0.27, 0.72, 0.38, 0.3, 0.14], [0.0, 0.7, 0.39, 0.28, -0.1], [0.23, 0.67, 0.34, 0.29, 0.2]].forEach(([x, y, z, w, rz]) => k.box('cloth', '#3d2b24', x, y, z, w, 0.27, 0.2, { round: 0.07, rz }));
    [[-0.44, 1, -0.2, 0.3, 0.3, 0.35], [-0.1, 1.03, -0.02, 0.34, 0.24, -0.2], [0.16, 0.99, -0.3, 0.3, 0.26, -0.4], [-0.2, 1.02, -0.42, 0.32, 0.22, 0.1]].forEach(([x, y, z, w, h, rz]) => k.box('cloth', '#463229', x, y, z, w, h * 0.7, 0.34, { round: 0.07, rz, rx: rz * 0.4 }));
    [-1, 1].forEach((s) => k.box('cloth', HAIR, s < 0 ? -0.585 : 0.445, 0.36, -0.2, 0.14, 0.5, 0.5, { round: 0.05 }));
    // Pale blue headphones
    k.add('plastic', '#cfdfea', new T.TorusGeometry(0.66, 0.075, 12, 40, Math.PI), place(0, 0.48, -0.02, { sy: 1.13, sz: 1.5 }));
    [-1, 1].forEach((s) => k.tube('plastic', '#b9d3e4', s * 0.65, 0.31, -0.02, 0.27, 0.2, { rz: Math.PI / 2 }).tube('leather', '#8fb0c6', s * 0.56, 0.35, -0.02, 0.23, 0.12, { rz: Math.PI / 2 }));
  });
  head.scale.setScalar(0.96);
  const phone = new Kit().box('plastic', '#17151b', -0.13, -0.98, 0.06, 0.26, 0.06, 0.44, { round: 0.02 }).box('glow', '#ffe9c4', -0.105, -0.99, 0.09, 0.21, 0.02, 0.38, { round: 0, glow: 1.1 }).done(); phone.visible = false; arms[1].add(phone);
  return { group: g, legs, arms, body, head, phone };
}

// --- The room ---------------------------------------------------------------------------------------------------
// what: { stage, items, day }. Gives back the model, what moves in it, and what can't be walked through
export function buildRoom({ stage: st, items, day }) {
  const has = (i) => items.includes(i); const g = new T.Group(); const k = new Kit(); const live = {}; const solid = []; const loose = []; Kit.shapes = []; mine(null); Kit.hard = [];
  // A small thing that can be picked up. make draws it around its own corner, at: where that corner stands, o: turned (rx ry rz) and
  // scaled about it, shapes: what it feels like, in the same place as it's drawn (without any, the box around it). top: its up
  const thing = (name, label, mass, at, make, o = {}) => {
    const c = new T.Group(); const q = new Kit(); const was = Kit.owner; const stops = Kit.hard; const from = Kit.shapes.length; Kit.hard = null; mine(`thing:${name}`); make(q, c); q.done(c); mine(was); Kit.hard = stops; const n = o.scale || 1;
    const all = new T.Box3(); c.children.forEach((x) => { x.updateMatrix(); x.geometry.computeBoundingBox(); all.union(x.geometry.boundingBox.clone().applyMatrix4(x.matrix)); }); const mid = all.getCenter(new T.Vector3()); const half = all.getSize(new T.Vector3()).multiplyScalar(n / 2);
    c.children.forEach((x) => { x.position.sub(mid).multiplyScalar(n); x.scale.setScalar(n); }); Kit.shapes.slice(from).forEach((x) => { if (x.on === c) x.geo.translate(-mid.x, -mid.y, -mid.z).scale(n, n, n); });
    c.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0); c.position.copy(mid).multiplyScalar(n).applyEuler(c.rotation).add(new T.Vector3(...at)); g.add(c);
    loose.push({ name, label, mass, group: c, top: o.top || [0, 1, 0], shapes: o.shapes ? o.shapes.map(({ shape: [kind, ...r], at: [x, y, z] }) => ({ shape: [kind, ...r.map((v) => v * n)], at: [(x - mid.x) * n, (y - mid.y) * n, (z - mid.z) * n] })) : [{ shape: o.can ? ['can', half.x, half.y * 2] : ['box', half.x, half.y, half.z], at: [0, 0, 0] }] }); return c;
  };
  const block = (x0, z0, x1, z1) => solid.push([x0, z0, x1, z1]);
  const { x: X, z: Z, y: Y } = ROOM; const WALL = '#c3b799'; const RED = '#7d2f26'; const BLACK = '#1b191f'; const SHELF = '#96633f';

  // Floor and walls: the left one has a real hole for the window, so daylight falls through it
  k.box('carpet', '#7d766c', 0, -0.25, 0, X, 0.25, Z, { round: 0 }).box('wood', '#4a3a2e', -0.3, -0.42, -0.3, X + 0.3, 0.17, Z + 0.3, { round: 0 });
  k.box('wall', WALL, -0.3, -0.25, -0.3, X + 0.3, Y + 0.25, 0.3, { round: 0 });
  const [wz0, wz1, wy0, wy1] = [6.35, 8.15, 2.35, 5.55];
  k.box('wall', WALL, -0.3, -0.25, 0, 0.3, Y + 0.25, wz0, { round: 0 }).box('wall', WALL, -0.3, -0.25, wz1, 0.3, Y + 0.25, Z - wz1, { round: 0 }).box('wall', WALL, -0.3, -0.25, wz0, 0.3, wy0 + 0.25, wz1 - wz0, { round: 0 }).box('wall', WALL, -0.3, wy1, wz0, 0.3, Y - wy1, wz1 - wz0, { round: 0 });
  k.box('matte', '#efe8d8', 0, 0, 0, X, 0.28, 0.06).box('matte', '#efe8d8', 0, 0, 0, 0.06, 0.28, Z);
  k.box('matte', '#efe8d8', -0.3, Y, -0.3, X + 0.3, 0.06, 0.36, { round: 0 }).box('matte', '#efe8d8', -0.3, Y, -0.3, 0.36, 0.06, Z + 0.3, { round: 0 });
  // Shade where the walls meet the floor and each other
  const shade = picture(4, 64, (x) => { const f = x.createLinearGradient(0, 0, 0, 64); f.addColorStop(0, 'rgba(12,8,10,0.55)'); f.addColorStop(0.35, 'rgba(12,8,10,0.18)'); f.addColorStop(1, 'rgba(12,8,10,0)'); x.fillStyle = f; x.fillRect(0, 0, 4, 64); }, { glow: 1, crisp: false });
  shade.mat.transparent = true; shade.mat.depthWrite = false; const soft = (...a) => { const m = hang(g, shade, ...a); m.receiveShadow = false; m.renderOrder = 1; return m; };
  soft(X / 2, 0.012, 0.6, X, 1.2, { rx: -Math.PI / 2 }); { const m = soft(0.6, 0.012, Z / 2, Z, 1.2); m.rotation.set(-Math.PI / 2, 0, Math.PI / 2); } { const m = soft(0.35, Y / 2, 0.012, Y, 0.7); m.rotation.z = Math.PI / 2; } { const m = soft(0.012, Y / 2, 0.35, Y, 0.7); m.rotation.set(0, Math.PI / 2, -Math.PI / 2, 'YXZ'); }

  mine('city');
  // The window: only ever a plain sky. It fills up as the room grows
  const sky = picture(72, 128, (x) => {
    const f = x.createLinearGradient(0, 0, 0, 128); (day ? ['#8fc4e2', '#bfe0ec', '#e2f0ee'] : ['#0f0e26', '#1d1b40', '#3f3568']).forEach((c, i) => f.addColorStop(i / 2, c)); x.fillStyle = f; x.fillRect(0, 0, 72, 128);
    const n = noise(4241); if (day) { x.fillStyle = '#ffffff'; [[12, 62, 26, 7], [18, 57, 14, 7], [42, 88, 22, 6], [46, 84, 11, 5], [38, 34, 20, 5]].forEach((q) => x.fillRect(...q)); } else { for (let i = 0; i < 18 + st * 16; i++) { x.fillStyle = i % 4 ? '#f4ecff' : '#9a8bc4'; x.fillRect(Math.floor(n(i * 0.137, 0.3, 32, 1) * 72), Math.floor(n(0.7, i * 0.173, 32, 1) * 118), 1, i % 7 ? 1 : 2); } x.fillStyle = '#fff3d0'; x.beginPath(); x.arc(47, 40, 8, 0, 7); x.fill(); }
  }, { glow: day ? 1.5 : 0.95 });
  hang(g, sky, -0.24, (wy0 + wy1) / 2, (wz0 + wz1) / 2, wz1 - wz0, wy1 - wy0, { ry: Math.PI / 2 });
  const FRAME = '#efe8d8'; k.box('matte', FRAME, -0.2, wy0 - 0.12, wz0 - 0.14, 0.3, 0.14, wz1 - wz0 + 0.28).box('matte', FRAME, -0.2, wy1, wz0 - 0.14, 0.27, 0.14, wz1 - wz0 + 0.28).box('matte', FRAME, -0.2, wy0, wz0 - 0.14, 0.27, wy1 - wy0, 0.14).box('matte', FRAME, -0.2, wy0, wz1, 0.27, wy1 - wy0, 0.14).box('matte', BLACK, -0.18, (wy0 + wy1) / 2 - 0.03, wz0, 0.08, 0.07, wz1 - wz0);
  for (let i = 0; i < 9; i++) k.box('matte', '#e6e2d6', -0.07, wy1 - 0.12 - i * 0.1, wz0 + 0.04, 0.1, 0.02, wz1 - wz0 - 0.08, { rz: 0.5, round: 0 });
  k.tube('matte', '#b9b4a4', 0.02, 3.6, wz0 + 0.24, 0.012, 1.2, { sides: 6 });

  mine(null);
  // The second window, behind the paper screen: its blinds stay shut
  k.box('matte', FRAME, -0.02, 2.9, 2.35, 0.08, 2.79, 0.12).box('matte', FRAME, -0.02, 2.9, 4.0, 0.08, 2.79, 0.12).box('matte', FRAME, -0.02, 5.57, 2.35, 0.1, 0.12, 1.77); for (let i = 0; i < 26; i++) k.box('matte', i % 2 ? '#dcd8cc' : '#e6e2d6', 0.015, 5.47 - i * 0.1, 2.47, 0.03, 0.095, 1.53, { rz: 0.35, round: 0 });
  // The folding paper screen, lit from behind
  const PAPER = day ? 1.02 : 1.42; let edge = 1.35;
  [[1.35, 4.85, 0.2], [1.6, 5.15, -0.2], [1.4, 4.75, 0.2]].forEach(([w, h, turn], n) => {
    const p = new T.Group(); const q = new Kit(); p.position.set(0.62, 0, edge + w / 2); p.rotation.y = turn; edge += w * 0.985; const T1 = 0.1;
    q.box('lacquer', RED, -0.06, 0, -w / 2, 0.12, h, T1).box('lacquer', RED, -0.06, 0, w / 2 - T1, 0.12, h, T1).box('lacquer', RED, -0.06, h - T1, -w / 2, 0.12, T1, w).box('lacquer', RED, -0.06, 0.12, -w / 2, 0.12, T1, w).box('lacquer', RED, -0.05, 0.2, -w / 2, 0.1, 0.42, w);
    const cols = 4; for (let i = 1; i <= cols; i++) q.box('lacquer', RED, -0.045, 0.6, -w / 2 + (w * i) / (cols + 1) - 0.018, 0.09, h - 0.65, 0.036, { round: 0 });
    const rowsN = Math.round((h - 0.7) / 0.46); for (let i = 1; i < rowsN; i++) q.box('lacquer', RED, -0.045, 0.62 + ((h - 0.72) * i) / rowsN, -w / 2, 0.09, 0.036, w, { round: 0 });
    q.done(p);
    const sheet = picture(64, 160, (x) => { const c = x.createRadialGradient(32, 92, 16, 32, 86, 118); (day ? ['#fffdf6', '#f7f0df', '#e6dcc6'] : [['#eab469', '#cc9150', '#8a5c34'], ['#ffd792', '#efb263', '#ab713c'], ['#f2c078', '#d4994f', '#925f36']][n]).forEach((s, i) => c.addColorStop(i / 2, s)); x.fillStyle = c; x.fillRect(0, 0, 64, 160); const f = noise(99 + n); for (let i = 0; i < 160; i++) { x.fillStyle = i % 2 ? 'rgba(255,255,255,0.10)' : 'rgba(110,70,30,0.10)'; x.fillRect(f(i * 0.071, 0.2, 64, 1) * 64, f(0.4, i * 0.093, 64, 1) * 160, 2 + (i % 9), 1); } }, { glow: PAPER, crisp: false });
    sheet.mat.side = T.DoubleSide; const m = new T.Mesh(new T.PlaneGeometry(w - 0.12, h - 0.7), sheet.mat); m.rotation.y = Math.PI / 2; m.position.set(0, 0.6 + (h - 0.7) / 2, 0); p.add(m); g.add(p);
  });
  block(0, 1.2, 1.1, 5.75);

  // The corner shelf, where companies get looked up
  mine('research');
  k.box('wood', '#3d2a22', 0.02, 0.7, 0.02, 0.08, 4.5, 1).box('wood', '#3d2a22', 0.02, 0.7, 0.02, 1, 4.5, 0.08); [0.72, 1.62, 2.56, 3.5, 4.42].forEach((y) => k.box('wood', '#6b4a38', 0.02, y, 0.02, 1.06, 0.09, 1.06));
  const book = (x, y, z, w, h, c, d = 0.62, band = null, k1 = k) => { k1.box('paper', c, x, y, z, w * 0.96, h, d, { round: 0.02 }); k1.box('paper', '#f4eee0', x + 0.02, y + 0.02, z + 0.02, w * 0.96 - 0.04, h - 0.012, d - 0.06, { round: 0 }); if (band) k1.box('paper', band, x - 0.004, y + h * 0.66, z + d - 0.02, w * 0.96 + 0.008, h * 0.13, 0.026, { round: 0 }); };
  const row = (x, y, z, list, d) => { let a = x; list.forEach(([w, h, c, band]) => { book(a, y, z, w, h, c, d, band); a += w; }); };
  row(0.16, 3.59, 0.18, [[0.2, 0.62, '#2f8f72', '#f2d24a'], [0.18, 0.66, '#d9604e'], [0.16, 0.6, '#e8e2d2', '#7a9a4a'], [0.2, 0.66, '#d8cfba', '#d9483b']]); row(0.55, 2.65, 0.18, [[0.16, 0.62, '#2b55a8'], [0.13, 0.66, '#e8ecf4', '#2b55a8'], [0.14, 0.64, '#24479a']]); row(0.16, 1.71, 0.18, [[0.24, 0.66, '#3fae5a', '#e9f6ea'], [0.13, 0.6, '#f2efe6', '#e8925a'], [0.13, 0.62, '#f2efe6', '#d9483b'], [0.14, 0.6, '#d95a68'], [0.13, 0.62, '#efe9da', '#d95a68']]);
  k.box('plastic', '#e9ebee', 0.24, 4.53, 0.3, 0.66, 0.4, 0.44, { round: 0.12 }).box('plastic', '#26242c', 0.29, 4.62, 0.72, 0.56, 0.24, 0.05).box('plastic', '#cfd3d8', 0.3, 4.9, 0.34, 0.54, 0.09, 0.3);      // headset
  k.box('plastic', '#eceef0', 0.2, 2.65, 0.4, 0.13, 0.42, 0.14, { round: 0.05 }).box('plastic', '#eceef0', 0.37, 2.65, 0.44, 0.13, 0.42, 0.14, { round: 0.05 }).ball('plastic', '#dfe2e6', 0.27, 3.1, 0.47, 0.1).ball('plastic', '#dfe2e6', 0.44, 3.1, 0.51, 0.1);
  k.box('matte', '#2a1815', 0.38, 0.81, 0.42, 0.34, 0.1, 0.34).rod('wood', '#4a2e26', [0.55, 0.88, 0.58], [0.5, 1.2, 0.55], 0.03).rod('wood', '#4a2e26', [0.5, 1.15, 0.55], [0.74, 1.3, 0.62], 0.02).rod('wood', '#4a2e26', [0.52, 1.12, 0.56], [0.3, 1.28, 0.66], 0.02);
  [[0.5, 1.32, 0.55], [0.66, 1.35, 0.6], [0.8, 1.3, 0.64], [0.34, 1.34, 0.66], [0.24, 1.26, 0.6], [0.58, 1.44, 0.5], [0.42, 1.42, 0.48], [0.72, 1.42, 0.48]].forEach(([a, b, c], i) => k.ball('cloth', i % 2 ? '#f3b3d0' : '#e58ab4', a, b, c, 0.095, { sides: 8 }));
  mine(null); block(0, 0, 1.12, 1.12);

  // Frog prints
  const frame = (x, y, z, w, h, o = {}) => { if (o.left) k.box('wood', '#a8743f', x, y, z, 0.09, h, w, { round: 0.02, rz: o.lean || 0 }); else k.box('wood', '#a8743f', x, y, z, w, h, 0.09, { round: 0.02 }); };
  frame(1.55, 3.05, 0, 1.24, 1.62); hang(g, frog(FROG, '#234f38', '#efe7d2'), 2.17, 3.86, 0.1, 1.06, 1.43);
  if (st >= 1) [[8.5, '#234f38'], [9.62, '#7a4a2c']].forEach(([x, ink]) => { frame(x, 3.72, 0, 0.86, 1.12); hang(g, frog(LITTLE, ink, '#efe7d2'), x + 0.43, 4.28, 0.1, 0.72, 0.97); });
  else { thing('frog', 'Frog print', 0.9, [1.5, 0.004, 6.05], (q, c) => { q.box('wood', '#a8743f', 0, 0, 0, 0.08, 1.12, 0.86, { round: 0.02 }); hang(c, frog(LITTLE, '#234f38', '#efe7d2'), 0.0845, 0.56, 0.43, 0.72, 0.97, { ry: Math.PI / 2 }); }, { rz: 0.16, shapes: [{ shape: ['box', 0.04, 0.56, 0.43], at: [0.04, 0.56, 0.43] }] }); block(0.9, 6, 1.65, 6.95); }

  // Two staggered shelves on black brackets
  const plank = (x, y, w, legs) => { k.box('wood', SHELF, x, y, 0.02, w, 0.13, 0.85, { round: 0.02 }); legs.forEach((q) => k.box('metal', '#2a2830', x + q, y - 0.42, 0.01, 0.07, 0.42, 0.05).box('metal', '#2a2830', x + q, y - 0.05, 0.01, 0.07, 0.05, 0.72)); };
  plank(2.75, 3.38, 5.3, [0.4, 2.5, 4.8]); plank(3.35, 4.88, 4.1, [0.35, 2, 3.65]);
  const T2 = 5.01; const B2 = 3.51; // the tops of the planks
  thing('atlas', 'Big book', 0.9, [3.5, T2 + 0.001, 0.36], (q) => q.box('paper', '#3f5488', 0, 0, 0, 0.62, 0.98, 0.07).box('paper', '#f0d83a', 0.01, 0.02, 0.068, 0.6, 0.32, 0.02, { round: 0 }).box('paper', '#c4504a', 0.22, 0.45, 0.068, 0.36, 0.24, 0.02, { round: 0 }), { rx: -0.1 });
  thing('white', 'White book', 0.7, [4.15, T2 + 0.001, 0.3], (q) => q.box('paper', '#f4f1e8', 0, 0, 0, 0.12, 0.78, 0.5)); thing('grey', 'Grey book', 0.7, [4.32, T2 + 0.001, 0.36], (q) => q.box('paper', '#a9aca8', 0, 0, 0, 0.48, 0.8, 0.07).box('paper', '#dfe2e0', 0.05, 0.12, 0.068, 0.38, 0.5, 0.02, { round: 0 }), { rx: -0.1 });
  thing('pale', 'Pale book', 0.7, [4.84, T2 + 0.001, 0.3], (q) => q.box('paper', '#e9f2f6', 0, 0, 0, 0.12, 0.7, 0.5)); thing('blue', 'Blue book', 0.7, [4.97, T2 + 0.001, 0.3], (q) => q.box('paper', '#4a9ac4', 0, 0, 0, 0.12, 0.66, 0.5));
  mine('shelf');
  const cert = picture(28, 36, (x) => { x.fillStyle = '#f1ece2'; x.fillRect(0, 0, 28, 36); x.fillStyle = '#a8663c'; x.fillRect(8, 5, 12, 2); x.fillStyle = '#c9bfae'; [11, 15, 19, 23].forEach((y, i) => x.fillRect(5, y, i === 3 ? 10 : 18, 1)); x.fillStyle = '#d99a92'; x.fillRect(18, 27, 5, 5); }); // a frame with no words in it
  k.box('wood', '#4a2c22', 5.2, T2, 0.14, 0.72, 0.94, 0.07, { rx: -0.06 }); hang(g, cert, 5.56, T2 + 0.48, 0.222, 0.58, 0.78, { rx: -0.06 });
  k.ball('plastic', '#c9302a', 6.2, T2 + 0.29, 0.42, 0.31, { sy: 0.95 }).ball('matte', '#fbe6c4', 6.2, T2 + 0.31, 0.545, 0.21, { sz: 0.92 }).box('matte', '#d9a24a', 6.07, T2 + 0.06, 0.68, 0.26, 0.05, 0.03);
  live.eyes = [-1, 1].map((s) => { const q = new Kit(); q.ball('matte', '#fffaf0', 6.2 + s * 0.09, T2 + 0.36, 0.72, 0.06, { sides: 10 }); q.done(g); const e = new Kit().ball('plastic', '#17121c', 6.2 + s * 0.09, T2 + 0.36, 0.765, 0.034, { sides: 8 }).done(); g.add(e); return e; });
  live.cups = Array.from({ length: 5 }, (_, i) => { const c = new Kit().box('wood', '#2a1815', -0.08, 0, -0.08, 0.16, 0.09, 0.16).tube('metal', '#f2b84a', 0, 0.09, 0, 0.03, 0.1, { sides: 10 }).tube('metal', '#ffcf5a', 0, 0.18, 0, 0.05, 0.17, { top: 0.1, sides: 14 }).done(); c.position.set(6.66 + i * 0.17, T2, 0.42 + (i % 2) * 0.16); g.add(c); return c; });
  mine(null);
  thing('green', 'Green book', 0.6, [2.9, B2 + 0.001, 0.14], (q) => q.box('paper', '#22383c', 0, 0, 0, 0.62, 0.66, 0.07).box('paper', '#d9c25a', 0.1, 0.45, 0.068, 0.36, 0.1, 0.02, { round: 0 }), { rx: -0.1 });
  const manga = (name, x, z, h, c, d) => thing(name, 'Book', 0.45, [x, B2 + 0.001, z], (q) => book(0, 0, 0, 0.145, h, c, d, null, q));
  [['#7a4a30', 0.64], ['#d9466a', 0.7], ['#d9466a', 0.7], ['#e8b04a', 0.64], ['#26345e', 0.65], ['#f2efe6', 0.7]].forEach(([c, h], i) => manga(`a${i}`, 3.05 + i * 0.145, 0.42, h, c, 0.42));
  // The hako: a wooden box with a small light grid on it, this week's calendar
  mine('week');
  k.box('wood', '#a06a42', 4.05, B2, 0.24, 0.95, 0.8, 0.4, { round: 0.05 }).box('plastic', '#0c1420', 4.12, B2 + 0.08, 0.6, 0.81, 0.64, 0.05);
  const grid = picture(32, 24, () => {}, { glow: 1.7 }); hang(g, grid, 4.525, B2 + 0.4, 0.653, 0.74, 0.56); live.grid = grid;
  mine(null);
  [['#efe9da', 0.66], ['#d9483b', 0.64], ['#e8d9a8', 0.6], ['#efe9da', 0.66], ['#a8302a', 0.6], ['#a8302a', 0.6], ['#efe9da', 0.66], ['#f0d83a', 0.58]].forEach(([c, h], i) => manga(`b${i}`, 5.15 + i * 0.145, 0.2, h, c, 0.5)); thing('orange', 'Orange box', 0.7, [6.4, B2 + 0.001, 0.2], (q) => q.box('matte', '#b5542a', 0, 0, 0, 0.56, 0.56, 0.5));
  // Coin cat
  mine('bank');
  k.ball('plastic', '#f2b84a', 7.5, B2 + 0.3, 0.44, 0.3, { sy: 1.05 }).ball('plastic', '#f2b84a', 7.5, B2 + 0.68, 0.46, 0.24).box('plastic', '#d9483b', 7.3, B2 + 0.46, 0.27, 0.4, 0.06, 0.4, { round: 0.03 }).tube('metal', '#ffe08a', 7.5, B2 + 0.17, 0.74, 0.13, 0.04, { rx: Math.PI / 2 }); [-1, 1].forEach((s) => k.box('plastic', '#f2b84a', 7.5 + s * 0.16 - 0.07, B2 + 0.8, 0.4, 0.14, 0.16, 0.1, { rz: s * -0.3 }).ball('plastic', '#1c1426', 7.5 + s * 0.09, B2 + 0.72, 0.68, 0.028, { sides: 8 })); k.ball('matte', '#d9483b', 7.5, B2 + 0.65, 0.695, 0.022, { sides: 6 });
  live.paw = new T.Group(); live.paw.position.set(7.74, B2 + 0.42, 0.52); new Kit().box('plastic', '#f2b84a', -0.06, 0, -0.06, 0.13, 0.46, 0.13, { round: 0.05 }).done(live.paw); g.add(live.paw);
  mine(null);

  // A side table with the phone on it
  k.box('wood', '#7a4c34', 1.5, 1.2, 0.18, 1.45, 0.12, 1.15); [[1.58, 0.26], [2.75, 0.26], [1.58, 1.13], [2.75, 1.13]].forEach(([a, b]) => k.box('wood', '#5a3826', a, 0, b, 0.12, 1.2, 0.12)); k.box('wood', '#5e3a28', 1.58, 0.42, 0.26, 1.29, 0.07, 0.98);
  mine('phone');
  k.box('plastic', '#c03a30', 1.8, 1.32, 0.42, 0.85, 0.24, 0.68, { round: 0.07 }).box('plastic', '#c03a30', 1.88, 1.52, 0.46, 0.69, 0.14, 0.4, { round: 0.06 }).tube('plastic', '#fff4dc', 2.22, 1.5, 0.86, 0.2, 0.05, { rx: 0.5 }).tube('plastic', '#d9483b', 2.22, 1.53, 0.87, 0.07, 0.05, { rx: 0.5 });
  live.horn = new T.Group(); live.horn.position.set(2.22, 1.72, 0.64); new Kit().box('plastic', '#1f1a24', -0.56, 0, -0.09, 1.12, 0.12, 0.18, { round: 0.05 }).box('plastic', '#1f1a24', -0.6, -0.11, -0.13, 0.27, 0.16, 0.26, { round: 0.06 }).box('plastic', '#1f1a24', 0.33, -0.11, -0.13, 0.27, 0.16, 0.26, { round: 0.06 }).done(live.horn); g.add(live.horn);
  mine(null);
  live.rings = new Kit().box('glow', '#ffe9b8', -0.98, 0.1, 0, 0.2, 0.04, 0.04, { rz: -0.4, glow: 1.8 }).box('glow', '#ffe9b8', 0.78, 0.1, 0, 0.2, 0.04, 0.04, { rz: 0.4, glow: 1.8 }).box('glow', '#ffe9b8', -0.98, -0.12, 0, 0.2, 0.04, 0.04, { glow: 1.8 }).box('glow', '#ffe9b8', 0.78, -0.12, 0, 0.2, 0.04, 0.04, { glow: 1.8 }).done(); live.rings.position.copy(live.horn.position); g.add(live.rings);
  block(1.4, 0, 3.05, 1.42);

  // Camera on its tripod, pointed at the desk
  mine('camera');
  { const c = new T.Group(); c.position.set(3.6, 0, 2); c.rotation.y = -0.12; const q = new Kit(); [[0.42, 0], [-0.22, 0.38], [-0.22, -0.38]].forEach(([a, b]) => q.rod('metal', '#2a2830', [0, 1.5, 0], [a, 0, b], 0.035)); q.tube('metal', '#33303a', 0, 1.1, 0, 0.05, 0.65).tube('plastic', '#e8743a', 0, 1.42, 0, 0.08, 0.06).box('plastic', '#26232b', -0.16, 1.72, -0.12, 0.32, 0.06, 0.24);
    q.box('plastic', '#2c2932', -0.38, 1.78, -0.21, 0.72, 0.52, 0.42, { round: 0.06 }).box('plastic', '#26232b', -0.16, 2.28, -0.12, 0.32, 0.12, 0.24).tube('plastic', '#3c3844', 0.48, 1.85, 0, 0.19, 0.36, { rz: Math.PI / 2, }).tube('metal', '#55515f', 0.66, 1.84, 0, 0.21, 0.08, { rz: Math.PI / 2 }).tube('glow', '#4f8fb0', 0.69, 1.98, 0, 0.14, 0.06, { rz: Math.PI / 2, glow: 0.5 }).box('plastic', '#17151b', -0.42, 1.86, -0.18, 0.05, 0.34, 0.36); q.done(c);
    live.led = new Kit().ball('glow', '#ff3a2c', -0.2, 2.42, 0.02, 0.05, { sides: 8, glow: 3 }).done(); c.add(live.led); g.add(c); block(3.22, 1.6, 4.02, 2.42); }

  mine(null);
  // The instrument case that leans on the wall
  { thing('case', 'Ukulele case', 2.4, [3.72, 0.02, 0.62], (q) => q.tube('leather', '#3a3843', 0, 0.42, 0, 0.42, 0.24, { rx: Math.PI / 2 }).tube('leather', '#3a3843', 0, 1.0, 0, 0.31, 0.22, { rx: Math.PI / 2 }).box('leather', '#4b4a55', -0.11, 1.2, -0.1, 0.22, 1.15, 0.2, { round: 0.06 }).box('leather', '#4b4a55', -0.15, 2.25, -0.1, 0.3, 0.34, 0.2, { round: 0.07 }).box('metal', '#a9a6b4', -0.015, 0.3, 0.115, 0.03, 1.9, 0.02).ball('plastic', '#e08a92', 0, 0.55, 0.15, 0.05, { sides: 8 }), { rx: -0.16, rz: 0.05, shapes: [{ shape: ['box', 0.36, 0.36, 0.115], at: [0, 0.42 + 0.12, 0] }, { shape: ['box', 0.26, 0.26, 0.105], at: [0, 1.11, 0] }, { shape: ['box', 0.11, 0.6, 0.1], at: [0, 1.8, 0] }, { shape: ['box', 0.15, 0.17, 0.1], at: [0, 2.42, 0] }] }); block(3.25, 0, 4.25, 0.95); }

  // The desk: glossy red-brown, black underneath
  k.box('lacquer', '#8a3b27', 4.45, 1.45, 0.12, 6.2, 0.15, 2.35, { round: 0.04 }).box('matte', BLACK, 4.5, 1.28, 0.2, 6.1, 0.17, 2.15); [[4.55, 0.25], [4.55, 2.15], [10.42, 0.25], [10.42, 2.15]].forEach(([a, b]) => k.box('metal', BLACK, a, 0, b, 0.13, 1.3, 0.13)); k.box('metal', BLACK, 4.55, 0.1, 0.25, 0.13, 0.1, 2).box('metal', BLACK, 10.42, 0.1, 0.25, 0.13, 0.1, 2);
  const D = 1.6; block(4.35, 0, X, 2.55);
  // The computer, with three lit fans
  k.box('plastic', '#131217', 9.45, 0.06, 0.75, 0.8, 1.16, 1.45, { round: 0.04 }).box('plastic', '#201e26', 9.49, 0.1, 2.19, 0.72, 1.08, 0.03); live.fans = [0, 1, 2].map((i) => { const f = new T.Mesh(new T.TorusGeometry(0.13, 0.022, 8, 28), new T.MeshBasicMaterial({ color: new T.Color('#ff3040').multiplyScalar(2.4) })); f.position.set(9.85, 0.3 + i * 0.34, 2.235); g.add(f); return f; });
  // Screens
  const monitor = (x, w, h, turn) => { const m = new T.Group(); m.position.set(x, D, 0.72); m.rotation.y = turn; new Kit().tube('metal', '#1d1b22', 0, 0, -0.02, 0.42, 0.045, { sides: 6, sz: 0.68, top: 0.39 }).box('metal', '#1d1b22', -0.08, 0.03, -0.17, 0.16, 0.5, 0.09, { round: 0.02 }).box('plastic', '#17151b', -w / 2, 0.2, -0.05, w, h, 0.11, { round: 0.025 }).box('plastic', '#211f27', -w / 2 + 0.12, 0.34, -0.12, w - 0.24, h - 0.32, 0.09, { round: 0.03 }).ball('glow', '#9fd4ff', w / 2 - 0.09, 0.231, 0.062, 0.009, { sides: 6, glow: 1.4 }).done(m); g.add(m); return m; };
  const screen = (m, w, h, name) => { const s = picture(name === 'left' ? 72 : 96, name === 'left' ? 48 : 58, () => {}, { glow: 1.25 }); const p = hang(m, s, 0, 0.2 + h / 2, 0.062, w - 0.12, h - 0.12); p.receiveShadow = false; live[name] = s; };
  mine('ask'); screen(monitor(6.45, 1.8, 1.24, 0.14), 1.8, 1.24, 'left'); mine('mail'); screen(monitor(8.65, 2.35, 1.45, -0.1), 2.35, 1.45, 'right');
  k.box('plastic', '#f2f0ea', 8.45, 3.25, 0.6, 0.4, 0.2, 0.22, { round: 0.07 }).tube('plastic', '#17151b', 8.65, 3.29, 0.83, 0.06, 0.04, { rx: Math.PI / 2 });
  mine(null);
  // Speakers: a wooden box, a black front, a small and a large cone in their rings, and knobs on the right one
  [5.02, 10.1].forEach((x0, i) => { thing(i ? 'speakerR' : 'speakerL', 'Speaker', 3.5, [x0, D + 0.001, 0.42], (k) => { const x = 0; const D = 0; const z0 = 0.42;
    k.box('wood', '#7a4630', x, D, 0, 0.5, 0.92, 0.6, { round: 0.03 }).box('matte', '#1b191f', x + 0.03, D + 0.03, 1.0 - z0, 0.44, 0.86, 0.035, { round: 0.02 });
    [[0.66, 0.085], [0.28, 0.175]].forEach(([y, r], n) => { k.add('plastic', '#4a4752', new T.TorusGeometry(r, 0.016, 10, 32), place(x + 0.25, D + y, 1.045 - z0, {})).add('plastic', '#0e0d11', new T.CylinderGeometry(r, r * 0.42, 0.05, 28, 1, true), place(x + 0.25, D + y, 1.02 - z0, { rx: Math.PI / 2 })); k.tube('plastic', '#2a2831', x + 0.25, D + y - 0.005, 1.037 - z0, r * 0.96, 0.008, { rx: Math.PI / 2 }).ball('plastic', n ? '#17161b' : '#8d8a96', x + 0.25, D + y, 1.04 - z0, r * (n ? 0.4 : 0.5), { sz: 0.5 }); });
    if (i) [0.1, 0.2, 0.3].forEach((q) => k.tube('metal', '#8d8a96', x + 0.05 + q, D + 0.8, 1.05 - z0, 0.02, 0.03, { rx: Math.PI / 2, sides: 12 }));
    }, { shapes: [{ shape: ['box', 0.25, 0.46, 0.31], at: [0.25, 0.46, 0.31] }] });
  });
  thing('noteA', 'Notebook', 0.4, [5.05, D + 0.922, 0.5], (q) => q.box('paper', '#efe9da', 0, 0, 0, 0.44, 0.08, 0.44)); thing('noteB', 'Notebook', 0.35, [5.08, D + 1.003, 0.52], (q) => q.box('paper', '#c9c2b0', 0, 0, 0, 0.4, 0.07, 0.4));
  // The lamp: a lit paper cylinder on a wooden foot
  live.lamp = thing('lamp', 'Paper lamp', 0.8, [4.75, D + 0.001, 0.76], (q) => { q.tube('wood', '#8a5a36', 0, 0, 0, 0.25, 0.05, { sides: 32 }).tube('glow', day ? '#fff3dc' : '#ffcf87', 0, 0.05, 0, 0.225, 0.88, { sides: 36, glow: day ? 0.95 : 2.1 }); [0.05, 0.9].forEach((y) => q.add('matte', '#e9dcc0', new T.TorusGeometry(0.226, 0.012, 8, 40), place(0, y, 0, { rx: Math.PI / 2 }))); }, { can: true });
  // The mat, and on it the keyboard: white keys, black ones around them, and a red Esc
  k.box('cloth', '#1c1a21', 6.55, D, 1.32, 3.25, 0.02, 1.0, { round: 0 }); live.cords = {};
  thing('keyboard', 'Keyboard', 1.1, [6.93, D + 0.021, 1.5], (k) => { k.box('plastic', '#1f1d24', 0, 0, 0, 1.39, 0.075, 0.6, { round: 0.025 });
  const WH = '#f3f0e7'; const BL = '#2b2932'; const U = 0.0885; [[[1, '#d9483b'], [0.35], ...Array(4).fill([1, WH]), [0.2], ...Array(4).fill([1, BL]), [0.2], ...Array(4).fill([1, WH]), [0.25], [1, BL]], [...Array(13).fill([1, WH]), [2, BL]], [[1.5, BL], ...Array(12).fill([1, WH]), [1.5, BL]], [[1.75, BL], ...Array(11).fill([1, WH]), [2.25, BL]], [[2.25, BL], ...Array(10).fill([1, WH]), [1.75, BL], [1, BL]], [[1.25, BL], [1.25, BL], [1.25, BL], [6.25, WH], [1, BL], [1, BL], [1, BL], [1, BL], [1, BL]]]
    .forEach((list, j) => { let x = 0.033; list.forEach(([w, c]) => { if (c) k.cap('plastic', c, x + 0.004, 0.072 - j * 0.004, 0.032 + j * 0.0895, w * U - 0.008, 0.055, 0.081); x += w * U; }); }); });
  thing('rest', 'Wrist rest', 0.5, [7.05, D + 0.021, 2.13], (q) => q.box('wood', '#c79a5e', 0, 0, 0, 1.15, 0.05, 0.17, { round: 0.02 }));
  live.cords.keyboard = new Kit().wire('plastic', '#141218', [[7.6, D + 0.05, 1.5], [7.55, D + 0.04, 1.25], [7.3, D + 0.03, 1.0], [7.2, D + 0.02, 0.6]], 0.014).done(); g.add(live.cords.keyboard);      // a cable only shows while its thing is in its place
  // The mouse: two buttons with a gap, a wheel, and its cable
  thing('mouse', 'Mouse', 0.3, [8.62, D + 0.021, 1.86], (q) => q.ball('plastic', '#2a2930', 0, 0.02, 0.02, 0.13, { sy: 0.72, sz: 1.5 }).box('plastic', '#141318', -0.125, 0, -0.12, 0.25, 0.04, 0.26, { round: 0.018 }).box('plastic', '#050507', -0.004, 0.066, -0.17, 0.008, 0.035, 0.16, { round: 0, rx: 0.3 }).tube('plastic', '#6a6772', 0.012, 0.078, -0.09, 0.026, 0.024, { rz: Math.PI / 2, sides: 14 }).box('plastic', '#4b4853', -0.13, 0.035, -0.06, 0.012, 0.02, 0.07), { ry: -0.12, shapes: [{ shape: ['box', 0.115, 0.055, 0.18], at: [0, 0.055, 0.02] }] }); live.cords.mouse = new Kit().wire('plastic', '#141218', [[0, 0.02, -0.17], [0.02, 0.015, -0.3], [0.16, 0.015, -0.5], [0.12, 0.015, -0.8], [0.3, 0.015, -1.15]], 0.011).done(); live.cords.mouse.position.set(8.62, D + 0.02, 1.86); live.cords.mouse.rotation.y = -0.12; g.add(live.cords.mouse);
  thing('controller', 'Controller', 0.45, [9.3, D + 0.011, 1.83], (q) => controller(q), { ry: 0.3, scale: 0.43, shapes: [{ shape: ['box', 0.72, 0.14, 0.3], at: [0, 0.2, -0.08] }, { shape: ['box', 0.17, 0.12, 0.3], at: [-0.6, 0.18, 0.36] }, { shape: ['box', 0.17, 0.12, 0.3], at: [0.6, 0.18, 0.36] }] });
  // A wooden coaster
  thing('coaster', 'Coaster', 0.25, [7.55, D + 0.001, 0.98], (q) => q.tube('wood', '#c79a5e', 0, 0, 0, 0.13, 0.035, { sides: 32 }).tube('wood', '#8a6238', 0, 0.03, 0, 0.105, 0.008, { sides: 32 }), { can: true });
  // The microphone on its arm: a foam head, a body with a switch, a cradle, and the cable down the arm
  k.tube('metal', '#17151b', 5.72, D, 1.75, 0.17, 0.045, { sides: 32 }).tube('metal', '#2a2830', 5.72, D + 0.045, 1.75, 0.06, 0.05).rod('metal', '#17151b', [5.72, D, 1.75], [5.72, D + 0.55, 1.75], 0.026).ball('metal', '#d9483b', 5.72, D + 0.55, 1.75, 0.045, { sides: 12 }).rod('metal', '#17151b', [5.72, D + 0.55, 1.75], [5.97, D + 0.7, 1.8], 0.024);
  { const m = new T.Group(); m.position.set(6.12, D + 0.76, 1.83); m.rotation.z = -0.25; const across = { rz: Math.PI / 2 }; const q = new Kit(); const bar = (c, f, x, r, w, o = {}) => q.tube(f, c, x + w / 2, -w / 2, 0, r, w, { ...across, sides: 24, ...o }); bar('#24222a', 'plastic', -0.3, 0.075, 0.3); bar('#4b4853', 'metal', -0.02, 0.08, 0.02); bar('#1b1a1f', 'cloth', 0, 0.098, 0.3); q.ball('cloth', '#1b1a1f', 0.3, 0, 0, 0.098).ball('plastic', '#24222a', -0.3, 0, 0, 0.074); bar('#d9483b', 'metal', -0.2, 0.083, 0.03); bar('#d9483b', 'metal', -0.08, 0.083, 0.02);
    q.box('plastic', '#8d8a96', -0.2, -0.02, 0.07, 0.05, 0.035, 0.015).rod('metal', '#17151b', [-0.14, -0.06, 0], [-0.17, -0.13, 0], 0.02).wire('plastic', '#141218', [[-0.37, 0, 0], [-0.46, -0.1, 0], [-0.42, -0.4, 0.02], [-0.44, -0.72, 0.1]], 0.012).done(m); g.add(m); }
  if (has('soda')) thing('soda', 'Soda', 0.4, [5.4, D + 0.001, 1.5], (q) => q.tube('metal', '#c4283a', 0, 0, 0, 0.12, 0.36).tube('metal', '#d3d6de', 0, 0.36, 0, 0.105, 0.03), { can: true });
  // The paper pile is the number of things waiting in Review
  mine('desk');
  live.papers = Array.from({ length: 12 }, (_, i) => { const q = new Kit(); for (let n = 0; n < 4; n++) q.box('paper', (i + n) % 2 ? '#fff8e8' : '#efe0c0', -0.33 + ((n * 7 + i) % 3) * 0.008, n * 0.0135, -0.24 + ((n * 5 + i) % 3) * 0.008, 0.64, 0.009, 0.47, { round: 0 }); q.box('paper', '#8f4a42', -0.27, 0.0502, -0.19, 0.2, 0.0012, 0.03, { round: 0 }); [0.52, 0.46, 0.5, 0.3, 0.48, 0.4].forEach((w, n) => q.box('paper', '#6d675c', -0.27, 0.0502, -0.12 + n * 0.045, w, 0.0012, 0.014, { round: 0 })); const s = q.done(); s.position.set(10.05 + ((i * 5) % 3) * 0.025, D + i * 0.055, 1.62 + ((i * 7) % 4) * 0.012); s.rotation.y = 0.2 + ((i * 37) % 10) * 0.018; g.add(s); return s; });
  live.stamp = new Kit().tube('plastic', '#c4352a', 0, 0, 0, 0.045, 0.025, { sides: 24 }).tube('wood', '#a8743f', 0, 0.025, 0, 0.042, 0.17, { sides: 24, top: 0.036 }).ball('wood', '#a8743f', 0, 0.195, 0, 0.036).done(); g.add(live.stamp);
  mine(null);
  // A pole with a plush on it, by the end of the desk
  k.tube('metal', '#2a2830', 10.55, D, 0.3, 0.035, 3, { sides: 10 });
  thing('plush', 'Plush', 0.35, [10.42, 4.0, 0.42], (k) => { k.ball('cloth', '#9a5426', 0, 0, 0, 0.22).ball('cloth', '#a8602e', 0, 0.3, 0.02, 0.17).ball('cloth', '#9a5426', -0.12, 0.45, 0.02, 0.06, { sides: 8 }).ball('cloth', '#9a5426', 0.12, 0.45, 0.02, 0.06, { sides: 8 }).box('cloth', '#6fc05a', -0.18, 0.12, -0.12, 0.36, 0.07, 0.3, { round: 0.03 });
  [-1, 1].forEach((s) => k.ball('plastic', '#17121c', s * 0.06, 0.33, 0.18, 0.022, { sides: 6 })); }, { shapes: [{ shape: ['ball', 0.21], at: [0, 0, 0] }, { shape: ['ball', 0.17], at: [0, 0.3, 0.02] }] });

  // The chair
  live.chair = new T.Group(); live.chair.position.set(CHAIR[0], 0, CHAIR[1]); { const q = new Kit(); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.3; q.rod('metal', '#26242c', [0, 0.2, 0], [Math.cos(a) * 0.55, 0.12, Math.sin(a) * 0.55], 0.045).ball('plastic', '#141219', Math.cos(a) * 0.56, 0.07, Math.sin(a) * 0.56, 0.075, { sides: 8 }); }
    q.tube('metal', '#8d8a94', 0, 0.2, 0, 0.06, 0.5).box('leather', '#26232b', -0.55, 0.68, -0.52, 1.1, 0.22, 1.08, { round: 0.09 }).box('leather', '#2b2831', -0.52, 0.86, 0.44, 1.04, 1.22, 0.2, { round: 0.09, rx: 0.1 }); [1.12, 1.45, 1.78].forEach((y) => q.box('leather', '#312e38', -0.46, y - 0.1, 0.36 + (y - 1) * 0.1, 0.92, 0.27, 0.1, { round: 0.05, rx: 0.1 })); [-1, 1].forEach((s) => q.box('metal', '#26242c', s * 0.6 - 0.035, 0.78, 0, 0.07, 0.44, 0.09).box('leather', '#1d1b21', s * 0.6 - 0.07, 1.2, -0.28, 0.14, 0.08, 0.62, { round: 0.04 })); q.done(live.chair); } g.add(live.chair);
  block(CHAIR[0] - 0.62, 2.55, CHAIR[0] + 0.62, CHAIR[1] + 0.62); live.seat = solid[solid.length - 1];

  // The softbox on its stand, facing him
  { const c = new T.Group(); c.position.set(2.35, 0, 5.85); c.rotation.y = 0.42; const q = new Kit(); [[0.5, 0.1], [-0.3, 0.42], [-0.3, -0.42]].forEach(([a, b]) => q.rod('metal', '#1d1b22', [0, 0.85, 0], [a, 0, b], 0.03)); q.tube('metal', '#26242c', 0, 0.5, 0, 0.04, 2.3).box('plastic', '#26242c', -0.4, 2.7, -0.16, 0.5, 0.34, 0.32, { round: 0.06, rz: -0.18 }); q.done(c);
    const head = new T.Group(); head.position.set(0.08, 2.85, 0); head.rotation.z = -Math.PI / 2 - 0.18; const cone = new T.Mesh(new T.CylinderGeometry(0.82, 0.14, 0.95, 8, 1, true), materials().cloth.clone()); cone.material.vertexColors = false; cone.material.color.set('#24222a'); cone.material.side = T.DoubleSide; cone.position.y = 0.5; cone.castShadow = true; head.add(cone);
    live.softbox = new T.Mesh(new T.CylinderGeometry(0.8, 0.8, 0.03, 8), new T.MeshBasicMaterial({ color: '#fff' })); live.softbox.position.y = 0.95; head.add(live.softbox); c.add(head); g.add(c); block(1.95, 5.4, 2.8, 6.3); }

  // Under the window: a cart and a few loose cables, then an editor's desk once the room has grown
  if (st < 1 && !has('arcade')) {
    k.box('matte', BLACK, 0.1, 0.1, 6.55, 0.95, 0.08, 1.75).box('matte', BLACK, 0.1, 2.0, 6.55, 0.95, 0.08, 1.75); [[0.1, 6.55], [0.95, 6.55], [0.1, 8.2], [0.95, 8.2]].forEach(([a, b]) => k.box('metal', BLACK, a, 0, b, 0.1, 2.05, 0.1)); [0.22, 1.12].forEach((y) => k.box('cloth', '#e8e4da', 0.16, y, 6.68, 0.88, 0.8, 1.48, { round: 0.06 })); for (let i = 1; i < 5; i++) [0.22, 1.12].forEach((y) => k.box('matte', '#2a2730', 1.035, y, 6.68 + i * 0.29, 0.02, 0.8, 0.02, { round: 0 })); [0.48, 0.76, 1.38, 1.66].forEach((y) => k.box('matte', '#2a2730', 1.035, y, 6.68, 0.02, 0.02, 1.48, { round: 0 })); k.box('cloth', '#f2eee4', 0.14, 2.08, 6.6, 0.88, 0.14, 1.64, { round: 0.06 }); block(0, 6.4, 1.2, Z);
  }
  if (st < 1) [[[3.2, 0.02, 6.6], [4.1, 0.02, 6.2]], [[4.1, 0.02, 6.2], [4.9, 0.02, 6.6]], [[9.2, 0.02, 3.4], [9.9, 0.02, 3.9]]].forEach(([a, b]) => k.rod('plastic', '#26242c', a, b, 0.025));
  const rug = (x, z, w, d, a, b) => { k.box('cloth', a, x, 0, z, w, 0.05, d, { round: 0.02 }).box('cloth', b, x + 0.18, 0.01, z + 0.18, w - 0.36, 0.055, d - 0.36, { round: 0.02 }).box('cloth', a, x + 0.34, 0.02, z + 0.34, w - 0.68, 0.06, d - 0.68, { round: 0.02 }); };
  if (st >= 1) rug(3.1, 4.3, 5, 2.6, '#8f3432', '#e6c08a'); if (st >= 2) rug(5.6, 7.05, 3.6, 1.35, '#2f5f6a', '#cfe0cc');
  if (st >= 3) {
    k.box('wood', '#b98256', 0.1, 1.35, 6.3, 1.5, 0.13, 2.1); [[0.18, 6.4], [1.42, 6.4], [0.18, 8.22], [1.42, 8.22]].forEach(([a, b]) => k.box('wood', '#7a4c3a', a, 0, b, 0.11, 1.35, 0.11)); k.box('plastic', '#17151b', 0.5, 1.7, 6.75, 0.1, 0.9, 1.3).box('metal', '#26242c', 0.4, 1.48, 7.2, 0.4, 0.3, 0.3);
    const cut = picture(44, 30, () => {}, { glow: 1.2 }); hang(g, cut, 0.61, 2.15, 7.4, 1.2, 0.8, { ry: Math.PI / 2 }); live.cut = cut; block(0, 6.2, 1.75, Z);
  }
  if (st >= 4) {
    k.box('matte', '#1c1426', 8.0, 5.25, 0.04, 2.7, 0.85, 0.12).box('cloth', '#c0392f', 8.06, 5.31, 0.1, 2.58, 0.73, 0.08); const sign = picture(76, 18, (x) => { x.fillStyle = '#a93027'; x.fillRect(0, 0, 76, 18); x.fillStyle = '#fff0b8'; x.font = '700 13px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('FULL TIME', 38, 10); }, { crisp: false }); hang(g, sign, 9.35, 5.675, 0.19, 2.5, 0.64);
    [[0.6, 5.5, 5.95], [3.05, 5.75, 0.6], [0.6, 5.7, 3.2]].forEach(([a, b, c]) => k.ball('glow', '#e0483a', a, b, c, 0.32, { sy: 0.86, glow: day ? 1 : 1.7 }).tube('matte', '#1c1426', a, b + 0.24, c, 0.12, 0.07).tube('matte', '#1c1426', a, b - 0.31, c, 0.12, 0.07).tube('matte', '#1c1426', a, b + 0.3, c, 0.012, Y - b - 0.3, { sides: 6 }));
  }

  // Things picked at a level up
  if (has('onair')) { k.box('metal', '#1c1426', 0.55, 5.2, 0.02, 2.05, 0.72, 0.16); live.air = [picture(48, 15, (x) => air(x, false), { crisp: false }), picture(48, 15, (x) => air(x, true), { glow: 1.9, crisp: false })].map((p) => hang(g, p, 1.575, 5.56, 0.19, 1.9, 0.6)); }
  if (has('neon')) { const c = '#ff7ab2'; const L = (x, y, w, h) => k.box('glow', c, x, y, 0.1, w, h, 0.05, { round: 0, glow: day ? 1.3 : 2.6 }); [[8.6, 5.05, 0.5, 0.05], [8.6, 5.35, 0.5, 0.05], [8.6, 5.65, 0.5, 0.05], [8.6, 5.05, 0.05, 0.65], [9.05, 5.05, 0.05, 0.65], [9.35, 5.48, 0.72, 0.05], [9.685, 5.0, 0.05, 0.75], [9.52, 5.12, 0.38, 0.05]].forEach((q) => { if (st < 4) L(...q); else L(q[0] - 5.55, q[1] - 0.12, q[2], q[3]); }); [[9.53, 5.3, 0.75], [9.89, 5.3, -0.75]].forEach(([x, y, rz]) => k.box('glow', c, x - (st < 4 ? 0 : 5.55) - 0.19, y - (st < 4 ? 0 : 0.12), 0.1, 0.38, 0.05, 0.05, { round: 0, rz, glow: day ? 1.3 : 2.6 })); }
  if (has('bonsai')) { k.box('wood', '#5a2f27', 1.35, 0.02, 4.55, 0.75, 0.5, 0.75).box('plastic', '#2f5f6a', 1.47, 0.52, 4.67, 0.5, 0.24, 0.5, { round: 0.05 }).rod('wood', '#6d4536', [1.72, 0.7, 4.92], [1.62, 1.15, 4.86], 0.05).rod('wood', '#6d4536', [1.62, 1.12, 4.86], [1.9, 1.4, 5.0], 0.035); [[1.52, 1.25, 4.8, 0.24], [1.78, 1.45, 4.95, 0.27], [1.98, 1.32, 5.08, 0.19], [1.66, 1.52, 4.72, 0.18]].forEach(([a, b, c, r], i) => k.ball('cloth', i % 2 ? '#57ab68' : '#3f8f5a', a, b, c, r, { sy: 0.62 })); block(1.3, 4.45, 2.2, 5.35); }
  if (has('turntable')) { k.box('wood', '#4a2c22', 1.68, 0.49, 0.36, 1.05, 0.2, 0.78); live.disc = new Kit().tube('plastic', '#141219', 0, 0, 0, 0.32, 0.03, { sides: 32 }).tube('paper', '#d9483b', 0, 0.03, 0, 0.1, 0.006).box('paper', '#fff4dc', 0.03, 0.036, -0.02, 0.05, 0.004, 0.04, { round: 0 }).done(); live.disc.position.set(2.12, 0.7, 0.76); g.add(live.disc); k.rod('metal', '#c9ccd8', [2.6, 0.78, 0.5], [2.35, 0.76, 0.9], 0.015); }
  if (has('arcade')) {
    const c = new T.Group(); if (st >= 3) { c.position.set(1.9, 0, 3.0); c.rotation.y = Math.PI / 2; } else { c.position.set(0.75, 0, 7.35); c.rotation.y = Math.PI / 2; } const q = new Kit(); q.box('plastic', '#26304f', -0.6, 0, -0.55, 1.2, 1.35, 1.1).box('plastic', '#26304f', -0.6, 1.3, -0.55, 1.2, 1.35, 0.6).box('plastic', '#3c4a78', -0.6, 1.3, 0, 1.2, 0.16, 0.62, { rx: 0.15 }).box('glow', '#d9483b', -0.56, 2.42, -0.2, 1.12, 0.34, 0.32, { glow: 1.6 }).tube('plastic', '#d9483b', -0.28, 1.45, 0.34, 0.03, 0.16).ball('plastic', '#d9483b', -0.28, 1.63, 0.34, 0.07); [['#f2d24a', 0.1], ['#57ab68', 0.3]].forEach(([a, b]) => q.tube('plastic', a, b, 1.45, 0.34, 0.06, 0.05)); q.done(c);
    const play = picture(18, 16, () => {}, { glow: 1.6 }); hang(c, play, 0, 1.95, 0.06, 0.98, 0.8, { rx: -0.12 }); live.play = play; g.add(c); if (st >= 3) block(1.2, 2.35, 2.6, 3.65); else block(0, 6.6, 1.5, 8.1);
  }
  if (has('fish')) { k.box('wood', '#5a2f27', 9.75, 0, 3.95, 0.72, 0.85, 0.72); const bowl = new T.Mesh(new T.SphereGeometry(0.4, 28, 20, 0, Math.PI * 2, 0.55, Math.PI), new T.MeshStandardMaterial({ color: '#bfe6f0', transparent: true, opacity: 0.32, roughness: 0.05, side: T.DoubleSide, depthWrite: false })); bowl.position.set(10.11, 1.22, 4.31); g.add(bowl); const water = new T.Mesh(new T.CylinderGeometry(0.36, 0.36, 0.02, 24), new T.MeshStandardMaterial({ color: '#7fc4d8', transparent: true, opacity: 0.55, roughness: 0.05 })); water.position.set(10.11, 1.36, 4.31); g.add(water); live.water = water; live.fish = new Kit().ball('plastic', '#f0803a', 0, 0, 0, 0.09, { sx: 1.5, sy: 0.8, sz: 0.6 }).box('plastic', '#ffb27a', -0.22, -0.06, -0.01, 0.1, 0.13, 0.02, { round: 0 }).done(); live.fish.position.set(10.11, 1.18, 4.31); g.add(live.fish); block(9.65, 3.85, 10.6, 4.8); }
  if (has('cat')) {
    const fur = '#e8925a'; const cream = '#f7e3bf'; const sit = new Kit().ball('cloth', fur, 0, 0.32, 0, 0.32, { sy: 1.1 }).ball('cloth', cream, 0, 0.3, 0.12, 0.24, { sy: 1.1 }).box('cloth', fur, -0.24, 0.6, -0.1, 0.48, 0.4, 0.42, { round: 0.13 }); const nap = new Kit().ball('cloth', fur, 0, 0.2, 0, 0.4, { sy: 0.55, sz: 0.85 }).ball('cloth', cream, 0.1, 0.26, 0.1, 0.22, { sy: 0.6 }).box('cloth', fur, 0.18, 0.14, 0.14, 0.38, 0.3, 0.34, { round: 0.11 });
    [-1, 1].forEach((s) => { sit.box('cloth', fur, s * 0.15 - 0.06, 0.95, 0, 0.12, 0.15, 0.08, { rz: s * -0.25 }).ball('plastic', '#1c1426', s * 0.1, 0.82, 0.32, 0.03, { sides: 8 }).box('cloth', cream, s * 0.13 - 0.06, 0, 0.2, 0.12, 0.1, 0.18); nap.box('cloth', fur, 0.37 + s * 0.12 - 0.05, 0.4, 0.26, 0.1, 0.12, 0.07, { rz: s * -0.25 }); }); sit.ball('matte', '#d9786a', 0, 0.75, 0.325, 0.022, { sides: 6 });
    live.cat = [sit.done(), nap.done()]; live.cat.forEach((c) => { c.position.set(3.75, st >= 1 ? 0.07 : 0, 4.85); c.rotation.y = 0.7; g.add(c); }); live.tail = new T.Group(); live.tail.position.set(0, 0.12, -0.26); new Kit().rod('cloth', fur, [0, 0, 0], [0.24, 0.05, -0.2], 0.05).rod('cloth', fur, [0.24, 0.05, -0.2], [0.42, 0.3, -0.2], 0.045).done(live.tail); live.cat[0].add(live.tail); block(3.4, 4.5, 4.1, 5.2);
  }

  k.done(g); const hard = Kit.hard; Kit.hard = null; return { group: g, live, solid, shapes: Kit.shapes, loose, hard };
}
function air(x, on) { x.fillStyle = on ? '#ff4a3a' : '#5a2226'; x.fillRect(0, 0, 48, 15); x.fillStyle = on ? '#fff6dc' : '#c08a7c'; x.font = '700 11px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('ON AIR', 24, 8); }

// --- What the screens show -------------------------------------------------------------------------------------
export function drawScreens(live, v, t) {
  const beat = Math.floor(t * 2); const R = (x, a, b, w, h, c) => { x.fillStyle = c; x.fillRect(a, b, w, h); };
  { const { x, map } = live.left; R(x, 0, 0, 72, 48, '#0d1822'); R(x, 0, 0, 72, 5, '#20465a'); if (v.think) for (let i = 0; i < 6; i++) R(x, 6, 10 + i * 6, i < Math.floor(t * 5) % 7 ? 58 - ((i * 13) % 26) : 0, 3, '#f2a968'); else { for (let i = 0; i < 9; i++) { const h = 6 + ((i * 7 + 4) % 24); R(x, 6 + i * 7, 42 - h, 5, h, i % 2 ? '#2f9ac0' : '#5ad8f0'); } R(x, 5, 43, 62, 1, '#3c5a6a'); } map.needsUpdate = true; }
  { const { x, map } = live.right; R(x, 0, 0, 96, 58, '#132a38'); R(x, 0, 0, 96, 6, '#2a5f78'); [[34, '#8fd0e0'], [46, '#5a93b0'], [40, '#5a93b0'], [22, '#f2a968'], [42, '#5a93b0']].forEach(([w, c], i) => R(x, 6, 13 + i * 8, w - (beat % 5 === i ? 4 : 0), 3, c));
    if (v.mail) { R(x, 58, 16, 30, 21, '#fff4dc'); for (let i = 0; i < 15; i++) { R(x, 58 + i, 16 + Math.round(i * 0.75), 1, 1, '#b79a76'); R(x, 87 - i, 16 + Math.round(i * 0.75), 1, 1, '#b79a76'); } R(x, 81, 10, 12, 12, '#e8483a'); R(x, 86, 12, 2, 5, '#fff4dc'); R(x, 86, 18, 2, 2, '#fff4dc'); } else { R(x, 62, 14, 22, 28, '#d9483b'); R(x, 66, 20, 14, 12, '#fff4dc'); } map.needsUpdate = true; }
  { const { x, map } = live.grid; R(x, 0, 0, 32, 24, '#060c14'); for (let j = 0; j < 5; j++) for (let i = 0; i < 7; i++) R(x, 2 + i * 4, 2 + j * 4, 3, 3, j === 0 ? '#5d6a70' : v.rest && j === 2 && i === 5 ? '#6fd08a' : j === 2 && i === 3 ? '#ffb05a' : ['#0f3a50', '#1c6a88', '#2f9ac0', '#0b2230'][(i * 3 + j * 5) % 4]); map.needsUpdate = true; }
  if (live.cut) { const { x, map } = live.cut; R(x, 0, 0, 44, 30, '#1c1730'); R(x, 4, 3, 36, 14, '#3a3060'); for (let i = 0; i < 9; i++) R(x, 4 + i * 4, 19 + (i % 2) * 4, 3, 3, ['#f2a968', '#8fe0d0', '#d9483b'][i % 3]); R(x, 4 + (beat % 36), 18, 1, 10, '#fff4dc'); map.needsUpdate = true; }
  if (live.play) { const { x, map } = live.play; R(x, 0, 0, 18, 16, '#0a1018'); for (let i = 0; i < 4; i++) R(x, 1 + ((i * 5 + beat) % 15), 2 + i * 3, 2, 2, ['#8fe0d0', '#f2d24a', '#ff8fc0', '#7fc3ff'][i]); map.needsUpdate = true; }
}

// The rest of the room, which only shows when he looks through his own eyes: the two walls the picture is seen
// through, a plain closed door, the ceiling and its fan. It throws no shadow, so the light stays the same.
// Up close the grain gets finer and the bumps lower, so a wall stays a wall at arm's length
export function closeUp(on) {
  Object.values(skins()).forEach((s) => Object.values(s).forEach((t) => t.repeat.set(on ? 2.6 : 1, on ? 2.6 : 1)));
  Object.entries(finishes || {}).forEach(([name, m]) => { if (!m.normalScale) return; m.userData.bump ??= m.normalScale.x; m.normalScale.setScalar(m.userData.bump * (on ? (/plastic|leather/.test(name) ? 0.14 : 0.36) : 1)); });
}
export function buildRest() {
  const { x: X, z: Z, y: Y } = ROOM; const WALL = '#c3b799'; const TRIM = '#efe8d8'; const g = new T.Group(); const k = new Kit();
  k.box('wall', WALL, X, 0, -0.3, 0.3, Y, Z + 0.6, { round: 0 }).box('wall', WALL, -0.3, 0, Z, X + 0.6, Y, 0.3, { round: 0 }).box('wall', '#d8cfb8', -0.3, Y, -0.3, X + 0.6, 0.2, Z + 0.6, { round: 0 });
  k.box('matte', TRIM, X - 0.06, 0, 0, 0.06, 0.28, Z).box('matte', TRIM, 0, 0, Z - 0.06, 5.7, 0.28, 0.06).box('matte', TRIM, 8.1, 0, Z - 0.06, X - 8.1, 0.28, 0.06);
  k.box('matte', TRIM, 5.7, 0, Z - 0.1, 0.18, 5.05, 0.1).box('matte', TRIM, 7.92, 0, Z - 0.1, 0.18, 5.05, 0.1).box('matte', TRIM, 5.7, 4.9, Z - 0.1, 2.4, 0.18, 0.1).box('matte', '#e4dcc9', 5.88, 0.02, Z - 0.05, 2.04, 4.88, 0.05, { round: 0 });
  [[0.35, 1.7], [2.35, 2.2]].forEach(([y, h]) => [6.08, 7.0].forEach((x) => k.box('matte', '#efe8d8', x, y, Z - 0.075, 0.72, h, 0.03))); k.ball('metal', '#b9b2a4', 7.72, 2.25, Z - 0.17, 0.09).box('metal', '#b9b2a4', 7.7, 2.23, Z - 0.13, 0.04, 0.04, 0.1);
  const [fx, fy, fz] = [5.4, Y - 0.62, 4.9]; k.tube('metal', '#d9d4c8', fx, Y - 0.4, fz, 0.05, 0.4).tube('metal', '#d9d4c8', fx, fy - 0.04, fz, 0.32, 0.26).ball('glow', '#fff0cf', fx, fy - 0.12, fz, 0.26, { sy: 0.6, glow: 1.5 });
  k.box('matte', TRIM, X - 0.1, 0, 5.3, 0.1, 5.05, 0.18).box('matte', TRIM, X - 0.1, 0, 7.5, 0.1, 5.05, 0.18).box('matte', TRIM, X - 0.1, 4.9, 5.3, 0.1, 0.18, 2.38).box('matte', '#e4dcc9', X - 0.05, 0.02, 5.48, 0.05, 4.88, 2.02, { round: 0 }); [[0.35, 1.7], [2.35, 2.2]].forEach(([y, h]) => [5.68, 6.6].forEach((z) => k.box('matte', '#efe8d8', X - 0.075, y, z, 0.03, h, 0.72))); k.ball('metal', '#b9b2a4', X - 0.17, 2.25, 7.3, 0.09).box('metal', '#b9b2a4', X - 0.13, 2.23, 7.28, 0.1, 0.04, 0.04);
  for (let i = 0; i < 5; i++) { const a = (i * Math.PI * 2) / 5 + 0.4; k.box('metal', '#b8b4ac', fx + Math.cos(a) * 1.05 - 0.75, fy + 0.08, fz - Math.sin(a) * 1.05 - 0.17, 1.5, 0.035, 0.34, { ry: a }); }
  k.done(g); g.traverse((m) => { m.castShadow = false; }); return g;
}
