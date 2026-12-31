// studio-3d-ultra.js: the Ultra picture of the 3D room, for a strong graphics card. The other picture settings draw the
// room with three.js; this one follows real rays through the same model (the shaders are studio-3d-rays.js), so lamps
// have soft shadows, light bounces off the walls and what's shiny shows the room. It needs WebGPU. Nothing about the
// desk is in here: it only gets the model, the lamps and where he looks from.

import * as T from '../../vendor/three/three.min.js?v=191';
import { EYE, LIGHT, KEEP, SMOOTH, JOIN, STEADY, LENS, GLOW, SHOW } from './studio-3d-rays.js?v=2';

const HALTON = Array.from({ length: 32 }, (_, i) => [2, 3].map((b) => { let f = 1; let r = 0; for (let n = i + 1; n > 0; n = Math.floor(n / b)) { f /= b; r += f * (n % b); } return r; }));
const ROUNDS = 5;                                                        // how often the light is smoothed, each time wider
const octa = (x, y, z) => { const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let a = x / s; let b = y / s; if (z < 0) [a, b] = [(1 - Math.abs(b)) * (a >= 0 ? 1 : -1), (1 - Math.abs(a)) * (b >= 0 ? 1 : -1)]; const q = (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767) & 0xffff; return (q(a) | (q(b) << 16)) >>> 0; };

// Boxes in boxes over a list of smaller boxes (lo and hi, three numbers each), so a ray only looks at what's near it.
// Gives the nodes (lo, first, hi, count) and the order the things ended up in. Children lie side by side
export function boxes(lo, hi, n, most = 3) {
  const order = new Uint32Array(n); const mid = new Float32Array(n * 3); for (let i = 0; i < n; i++) { order[i] = i; for (let a = 0; a < 3; a++) mid[i * 3 + a] = (lo[i * 3 + a] + hi[i * 3 + a]) / 2; }
  const F = new Float32Array(Math.max(2, n * 2) * 8); const U = new Uint32Array(F.buffer); let used = 1; const B = 14; const cost = new Float64Array(B); const cnt = new Uint32Array(B); const bl = new Float32Array(B * 3); const bh = new Float32Array(B * 3);
  const fit = (k, from, to) => { const o = k * 8; for (let a = 0; a < 3; a++) { let x = Infinity; let y = -Infinity; for (let i = from; i < to; i++) { const q = order[i] * 3 + a; if (lo[q] < x) x = lo[q]; if (hi[q] > y) y = hi[q]; } F[o + a] = x; F[o + 4 + a] = y; } };
  const area = (l, h, i) => { const x = h[i] - l[i]; const y = h[i + 1] - l[i + 1]; const z = h[i + 2] - l[i + 2]; return x < 0 ? 0 : x * y + y * z + z * x; };
  const todo = [[0, 0, n]]; fit(0, 0, n); const l = new Float32Array(3); const h = new Float32Array(3);
  while (todo.length) {
    const [k, from, to] = todo.pop(); const o = k * 8; const count = to - from; U[o + 3] = from; U[o + 7] = count; if (count <= most) continue;
    let best = Infinity; let axis = -1; let cut = 0; let base = 0; let span = 0;
    for (let a = 0; a < 3; a++) {
      let x = Infinity; let y = -Infinity; for (let i = from; i < to; i++) { const q = mid[order[i] * 3 + a]; if (q < x) x = q; if (q > y) y = q; } if (y - x < 1e-6) continue; const s = B / (y - x);
      cnt.fill(0); bl.fill(Infinity); bh.fill(-Infinity); for (let i = from; i < to; i++) { const q = order[i]; const b = Math.min(B - 1, Math.floor((mid[q * 3 + a] - x) * s)); cnt[b] += 1; for (let c = 0; c < 3; c++) { if (lo[q * 3 + c] < bl[b * 3 + c]) bl[b * 3 + c] = lo[q * 3 + c]; if (hi[q * 3 + c] > bh[b * 3 + c]) bh[b * 3 + c] = hi[q * 3 + c]; } }
      l.fill(Infinity); h.fill(-Infinity); let c1 = 0; for (let b = 0; b < B - 1; b++) { c1 += cnt[b]; for (let c = 0; c < 3; c++) { l[c] = Math.min(l[c], bl[b * 3 + c]); h[c] = Math.max(h[c], bh[b * 3 + c]); } cost[b] = c1 * area(l, h, 0); }
      l.fill(Infinity); h.fill(-Infinity); c1 = 0; for (let b = B - 1; b > 0; b--) { c1 += cnt[b]; for (let c = 0; c < 3; c++) { l[c] = Math.min(l[c], bl[b * 3 + c]); h[c] = Math.max(h[c], bh[b * 3 + c]); } const all = cost[b - 1] + c1 * area(l, h, 0); if (c1 && c1 < count && all < best) { best = all; axis = a; cut = b; base = x; span = s; } }
    }
    let m = from; if (axis < 0 || (count <= 8 && best >= count * area(F, F.subarray(4), o))) { if (count <= 8) continue; m = (from + to) >> 1; } else { let j = to - 1; while (m <= j) { const q = order[m]; if (Math.min(B - 1, Math.floor((mid[q * 3 + axis] - base) * span)) < cut) m += 1; else { order[m] = order[j]; order[j] = q; j -= 1; } } }
    if (m === from || m === to) m = (from + to) >> 1; const c = used; used += 2; U[o + 3] = c; U[o + 7] = 0; fit(c, from, m); fit(c + 1, m, to); todo.push([c, from, m], [c + 1, m, to]);
  }
  return { nodes: F.slice(0, used * 8), order };
}

// Is there a card here that can do it? Says which one, or null
// any: also one that's worked out without a card, for tests
export async function card(any = false) { try { if (!navigator.gpu) return null; const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); return a && (any || !(a.info && a.info.isFallbackAdapter)) ? a : null; } catch { return null; } }

// canvas: where it shows. gone(): the card dropped it. For tests: target, a picture to draw on in its place, or copy: worked out
// without a card, so every picture is read back and painted on the canvas,
// parts: a list that gets the name and the time (ms) of each step
export async function openUltra({ canvas, adapter, gone = () => {}, target = null, copy = false, parts = null }) {
  const want = ['timestamp-query'].filter((f) => adapter.features.has(f)); const device = await adapter.requestDevice({ requiredFeatures: want, requiredLimits: { maxStorageBufferBindingSize: Math.min(adapter.limits.maxStorageBufferBindingSize, 1 << 28) } }); let over = false; device.lost.then(() => { if (!over) gone(); });
  const context = canvas && !copy ? canvas.getContext('webgpu') : null; const format = target ? target.format : copy ? 'rgba8unorm' : navigator.gpu.getPreferredCanvasFormat(); let sheet = null; let back = false; if (context) context.configure({ device, format, alphaMode: 'opaque' });
  const compute = (code) => device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } }); const show = device.createShaderModule({ code: SHOW });
  const [eye, light, keep, smooth, join, steady, lens, glow, present] = await Promise.all([...[EYE, LIGHT, KEEP, SMOOTH, JOIN, STEADY, LENS, GLOW].map(compute), device.createRenderPipelineAsync({ layout: 'auto', vertex: { module: show, entryPoint: 'vs' }, fragment: { module: show, entryPoint: 'fs', targets: [{ format }] }, primitive: { topology: 'triangle-list' } })]);
  const smp = device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }); const flat = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const USE = { UNIFORM: 0x40, STORAGE: 0x80, COPY_DST: 0x8, COPY_SRC: 0x4, QUERY: 0x200, MAP: 0x1 }; const buffer = (size, usage) => device.createBuffer({ size: Math.max(16, Math.ceil(size / 16) * 16), usage });
  const frameBuf = buffer(512, USE.UNIFORM | USE.COPY_DST); const data = new Float32Array(128);

  // --- The model ---
  let units = []; let B = {}; let mats = []; let matData = null; let picks = new Map(); let instData = null; let topNodes = 0; let groups = {}; let fresh = true; const M = new T.Matrix4(); const box = new T.Box3(); const at = new T.Vector3(); const keepB = (name, size) => { if (!B[name] || B[name].size < size) { if (B[name]) B[name].destroy(); B[name] = buffer(size, USE.STORAGE | USE.COPY_DST); } return B[name]; };
  const skins = new Map(); let skinTex = null; let picTex = device.createTexture({ size: [1024, 1024], format: 'rgba8unorm-srgb', usage: 0x4 | 0x2 | 0x10 }); const N = 512;
  // The grain of a surface: its shade, how rough it is and its bumps in one picture, with smaller and smaller copies of it for far away
  function skin(m) {
    if (skins.has(m.map)) return skins.get(m.map); if (!skinTex) skinTex = device.createTexture({ size: [N, N, 10], format: 'rgba8unorm', mipLevelCount: 10, usage: 0x4 | 0x2 }); const n = skins.size; if (n > 9) return -1; skins.set(m.map, n);
    const read = (t) => { const c = t.image; return [c.getContext('2d').getImageData(0, 0, c.width, c.height).data, c.width]; }; const [a, w] = read(m.map); const [b] = read(m.normalMap); const [r] = read(m.roughnessMap); let now = new Uint8Array(N * N * 4);
    for (let y = 0, o = 0; y < N; y++) { const row = Math.floor(((N - 1 - y) * w) / N) * w; for (let x = 0; x < N; x++, o += 4) { const q = (row + Math.floor((x * w) / N)) * 4; now[o] = a[q]; now[o + 1] = r[q]; now[o + 2] = b[q]; now[o + 3] = b[q + 1]; } }
    for (let level = 0, s = N; s > 0; level++, s >>= 1) { device.queue.writeTexture({ texture: skinTex, mipLevel: level, origin: [0, 0, n] }, now, { bytesPerRow: s * 4 }, [s, s, 1]); const half = s >> 1; const next = new Uint8Array(half * half * 4); for (let y = 0, e = 0; y < half; y++) for (let x = 0; x < half; x++) for (let c = 0; c < 4; c++, e++) { const o = (y * 2 * s + x * 2) * 4 + c; next[e] = (now[o] + now[o + 4] + now[o + s * 4] + now[o + s * 4 + 4] + 2) >> 2; } now = next; }
    return n;
  }
  // Prints and screens share one big picture
  let shelf = [0, 0, 0]; function print(map) {
    if (picks.has(map)) return picks.get(map); const { width: w, height: h } = map.image; if (shelf[0] + w > 1024) shelf = [0, shelf[1] + shelf[2] + 1, 0]; if (w > 1024 || shelf[1] + h > 1024) return null; const spot = { x: shelf[0], y: shelf[1], w, h, seen: -1 }; shelf = [shelf[0] + w + 1, shelf[1], Math.max(shelf[2], h)]; picks.set(map, spot); return spot;
  }
  function prints() { picks.forEach((s, map) => { if (s.seen === map.version) return; s.seen = map.version; const c = map.image; if (target) device.queue.writeTexture({ texture: picTex, origin: [s.x, s.y] }, new Uint8Array(c.getContext('2d').getImageData(0, 0, s.w, s.h).data.buffer), { bytesPerRow: s.w * 4 }, [s.w, s.h]); else device.queue.copyExternalImageToTexture({ source: c }, { texture: picTex, origin: [s.x, s.y] }, [s.w, s.h]); }); }
  const kindOf = (m) => (m.type === 'MeshBasicMaterial' ? (m.map ? 3 : 1) : m.transparent ? 2 : 0);

  // roots: what's in the room. moving: the objects in there that move, come or go; everything else is one still block
  function take(roots, moving) {
    const by = new Map(); const seen = new Map(); mats = []; picks = new Map(); shelf = [0, 0, 0];
    const visit = (o, unit) => { const u = moving.has(o) ? o : unit; if (o.geometry && o.material && !o.isSprite && !(o.material.transparent && o.material.type === 'MeshBasicMaterial')) { if (!by.has(u)) by.set(u, []); by.get(u).push(o); } o.children.forEach((c) => visit(c, u)); }; roots.forEach((r) => { r.updateMatrixWorld(true); visit(r, r); });
    let count = 0; by.forEach((list) => list.forEach((m) => { count += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; })); const tri = new Float32Array(count * 12); const bits = new Uint32Array(tri.buffer); const shade = new Float32Array(count * 16); const word = new Uint32Array(shade.buffer); const parts = []; units = []; let from = 0; let nodeAt = 0;
    const v = [0, 1, 2].map(() => new T.Vector3()); const n = [0, 1, 2].map(() => new T.Vector3()); const inv = new T.Matrix4(); const turn = new T.Matrix4(); const q = [0, 0, 0];
    by.forEach((list, unit) => {
      let size = 0; list.forEach((m) => { size += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; }); const lo = new Float32Array(size * 3); const hi = new Float32Array(size * 3); const t0 = new Float32Array(size * 12); const s0 = new Float32Array(size * 16); const b0 = new Uint32Array(t0.buffer); const w0 = new Uint32Array(s0.buffer); let k = 0; inv.copy(unit.matrixWorld).invert();
      list.forEach((mesh) => {
        const g = mesh.geometry; const m = mesh.material; const { position: P, normal: Q, uv: W, color: C } = g.attributes; const ix = g.index; M.multiplyMatrices(inv, mesh.matrixWorld); turn.copy(M).invert().transpose(); const total = (ix ? ix.count : P.count) / 3;
        if (!seen.has(m)) { seen.set(m, mats.length); const kind = kindOf(m); const plain = kind === 0 && m.normalMap; let dense = 1; if (plain && total) { v.forEach((p, i) => p.fromBufferAttribute(P, ix ? ix.getX(i) : i)); const a = v[1].distanceTo(v[0]); const du = Math.hypot(W.getX(1) - W.getX(0), W.getY(1) - W.getY(0)); dense = a > 0 ? (du / a) * N : 1; } mats.push({ m, kind, layer: plain ? skin(m) : -1, dense: dense || 200, spot: m.map && !plain ? print(m.map) : null }); }
        const id = seen.get(m); const kind = mats[id].kind; const flags = kind === 1 ? 1 : kind === 3 ? 1 : kind === 2 ? 2 : 0;
        for (let i = 0; i < total; i++, k++) {
          for (let e = 0; e < 3; e++) { const j = ix ? ix.getX(i * 3 + e) : i * 3 + e; q[e] = j; v[e].fromBufferAttribute(P, j).applyMatrix4(M); n[e].fromBufferAttribute(Q, j).transformDirection(turn); }
          for (let a = 0; a < 3; a++) { const x = v[0].getComponent(a); const y = v[1].getComponent(a); const z = v[2].getComponent(a); lo[k * 3 + a] = Math.min(x, y, z) - 1e-4; hi[k * 3 + a] = Math.max(x, y, z) + 1e-4; t0[k * 12 + a] = x; t0[k * 12 + 4 + a] = y - x; t0[k * 12 + 8 + a] = z - x; } b0[k * 12 + 3] = flags;
          const o = k * 16; for (let e = 0; e < 3; e++) { w0[o + e] = octa(n[e].x, n[e].y, n[e].z); if (W) { s0[o + 4 + e * 2] = W.getX(q[e]); s0[o + 5 + e * 2] = W.getY(q[e]); } } w0[o + 3] = id; if (C && m.vertexColors) { s0[o + 10] = C.getX(q[0]); s0[o + 11] = C.getY(q[0]); s0[o + 12] = C.getZ(q[0]); } else s0.fill(1, o + 10, o + 13);
        }
      });
      const { nodes, order } = boxes(lo, hi, size); const U = new Uint32Array(nodes.buffer); for (let i = 0; i < size; i++) { const a = order[i]; for (let e = 0; e < 12; e++) bits[(from + i) * 12 + e] = b0[a * 12 + e]; for (let e = 0; e < 16; e++) word[(from + i) * 16 + e] = w0[a * 16 + e]; }
      for (let i = 0; i < nodes.length; i += 8) U[i + 3] += U[i + 7] ? from : nodeAt; units.push({ id: units.length + 1, o: unit, root: nodeAt, lo: [...nodes.subarray(0, 3)], hi: [...nodes.subarray(4, 7)], was: null }); parts.push(nodes); from += size; nodeAt += nodes.length / 8;
    });
    // The boxes round the things come first, then those inside each of them
    topNodes = units.length * 2; units.forEach((u) => { u.root += topNodes; }); keepB('nodes', (topNodes + nodeAt) * 32); let off = topNodes * 32; parts.forEach((p) => { const U = new Uint32Array(p.buffer); for (let i = 0; i < p.length; i += 8) if (!U[i + 7]) U[i + 3] += topNodes; device.queue.writeBuffer(B.nodes, off, p); off += p.byteLength; });
    device.queue.writeBuffer(keepB('tris', tri.byteLength), 0, tri); device.queue.writeBuffer(keepB('shades', shade.byteLength), 0, shade); instData = new Float32Array((units.length + 1) * 52); keepB('insts', instData.byteLength); matData = new Float32Array(mats.length * 16); keepB('mats', matData.byteLength); keepB('lamps', 16 * 96); groups = {}; fresh = true; return { triangles: count, things: units.length };
  }

  // Where everything is now. Gives true when something moved
  function place(polish) {
    const U = new Uint32Array(instData.buffer); const list = units.filter((u) => { for (let p = u.o; p; p = p.parent) if (!p.visible) return false; return true; }); const lo = new Float32Array(list.length * 3); const hi = new Float32Array(list.length * 3); let moved = false;
    list.forEach((u, i) => { box.min.set(...u.lo); box.max.set(...u.hi); box.applyMatrix4(u.o.matrixWorld); lo.set([box.min.x, box.min.y, box.min.z], i * 3); hi.set([box.max.x, box.max.y, box.max.z], i * 3); });
    const { nodes, order } = boxes(lo, hi, list.length, 1); const nu = new Uint32Array(nodes.buffer); for (let i = 0; i < nodes.length; i += 8) if (nu[i + 7]) nu[i + 3] = list[order[nu[i + 3]]].id;
    // A thing keeps its number from frame to frame, or its light would start over. Number 0 means nothing's there
    list.forEach((u) => { const o = u.id * 52; const at1 = u.o.matrixWorld; u.was ??= at1.clone(); if (!u.was.equals(at1)) moved = true; instData.set(M.copy(at1).invert().elements, o); instData.set(at1.elements, o + 16); instData.set(u.was.elements, o + 32); U[o + 48] = u.root; u.was.copy(at1); });
    device.queue.writeBuffer(B.nodes, 0, nodes); device.queue.writeBuffer(B.insts, 0, instData);
    mats.forEach(({ m, kind, layer, dense, spot: s }, i) => { const c = m.color; const rep = layer >= 0 && m.map ? m.map.repeat.x : 1; const rough = m.roughness ?? 1; matData.set([polish ? polish(m, rough) : rough, m.metalness ?? 0, layer, dense, s ? s.x : 0, s ? s.y : 0, s ? s.w : 0, s ? s.h : 0, c ? c.r : 1, c ? c.g : 1, c ? c.b : 1, 1, kind, m.normalScale ? m.normalScale.x : 0, m.map && m.map.magFilter === T.NearestFilter ? 1 : 0, rep], i * 16); }); device.queue.writeBuffer(B.mats, 0, matData); prints(); return moved;
  }

  // --- The picture ---
  let size = null; let X = {}; let turn = 0; let frames = 0; let still = 0; let drawn = 0; const was = new T.Matrix4(); const now = new T.Matrix4(); const inv = new T.Matrix4(); const wasEye = new T.Vector3(1e9, 0, 0); const wides = Array.from({ length: ROUNDS }, (_, i) => { const b = buffer(16, USE.UNIFORM | USE.COPY_DST); device.queue.writeBuffer(b, 0, new Float32Array([2 ** i, i, 0, 0])); return b; }); const hows = Array.from({ length: 10 }, () => buffer(16, USE.UNIFORM | USE.COPY_DST));
  const BLUR = 4; const TEX = 0x4 | 0x8 | 0x1; let scale = 0.5;
  function resize(w, h, share = scale) {
    const lw = Math.max(16, Math.round(w * share)); const lh = Math.max(16, Math.round(h * share)); if (size && size.w === w && size.h === h && size.lw === lw && size.lh === lh) return; scale = share; Object.values(X).flat().forEach((t) => t && t.destroy()); if (canvas) { canvas.width = w; canvas.height = h; }
    const full = (format1) => device.createTexture({ size: [w, h], format: format1, usage: TEX }); const part = (format1) => device.createTexture({ size: [lw, lh], format: format1, usage: TEX }); const two = (f) => [f(), f()]; const H = 'rgba16float'; const L = 'rgba32float'; size = { w, h, lw, lh };
    X = { gpos: full(L), gnor: full(H), gcol: full(H), mix: full(H), lens: null, out: two(() => full(H)), lpos: two(() => part(L)), lnor: two(() => part(H)), soft: part(H), shiny: part(H), softA: two(() => part(H)), shinyA: two(() => part(H)), sums: two(() => part(H)), softB: two(() => part(H)), shinyB: two(() => part(H)), glow: Array.from({ length: BLUR }, (_, i) => device.createTexture({ size: [Math.max(1, w >> (i + 2)), Math.max(1, h >> (i + 2))], format: H, usage: TEX })), up: Array.from({ length: BLUR }, (_, i) => device.createTexture({ size: [Math.max(1, w >> (i + 2)), Math.max(1, h >> (i + 2))], format: H, usage: TEX })) };
    if (copy) { if (sheet) sheet.destroy(); sheet = device.createTexture({ size: [w, h], format, usage: 0x10 | 0x1 }); } groups = {}; fresh = true;
  }
  const view = new WeakMap(); const V = (t) => { if (!view.has(t)) view.set(t, t.createView()); return view.get(t); }; const bind = (name, pipe, n, list) => { const key = `${name}${n}`; groups[key] ??= device.createBindGroup({ layout: pipe.getBindGroupLayout(n), entries: list.map(([binding, r]) => ({ binding, resource: r instanceof GPUBuffer ? { buffer: r } : r instanceof GPUTexture ? V(r) : r })) }); return groups[key]; };
  const clockOn = want.length > 0; const marks = clockOn ? device.createQuerySet({ type: 'timestamp', count: 2 }) : null; const markBuf = clockOn ? buffer(16, USE.QUERY | USE.COPY_SRC) : null; const markOut = clockOn ? buffer(16, USE.COPY_DST | USE.MAP) : null; let reading = false; let cost = 0;

  // cam: where he looks from. lamps, sky and the rest: see studio-3d.js. Gives false when there's nothing to draw yet
  function frame(cam, look) {
    if (!size || !units.length) return false; if (skinTex === null) return false; const moved = place(look.polish); if (fresh) { frames = 0; still = 0; }
    now.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); inv.copy(now).invert(); at.setFromMatrixPosition(cam.matrixWorld); const steps = at.distanceTo(wasEye) > 1e-4 || !now.equals(was); if (steps || moved || look.changed) still = 0; else still += 1; const [jx, jy] = HALTON[frames % 32]; const share = [HALTON[(frames * 5 + 3) % 32][0], HALTON[(frames * 5 + 3) % 32][1]];
    const { w, h, lw, lh } = size; const angle = (2 * Math.tan((cam.fov * Math.PI) / 360)) / h; const most = steps ? 24 : Math.min(look.most || 96, 24 + still); if (fresh) was.copy(now);
    data.set(inv.elements, 0); data.set(now.elements, 16); data.set(was.elements, 32); data.set([at.x, at.y, at.z, look.seed ?? frames % 65536], 48); data.set([wasEye.x, wasEye.y, wasEye.z, fresh ? 1 : 0], 52); data.set([w, h, 1 / w, 1 / h], 56); data.set([lw, lh, 1 / lw, 1 / lh], 60); data.set([jx - 0.5, jy - 0.5, ...share], 64); data.set([...look.up, most], 68); data.set([...look.down, look.grain ?? 1], 72); data.set([...look.back[0], 0], 76); data.set([...look.back[1], 0], 80); data.set([...look.main, look.fill], 84); data.set([angle, look.lamps.length, units.length, look.exposure], 88); const eyed = look.lens; const gone1 = performance.now(); const speed = eyed ? eyed.motion * Math.min(2, 20.8 / Math.max(4, gone1 - drawn)) : 0; drawn = gone1; data.set([look.shadow ?? 1, look.bounce ?? 1, look.mirror ?? 0.62, look.mirrors ?? 1, eyed ? eyed.dof : 0, eyed ? eyed.focus : 4, speed, 0, look.soft ?? 1], 92);
    device.queue.writeBuffer(frameBuf, 0, data); const L = new Float32Array(look.lamps.length * 24); look.lamps.forEach((l, i) => L.set([...l.at, l.u ? 1 : 0, ...l.color, l.r || 0, ...(l.dir || [0, -1, 0]), l.outer ?? -2, ...(l.u || [0, 0, 0]), l.inner ?? -1.5, ...(l.v || [0, 0, 0]), l.cut || 0, l.decay ?? 2], i * 24)); device.queue.writeBuffer(B.lamps, 0, L);
    const a = turn; const b = 1 - turn; turn = b; const c = device.createCommandEncoder(); const each = parts && clockOn ? { set: device.createQuerySet({ type: 'timestamp', count: 64 }), names: [] } : null; let p = each ? null : c.beginComputePass(clockOn && !reading ? { timestampWrites: { querySet: marks, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } } : undefined);
    const go = (name, pipe, zero, one, x, y) => { if (each) { const n = each.names.push(name) - 1; p = c.beginComputePass({ timestampWrites: { querySet: each.set, beginningOfPassWriteIndex: n * 2, endOfPassWriteIndex: n * 2 + 1 } }); } p.setPipeline(pipe); p.setBindGroup(0, bind(name, pipe, 0, zero)); if (one) p.setBindGroup(1, bind(name, pipe, 1, one)); p.dispatchWorkgroups(Math.ceil(x / 8), Math.ceil(y / 8)); if (each) p.end(); };
    const scene = [[0, frameBuf], [1, B.nodes], [2, B.tris], [3, B.shades], [4, B.insts], [5, B.mats], [7, skinTex], [8, picTex], [9, smp]]; const mine = [[0, frameBuf], [4, B.insts]];
    go('eye', eye, scene, [[0, X.gpos], [1, X.gnor], [2, X.gcol]], w, h);
    go(`light${a}`, light, [...scene, [6, B.lamps]], [[0, X.gpos], [1, X.gnor], [2, X.gcol], [3, X.lpos[a]], [4, X.lnor[a]], [5, X.soft], [6, X.shiny]], lw, lh);
    go(`keep${a}`, keep, mine, [[0, X.lpos[a]], [1, X.lnor[a]], [2, X.soft], [3, X.shiny], [4, X.lpos[b]], [5, X.lnor[b]], [6, X.softA[b]], [7, X.shinyA[b]], [8, X.sums[b]], [9, X.softA[a]], [10, X.shinyA[a]], [11, X.sums[a]]], lw, lh);
    let from = [X.softA[a], X.shinyA[a]]; for (let i = 0; i < ROUNDS; i++) { const to = [X.softB[i % 2], X.shinyB[i % 2]]; go(`smooth${a}${i}`, smooth, [[0, frameBuf]], [[0, X.lpos[a]], [1, X.lnor[a]], [2, from[0]], [3, from[1]], [4, X.sums[a]], [5, to[0]], [6, to[1]], [7, wides[i]]], lw, lh); from = to; }
    go(`join${a}`, join, [[0, frameBuf]], [[0, X.gpos], [1, X.gnor], [2, X.gcol], [3, X.lpos[a]], [4, X.lnor[a]], [5, from[0]], [6, from[1]], [7, X.mix]], w, h);
    go(`steady${a}`, steady, mine, [[0, X.gpos], [1, X.mix], [2, X.out[b]], [3, X.out[a]], [4, flat]], w, h);
    const lensed = Boolean(eyed && (eyed.dof || eyed.motion)); if (lensed) { X.lens ??= device.createTexture({ size: [w, h], format: 'rgba16float', usage: TEX }); go(`lens${a}`, lens, mine, [[0, X.gpos], [1, X.out[a]], [2, X.lens], [3, flat]], w, h); }
    X.glow.forEach((t, i) => { device.queue.writeBuffer(hows[i], 0, new Float32Array([i ? 0 : 1, 1, look.bright ?? 1.35, 0])); go(`down${a}${i}`, glow, [[0, i ? X.glow[i - 1] : X.out[a]], [1, flat], [2, t], [3, hows[i]], [4, X.up[BLUR - 1]]], null, t.width, t.height); });
    for (let i = BLUR - 2; i >= 0; i--) { device.queue.writeBuffer(hows[BLUR + i], 0, new Float32Array([2, 1, 0, 0])); go(`up${i}`, glow, [[0, X.glow[i]], [1, flat], [2, X.up[i]], [3, hows[BLUR + i]], [4, i === BLUR - 2 ? X.glow[BLUR - 1] : X.up[i + 1]]], null, X.up[i].width, X.up[i].height); }
    if (!each) p.end(); device.queue.writeBuffer(hows[8], 0, new Float32Array([look.exposure, look.glow ?? 0.2, w, h])); device.queue.writeBuffer(hows[9], 0, new Float32Array([eyed ? eyed.grain : 0, (frames % 997) * 7.31, 0, 0]));
    const r = c.beginRenderPass({ colorAttachments: [{ view: (target || (copy ? sheet : context.getCurrentTexture())).createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] }); r.setPipeline(present); r.setBindGroup(0, bind(`show${a}${lensed}`, present, 0, [[0, lensed ? X.lens : X.out[a]], [1, X.up[0]], [2, flat], [3, hows[8]], [4, hows[9]]])); r.draw(3); r.end();
    const timed = clockOn && !reading && !each; const measured = `${size.w}${size.lw}`; if (timed) { c.resolveQuerySet(marks, 0, 2, markBuf, 0); c.copyBufferToBuffer(markBuf, 0, markOut, 0, 16); } let o1 = null; if (each) { const n = each.names.length * 2; const o0 = buffer(n * 8, USE.QUERY | USE.COPY_SRC); o1 = buffer(n * 8, USE.COPY_DST | USE.MAP); c.resolveQuerySet(each.set, 0, n, o0, 0); c.copyBufferToBuffer(o0, 0, o1, 0, n * 8); } device.queue.submit([c.finish()]);
    if (each) o1.mapAsync(1).then(() => { const t = new BigUint64Array(o1.getMappedRange()); each.names.forEach((name, i) => parts.push([name.replace(/\d+$/, ''), Number(t[i * 2 + 1] - t[i * 2]) / 1e6])); });
    if (timed) { reading = true; markOut.mapAsync(1).then(() => { const t = new BigUint64Array(markOut.getMappedRange()); const ms = Number(t[1] - t[0]) / 1e6; if (measured !== `${size.w}${size.lw}`) { markOut.unmap(); reading = false; return; } markOut.unmap(); if (ms > 0 && ms < 5000) cost = cost ? cost * 0.9 + ms * 0.1 : ms; reading = false; }).catch(() => {}); }
    if (copy && !back) paint(); was.copy(now); wasEye.copy(at); frames += 1; fresh = false; return true;
  }
  async function paint() {
    back = true; const { w, h } = size; const row = Math.ceil((w * 4) / 256) * 256; const b = buffer(row * h, USE.COPY_DST | USE.MAP); const c = device.createCommandEncoder(); c.copyTextureToBuffer({ texture: sheet }, { buffer: b, bytesPerRow: row }, [w, h]); device.queue.submit([c.finish()]);
    await b.mapAsync(1); const px = new Uint8Array(b.getMappedRange()); const x = canvas.getContext('2d'); const im = x.createImageData(w, h); for (let y = 0; y < h; y++) im.data.set(px.subarray(y * row, y * row + w * 4), y * w * 4); if (canvas.width === w && canvas.height === h) x.putImageData(im, 0, 0); b.destroy(); back = false;
  }
  return { device, take, frame, resize, timed: clockOn, size: () => size, cost: () => cost, forget: () => { cost = 0; }, still: () => still, frames: () => frames, restart: () => { fresh = true; }, stop() { over = true; device.destroy(); } };
}
