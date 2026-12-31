// studio-3d.js: the studio's room in 3D (the model is studio-3d-room.js). It shows the same game and opens the
// same places as the flat room in studio.js, which loads this only when he switches to 3D. Light: one warm lamp
// overhead with soft shadows, the paper screen, the desk lamp and the screens at night; by day the sun comes in
// through the window. What glows has a soft bloom. When a device can't keep up, the extras go first.
// The Ultra picture is another way to draw the same room (studio-3d-ultra.js): this file then only draws what lies over it.

import * as T from '../../vendor/three/three.min.js?v=191';
import { steady, mouseSpeed, setMouseSpeed, viewWidth } from './studio-look.js?v=2';
import { createThings, REACH } from './studio-3d-things.js?v=4';
import { values as gfx } from './studio-gfx.js?v=1';
import { lensPass } from './studio-3d-lens.js?v=2';
import { arrowSheet } from './studio-os-art.js?v=2';
import { rainOn } from './studio-art.js?v=8';
import { ROOM, CHAIR, SPOTS, buildRoom, buildRest, closeUp, person, drawScreens } from './studio-3d-room.js?v=23';

const R = 0.42;                                                          // how much room he needs around him
const SPEED = 5.4; const GLIDE = 7;
const VIEW = { az: 0.62, el: 0.43, far: 21.5 }; const MIDDLE = [5.2, 1.75, 3.1];
const isThing = (id) => String(id).startsWith('thing:'); const clamp = (x, a, b) => Math.max(a, Math.min(b, x)); const ease = (from, to, s, dt) => from + (to - from) * (1 - Math.exp(-s * dt));
const turnTo = (from, to, s, dt) => { let d = (to - from) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return from + d * (1 - Math.exp(-s * dt)); };

let learned = 2;                                                         // how much this device can carry, kept while the page is open

export function canShow() {
  try { const gl = document.createElement('canvas').getContext('webgl2'); if (!gl) return false; const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); return true; } catch { return false; }
}

// at: the place that's open, or null. eyes: through his own eyes. pick(id or null, a spot on the floor, whether he stays put) is called on a press, lost() when the device drops the picture
export function openRoom(host, { at = null, near = null, eyes: start = false, calm, pick, esc = () => {}, thud = () => {}, back = () => {}, news = () => {}, lost }) {
  const el = document.createElement('canvas'); el.className = 'stu-3d'; el.setAttribute('role', 'img'); el.setAttribute('aria-label', 'Your studio in 3D. The buttons under it open each place.'); host.prepend(el);
  const asked = (() => { try { return localStorage.getItem('crm.3d.level') === 'ultra'; } catch { return false; } })(); const gl = new T.WebGLRenderer({ canvas: el, antialias: true, alpha: asked, powerPreference: 'high-performance' });
  gl.toneMapping = T.ACESFilmicToneMapping; gl.shadowMap.enabled = learned >= 0; gl.shadowMap.type = T.PCFShadowMap; gl.shadowMap.autoUpdate = false;
  const scene = new T.Scene(); const cam = new T.PerspectiveCamera(26, 1.9, 0.5, 80);
  const env = new T.PMREMGenerator(gl); const studio = new T.RoomEnvironment(); scene.environment = env.fromScene(studio, 0.04).texture; env.dispose();

  // Light
  const sky = new T.HemisphereLight('#fff', '#fff', 1); const key = new T.SpotLight('#ffe0b4', 300, 0, 0.72, 0.55, 2); key.position.set(7.4, 11.5, 8.6); key.target.position.set(4.6, 0.6, 2.8);
  const sun = new T.SpotLight('#fff0d2', 7, 0, 0.3, 0.12, 0); sun.position.set(-5.2, 9.7, 9.4); sun.target.position.set(0, 4, 7.2);      // aimed so it only comes in through the window
  [key, sun].forEach((l) => { l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.bias = -0.0004; l.shadow.normalBias = 0.03; l.shadow.radius = 5; }); key.shadow.camera.near = 4; key.shadow.camera.far = 24; sun.shadow.camera.near = 3; sun.shadow.camera.far = 22;
  const lamp = new T.PointLight('#ffb765', 7, 7, 2); lamp.position.set(4.95, 2.35, 1.5); const paper = new T.PointLight('#ffa850', 16, 9, 2); paper.position.set(2.1, 2.6, 3.5); const glass = new T.PointLight('#7fc8ff', 5, 6, 2); glass.position.set(7.6, 2.5, 2); const moon = new T.PointLight('#8f9dff', 7, 7, 2); moon.position.set(1.3, 4.1, 7.2); const box = new T.PointLight('#fff1d0', 0, 9, 2); box.position.set(4, 2.9, 5);
  const bulb = new T.PointLight('#fff0dc', 0, 16, 1.4); bulb.position.set(5.4, 5.5, 4.9); bulb.visible = false; scene.add(bulb);      // the ceiling light, only for his own eyes
  scene.add(sky, key, key.target, sun, sun.target, lamp, paper, glass, moon, box);
  function light(day, rec) {
    sky.color.set(day ? '#eaf3fb' : '#8b90b8'); sky.groundColor.set(day ? '#bba98c' : '#4d3a2a'); sky.intensity = day ? 1.35 : 0.5; scene.environmentIntensity = day ? 0.55 : 0.16;
    key.intensity = day ? 210 : 270; key.color.set(day ? '#fff6e6' : '#ffdcae'); sun.visible = day; lamp.intensity = day ? 1.5 : 8; paper.intensity = day ? 3 : 17; paper.color.set(day ? '#fff2d8' : '#ffa850'); glass.intensity = day ? 1.5 : inside ? 2.2 : 5; moon.intensity = day ? 0 : 7; box.intensity = rec ? 26 : 0; bulb.intensity = day ? 6 : 13; gl.toneMappingExposure = (day ? 0.86 : 0.98) * (G.bright / 100);
    const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d'); const f = x.createRadialGradient(32, 30, 4, 32, 32, 46); (day ? ['#e9e3d4', '#cfc6b2'] : ['#2a2230', '#0f0c14']).forEach((s, i) => f.addColorStop(i, s)); x.fillStyle = f; x.fillRect(0, 0, 64, 64); if (scene.background) scene.background.dispose(); scene.background = new T.CanvasTexture(c); scene.background.colorSpace = T.SRGBColorSpace;
  }

  // The finish: smooth edges and a soft glow around what's bright. level 2 is everything, 0 is the plain picture
  const fixed = (() => { try { const x = localStorage.getItem('crm.3d.level'); return x === null || x === 'ultra' ? null : Number(x); } catch { return null; } })();      // for tests: no stepping down
  let G = gfx(); const SHARP = [1024, 1024, 2048, 4096]; const vig = document.createElement('i'); vig.className = 'stu-vig'; vig.hidden = true; vig.setAttribute('aria-hidden', 'true'); el.after(vig); let lens = null;
  let level = fixed ?? learned; let finish = null; let shine = null; let wide = 0; let high = 0; let rays = null;
  function polish() {
    if (finish) { finish.passes.forEach((p) => p.dispose && p.dispose()); if (finish.renderTarget1.depthTexture) [finish.renderTarget1, finish.renderTarget2].forEach((t) => t.depthTexture.dispose()); finish.dispose(); finish = null; } shine = null; lens = null;
    vig.hidden = !G.vignette; vig.style.opacity = Math.min(1, G.vignette / 100); film(); const casts = G.shadows > 0 && level >= 0; if (gl.shadowMap.enabled !== casts) { gl.shadowMap.enabled = casts; scene.traverse((m) => { if (m.material) m.material.needsUpdate = true; }); }
    [key, sun].forEach((l) => { const n = SHARP[G.shadows]; if (l.shadow.mapSize.x !== n) { l.shadow.mapSize.set(n, n); if (l.shadow.map) { l.shadow.map.dispose(); l.shadow.map = null; } relit = true; } }); if (casts) gl.shadowMap.needsUpdate = true;
    if (rays) { gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5)); gl.setSize(wide, high, false); el.dataset.level = 'ultra'; dirty = true; return; }
    const dpr = G.res ? Math.min(window.devicePixelRatio || 1, 2) * G.res : Math.min(window.devicePixelRatio || 1, [1, 1.25, 2][Math.max(0, level)]); gl.setPixelRatio(level < 0 ? 0.75 : dpr); gl.setSize(wide, high, false); const deep = G.dof || G.motion || G.grain;
    if (level > 0 || (fixed === 0 && (deep || G.glow || G.smooth))) {
      const sheet = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: level === 1 ? Math.min(2, G.smooth) : G.smooth }); if (deep) sheet.depthTexture = new T.DepthTexture(1, 1); finish = new T.EffectComposer(gl, sheet); finish.setPixelRatio(gl.getPixelRatio()); finish.setSize(wide, high); finish.addPass(new T.RenderPass(scene, cam));
      if (G.glow) { finish.addPass(shine = new T.UnrealBloomPass(new T.Vector2(wide / 2, high / 2), 0, 0.5, 1.35)); glowing(); } if (deep) finish.addPass(lens = lensPass(cam)); finish.addPass(new T.OutputPass());
    }
    el.dataset.level = level; dirty = true;
  }
  const glowing = () => { if (shine) shine.strength = (v && v.day ? 0.05 : 0.2) * (G.glow / 100); };
  const film = () => { gl.toneMappingExposure = (v && v.day ? 0.86 : 0.98) * (G.bright / 100); };
  // What he changed in the menu, straight away
  function tune() { const was = G; G = gfx(); if (rays) { vig.hidden = !G.vignette; vig.style.opacity = Math.min(1, G.vignette / 100); if (was.res !== G.res) { step1 = kept ?? (rays.timed ? steps().length - 1 : Math.min(3, steps().length - 1)); ceiling = 0; run.n = 0; run.ms = 0; rays.forget(); } if (['shadows', 'mirror', 'bounce'].some((k) => was[k] !== G[k])) rays.restart(); film(); } else if (['res', 'smooth', 'shadows'].some((k) => was[k] !== G[k]) || ['dof', 'motion', 'grain', 'glow'].some((k) => !was[k] !== !G[k])) polish(); else { vig.hidden = !G.vignette; vig.style.opacity = Math.min(1, G.vignette / 100); glowing(); film(); } dirty = true; }
  // What the lens is sharp on: what he looks at, or from outside, him and what's open
  let sharpAt = 4; let sharpTo = 4; let measured1 = -1e9;
  function focus(dt, now) {
    if (!inside) sharpTo = view.far; else if (now - measured1 > 110) { measured1 = now; ray.near = 0.1; ray.far = 30; ray.setFromCamera(new T.Vector2(0, 0), cam); const hit = ray.intersectObjects([room.group, ...(rest ? [rest] : [])], true).find((q) => outline.shown(q.object) && !(q.object.material.transparent)); ray.near = 0; ray.far = Infinity; sharpTo = things.held() ? things.far() : hit ? Math.max(0.5, hit.distance) : 8; }
    const was = sharpAt; sharpAt = ease(sharpAt, sharpTo, calm() ? 1e6 : 7, dt); if (Math.abs(was - sharpAt) > 0.01) dirty = true; else sharpAt = sharpTo; return { dof: (G.dof / 100) * (inside ? 1 : 3), focus: sharpAt, motion: calm() ? 0 : G.motion / 100, grain: G.grain / 100 };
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
    if (want !== made) { made = want; if (room) { scene.remove(room.group); toss(room.group); } room = buildRoom(v); scene.add(room.group); room.group.updateMatrixWorld(true); outline.take(room.shapes); seat(); things.build(room); if (!sitting) free(); }
    const L = room.live; light(v.day, v.rec); glowing(); L.papers.forEach((p, i) => { p.visible = i < v.papers; }); L.stamp.visible = v.papers > 0; L.stamp.position.set(10.25, 1.6 + v.papers * 0.055, 1.5);
    L.cups.forEach((c, i) => { c.visible = i < v.stamps; }); L.eyes[1].visible = Boolean(v.daruma); L.led.visible = Boolean(v.rec); L.softbox.material.color.set(v.day ? '#efe9da' : '#cfc7b2').multiplyScalar(v.rec ? 3.2 : v.day ? 0.9 : 0.55); if (L.air) { L.air[0].visible = !v.rec; L.air[1].visible = Boolean(v.rec); } if (L.cat) { L.cat[0].visible = !v.done; L.cat[1].visible = Boolean(v.done); }
    if (things) things.seen(outline.shown); signs(v.places || []); screensAt = -1; dirty = true; moved = true; relit = true;
  }
  const toss = (g) => g.traverse((m) => { if (m.geometry) m.geometry.dispose(); if (m.material && !m.material.vertexColors) { if (m.material.map) m.material.map.dispose(); m.material.dispose(); } });

  // Arrows over what the main quests need next
  const plate = (() => { const m = new T.CanvasTexture(arrowSheet()); m.colorSpace = T.SRGBColorSpace; m.magFilter = T.NearestFilter; m.generateMipmaps = false; m.minFilter = T.LinearFilter; return m; })(); const SMALL = [0.34, 0.4, 1]; const BIG = [0.61, 0.72, 1];
  const marks = new Map(); const over = (id) => { const [x, y, z, w, h, d] = SPOTS[id].box; return [x + w / 2, y + h + 0.42, z + d / 2]; };
  function signs(ids) { marks.forEach((s, id) => { if (!ids.includes(id)) { scene.remove(s); s.material.dispose(); marks.delete(id); } }); ids.forEach((id) => { if (marks.has(id) || !SPOTS[id]) return; const s = new T.Sprite(new T.SpriteMaterial({ map: plate, depthTest: false, transparent: true })); s.layers.enable(1); s.scale.set(...(inside ? SMALL : BIG)); s.position.set(...over(id)); s.renderOrder = 10; scene.add(s); marks.set(id, s); }); }

  // What he can open lights up along its own edges, as if it caught the light: the thing itself is drawn white on a
  // small hidden picture (with the room in front of it, so only what's visible counts), and the edge of that is drawn
  const corners0 = () => { const hid = [...marks.values()].filter((m) => m.visible); hid.forEach((m) => { m.visible = false; }); return () => hid.forEach((m) => { m.visible = true; }); };
  const poses = new Map();                // the rooms selfies were taken in, so the album doesn't build one for each
  let drift = false; let lit = null; let hover = null; let power = 0; let shining = null;
  const outline = (() => {
    const white = new T.MeshBasicMaterial({ color: '#fff', toneMapped: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }); const blind = new T.MeshBasicMaterial({ colorWrite: false }); const only = new T.Scene(); only.matrixWorldAutoUpdate = false; const parts = new Map();
    const mask = new T.WebGLRenderTarget(4, 4, { samples: 4, minFilter: T.LinearFilter, magFilter: T.LinearFilter }); const flat = new T.Scene(); const front = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const look = new T.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { map: { value: mask.texture }, px: { value: new T.Vector2() }, tint: { value: new T.Vector3() }, power: { value: 0 } },
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform vec2 px; uniform vec3 tint; uniform float power; varying vec2 at;
        void main() {
          float m = texture2D(map, at).r; float line = 0.0; float near = 0.0; float far = 0.0;
          for (int i = 0; i < 16; i++) { float a = float(i) * 0.3927; vec2 d = vec2(cos(a), sin(a)) * px; line = max(line, texture2D(map, at + d * 1.3).r); near += texture2D(map, at + d * 3.5).r; far += texture2D(map, at + d * 8.0).r; }
          near /= 16.0; far /= 16.0; float edge = line * (1.0 - m); float halo = (1.0 - m) * (near * 0.45 + far * 0.35) * (1.0 - edge); float rim = m * (0.05 + 0.42 * (1.0 - near) + 0.12 * (1.0 - far));
          gl_FragColor = vec4(tint, clamp(edge * 0.95 + halo + rim, 0.0, 1.0) * power);
        }` });
    const sheet = new T.Mesh(new T.PlaneGeometry(2, 2), look); sheet.frustumCulled = false; flat.add(sheet);
    const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
    return {
      parts, shown,
      take(shapes) { parts.forEach((list) => list.forEach((m) => { only.remove(m); m.geometry.dispose(); })); parts.clear(); shapes.forEach(({ id, geo, on }) => { const m = new T.Mesh(geo, white); m.matrixAutoUpdate = false; m.matrixWorldAutoUpdate = false; m.on = on; m.place = id; m.matrixWorld.copy(on.matrixWorld); only.add(m); if (!parts.has(id)) parts.set(id, []); parts.get(id).push(m); }); },
      draw(id) {
        const dpr = Math.min(1.5, gl.getPixelRatio()); const w = Math.round(wide * dpr); const h = Math.round(high * dpr); if (mask.width !== w || mask.height !== h) mask.setSize(w, h); look.uniforms.px.value.set(dpr / w, dpr / h); look.uniforms.power.value = power; look.uniforms.tint.value.set(...(isThing(id) ? [0.72, 0.95, 1] : v.day ? [1, 0.97, 0.84] : [1, 0.86, 0.58]));
        only.children.forEach((m) => { m.visible = m.place === id && shown(m.on); if (m.visible) m.matrixWorld.copy(m.on.matrixWorld); }); const back = scene.background; const hid = [...marks.values()].filter((m) => m.visible); hid.forEach((m) => { m.visible = false; }); scene.background = null; scene.overrideMaterial = blind;
        gl.setRenderTarget(mask); gl.render(scene, cam); scene.overrideMaterial = null; scene.background = back; hid.forEach((m) => { m.visible = true; }); gl.autoClear = false; gl.render(only, cam); gl.setRenderTarget(null); gl.render(flat, front); gl.autoClear = true;
      },
      stop() { mask.dispose(); look.dispose(); },
    };
  })();
  const things = createThings({ size: ROOM, clear: (x, z) => clear(x, z), thud, back });
  const same = (id) => (id === 'out' ? 'mail' : id);
  function point(id) { lit = id && same(id); }
  // The thing at that spot of the picture (-1 to 1 both ways), or null. slack: how far beside it still counts, in pixels
  let struck = null; const notThing = (id) => !isThing(id);
  function under(x, y, ok = notThing, slack = 6, reach = Infinity) {
    const all = []; outline.parts.forEach((list, id) => { if (ok(id)) list.forEach((m) => { if (outline.shown(m.on)) { m.matrixWorld.copy(m.on.matrixWorld); all.push(m); } }); });
    for (let i = 0; i < 9; i++) {
      const a = i * 0.7854; const r = i ? slack : 0; ray.near = 0; ray.far = reach; ray.setFromCamera(new T.Vector2(x + (Math.cos(a) * r * 2) / wide, y + (Math.sin(a) * r * 2) / high), cam); const hit = ray.intersectObjects(all, false)[0]; if (!hit) continue;
      ray.far = hit.distance - 0.06; if (!ray.intersectObject(room.group, true).some((q) => outline.shown(q.object) && !q.object.material.transparent)) { ray.far = Infinity; struck = { at: hit.point.clone(), far: hit.distance }; return hit.object.place; }
    }
    ray.far = Infinity; return null;
  }

  // Getting around: he's a circle, the furniture is boxes on the floor
  // Through his own eyes the chair rolls back when he gets up, so it's never in front of the desk
  const ASIDE = [8.75, 5.35]; const spotAt = (id) => (inside && SPOTS[id].sit ? [8, 3.3] : SPOTS[id].at); const chair = { x: CHAIR[0], z: CHAIR[1], rot: 0.45 };
  function seat() { const q = room && room.live.seat; if (!q) return; const [x, z] = inside ? ASIDE : CHAIR; q.splice(0, 4, x - 0.62, inside ? z - 0.62 : 2.55, x + 0.62, z + 0.62); }
  const clear = (x, z, r = R) => x > r + 0.05 && x < ROOM.x - r && z > r + 0.05 && z < ROOM.z - r && !(room ? room.solid : []).some(([a, b, c, d]) => { const dx = x - clamp(x, a, c); const dz = z - clamp(z, b, d); return dx * dx + dz * dz < r * r; });
  function free() { if (clear(me.x, me.z)) return; const [x, z] = open1(me.x, me.z); me.x = x; me.z = z; }                      // something new stands where he is
  function open1(x, z) { for (let r = 0; r < 9; r += 0.2) for (let a = 0; a < 16; a++) { const p = [x + Math.sin(a * 0.3927) * r, z + Math.cos(a * 0.3927) * r]; if (clear(...p, R + 0.03)) return p; } return [4.7, 4.4]; }
  function stand() { if (!sitting) return; sitting = false; [me.x, me.z] = open1(...spotAt('mail')); moved = true; }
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
    open = id; const p = id && SPOTS[id]; dirty = true; if (id) { release(); things.drop(); } auto = p ? id : null; if (stay && !(p && p.sit)) { path = []; if (!p) stand(); return; }
    if (p && p.sit && sitting) return; if (!p && !spot && !sitting) return; stand(); path = p || spot ? route(...(p ? spotAt(id) : spot)) : [];
    if (calm() && path.length) { [me.x, me.z] = path.pop(); path = []; arrive(); }
  }
  function arrive() { me.pace = 0; moved = true; dirty = true; const p = open && SPOTS[open]; if (!p) return; if (p.sit) { sitting = true; me.aim = Math.PI - 0.12; return; } const [x, , z, w, , d] = p.box; me.aim = Math.atan2(x + w / 2 - me.x, z + d / 2 - me.z); }
  function beside(ok) { if (inside) return path.length ? null : ahead(ok); return closest(ok); }
  function closest(ok) { let best = null; let gap = Infinity; if (path.length) return null; Object.entries(SPOTS).forEach(([id, p]) => { if (!ok(id)) return; const d = sitting && p.sit ? 0 : Math.hypot(p.at[0] - me.x, p.at[1] - me.z); if (d < gap && d <= (p.reach || 0.95)) { best = id; gap = d; } }); return best; }

  // The camera: it leans after him, comes closer to what's open, and turns when he drags the picture
  const view = { az: VIEW.az, el: VIEW.el, far: VIEW.far, x: MIDDLE[0], y: MIDDLE[1], z: MIDDLE[2] }; const want = { az: VIEW.az, el: VIEW.el }; let set = false;
  function look(dt) {
    if (drift && !calm()) want.az = VIEW.az + Math.sin(clock * 0.12) * 0.3; const p = open && SPOTS[open]; const lean = cam.aspect < 1.5 ? 0.85 : 0.42; let tx = MIDDLE[0] + (me.x - MIDDLE[0]) * lean; let ty = MIDDLE[1]; let tz = MIDDLE[2] + (me.z - MIDDLE[2]) * lean; let far = VIEW.far * (cam.aspect < 1.5 ? 0.92 : 1);
    if (p) { const [x, y, z, w, h, d] = p.box; tx = (x + w / 2) * 0.62 + me.x * 0.38; ty = (y + h / 2) * 0.6 + 0.8; tz = (z + d / 2) * 0.62 + me.z * 0.38; far *= 0.6; tx = Math.min(tx, 7.5); }
    const s = set && !calm() ? 4.2 : 1e6; set = true; const old = [view.x, view.y, view.z, view.far, view.az, view.el]; view.x = ease(view.x, tx, s, dt); view.y = ease(view.y, ty, s, dt); view.z = ease(view.z, tz, s, dt); view.far = ease(view.far, far, s, dt); view.az = ease(view.az, want.az, 14, dt); view.el = ease(view.el, want.el, 14, dt);
    const c = Math.cos(view.el); cam.position.set(view.x + Math.sin(view.az) * c * view.far, view.y + Math.sin(view.el) * view.far, view.z + Math.cos(view.az) * c * view.far); cam.lookAt(view.x, view.y, view.z); cam.updateMatrixWorld();
    return [view.x, view.y, view.z, view.far, view.az, view.el].some((n, i) => Math.abs(n - old[i]) > 0.0008);
  }

  // Through his own eyes: the mouse looks once he has pressed the room (Esc gives it back), a drag looks everywhere
  // else, and the keys walk where he looks. What's open turns his head to it until he looks away himself
  // Leaning in to the computer: from wherever the camera is to straight in front of the right monitor, until its glass
  // fills the picture. near1: how far along, 0 to 1. The system itself is drawn over the glass by the page (studio-os.js)
  let leaning = false; let near1 = 0; const from = [new T.Vector3(), new T.Quaternion()]; const goal1 = [new T.Vector3(), new T.Quaternion()]; const glassAt = () => room.live.right.mesh; const SCREEN = [2.23, 1.33];
  function lean(dt) {
    const to = leaning ? 1 : 0; if (near1 === to && !to) return; const old = near1; near1 = calm() ? to : clamp(near1 + (to ? dt : -dt) / 0.7, 0, 1); if (old !== near1) { dirty = true; moved = true; relit = true; } him.group.visible = !inside && near1 < 0.3; const k = near1 * near1 * (3 - 2 * near1);
    const m = glassAt(); m.updateWorldMatrix(true, false); const fov = 40; const half = Math.tan((fov * Math.PI) / 360); const far = Math.max(SCREEN[1] / 0.93 / 2 / half, SCREEN[0] / 0.93 / 2 / (half * cam.aspect)); m.getWorldPosition(goal1[0]); m.getWorldQuaternion(goal1[1]); goal1[0].add(new T.Vector3(0, 0, far).applyQuaternion(goal1[1]));
    from[0].copy(cam.position); from[1].copy(cam.quaternion); cam.position.lerpVectors(from[0], goal1[0], k); cam.quaternion.slerpQuaternions(from[1], goal1[1], k); const f0 = inside ? eye.fov : 26; const f1 = f0 + (fov - f0) * k; if (Math.abs(cam.fov - f1) > 0.001) { cam.fov = f1; cam.updateProjectionMatrix(); } cam.updateMatrixWorld();
  }
  // Where the glass is on the picture, in pixels, once he's there
  function screen() {
    if (!leaning || near1 < 1 || aside !== asideTo) return null; const m = glassAt(); const at = (x, y) => { const p = new T.Vector3((x * SCREEN[0]) / 2, (y * SCREEN[1]) / 2, 0).applyMatrix4(m.matrixWorld).project(cam); return [(p.x * 0.5 + 0.5) * wide, (0.5 - p.y * 0.5) * high]; };
    const [x, y] = at(-1, 1); const [x1, y1] = at(1, -1); return { x, y, w: x1 - x, h: y1 - y };
  }
  // The way to something he can't see from here: a spot at the edge of the picture and how far to turn the arrow. Null when it's in view
  const spot1 = new T.Vector3(); function edge(id) {
    if (!inside || !SPOTS[id]) return null; spot1.set(...over(id)).project(cam); const back = spot1.set(...over(id)).applyMatrix4(cam.matrixWorldInverse).z > 0; spot1.set(...over(id)).project(cam); let { x, y } = spot1; if (!back && Math.abs(x) < 0.94 && y < 1.04 && y > -0.96) return null; if (back) { x = -x; y = -Math.abs(y) * 0.2; }
    const l = Math.hypot(x, y) || 1; const dx = x / l; const dy = -y / l; const k = Math.min(0.9 / Math.max(0.001, Math.abs(dx)), 0.78 / Math.max(0.001, Math.abs(dy))); return { x: 50 + dx * k * 50, y: 50 + dy * k * 50, turn: (Math.atan2(-dx, dy) * 180) / Math.PI };
  }
  let inside = false; let rest = null; let relit = true; let auto = null; let been = false; let gadget = false; let tilt = 0; let aside = 0; let asideTo = 0; const eye = { az: 0, el: 0.05, x: 0, y: 2.35, z: 0, fov: 60 };
  const dot = document.createElement('i'); dot.className = 'stu-dot'; dot.hidden = true; const say = document.createElement('p'); say.className = 'stu-walk stu-look'; say.hidden = true; say.textContent = 'Click the room to look with the mouse. WASD walks, E opens, Esc pauses.'; host.append(dot, say);
  const pull = document.createElement('input'); Object.assign(pull, { type: 'range', min: '0.2', max: '3', step: '0.05', value: String(mouseSpeed()) }); pull.addEventListener('input', () => setMouseSpeed(Number(pull.value))); pull.addEventListener('change', () => pull.blur()); const named = document.createElement('label'); named.append('Mouse speed', pull); say.append(named); const hand = steady();
  const locked = () => document.pointerLockElement === el; let mineToEnd = false; let had = false; const release = () => { if (locked()) { mineToEnd = true; document.exitPointerLock(); } };
  // Without the system's own acceleration where the browser can, so the same push always turns him as far
  const grab = () => { const plain = () => { try { const p = el.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* a drag still looks around */ } }; try { const p = el.requestPointerLock && el.requestPointerLock({ unadjustedMovement: true }); if (p && p.catch) p.catch((err) => { if (err && err.name === 'NotSupportedError') plain(); }); } catch { plain(); } };
  const caught = () => { if (locked()) { had = true; hand.start(performance.now()); } else if (had) { had = false; const own = mineToEnd; mineToEnd = false; if (!own) esc(); } told(); };
  const moving = (e) => { if (locked()) { hand.move(e.movementX, e.movementY, e.timeStamp || performance.now()); dirty = true; } };
  function eyes(on) {
    if (on === inside) return; things.drop(); inside = on; if (on && !rest) { rest = buildRest(); scene.add(rest); } if (rest) rest.visible = on; bulb.visible = on; him.group.visible = !on && near1 < 0.3; el.classList.toggle('is-eyes', on); if (!on) release();
    cam.near = on ? 0.06 : 0.5; cam.far = on ? 40 : 80; if (!on) cam.fov = 26; cam.updateProjectionMatrix(); closeUp(on); hover = null; seat(); if (!sitting && room) free(); glass.intensity = v && v.day ? 1.5 : on ? 2.2 : 5;
    if (on && !been && !open) { been = true; path = []; stand(); [me.x, me.z] = open1(5.6, 6.6); me.rot = Math.atan2(7.1 - me.x, 0.8 - me.z); me.aim = me.rot; }                      // the first look is across the room at the desk
    eye.az = me.rot + Math.PI; eye.el = 0.05; auto = open; set = false; relit = true; moved = true; dirty = true; marks.forEach((s) => s.scale.set(...(on ? SMALL : BIG))); told();
  }
  function told() { dot.hidden = !inside || Boolean(open) || gadget || turning; say.hidden = !inside || Boolean(open) || gadget || locked(); }
  let turning = false; let turned = 0; let since = 0; const spinOr = (dx, dy, k) => { if (!turning) { turn(dx, dy); return; } turned += Math.hypot(dx, dy); things.twist(dx * k, dy * k, eye.az); dirty = true; };
  const turn = (dx, dy) => { eye.az -= dx; eye.el = clamp(eye.el + dy, -1.25, 1.25); auto = null; dirty = true; };
  function see(dt) {
    const p = open && SPOTS[open]; const seat = sitting; const s = set && !calm() ? (open || me.sit > 0.02 ? 7 : 30) : 1e6; const still = calm(); set = true; const old = [eye.x, eye.y, eye.z, eye.az, eye.el, eye.fov];
    const by = locked() ? hand.take(dt) : null; if (by) spinOr(by[0], by[1], 2.6);
    const wide1 = (across, most) => Math.min(most, (Math.atan(across / (cam.aspect * (1 - asideTo / wide))) * 360) / Math.PI); const fov = seat ? wide1(0.98, 76) : p && !path.length ? wide1(0.85, 56) : wide1(Math.tan((viewWidth() * Math.PI) / 360), (70 * viewWidth()) / 96);
    eye.x = ease(eye.x, seat ? CHAIR[0] - 0.42 : me.x, s, dt); eye.z = ease(eye.z, seat ? 3.42 : me.z, s, dt); eye.y = ease(eye.y, seat ? 2.55 : 2.35, s, dt); eye.fov = ease(eye.fov, fov, still ? 1e6 : 6, dt);
    if (path.length) eye.az = turnTo(eye.az, (me.aim ?? me.rot) + Math.PI, still ? 1e6 : 5, dt), eye.el = ease(eye.el, 0.05, 5, dt);
    else if (auto && SPOTS[auto]) { const [x, y, z, w, h, d] = seat ? [6.4, 1.7, 0.45, 2.5, 1.4, 0.5] : SPOTS[auto].aim ? [...SPOTS[auto].aim, 0, 0, 0] : SPOTS[auto].box; const dx = x + w / 2 - eye.x; const dz = z + d / 2 - eye.z; eye.az = turnTo(eye.az, Math.atan2(dx, dz) + Math.PI, still ? 1e6 : 6, dt); eye.el = ease(eye.el, Math.atan2(eye.y - y - h / 2, Math.hypot(dx, dz)), still ? 1e6 : 6, dt); }
    const t1 = still ? (gadget ? 1 : 0) : ease(tilt, gadget ? 1 : 0, 8, dt); if (Math.abs(t1 - tilt) > 0.001) dirty = true; tilt = t1; const el1 = clamp(eye.el + tilt * 0.14, -1.25, 1.25);
    const sway = still || seat ? 0 : swing; const c = Math.cos(el1); const px = eye.x; const py = eye.y + Math.sin(me.stride * 5) * 0.022 * sway; cam.position.set(px, py, eye.z); cam.lookAt(px - Math.sin(eye.az) * c, py - Math.sin(el1), eye.z - Math.cos(eye.az) * c); cam.updateMatrixWorld();
    if (Math.abs(cam.fov - eye.fov) > 0.01) { cam.fov = eye.fov; cam.updateProjectionMatrix(); }
    if (dot.hidden !== (Boolean(open) || gadget || turning)) told(); return [eye.x, eye.y, eye.z, eye.az, eye.el, eye.fov].some((n, i) => Math.abs(n - old[i]) > 0.0004) || sway > 0.02;
  }
  // The thing in the middle of what he sees, when it's close enough to reach. Looked up about ten times a second
  let found = { id: null, at: -1e9 };
  function glance() { const now = performance.now(); if (now - found.at > 90) { let id = v && wide ? under(0, 0, (x) => x !== 'out', 7, 5.2) : null; if (id && isThing(id) && struck.far > REACH) id = null; found = { id, hit: id && struck, at: now }; } return found; }
  function ahead(ok) {
    if (things.held()) return null; const { id } = glance(); if (isThing(id)) return null; if (id === 'mail' && ok('out') && Math.hypot(SPOTS.out.at[0] - me.x, SPOTS.out.at[1] - me.z) < 0.9) return 'out'; return id && ok(id) ? id : null;
  }

  // Picking up: F, the right button or a click on a thing takes it by the spot he looks at. With something in his hand, F puts it
  // down, a click throws it and the wheel brings it nearer. Holding R looks it over: the mouse turns it instead of the view.
  // A short press of R stands it up. None of that ever opens a place
  const way = () => { const c = Math.cos(eye.el); return { x: -Math.sin(eye.az) * c, y: -Math.sin(eye.el), z: -Math.cos(eye.az) * c }; }; const idle = () => inside && !open && !gadget && !sitting;
  function lift(id = glance().id, hit = found.hit) { if (!idle() || !isThing(id) || !hit) return false; found.at = -1e9; const got = things.take(id.slice(6), hit.at, hit.far); dirty = true; return got; }
  function grip() { fingers = false; if (!idle()) return false; if (things.held()) { things.drop(); found.at = -1e9; dirty = true; return true; } return lift(); }
  function fling() { if (!things.held()) return false; things.toss(way()); found.at = -1e9; dirty = true; return true; }
  function inspect(on) {
    if (on === turning) return; if (on) { if (!idle() || !things.held()) return; hand.take(1); turned = 0; since = performance.now(); } turning = on; things.look(on, eye.az); if (!on && things.held() && turned < 0.02 && performance.now() - since < 280) things.right(eye.az); dirty = true; told();
  }
  // Without a keyboard or a mouse: a button, and then a finger turns it
  const twirl = document.createElement('button'); twirl.type = 'button'; twirl.className = 'stu-turn'; twirl.hidden = true; twirl.textContent = 'Turn it'; twirl.setAttribute('aria-pressed', 'false'); twirl.addEventListener('click', (e) => { e.stopPropagation(); if (turning) { since = -1e9; inspect(false); } else inspect(true); }); host.append(twirl); let fingers = false;
  const tag = document.createElement('p'); tag.className = 'stu-walk stu-grip'; tag.hidden = true; host.append(tag); let tagged = '';
  const cue = (list) => { const key1 = JSON.stringify(list); if (key1 === tagged) return; tagged = key1; tag.hidden = !list; tag.replaceChildren(...(list || []).flatMap(([k, text]) => { const b = document.createElement('kbd'); b.textContent = k; const s = document.createElement('span'); s.textContent = text; return [b, s]; })); };
  function hint() { const name = idle() && things.held(); if (turning && !name) { turning = false; told(); } const shows = Boolean(name) && fingers; if (twirl.hidden === shows) twirl.hidden = !shows; if ((twirl.getAttribute('aria-pressed') === 'true') !== turning) { twirl.setAttribute('aria-pressed', String(turning)); twirl.textContent = turning ? 'Look around' : 'Turn it'; } tag.classList.toggle('is-under', turning); const { id } = idle() && !name ? glance() : {}; cue(name && fingers ? null : turning ? [['Mouse', 'Turn it'], ['Wheel', 'Near or far'], ['R', 'Let go to look around']] : name ? [['F', 'Put down'], ['Click', 'Throw'], ['Hold R', 'Look it over'], ['Tap R', 'Stand it up'], ['Wheel', 'Near or far']] : isThing(id) ? [['F', `Pick up: ${things.label(id.slice(6))}`]] : null); return !name && isThing(id) ? id : null; }
  const wheel = (e) => { if (!inside || !things.held()) return; e.preventDefault(); things.nearer(-Math.sign(e.deltaY) * (turning ? 0.1 : 0.18)); dirty = true; };

  // Dragging turns the room, a press opens what's under it, a press on the floor walks him there
  let hovered = 0; const away = () => { if (hover) { hover = null; dirty = true; el.classList.remove('is-over'); } };
  let hold = null; const ray = new T.Raycaster();
  const down = (e) => { fingers = e.pointerType === 'touch'; if (e.button === 2 && locked()) { grip(); return; } if (e.button) return; if (locked()) { if (fling() || lift()) return; const id = ahead(() => true); if (id && !open) pick(id, null, true); return; } hold = { x: e.clientX, y: e.clientY, az: inside ? eye.az : want.az, el: inside ? eye.el : want.el, far: false, id: e.pointerId, touch: e.pointerType === 'touch' }; };
  const drag = (e) => { if (locked()) return; if (!hold && !inside && e.pointerType === 'mouse') { const t = performance.now(); if (t - hovered > 90) { hovered = t; const r = el.getBoundingClientRect(); const id = under(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, undefined, 5); if (id !== hover) { hover = id; dirty = true; el.classList.toggle('is-over', Boolean(id)); } } return; } if (!hold || e.pointerId !== hold.id) return; const dx = e.clientX - hold.x; const dy = e.clientY - hold.y; if (!hold.far && Math.hypot(dx, dy) < 7) return; if (!hold.far) { hold.far = true; try { el.setPointerCapture(e.pointerId); } catch { /* gone already */ } } if (inside && turning) { spinOr((e.clientX - (hold.px ?? hold.x)) * 0.009, (e.clientY - (hold.py ?? hold.y)) * 0.009, 1); hold.px = e.clientX; hold.py = e.clientY; hold.az = eye.az + dx * -0.0052; hold.el = eye.el + dy * 0.0042; return; } if (inside) { eye.az = hold.az; eye.el = hold.el; turn(-dx * 0.0052, -dy * 0.0042); return; } want.az = clamp(hold.az - dx * 0.006, 0.1, 1.45); if (!hold.touch) want.el = clamp(hold.el + dy * 0.004, 0.16, 1.1); dirty = true; };
  const up = (e) => {
    const h = hold; hold = null; if (!h || h.far || e.type === 'pointercancel') return; if (inside && !h.touch) { if (open) pick(null); grab(); return; } const r = el.getBoundingClientRect();
    if (inside && things.held()) { things.drop(); dirty = true; return; } if (inside && !open) { const id = under(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, (x) => x !== 'out', 16); if (isThing(id) && struck.far <= REACH) { lift(id, struck); return; } }
    const best = under(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, undefined, h.touch ? 16 : 5); ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), cam);
    if (best) { pick(best, null, inside); return; } const o = ray.ray.origin; const w = ray.ray.direction; const t = w.y < -0.01 ? -o.y / w.y : -1; const x = o.x + w.x * t; const z = o.z + w.z * t; const floor = t > 0 && x > 0 && x < ROOM.x && z > 0 && z < ROOM.z; pick(null, floor ? [x, z] : null);
  };
  el.addEventListener('pointerdown', down); el.addEventListener('pointermove', drag); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', away); el.addEventListener('mousemove', moving); el.addEventListener('wheel', wheel, { passive: false }); const noMenu = (e) => { if (inside) e.preventDefault(); }; el.addEventListener('contextmenu', noMenu); document.addEventListener('pointerlockchange', caught);
  const gone = (e) => { e.preventDefault(); lost(); }; el.addEventListener('webglcontextlost', gone);

  // A paper plane out of the window for every email that goes
  let plane = null; const dart = (() => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0.5, -0.32, 0.06, -0.3, 0, 0, -0.3, 0, 0, 0.5, 0, 0, -0.3, 0.32, 0.06, -0.3, 0, 0, 0.5, 0, -0.14, -0.3, 0, 0, -0.3], 3)); g.computeVertexNormals(); const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: '#fffaf0', side: T.DoubleSide })); m.visible = false; scene.add(m); return m; })();
  function fly() { plane = 0; dart.visible = true; }

  // One frame. dx, dy: the keys. Says whether the picture is still moving
  let odd = false; let slow = 0; let counted = 0; let crawl = 0; let busyFor = false;
  function frame(now, dx = 0, dy = 0, spin = 0) {
    if (!v || !wide) return; const dt = Math.min(0.25, (now - last) / 1000 || 0.016); const gapMs = now - last; last = now; const still = calm(); clock += dt; if (spin && inside) spinOr(spin * 2 * dt, 0, 1);
    const walking = dx || dy || path.length; if (dx || dy) for (let left = dt; left > 0; left -= 0.05) stride(dx, dy, Math.min(left, 0.05));
    else if (path.length) { let left = (inside ? 4.6 : GLIDE) * dt; while (left > 0 && path.length) { const [x, z] = path[0]; const g = Math.hypot(x - me.x, z - me.z); if (g <= left) { me.x = x; me.z = z; me.stride += g; left -= g; path.shift(); } else { me.aim = Math.atan2(x - me.x, z - me.z); me.x += ((x - me.x) / g) * left; me.z += ((z - me.z) / g) * left; me.stride += left; left = 0; } } me.pace = 1; moved = true; dirty = true; if (!path.length) arrive(); }
    else me.pace = 0;
    const sat = ease(me.sit, sitting ? 1 : 0, still ? 1e6 : 11, dt); if (Math.abs(sat - me.sit) > 0.001) { moved = true; dirty = true; } me.sit = sat;
    if (me.aim !== undefined) { const r = turnTo(me.rot, me.aim, still ? 1e6 : 13, dt); if (Math.abs(r - me.rot) > 0.002) { moved = true; dirty = true; } me.rot = r; }
    const a1 = still ? asideTo : ease(aside, asideTo, 9, dt); if (a1 !== aside) dirty = true; aside = Math.abs(a1 - asideTo) < 0.5 ? asideTo : a1; if (aside) cam.setViewOffset(wide, high, aside / 2, 0, wide, high); else if (cam.view) cam.clearViewOffset();
    if (inside ? see(dt) : look(dt)) dirty = true; lean(dt);
    if (things.busy()) { things.step(dt, { eye: cam.position, dir: way(), az: eye.az, x: me.x, z: me.z, inside: inside && !sitting }, level < 1); dirty = true; if (level > 0 || (odd = !odd)) { relit = true; moved = true; } }
    if (room.live.lamp) lamp.position.set(room.live.lamp.position.x + 0.2, room.live.lamp.position.y + 0.3, room.live.lamp.position.z + 0.7);
    const thing1 = inside ? hint() : (cue(null), null); const want1 = hover || lit || thing1; const to = want1 && !path.length ? 1 : 0; if (want1 && want1 !== shining) { shining = want1; power = still ? 1 : 0.25; dirty = true; } const p1 = still ? to : ease(power, to, 14, dt); if (Math.abs(p1 - power) > 0.004) dirty = true; power = p1;
    const lively = !still && near1 < 1 && now - drew > 40; if (!dirty && !lively && !(rays && rays.still() < 90) && !(counting() && !rays)) { count(0); return; } drew = now; const eyed = G.dof || G.motion || G.grain ? focus(dt, now) : null;
    pose(still); alive(still, dt);
    if (rays) { trace(eyed); if (shining && power > 0.01) outline.draw(shining); moved = false; relit = false; dirty = false; count(gapMs); return; }
    if (moved) { if (!inside || relit) gl.shadowMap.needsUpdate = true; moved = false; relit = false; }
    if (lens) lens.see(eyed, dt); count(gapMs); if (finish) finish.render(); else gl.render(scene, cam); if (shining && power > 0.01) outline.draw(shining); const was = dirty; dirty = false;
    // Too slow: take the extras off, one step at a time. A device that needs a quarter of a second for a picture loses them at once
    if (fixed !== null || level < 0) return; const less = (to) => { level = to; learned = to; if (level < 0) gl.shadowMap.enabled = false; polish(); counted = 0; slow = 0; };
    crawl = busyFor && gapMs > 250 && gapMs < 6000 ? crawl + 1 : 0; busyFor = was; if (crawl >= 4) { crawl = 0; less(level > 0 ? 0 : -1); return; }
    if (walking && was && gapMs < 400) { counted += 1; slow += gapMs; if (counted >= 45) { if (slow / counted > 25) less(level - 1); counted = 0; slow = 0; } }
  }

  // --- Ultra: real rays, for a strong graphics card. The room is drawn on a picture of its own under this one, which keeps the signs and
  // the light around what he looks at. How finely it's drawn follows what the card can do, and when even the coarsest is too slow, the usual picture is back
  const STEPS = [[1, 1], [1, 0.72], [1, 0.5], [1, 0.38], [0.75, 0.5], [0.66, 0.38], [0.5, 0.38]]; const kept = (() => { try { const x = localStorage.getItem('crm.3d.step'); return x === null ? null : Number(x); } catch { return null; } })();      // for tests: no stepping
  const sheet1 = document.createElement('canvas'); sheet1.className = 'stu-rays'; sheet1.setAttribute('aria-hidden', 'true'); const meter = document.createElement('p'); meter.className = 'stu-meter'; meter.hidden = true;
  let kit = null; let traced = ''; let shine1 = null; let mood = ''; let step1 = kept ?? STEPS.length - 1; let ceiling = 0; let shut = false; const run = { n: 0, ms: 0, told: 0, bad: 0, wait: 0 };
  function usual(why) { if (rays) { rays.stop(); rays = null; } sheet1.remove(); meter.remove(); if (shut) return; meter.remove(); polish(); relit = true; moved = true; dirty = true; if (why) news(why); }
  async function ultra() {
    host.append(meter); meter.hidden = !counting(); meter.textContent = 'Ultra is getting ready…';
    try {
      const [U, look1] = await Promise.all([import('./studio-3d-ultra.js?v=3'), import('./studio-3d-ultra-look.js?v=3')]); const adapter = await U.card(kept !== null); if (shut) return; if (!adapter) { usual('Ultra needs a graphics card this computer or browser doesn’t offer, so this is the usual picture.'); return; }
      const r = await U.openUltra({ canvas: sheet1, adapter, copy: kept !== null, gone: () => { if (rays) usual('The graphics card stopped Ultra, so this is the usual picture.'); } }); if (shut) { r.stop(); return; }
      if (r.timed && kept === null) step1 = steps().length - 1; else if (kept === null) step1 = 3; kit = look1; rays = r; el.before(sheet1); polish();
    } catch (err) { console.warn(err); usual('Ultra didn’t start here, so this is the usual picture.'); }
  }
  const steps = () => (G.res ? [1, 0.72, 0.5, 0.38, 0.25].map((x) => [G.res, x]) : STEPS);
  function trace(eyed) {
    scene.updateMatrixWorld(); const key = `${made}|${Boolean(rest)}`; if (traced !== key) { traced = key; rays.take([room.group, him.group, dart, ...(rest ? [rest] : [])], kit.movers(room, him, [dart, ...(rest ? [rest] : [])])); shine1 = kit.polish(room); }
    const [res, share] = steps()[Math.min(step1, steps().length - 1)]; const dpr = Math.min(window.devicePixelRatio || 1, 2) * res; rays.resize(Math.max(16, Math.round(wide * dpr)), Math.max(16, Math.round(high * dpr)), share); const l = kit.lampsFor({ day: v.day, inside, rec: v.rec, lamp: room.live.lamp && room.live.lamp.position }); l.polish = shine1; l.exposure *= G.bright / 100; l.glow *= G.glow / 100; l.shadow = [0, 1, 1, 3][G.shadows]; l.soft = G.shadows === 1 ? 0.25 : 1; l.bounce = G.bounce; l.mirror = [0, 0.2, 0.62, 1][G.mirror]; l.mirrors = G.mirror === 3 ? 2 : 1; l.lens = eyed; const m1 = `${v.day}${inside}${v.rec}`; if (m1 !== mood) { mood = m1; rays.restart(); } rays.frame(cam, l);
    const back1 = scene.background; scene.background = null; cam.layers.set(1); gl.setRenderTarget(null); gl.setClearColor(0, 0); gl.clear(); if (marks.size) gl.render(scene, cam); cam.layers.set(0); scene.background = back1;
  }
  const counting = () => { try { const x = localStorage.getItem('crm.3d.fps'); return x ? x === 'on' : Boolean(rays); } catch { return Boolean(rays); } };
  // How fast it goes, for the readout and for choosing how finely to draw. gap: since the last picture, 0 when nothing was drawn
  function count(gap) {
    if (!rays && !counting()) { meter.hidden = true; return; } if (!gap || gap > 1500) { run.n = 0; run.ms = 0; return; } run.n += 1; run.ms += gap; const mean = run.ms / run.n; const card = rays ? rays.cost() : 0; const t = performance.now();
    if (!rays) { if (t - run.told > 400 && run.n > 4) { run.told = t; if (!meter.isConnected) host.append(meter); meter.hidden = false; meter.textContent = `${Math.round(1000 / mean)} fps  ${el.width} × ${el.height}`; run.n = 0; run.ms = 0; } return; }
    if (t - run.told > 400 && run.n > 4) { run.told = t; meter.hidden = !counting(); const { w, h } = rays.size(); meter.textContent = `Ultra  ${Math.round(1000 / mean)} fps${card ? `  ${card.toFixed(1)} ms` : ''}  ${w} × ${h}, light ${Math.round(steps()[Math.min(step1, steps().length - 1)][1] * 100)}%`; }
    if (kept !== null || run.n < 12) return; const slow1 = card ? card > 13 && mean > 12 : mean > 24; const easy = card && card < 5.5 && step1 > ceiling;
    if (easy) { step1 -= 1; run.n = 0; run.ms = 0; rays.forget(); dirty = true; } else if (slow1) { run.bad += 1; if (run.bad < 2 && card < 60 && mean < 90) { run.n = 0; run.ms = 0; return; } run.bad = 0; ceiling = Math.min(steps().length - 1, step1 + 1); step1 += 1; run.n = 0; run.ms = 0; rays.forget(); if (step1 >= steps().length) { step1 = steps().length - 1; if (mean > 34) { usual('Ultra ran too slowly here, so this is the usual picture.'); return; } } dirty = true; } else { run.bad = 0; if (run.n > 90) { run.n = 0; run.ms = 0; } }
  }
  let swing = 0;
  function pose(still) {
    const sit = me.sit; swing = ease(swing, me.pace, 12, 0.016); const s = Math.sin(me.stride * 3.4) * swing; const breath = still ? 0 : Math.sin(clock * 2.1) * 0.012; const type = sit > 0.9 && !still ? Math.sin(clock * 15) * 0.05 : 0; const g = him.group;
    const cx = sitting || sit > 0.02 ? me.x + (CHAIR[0] - me.x) * (sitting ? sit : 0) : me.x; const cz = sitting ? me.z + (CHAIR[1] - 0.05 - me.z) * sit : me.z; g.position.set(cx, Math.abs(Math.cos(me.stride * 3.4)) * 0.07 * swing + sit * 0.14, cz); g.rotation.y = me.rot;
    him.legs[0].rotation.x = s * 0.75 - sit * 1.45; him.legs[1].rotation.x = -s * 0.75 - sit * 1.45; him.arms[0].rotation.x = -s * 0.7 - sit * 0.95 + type; him.arms[1].rotation.x = gadget ? -1.5 : s * 0.7 - sit * 0.95 - type; him.phone.visible = gadget; if (gadget) him.head.rotation.x = 0.2; else him.head.rotation.x = 0; him.arms[0].rotation.z = -0.07; him.arms[1].rotation.z = 0.07; him.body.scale.y = 1 + breath; him.head.position.y = 1.72 + breath * 1.4; him.head.rotation.y = still ? 0 : Math.sin(clock * 0.6) * 0.09 * (1 - swing); him.head.rotation.z = s * 0.03;
    const c = room.live.chair; if (c) { const [x1, z1, r1] = inside && !sitting ? [...ASIDE, 2.5] : [...CHAIR, sitting ? 0 : 0.45]; const k = still ? 1 : 0.16; if (Math.abs(chair.x - x1) + Math.abs(chair.z - z1) + Math.abs(chair.rot - r1) > 0.004) { chair.x += (x1 - chair.x) * k; chair.z += (z1 - chair.z) * k; chair.rot += (r1 - chair.rot) * k; dirty = true; moved = true; relit = true; } if (c.position.x !== chair.x || c.position.z !== chair.z || c.rotation.y !== chair.rot) { c.position.set(chair.x, 0, chair.z); c.rotation.y = chair.rot; things.follow(c); } }
  }
  function alive(still, dt) {
    const L = room.live; const t = still ? 0 : clock; const beat = Math.floor(t * 4); if (beat !== screensAt) { screensAt = beat; drawScreens(L, v, t); }
    const drip = v.rain ? Math.floor(t * 12) : null; if (L.sky.drip !== drip) { L.sky.drip = drip; L.sky.x.drawImage(L.sky.dry, 0, 0, 144, 256); if (v.rain) rainOn(L.sky.x, 0, 0, 144, 256, t, v.day); L.sky.map.needsUpdate = true; }
    const ring = v.ring && !still && Math.sin(t * 5) > 0; L.horn.rotation.z = ring ? Math.sin(t * 60) * 0.05 : 0; L.horn.position.y = ring ? 1.76 : 1.72; L.rings.visible = Boolean(v.ring) && (ring || still); L.paw.rotation.z = -0.25; L.paw.rotation.x = v.coin && !still ? Math.sin(t * 5) * 0.4 : 0;
    L.fans.forEach((f, i) => f.material.color.set('#ff3040').multiplyScalar(2 + Math.sin(t * 3 + i) * 0.6)); if (L.disc) L.disc.rotation.y = -t * 3.4; if (L.tail) L.tail.rotation.y = Math.sin(t * 1.7) * 0.35; if (L.fish) { const a = t * 0.9; L.fish.position.set(10.11 + Math.cos(a) * 0.17, 1.15 + Math.sin(t * 1.3) * 0.05, 4.31 + Math.sin(a) * 0.17); L.fish.rotation.y = -a - Math.PI / 2; L.water.position.y = 1.36 + Math.sin(t * 2) * 0.004; }
    if (L.led) L.led.visible = Boolean(v.rec) && Math.sin(t * 6) > -0.3; marks.forEach((s, id) => { s.visible = !near1; s.position.y = over(id)[1] + (still ? 0 : Math.abs(Math.sin(t * 2.6)) * 0.12); });
    if (plane !== null) { plane += dt / 1.7; if (plane >= 1) { plane = null; dart.visible = false; } else { const at1 = (q) => new T.Vector3(8.6 + (-1.2 - 8.6) * q, 2.8 + Math.sin(q * Math.PI) * 1.9 + q * 1.2, 1.2 + (7.2 - 1.2) * q); dart.position.copy(at1(plane)); dart.lookAt(at1(Math.min(1, plane + 0.02))); dirty = true; } }
  }
  const ear = new T.Vector3(); const head = new T.Vector3(); const label = () => { if (inside) return [50, 64]; head.set(sitting ? CHAIR[0] : me.x, 3.05, sitting ? CHAIR[1] : me.z).project(cam); return [clamp((head.x * 0.5 + 0.5) * 100, 9, 91), clamp((0.5 - head.y * 0.5) * 100, 9, 96)]; };
  const ro = window.ResizeObserver ? new ResizeObserver(size) : null; if (ro) ro.observe(host); size(); if (start) eyes(true); if (asked) ultra();
  return {
    el, show, frame, go, beside, edge, screen, desk(on) { leaning = on; dirty = true; }, seated: () => sitting && me.sit > 0.85 && !path.length, point, label, fly, busy: () => path.length > 0, near: () => closest(() => true), eyes, letGo: release, grip, inspect, holding: () => Boolean(things.held()), untidy: () => things.untidy(), tidy() { things.tidy(calm()); dirty = true; }, aside: (px) => { asideTo = px; dirty = true; }, phone: (on) => { gadget = on; moved = true; dirty = true; told(); },
    // Where his ears are, and the two speakers, which he can carry off
    ears() { if (!inside) return { inside: false }; cam.getWorldDirection(ear); return { inside: true, at: [cam.position.x, cam.position.y, cam.position.z], dir: [ear.x, ear.y, ear.z], speakers: ['speakerL', 'speakerR'].map((n) => { const p = things.at(n); return p ? [p.x, p.y, p.z] : null; }) }; },
    // While the title shows, the room turns slowly
    show3: (on) => { drift = on; dirty = true; if (!on) want.az = VIEW.az; },
    // A picture of him at arm's length with the room behind, as a canvas. shot: { key, stage, items, on, at }
    selfie(shot, w = 420, h1 = 520) {
      const now = v; const eyes0 = inside; const at = [...shot.key].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7); const night = shot.at ? !(new Date(shot.at).getHours() > 6 && new Date(shot.at).getHours() < 18) : at % 3 > 0;
      const [x, z, turn1] = [[6.7, 4.5, 0.25], [4.6, 3.9, 0.75], [3.4, 3.2, 0.95], [8.4, 4.9, -0.35]][at % 4]; const key = `${shot.stage}|${shot.items.join()}|${!night}`; const main = [room, made]; if (key !== made) { if (!poses.has(key)) { if (poses.size > 2) { const [old, r] = poses.entries().next().value; poses.delete(old); toss(r.group); } poses.set(key, buildRoom({ ...now, stage: shot.stage, items: shot.items, day: !night })); } scene.remove(room.group); room = poses.get(key); made = key; scene.add(room.group); }
      show({ ...now, stage: shot.stage, items: shot.items, day: !night, papers: 4, marks: [], places: [], rec: false }); if (!rest) { rest = buildRest(); scene.add(rest); }
      const him1 = him.group; const keep = [him1.visible, him1.position.clone(), him1.rotation.y, rest.visible, bulb.visible]; him1.visible = true; rest.visible = true; bulb.visible = true; closeUp(true); him1.position.set(x, 0, z); him1.rotation.y = turn1; him.phone.visible = false; him.legs.forEach((l) => { l.rotation.x = 0; }); him.arms[0].rotation.set(-1.25, 0, -0.5); him.arms[1].rotation.set(at % 2 ? -2.7 : -0.1, 0, at % 2 ? 0.5 : 0.07); him.head.rotation.set(-0.06, 0, at % 2 ? 0.12 : -0.1);
      const lens = new T.PerspectiveCamera(52, w / h1, 0.05, 40); const f = [Math.sin(turn1 - 0.16), Math.cos(turn1 - 0.16)]; lens.position.set(x + f[0] * 2.5, 2.95, z + f[1] * 2.5); lens.lookAt(x + f[1] * 0.1, 2.12, z - f[0] * 0.1); lens.rotateZ(at % 2 ? 0.07 : -0.06);
      const line = corners0(); gl.setPixelRatio(1); gl.setSize(w, h1, false); gl.shadowMap.needsUpdate = true; gl.render(scene, lens); const out = document.createElement('canvas'); out.width = w; out.height = h1; out.getContext('2d').drawImage(el, 0, 0, w, h1); line();
      [him1.visible, , him1.rotation.y, rest.visible, bulb.visible] = [keep[0], 0, keep[2], keep[3], keep[4]]; him1.position.copy(keep[1]); closeUp(eyes0); if (main[1] !== made) { scene.remove(room.group); [room, made] = main; scene.add(room.group); } show(now); polish(); him.arms.forEach((a) => a.rotation.set(0, 0, 0)); moved = true; relit = true; dirty = true; return out;
    },
    // Take the mouse again after the menu: a browser wants a moment after Esc
    hold() { if (!inside || open) return; grab(); setTimeout(() => { if (inside && !locked() && !open && !gadget) grab(); }, 1400); }, inside: () => inside, level: () => (rays ? 'ultra' : level), dirty: () => { dirty = true; }, tune,
    stop() { shut = true; usual(); release(); document.removeEventListener('pointerlockchange', caught); outline.stop(); things.stop(); tag.remove(); twirl.remove(); dot.remove(); say.remove(); vig.remove(); meter.remove(); if (ro) ro.disconnect(); el.removeEventListener('webglcontextlost', gone); scene.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); if (finish) finish.dispose(); gl.dispose(); gl.forceContextLoss(); el.remove(); },
  };
}
