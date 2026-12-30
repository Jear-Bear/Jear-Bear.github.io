// studio-3d.js: the studio's room in 3D (the model is studio-3d-room.js). It shows the same game and opens the
// same places as the flat room in studio.js, which loads this only when he switches to 3D. Light: one warm lamp
// overhead with soft shadows, the paper screen, the desk lamp and the screens at night; by day the sun comes in
// through the window. What glows has a soft bloom. When a device can't keep up, the extras go first.

import * as T from '../../vendor/three/three.min.js?v=188';
import { ROOM, CHAIR, SPOTS, buildRoom, buildRest, closeUp, person, drawScreens } from './studio-3d-room.js?v=4';

const R = 0.42;                                                          // how much room he needs around him
const SPEED = 5.4; const GLIDE = 7;
const VIEW = { az: 0.62, el: 0.43, far: 21.5 }; const MIDDLE = [5.2, 1.75, 3.1];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)); const ease = (from, to, s, dt) => from + (to - from) * (1 - Math.exp(-s * dt));
const turnTo = (from, to, s, dt) => { let d = (to - from) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return from + d * (1 - Math.exp(-s * dt)); };

let learned = 2;                                                         // how much this device can carry, kept while the page is open

export function canShow() {
  try { const gl = document.createElement('canvas').getContext('webgl2'); if (!gl) return false; const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); return true; } catch { return false; }
}

// at: the place that's open, or null. eyes: through his own eyes. pick(id or null, a spot on the floor, whether he stays put) is called on a press, lost() when the device drops the picture
export function openRoom(host, { at = null, near = null, eyes: start = false, calm, pick, lost }) {
  const el = document.createElement('canvas'); el.className = 'stu-3d'; el.setAttribute('role', 'img'); el.setAttribute('aria-label', 'Your studio in 3D. The buttons under it open each place.'); host.prepend(el);
  const gl = new T.WebGLRenderer({ canvas: el, antialias: true, powerPreference: 'high-performance' });
  gl.toneMapping = T.ACESFilmicToneMapping; gl.shadowMap.enabled = learned >= 0; gl.shadowMap.type = T.PCFShadowMap; gl.shadowMap.autoUpdate = false;
  const scene = new T.Scene(); const cam = new T.PerspectiveCamera(26, 1.9, 0.5, 80);
  const env = new T.PMREMGenerator(gl); const studio = new T.RoomEnvironment(); scene.environment = env.fromScene(studio, 0.04).texture; env.dispose();

  // Light
  const sky = new T.HemisphereLight('#fff', '#fff', 1); const key = new T.SpotLight('#ffe0b4', 300, 0, 0.72, 0.55, 2); key.position.set(7.4, 11.5, 8.6); key.target.position.set(4.6, 0.6, 2.8);
  const sun = new T.SpotLight('#fff0d2', 7, 0, 0.3, 0.12, 0); sun.position.set(-5.2, 9.7, 9.4); sun.target.position.set(0, 4, 7.2);      // aimed so it only comes in through the window
  [key, sun].forEach((l) => { l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.bias = -0.0004; l.shadow.normalBias = 0.03; l.shadow.radius = 5; }); key.shadow.camera.near = 4; key.shadow.camera.far = 24; sun.shadow.camera.near = 3; sun.shadow.camera.far = 22;
  const lamp = new T.PointLight('#ffb765', 7, 7, 2); lamp.position.set(4.95, 2.35, 1.5); const paper = new T.PointLight('#ffa850', 16, 9, 2); paper.position.set(2.1, 2.6, 3.5); const glass = new T.PointLight('#7fc8ff', 5, 6, 2); glass.position.set(7.6, 2.5, 2); const moon = new T.PointLight('#8f9dff', 7, 7, 2); moon.position.set(1.3, 4.1, 7.2); const box = new T.PointLight('#fff1d0', 0, 9, 2); box.position.set(4, 2.9, 5);
  const bulb = new T.PointLight('#ffe2b8', 0, 14, 1.6); bulb.position.set(5.4, 5.5, 4.9); bulb.visible = false; scene.add(bulb);      // the ceiling light, only for his own eyes
  scene.add(sky, key, key.target, sun, sun.target, lamp, paper, glass, moon, box);
  function light(day, rec) {
    sky.color.set(day ? '#eaf3fb' : '#8b90b8'); sky.groundColor.set(day ? '#bba98c' : '#4d3a2a'); sky.intensity = day ? 1.35 : 0.5; scene.environmentIntensity = day ? 0.55 : 0.16;
    key.intensity = day ? 210 : 270; key.color.set(day ? '#fff6e6' : '#ffdcae'); sun.visible = day; lamp.intensity = day ? 1.5 : 8; paper.intensity = day ? 3 : 17; paper.color.set(day ? '#fff2d8' : '#ffa850'); glass.intensity = day ? 1.5 : inside ? 2.2 : 5; moon.intensity = day ? 0 : 7; box.intensity = rec ? 26 : 0; bulb.intensity = day ? 5 : 9; gl.toneMappingExposure = day ? 0.86 : 0.98;
    const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d'); const f = x.createRadialGradient(32, 30, 4, 32, 32, 46); (day ? ['#e9e3d4', '#cfc6b2'] : ['#2a2230', '#0f0c14']).forEach((s, i) => f.addColorStop(i, s)); x.fillStyle = f; x.fillRect(0, 0, 64, 64); if (scene.background) scene.background.dispose(); scene.background = new T.CanvasTexture(c); scene.background.colorSpace = T.SRGBColorSpace;
  }

  // The finish: smooth edges and a soft glow around what's bright. level 2 is everything, 0 is the plain picture
  const fixed = (() => { try { const x = localStorage.getItem('crm.3d.level'); return x === null ? null : Number(x); } catch { return null; } })();      // for tests: no stepping down
  let level = fixed ?? learned; let finish = null; let shine = null; let wide = 0; let high = 0;
  function polish() {
    if (finish) { finish.passes.forEach((p) => p.dispose && p.dispose()); finish.dispose(); finish = null; }
    const dpr = Math.min(window.devicePixelRatio || 1, [1, 1.25, 2][Math.max(0, level)]); gl.setPixelRatio(level < 0 ? 0.75 : dpr); gl.setSize(wide, high, false);
    if (level > 0) { finish = new T.EffectComposer(gl, new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: level > 1 ? 4 : 2 })); finish.setPixelRatio(gl.getPixelRatio()); finish.setSize(wide, high); finish.addPass(new T.RenderPass(scene, cam)); finish.addPass(shine = new T.UnrealBloomPass(new T.Vector2(wide / 2, high / 2), v && v.day ? 0.05 : 0.2, 0.5, 1.35)); finish.addPass(new T.OutputPass()); }
    el.dataset.level = level; dirty = true;
  }
  function size() { const w = host.clientWidth || 700; const h = Math.round(el.clientHeight || w * 0.52); if (w === wide && h === high) return; wide = w; high = h; cam.aspect = w / h; cam.updateProjectionMatrix(); polish(); }

  // The room, him, and what changes
  let room = null; let made = ''; let v = null; let dirty = true; let moved = true; let clock = 0; let last = 0; let drew = 0; let screensAt = -1;
  const him = person(); scene.add(him.group);
  const first = at && SPOTS[at] ? SPOTS[at].at : near && SPOTS[near] ? SPOTS[near].at : [4.7, 4.4];
  const me = { x: first[0], z: first[1], rot: 0.55, pace: 0, stride: 0, sit: 0 }; let open = at; let path = []; let sitting = Boolean(at && SPOTS[at] && SPOTS[at].sit);
  if (sitting) { me.x = CHAIR[0]; me.z = CHAIR[1]; me.rot = Math.PI; me.sit = 1; }
  function show(next) {
    v = next; const want = `${v.stage}|${v.items.join()}|${v.day}`;
    if (want !== made) { made = want; if (room) { scene.remove(room.group); toss(room.group); } room = buildRoom(v); scene.add(room.group); if (!sitting) free(); }
    const L = room.live; light(v.day, v.rec); if (shine) shine.strength = v.day ? 0.05 : 0.2; L.papers.forEach((p, i) => { p.visible = i < v.papers; }); L.stamp.visible = v.papers > 0; L.stamp.position.set(10.25, 1.6 + v.papers * 0.055, 1.5);
    L.cups.forEach((c, i) => { c.visible = i < v.stamps; }); L.eyes[1].visible = Boolean(v.daruma); L.led.visible = Boolean(v.rec); L.softbox.material.color.set(v.day ? '#efe9da' : '#cfc7b2').multiplyScalar(v.rec ? 3.2 : v.day ? 0.9 : 0.55); if (L.air) { L.air[0].visible = !v.rec; L.air[1].visible = Boolean(v.rec); } if (L.cat) { L.cat[0].visible = !v.done; L.cat[1].visible = Boolean(v.done); }
    signs(v.places || []); screensAt = -1; dirty = true; moved = true; relit = true;
  }
  const toss = (g) => g.traverse((m) => { if (m.geometry) m.geometry.dispose(); if (m.material && !m.material.vertexColors) { if (m.material.map) m.material.map.dispose(); m.material.dispose(); } });

  // Signs over the places that need something, and corners around what he can open
  const plate = (() => { const c = document.createElement('canvas'); c.width = 22; c.height = 26; const x = c.getContext('2d'); [['#1c1426', 0, 0, 22, 24], ['#ffe9b8', 2, 2, 18, 20], ['#1c1426', 8, 24, 6, 2], ['#d9483b', 10, 5, 2, 9], ['#d9483b', 10, 16, 2, 2]].forEach(([s, ...q]) => { x.fillStyle = s; x.fillRect(...q); }); const m = new T.CanvasTexture(c); m.colorSpace = T.SRGBColorSpace; m.magFilter = T.NearestFilter; return m; })();
  const marks = new Map(); const over = (id) => { const [x, y, z, w, h, d] = SPOTS[id].box; return [x + w / 2, y + h + 0.42, z + d / 2]; };
  function signs(ids) { marks.forEach((s, id) => { if (!ids.includes(id)) { scene.remove(s); s.material.dispose(); marks.delete(id); } }); ids.forEach((id) => { if (marks.has(id) || !SPOTS[id]) return; const s = new T.Sprite(new T.SpriteMaterial({ map: plate, depthTest: false, transparent: true })); s.scale.set(...(inside ? [0.26, 0.31, 1] : [0.5, 0.59, 1])); s.position.set(...over(id)); s.renderOrder = 10; scene.add(s); marks.set(id, s); }); }
  let lit = null; let corners = null; const gold = new T.MeshBasicMaterial({ color: new T.Color('#ffcf55').multiplyScalar(1.7) });
  function point(id) {
    if (id === lit) return; lit = id; dirty = true; if (corners) { scene.remove(corners); corners.traverse((m) => m.geometry && m.geometry.dispose()); corners = null; } if (!id) return;
    const [x, y, z, w, h, d] = SPOTS[id].box; corners = new T.Group(); corners.position.set(x + w / 2, y + h / 2, z + d / 2); const len = Math.min(inside ? 0.16 : 0.3, w * 0.5, h * 0.35); const s = inside ? 0.018 : 0.045;
    [-1, 1].forEach((i) => [-1, 1].forEach((j) => [-1, 1].forEach((k) => { const c = [i * (w / 2 + 0.06), j * (h / 2 + 0.06), k * (d / 2 + 0.06)]; [[len, s, s, 0], [s, len, s, 1], [s, s, Math.min(len, d * 0.4), 2]].forEach(([a, b, q, axis]) => { const m = new T.Mesh(new T.BoxGeometry(a, b, q), gold); const o = [...c]; o[axis] -= [i, j, k][axis] * ([a, b, q][axis] / 2 - s / 2); m.position.set(...o); corners.add(m); }); }))); scene.add(corners);
  }

  // Getting around: he's a circle, the furniture is boxes on the floor
  const clear = (x, z, r = R) => x > r + 0.05 && x < ROOM.x - r && z > r + 0.05 && z < ROOM.z - r && !(room ? room.solid : []).some(([a, b, c, d]) => { const dx = x - clamp(x, a, c); const dz = z - clamp(z, b, d); return dx * dx + dz * dz < r * r; });
  function free() { if (clear(me.x, me.z)) return; const [x, z] = open1(me.x, me.z); me.x = x; me.z = z; }                      // something new stands where he is
  function open1(x, z) { for (let r = 0; r < 9; r += 0.2) for (let a = 0; a < 16; a++) { const p = [x + Math.sin(a * 0.3927) * r, z + Math.cos(a * 0.3927) * r]; if (clear(...p, R + 0.03)) return p; } return [4.7, 4.4]; }
  function stand() { if (!sitting) return; sitting = false; [me.x, me.z] = open1(...SPOTS.mail.at); moved = true; }
  // dx, dy as on the screen: right and up
  function stride(dx, dy, s) {
    if (!dx && !dy) return false; stand(); path = []; const l = Math.hypot(dx, dy); const az = inside ? eye.az : view.az; const sin = Math.sin(az); const cos = Math.cos(az); const go1 = ((inside ? 3.7 : SPEED) * s) / l; auto = null; const mx = (dx * cos - dy * sin) * go1; const mz = (-dx * sin - dy * cos) * go1;
    return shift(mx, mz);
  }
  function shift(mx, mz) {
    const x = me.x; const z = me.z; if (clear(x + mx, z)) me.x += mx; if (clear(me.x, z + mz)) me.z += mz; const done = Math.hypot(me.x - x, me.z - z);
    me.aim = Math.atan2(mx, mz); me.stride += done; me.pace = 1; if (done) { moved = true; dirty = true; } return done > 0;
  }
  // The way there: a search over the free floor, then the corners cut where the line is clear
  function route(tx, tz) {
    const G = 0.3; const nx = Math.ceil(ROOM.x / G); const nz = Math.ceil(ROOM.z / G); const id = (i, j) => j * nx + i; const from = clear(me.x, me.z) ? [me.x, me.z] : open1(me.x, me.z); const to = clear(tx, tz) ? [tx, tz] : open1(tx, tz);
    const cell = (p) => { let best = null; let gap = 9; for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const d = Math.hypot((i + 0.5) * G - p[0], (j + 0.5) * G - p[1]); if (d < gap && clear((i + 0.5) * G, (j + 0.5) * G)) { best = [i, j]; gap = d; } } return best; };
    const a = cell(from); const b = cell(to); if (!a || !b) return [to]; const back = new Map([[id(...a), null]]); let edge = [a];
    while (edge.length && !back.has(id(...b))) { const next = []; edge.forEach(([i, j]) => [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([p, q]) => { const c = i + p; const d = j + q; if (c < 0 || d < 0 || c >= nx || d >= nz || back.has(id(c, d)) || !clear((c + 0.5) * G, (d + 0.5) * G)) return; back.set(id(c, d), [i, j]); next.push([c, d]); })); edge = next; }
    if (!back.has(id(...b))) return [to]; let way = [to]; for (let c = b; c; c = back.get(id(...c))) way.unshift([(c[0] + 0.5) * G, (c[1] + 0.5) * G]);
    const seen = (p, q) => { const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.12); for (let i = 1; i < n; i++) if (!clear(p[0] + ((q[0] - p[0]) * i) / n, p[1] + ((q[1] - p[1]) * i) / n)) return false; return true; };
    const out = []; let p = from; way = way.filter(Boolean); while (way.length) { let i = way.length - 1; while (i > 0 && !seen(p, way[i])) i--; p = way[i]; out.push(p); way = way.slice(i + 1); } return out;
  }
  function go(id, stay = false, spot = null) {
    open = id; const p = id && SPOTS[id]; dirty = true; if (id) release(); auto = p ? id : null; if (stay && !(p && p.sit)) { path = []; if (!p) stand(); return; }
    if (p && p.sit && sitting) return; if (!p && !spot && !sitting) return; stand(); path = p || spot ? route(...(p ? p.at : spot)) : [];
    if (calm() && path.length) { [me.x, me.z] = path.pop(); path = []; arrive(); }
  }
  function arrive() { me.pace = 0; moved = true; dirty = true; const p = open && SPOTS[open]; if (!p) return; if (p.sit) { sitting = true; me.aim = Math.PI - 0.12; return; } const [x, , z, w, , d] = p.box; me.aim = Math.atan2(x + w / 2 - me.x, z + d / 2 - me.z); }
  function beside(ok) { if (inside) return path.length ? null : ahead(ok); return closest(ok); }
  function closest(ok) { let best = null; let gap = Infinity; if (path.length) return null; Object.entries(SPOTS).forEach(([id, p]) => { if (!ok(id)) return; const d = sitting && p.sit ? 0 : Math.hypot(p.at[0] - me.x, p.at[1] - me.z); if (d < gap && d <= (p.reach || 0.95)) { best = id; gap = d; } }); return best; }

  // The camera: it leans after him, comes closer to what's open, and turns when he drags the picture
  const view = { az: VIEW.az, el: VIEW.el, far: VIEW.far, x: MIDDLE[0], y: MIDDLE[1], z: MIDDLE[2] }; const want = { az: VIEW.az, el: VIEW.el }; let set = false;
  function look(dt) {
    const p = open && SPOTS[open]; const lean = cam.aspect < 1.5 ? 0.85 : 0.42; let tx = MIDDLE[0] + (me.x - MIDDLE[0]) * lean; let ty = MIDDLE[1]; let tz = MIDDLE[2] + (me.z - MIDDLE[2]) * lean; let far = VIEW.far * (cam.aspect < 1.5 ? 0.92 : 1);
    if (p) { const [x, y, z, w, h, d] = p.box; tx = (x + w / 2) * 0.62 + me.x * 0.38; ty = (y + h / 2) * 0.6 + 0.8; tz = (z + d / 2) * 0.62 + me.z * 0.38; far *= 0.6; tx = Math.min(tx, 7.5); }
    const s = set && !calm() ? 4.2 : 1e6; set = true; const old = [view.x, view.y, view.z, view.far, view.az, view.el]; view.x = ease(view.x, tx, s, dt); view.y = ease(view.y, ty, s, dt); view.z = ease(view.z, tz, s, dt); view.far = ease(view.far, far, s, dt); view.az = ease(view.az, want.az, 14, dt); view.el = ease(view.el, want.el, 14, dt);
    const c = Math.cos(view.el); cam.position.set(view.x + Math.sin(view.az) * c * view.far, view.y + Math.sin(view.el) * view.far, view.z + Math.cos(view.az) * c * view.far); cam.lookAt(view.x, view.y, view.z); cam.updateMatrixWorld();
    return [view.x, view.y, view.z, view.far, view.az, view.el].some((n, i) => Math.abs(n - old[i]) > 0.0008);
  }

  // Through his own eyes: the mouse looks once he has pressed the room (Esc gives it back), a drag looks everywhere
  // else, and the keys walk where he looks. What's open turns his head to it until he looks away himself
  let inside = false; let rest = null; let relit = true; let auto = null; let been = false; const eye = { az: 0, el: 0.05, x: 0, y: 2.35, z: 0, fov: 60 };
  const dot = document.createElement('i'); dot.className = 'stu-dot'; dot.hidden = true; const say = document.createElement('p'); say.className = 'stu-walk stu-look'; say.hidden = true; say.textContent = 'Click the room to look with the mouse. WASD walks, E opens, Esc gives the mouse back.'; host.append(dot, say);
  const locked = () => document.pointerLockElement === el; const release = () => { if (locked()) document.exitPointerLock(); };
  const grab = () => { try { const p = el.requestPointerLock && el.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* a drag still looks around */ } };
  function eyes(on) {
    if (on === inside) return; inside = on; if (on && !rest) { rest = buildRest(); scene.add(rest); } if (rest) rest.visible = on; bulb.visible = on; him.group.visible = !on; el.classList.toggle('is-eyes', on); if (!on) release();
    cam.near = on ? 0.06 : 0.5; cam.far = on ? 40 : 80; if (!on) cam.fov = 26; cam.updateProjectionMatrix(); closeUp(on); const seen = lit; point(null); point(seen); glass.intensity = v && v.day ? 1.5 : on ? 2.2 : 5;
    if (on && !been && !open) { been = true; path = []; stand(); [me.x, me.z] = open1(5.6, 6.6); me.rot = Math.atan2(7.1 - me.x, 0.8 - me.z); me.aim = me.rot; }                      // the first look is across the room at the desk
    eye.az = me.rot + Math.PI; eye.el = 0.05; auto = open; set = false; relit = true; moved = true; dirty = true; marks.forEach((s) => s.scale.set(...(on ? [0.26, 0.31, 1] : [0.5, 0.59, 1]))); told();
  }
  function told() { dot.hidden = !inside || Boolean(open); say.hidden = !inside || Boolean(open) || locked(); }
  const turn = (dx, dy) => { eye.az -= dx; eye.el = clamp(eye.el + dy, -1.25, 1.25); auto = null; dirty = true; };
  function see(dt) {
    const p = open && SPOTS[open]; const seat = sitting; const s = set && !calm() ? (open || me.sit > 0.02 ? 7 : 30) : 1e6; const still = calm(); set = true; const old = [eye.x, eye.y, eye.z, eye.az, eye.el, eye.fov];
    const wide1 = (across, most) => Math.min(most, (Math.atan(across / cam.aspect) * 360) / Math.PI); const fov = seat ? wide1(0.98, 76) : p && !path.length ? wide1(0.85, 56) : wide1(1.12, 70);
    eye.x = ease(eye.x, seat ? CHAIR[0] - 0.42 : me.x, s, dt); eye.z = ease(eye.z, seat ? 3.42 : me.z, s, dt); eye.y = ease(eye.y, seat ? 2.55 : 2.35, s, dt); eye.fov = ease(eye.fov, fov, still ? 1e6 : 6, dt);
    if (path.length) eye.az = turnTo(eye.az, (me.aim ?? me.rot) + Math.PI, still ? 1e6 : 5, dt), eye.el = ease(eye.el, 0.05, 5, dt);
    else if (auto && SPOTS[auto]) { const [x, y, z, w, h, d] = seat ? [6.4, 1.7, 0.45, 2.5, 1.4, 0.5] : SPOTS[auto].box; const dx = x + w / 2 - eye.x; const dz = z + d / 2 - eye.z; eye.az = turnTo(eye.az, Math.atan2(dx, dz) + Math.PI, still ? 1e6 : 6, dt); eye.el = ease(eye.el, Math.atan2(eye.y - y - h / 2, Math.hypot(dx, dz)), still ? 1e6 : 6, dt); }
    const sway = still || seat ? 0 : swing; const c = Math.cos(eye.el); const px = eye.x; const py = eye.y + Math.sin(me.stride * 5) * 0.022 * sway; cam.position.set(px, py, eye.z); cam.lookAt(px - Math.sin(eye.az) * c, py - Math.sin(eye.el), eye.z - Math.cos(eye.az) * c); cam.updateMatrixWorld();
    if (Math.abs(cam.fov - eye.fov) > 0.01) { cam.fov = eye.fov; cam.updateProjectionMatrix(); }
    if (dot.hidden !== Boolean(open)) told(); return [eye.x, eye.y, eye.z, eye.az, eye.el, eye.fov].some((n, i) => Math.abs(n - old[i]) > 0.0004) || sway > 0.02;
  }
  // The place in the middle of what he sees, when it's close enough to reach
  function ahead(ok) {
    let best = null; let gap = 4.8; const b = new T.Box3(); const hit = new T.Vector3(); ray.setFromCamera(new T.Vector2(0, 0), cam); const way = ray.ray;
    Object.entries(SPOTS).forEach(([id, p]) => { if (!ok(id)) return; const [x, y, z, w, h, d] = p.box; b.min.set(x - 0.1, y - 0.1, z - 0.1); b.max.set(x + w + 0.1, y + h + 0.1, z + d + 0.1); if (!way.intersectBox(b, hit)) return; const q = hit.distanceTo(cam.position) + 0.001 * Math.hypot(p.at[0] - me.x, p.at[1] - me.z); if (q < gap) { gap = q; best = id; } }); return best;
  }

  // Dragging turns the room, a press opens what's under it, a press on the floor walks him there
  let hold = null; const ray = new T.Raycaster();
  const down = (e) => { if (e.button) return; if (locked()) { const id = ahead(() => true); if (id && !open) pick(id, null, true); return; } hold = { x: e.clientX, y: e.clientY, az: inside ? eye.az : want.az, el: inside ? eye.el : want.el, far: false, id: e.pointerId, touch: e.pointerType === 'touch' }; };
  const drag = (e) => { if (locked()) { turn(clamp(e.movementX, -160, 160) * 0.0022, clamp(e.movementY, -160, 160) * 0.0022); return; } if (!hold || e.pointerId !== hold.id) return; const dx = e.clientX - hold.x; const dy = e.clientY - hold.y; if (!hold.far && Math.hypot(dx, dy) < 7) return; if (!hold.far) { hold.far = true; try { el.setPointerCapture(e.pointerId); } catch { /* gone already */ } } if (inside) { eye.az = hold.az; eye.el = hold.el; turn(-dx * 0.0052, -dy * 0.0042); return; } want.az = clamp(hold.az - dx * 0.006, 0.1, 1.45); if (!hold.touch) want.el = clamp(hold.el + dy * 0.004, 0.16, 1.1); dirty = true; };
  const up = (e) => {
    const h = hold; hold = null; if (!h || h.far || e.type === 'pointercancel') return; if (inside && !h.touch) { if (open) pick(null); grab(); return; } const r = el.getBoundingClientRect(); ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), cam);
    let best = null; let gap = Infinity; const b = new T.Box3(); const hit = new T.Vector3(); Object.entries(SPOTS).forEach(([id, p]) => { if (id === 'out') return; const [x, y, z, w, hh, d] = p.box; b.min.set(x - 0.08, y - 0.08, z - 0.08); b.max.set(x + w + 0.08, y + hh + 0.08, z + d + 0.08); if (ray.ray.intersectBox(b, hit)) { const q = hit.distanceTo(cam.position); if (q < gap) { gap = q; best = id; } } });
    if (best) { pick(best, null, inside); return; } const o = ray.ray.origin; const w = ray.ray.direction; const t = w.y < -0.01 ? -o.y / w.y : -1; const x = o.x + w.x * t; const z = o.z + w.z * t; const floor = t > 0 && x > 0 && x < ROOM.x && z > 0 && z < ROOM.z; pick(null, floor ? [x, z] : null);
  };
  el.addEventListener('pointerdown', down); el.addEventListener('pointermove', drag); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); document.addEventListener('pointerlockchange', told);
  const gone = (e) => { e.preventDefault(); lost(); }; el.addEventListener('webglcontextlost', gone);

  // A paper plane out of the window for every email that goes
  let plane = null; const dart = (() => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0.5, -0.32, 0.06, -0.3, 0, 0, -0.3, 0, 0, 0.5, 0, 0, -0.3, 0.32, 0.06, -0.3, 0, 0, 0.5, 0, -0.14, -0.3, 0, 0, -0.3], 3)); g.computeVertexNormals(); const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: '#fffaf0', side: T.DoubleSide })); m.visible = false; scene.add(m); return m; })();
  function fly() { plane = 0; dart.visible = true; }

  // One frame. dx, dy: the keys. Says whether the picture is still moving
  let slow = 0; let counted = 0; let crawl = 0; let busyFor = false;
  function frame(now, dx = 0, dy = 0, spin = 0) {
    if (!v || !wide) return; const dt = Math.min(0.25, (now - last) / 1000 || 0.016); const gapMs = now - last; last = now; const still = calm(); clock += dt; if (spin && inside) turn(spin * 2 * dt, 0);
    const walking = dx || dy || path.length; if (dx || dy) for (let left = dt; left > 0; left -= 0.05) stride(dx, dy, Math.min(left, 0.05));
    else if (path.length) { let left = (inside ? 4.6 : GLIDE) * dt; while (left > 0 && path.length) { const [x, z] = path[0]; const g = Math.hypot(x - me.x, z - me.z); if (g <= left) { me.x = x; me.z = z; me.stride += g; left -= g; path.shift(); } else { me.aim = Math.atan2(x - me.x, z - me.z); me.x += ((x - me.x) / g) * left; me.z += ((z - me.z) / g) * left; me.stride += left; left = 0; } } me.pace = 1; moved = true; dirty = true; if (!path.length) arrive(); }
    else me.pace = 0;
    const sat = ease(me.sit, sitting ? 1 : 0, still ? 1e6 : 11, dt); if (Math.abs(sat - me.sit) > 0.001) { moved = true; dirty = true; } me.sit = sat;
    if (me.aim !== undefined) { const r = turnTo(me.rot, me.aim, still ? 1e6 : 13, dt); if (Math.abs(r - me.rot) > 0.002) { moved = true; dirty = true; } me.rot = r; }
    if (inside ? see(dt) : look(dt)) dirty = true;
    const lively = !still && now - drew > 40; if (!dirty && !lively) return; drew = now;
    pose(still); alive(still, dt);
    if (moved) { if (!inside || relit) gl.shadowMap.needsUpdate = true; moved = false; relit = false; }
    if (finish) finish.render(); else gl.render(scene, cam); const was = dirty; dirty = false;
    // Too slow: take the extras off, one step at a time. A device that needs a quarter of a second for a picture loses them at once
    if (fixed !== null || level < 0) return; const less = (to) => { level = to; learned = to; if (level < 0) gl.shadowMap.enabled = false; polish(); counted = 0; slow = 0; };
    crawl = busyFor && gapMs > 250 && gapMs < 6000 ? crawl + 1 : 0; busyFor = was; if (crawl >= 4) { crawl = 0; less(level > 0 ? 0 : -1); return; }
    if (walking && was && gapMs < 400) { counted += 1; slow += gapMs; if (counted >= 45) { if (slow / counted > 25) less(level - 1); counted = 0; slow = 0; } }
  }
  let swing = 0;
  function pose(still) {
    const sit = me.sit; swing = ease(swing, me.pace, 12, 0.016); const s = Math.sin(me.stride * 3.4) * swing; const breath = still ? 0 : Math.sin(clock * 2.1) * 0.012; const type = sit > 0.9 && !still ? Math.sin(clock * 15) * 0.05 : 0; const g = him.group;
    const cx = sitting || sit > 0.02 ? me.x + (CHAIR[0] - me.x) * (sitting ? sit : 0) : me.x; const cz = sitting ? me.z + (CHAIR[1] - 0.05 - me.z) * sit : me.z; g.position.set(cx, Math.abs(Math.cos(me.stride * 3.4)) * 0.07 * swing + sit * 0.14, cz); g.rotation.y = me.rot;
    him.legs[0].rotation.x = s * 0.75 - sit * 1.45; him.legs[1].rotation.x = -s * 0.75 - sit * 1.45; him.arms[0].rotation.x = -s * 0.7 - sit * 0.95 + type; him.arms[1].rotation.x = s * 0.7 - sit * 0.95 - type; him.arms[0].rotation.z = -0.07; him.arms[1].rotation.z = 0.07; him.body.scale.y = 1 + breath; him.head.position.y = 1.72 + breath * 1.4; him.head.rotation.y = still ? 0 : Math.sin(clock * 0.6) * 0.09 * (1 - swing); him.head.rotation.z = s * 0.03;
    if (room.live.chair) room.live.chair.rotation.y = sitting ? 0 : 0.45;
  }
  function alive(still, dt) {
    const L = room.live; const t = still ? 0 : clock; const beat = Math.floor(t * 4); if (beat !== screensAt) { screensAt = beat; drawScreens(L, v, t); }
    const ring = v.ring && !still && Math.sin(t * 5) > 0; L.horn.rotation.z = ring ? Math.sin(t * 60) * 0.05 : 0; L.horn.position.y = ring ? 1.76 : 1.72; L.rings.visible = Boolean(v.ring) && (ring || still); L.paw.rotation.z = -0.25; L.paw.rotation.x = v.coin && !still ? Math.sin(t * 5) * 0.4 : 0;
    L.fans.forEach((f, i) => f.material.color.set('#ff3040').multiplyScalar(2 + Math.sin(t * 3 + i) * 0.6)); if (L.disc) L.disc.rotation.y = -t * 3.4; if (L.tail) L.tail.rotation.y = Math.sin(t * 1.7) * 0.35; if (L.fish) { const a = t * 0.9; L.fish.position.set(10.11 + Math.cos(a) * 0.17, 1.15 + Math.sin(t * 1.3) * 0.05, 4.31 + Math.sin(a) * 0.17); L.fish.rotation.y = -a - Math.PI / 2; L.water.position.y = 1.36 + Math.sin(t * 2) * 0.004; }
    if (L.led) L.led.visible = Boolean(v.rec) && Math.sin(t * 6) > -0.3; marks.forEach((s, id) => { s.visible = id !== lit; s.position.y = over(id)[1] + (still ? 0 : Math.abs(Math.sin(t * 2.6)) * 0.12); }); if (corners) corners.scale.setScalar(still ? 1 : 1 + Math.sin(t * 4) * 0.02);
    if (plane !== null) { plane += dt / 1.7; if (plane >= 1) { plane = null; dart.visible = false; } else { const at1 = (q) => new T.Vector3(8.6 + (-1.2 - 8.6) * q, 2.8 + Math.sin(q * Math.PI) * 1.9 + q * 1.2, 1.2 + (7.2 - 1.2) * q); dart.position.copy(at1(plane)); dart.lookAt(at1(Math.min(1, plane + 0.02))); dirty = true; } }
  }
  const head = new T.Vector3(); const label = () => { if (inside) return [50, 64]; head.set(sitting ? CHAIR[0] : me.x, 3.05, sitting ? CHAIR[1] : me.z).project(cam); return [clamp((head.x * 0.5 + 0.5) * 100, 9, 91), clamp((0.5 - head.y * 0.5) * 100, 9, 96)]; };
  const ro = window.ResizeObserver ? new ResizeObserver(size) : null; if (ro) ro.observe(host); size(); if (start) eyes(true);
  return {
    el, show, frame, go, beside, point, label, fly, busy: () => path.length > 0, near: () => closest(() => true), eyes, inside: () => inside, level: () => level, dirty: () => { dirty = true; },
    stop() { release(); document.removeEventListener('pointerlockchange', told); dot.remove(); say.remove(); if (ro) ro.disconnect(); el.removeEventListener('webglcontextlost', gone); scene.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); if (finish) finish.dispose(); gl.dispose(); gl.forceContextLoss(); el.remove(); },
  };
}
