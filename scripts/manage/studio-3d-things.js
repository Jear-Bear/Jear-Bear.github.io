// studio-3d-things.js: the small things in the 3D room that open nothing can be picked up, carried, dropped and
// thrown. studio-3d-room.js says which (`loose`) and what's solid (`hard`); this gives them weight. A thing hangs from the
// spot he took it by. All of it is play: nothing here reads or changes the desk's data, and where things lie is only
// remembered on this device, until he cleans up the room. Nothing is worked out while everything lies still.

import * as C from '../../vendor/cannon/cannon.min.js?v=1';
import * as T from '../../vendor/three/three.min.js?v=191';

const G = 24.5;                                      // a unit is about 40 cm, so this is the real thing
const HARD = 1; const LOOSE = 2; const FOOT = 4; const HELD = 8;
export const REACH = 4.8; const KEPT = 'crm.3d.things';
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const read = () => { try { return JSON.parse(localStorage.getItem(KEPT)) || {}; } catch { return {}; } };
const write = (x) => { try { if (Object.keys(x).length) localStorage.setItem(KEPT, JSON.stringify(x)); else localStorage.removeItem(KEPT); } catch { /* storage blocked */ } };

// room: { size: { x, y, z }, clear(x, z): can he stand there }. thud(speed, weight) on a knock, back(labels) when something came back by itself
export function createThings({ size, clear, thud = () => {}, back = () => {} }) {
  let world = null; let loose = []; let hard = []; let foot = null; let hand = null; let link = null; let held = null; let far = 2; let acc = 0; let pose = null; let poseAz = 0; let turning = false; let before = 0; let live = null; let flying = null;
  const v3 = new C.Vec3(); const p = new T.Vector3(); const q = new T.Quaternion(); const s = new T.Vector3(); const m = new T.Matrix4();

  // Only what's moving is compared with the rest, so a room at rest costs nothing
  const pairs = { useBoundingBoxes: true, dirty: true, world: null, setWorld() {}, aabbQuery: () => [], collisionPairs(w, one, two) {
    const awake = loose.filter((t) => t.body.sleepState !== C.Body.SLEEPING); const all = w.bodies; const meet = (a, b) => (a.collisionFilterGroup & b.collisionFilterMask) && (b.collisionFilterGroup & a.collisionFilterMask);
    all.forEach((b) => { if (b.aabbNeedsUpdate) b.updateAABB(); });
    awake.forEach((t, i) => { const a = t.body; all.forEach((b) => { if (a === b || !meet(a, b)) return; const j = b.thing ? awake.indexOf(b.thing) : -1; if (j > -1 && j < i) return; if (a.aabb.overlaps(b.aabb)) { one.push(a); two.push(b); } }); });
  } };
  const shape = ([kind, a, b, c]) => (kind === 'ball' ? new C.Sphere(a) : kind === 'can' ? new C.Cylinder(a, a, b, 14) : new C.Box(new C.Vec3(a, b, c)));
  const setHard = (h) => { h.on.updateWorldMatrix(true, false); m.multiplyMatrices(h.on.matrixWorld, h.at).decompose(p, q, s); h.body.position.set(p.x, p.y, p.z); h.body.quaternion.set(q.x, q.y, q.z, q.w); h.body.aabbNeedsUpdate = true; };
  const put = (t, at, turn) => { t.body.position.copy(at); t.body.quaternion.copy(turn); t.body.velocity.setZero(); t.body.angularVelocity.setZero(); t.body.interpolatedPosition.copy(at); t.body.previousPosition.copy(at); t.body.aabbNeedsUpdate = true; sync(t); };
  function sync(t) { const { position: a, quaternion: b } = t.body; t.group.position.set(a.x, a.y, a.z); t.group.quaternion.set(b.x, b.y, b.z, b.w); t.group.updateMatrixWorld(true); if (live.cords && live.cords[t.name]) live.cords[t.name].visible = isHome(t); }
  const isHome = (t) => t.body.position.distanceTo(t.home[0]) < 0.03 && Math.abs(t.body.quaternion.x * t.home[1].x + t.body.quaternion.y * t.home[1].y + t.body.quaternion.z * t.home[1].z + t.body.quaternion.w * t.home[1].w) > 0.9995;

  function build(room) {
    held = null; link = null; flying = null; pose = null; turning = false; live = room.live; const saved = read(); world = new C.World({ gravity: new C.Vec3(0, -G, 0), allowSleep: true }); world.broadphase = pairs; world.solver.iterations = 18; world.defaultContactMaterial.friction = 0.42; world.defaultContactMaterial.restitution = 0.16; world.defaultContactMaterial.contactEquationRelaxation = 4;
    const solid = { mass: 0, collisionFilterGroup: HARD, collisionFilterMask: LOOSE | HELD }; const { x: X, y: Y, z: Z } = size;
    [[0, 0, 0, -Math.PI / 2, 0], [0, Y, 0, Math.PI / 2, 0], [0, 0, 0, 0, Math.PI / 2], [X, 0, 0, 0, -Math.PI / 2], [0, 0, 0, 0, 0], [0, 0, Z, 0, Math.PI]].forEach(([x, y, z, rx, ry]) => { const b = new C.Body(solid); b.addShape(new C.Plane()); b.position.set(x, y, z); b.quaternion.setFromEuler(rx, ry, 0); world.addBody(b); });
    hard = room.hard.map((h) => { const body = new C.Body(solid); body.addShape(shape(h.shape)); const one = { ...h, body }; setHard(one); world.addBody(body); return one; });
    loose = room.loose.map((l) => {
      const body = new C.Body({ mass: l.mass, collisionFilterGroup: LOOSE, collisionFilterMask: HARD | LOOSE | FOOT | HELD, linearDamping: 0.05, angularDamping: 0.25, allowSleep: true, sleepSpeedLimit: 0.22, sleepTimeLimit: 0.35 }); l.shapes.forEach((x) => body.addShape(shape(x.shape), new C.Vec3(...x.at)));
      const t = { ...l, body, home: [new C.Vec3().copy(l.group.position), new C.Quaternion(l.group.quaternion.x, l.group.quaternion.y, l.group.quaternion.z, l.group.quaternion.w)], up: 0, last: 0 }; body.thing = t; world.addBody(body);
      body.addEventListener('collide', (e) => { const v = Math.abs(e.contact.getImpactVelocityAlongNormal()); const now = performance.now(); if (v > 1.4 && now - t.last > 90) { t.last = now; thud(v, t.mass); } });
      const at = saved[t.name]; if (Array.isArray(at) && at.length === 7 && at.every(Number.isFinite) && at[0] > 0 && at[0] < X && at[1] > 0 && at[1] < Y && at[2] > 0 && at[2] < Z) put(t, new C.Vec3(...at), new C.Quaternion(...at.slice(3))); else put(t, ...t.home); body.sleep(); return t;
    });
    foot = new C.Body({ type: C.Body.KINEMATIC, mass: 0, shape: new C.Sphere(0.36), collisionFilterGroup: FOOT, collisionFilterMask: LOOSE }); foot.position.set(0, -9, 0); world.addBody(foot); hand = new C.Body({ type: C.Body.KINEMATIC, mass: 0 }); hand.collisionResponse = false; hand.collisionFilterMask = 0; hand.addShape(new C.Sphere(0.01)); world.addBody(hand);
  }
  // Something solid came, went or moved (the chair, the paper pile): what lay on it falls
  function follow(group) { if (!world) return; hard.forEach((h) => { if (h.on !== group) return; near(h.body, 0.12); setHard(h); }); }
  function seen(shown) { hard.forEach((h) => { const on = shown(h.on) ? LOOSE | HELD : 0; if (h.body.collisionFilterMask !== on) { near(h.body, 0.12); h.body.collisionFilterMask = on; } }); }
  function near(body, gap) { if (body.aabbNeedsUpdate) body.updateAABB(); const a = body.aabb.clone(); a.lowerBound.x -= gap; a.lowerBound.y -= gap; a.lowerBound.z -= gap; a.upperBound.x += gap; a.upperBound.y += gap; a.upperBound.z += gap; loose.forEach((t) => { if (t.body === body || t.body.sleepState !== C.Body.SLEEPING) return; if (t.body.aabbNeedsUpdate) t.body.updateAABB(); if (a.overlaps(t.body.aabb)) { t.body.wakeUp(); t.up = 0; } }); }

  function take(name, at, distance) {
    const t = loose.find((x) => x.name === name); if (!t || flying) return false; drop(); near(t.body, 0.05); t.body.wakeUp(); t.up = 0; held = t; far = clamp(distance, 1.3, 2.3); const spot = new C.Vec3(at.x, at.y, at.z); hand.position.copy(spot); hand.velocity.setZero();
    link = new C.PointToPointConstraint(hand, new C.Vec3(), t.body, t.body.pointToLocalFrame(spot), Math.min(t.mass * 700, 900)); link.collideConnected = false; world.addConstraint(link); t.body.collisionFilterGroup = HELD; t.body.collisionFilterMask = HARD | LOOSE; t.body.angularDamping = 0.985; t.body.linearDamping = 0.3; t.body.allowSleep = false; return true;
  }
  const top = (v, most) => { const l = v.length(); if (l > most) v.scale(most / l, v); };
  function drop() { if (!held) return null; const t = held; held = null; pose = null; turning = false; world.removeConstraint(link); link = null; Object.assign(t.body, { collisionFilterGroup: LOOSE, collisionFilterMask: HARD | LOOSE | FOOT | HELD, angularDamping: 0.25, linearDamping: 0.05, allowSleep: true }); t.up = 0; top(t.body.velocity, 7); return t; }
  function toss(dir) {
    const local = link && link.pivotB.clone(); const t = drop(); if (!t) return; const speed = 12.5 / (1 + t.mass * 0.22); const r = t.body.vectorToWorldFrame(local); t.body.velocity.set(dir.x * speed, dir.y * speed + 1.6, dir.z * speed);
    const spin = new C.Vec3(dir.x, dir.y, dir.z).cross(r); spin.scale(7 / (0.3 + t.body.boundingRadius), spin); t.body.angularVelocity.set(spin.x + dir.z * 2.5, spin.y + 0.6, spin.z - dir.x * 2.5);      // it tumbles about the spot he held
  }

  // ctx: eye and dir (what he looks along), x and z (where he stands), inside. rough: bigger steps, for a slow computer
  function step(dt, ctx, rough) {
    if (!world) return; if (flying) { fly(dt); return; } const h = rough ? 1 / 75 : 1 / 120; acc = Math.min(acc + dt, 0.1); let n = Math.floor(acc / h); acc -= n * h; if (!n) return; const total = n * h;
    const tx = ctx.x; const tz = ctx.z; const gap = Math.hypot(tx - foot.position.x, tz - foot.position.z); if (!ctx.inside || gap > 1.2 || foot.position.y < 0) { foot.position.set(tx, ctx.inside ? 0.36 : -9, tz); foot.velocity.setZero(); } else foot.velocity.set((tx - foot.position.x) / total, 0, (tz - foot.position.z) / total); foot.aabbNeedsUpdate = true;
    if (gap > 0.001 && ctx.inside) near(foot, 0.02);
    for (; n > 0; n--) {
      if (held) { v3.set(ctx.eye.x + ctx.dir.x * far - hand.position.x, ctx.eye.y + ctx.dir.y * far - hand.position.y, ctx.eye.z + ctx.dir.z * far - hand.position.z); v3.scale(14, v3); top(v3, 13); hand.velocity.copy(v3); if (turning) link.pivotB.scale(Math.max(0, 1 - h * 9), link.pivotB); if (pose) steer(held, h, ctx.az || 0); }
      world.step(h); loose.forEach((t) => { if (t.body.sleepState !== C.Body.SLEEPING) { top(t.body.velocity, 15); top(t.body.angularVelocity, 22); } });
    }
    if (held && held.body.pointToWorldFrame(link.pivotB).distanceTo(hand.position) > 1.7) drop();                    // stuck behind something: it slips out of his hand
    const done = [];
    loose.forEach((t) => {
      const b = t.body; if (t.still === (b.sleepState === C.Body.SLEEPING) && t.still) return; const asleep = b.sleepState === C.Body.SLEEPING; const a = b.position; if (![a.x, a.y, a.z].every(Number.isFinite) || a.y < -0.6 || a.y > size.y + 0.6 || a.x < -0.6 || a.x > size.x + 0.6 || a.z < -0.6 || a.z > size.z + 0.6) { if (held === t) drop(); home(t); done.push(t.label); return; }
      sync(t); t.still = asleep; if (asleep) { settle(t); if (!isHome(t) && !reachable(t)) { home(t); done.push(t.label); } save(); return; }
      if (t !== held) { t.up += total; if (t.up > 6 && b.velocity.length() < 1.2) b.sleep(); }                                  // caught in a corner and trembling
    });
    if (done.length) back(done);
  }
  // Squeezed a little into the floor or a wall under a heavy heap: out again
  function settle(t) { const b = t.body; b.updateAABB(); const { lowerBound: l, upperBound: u } = b.aabb; const by = (lo, hi, most) => (lo < -0.01 ? -lo : hi > most + 0.01 ? most - hi : 0); const [x, y, z] = [by(l.x, u.x, size.x), by(l.y, u.y, size.y), by(l.z, u.z, size.z)]; if (!x && !y && !z) return; b.position.set(b.position.x + x, b.position.y + y, b.position.z + z); b.aabbNeedsUpdate = true; sync(t); }
  // Looking a thing over: it turns about its own middle, by the mouse, while the view stays where it is. The way he left it
  // is how he carries it from then on, until he puts it down
  const UP = new C.Vec3(0, 1, 0); const about = (axis, angle) => { const r = new C.Quaternion(); r.setFromAxisAngle(axis, angle); return r; };
  const aimed = (az) => about(UP, az - poseAz).mult(pose);
  function face(az) { if (!held) return false; pose = pose ? aimed(az) : held.body.quaternion.clone(); poseAz = az; return true; }
  function look(on, az) { if (on === turning) return; if (on) { if (!face(az)) return; before = far; far = clamp(held.body.boundingRadius * 1.7 + 0.5, 0.85, 1.9); } else if (held) far = before; turning = on; }
  function twist(dx, dy, az) { if (!turning || !face(az)) return; pose = about(new C.Vec3(Math.cos(az), 0, -Math.sin(az)), dy).mult(about(UP, dx)).mult(pose); pose.normalize(); }
  // The right way up again
  function right(az) { if (!face(az)) return; const up = pose.vmult(new C.Vec3(...held.top)); const axis = up.cross(UP); const sin = axis.length(); if (sin < 1e-4) { if (up.y < 0) pose = about(new C.Vec3(Math.cos(az), 0, -Math.sin(az)), Math.PI).mult(pose); return; } axis.scale(1 / sin, axis); pose = about(axis, Math.atan2(sin, up.y)).mult(pose); pose.normalize(); }
  function steer(t, h, az) { const e = aimed(az).mult(t.body.quaternion.inverse()); const s1 = e.w < 0 ? -1 : 1; const l = Math.hypot(e.x, e.y, e.z); const speed = l < 1e-5 ? 0 : (Math.min(2 * Math.atan2(l, Math.abs(e.w)) * 18, 16) / l) * s1; const k = Math.min(1, h * 32); const w = t.body.angularVelocity; w.set(w.x + (e.x * speed - w.x) * k, w.y + (e.y * speed - w.y) * k, w.z + (e.z * speed - w.z) * k); }
  // Could he see and reach it from anywhere he can stand?
  function reachable(t) {
    const a = t.body.position; const from = new C.Vec3(); const hit = new C.RaycastResult(); if (t.body.aabbNeedsUpdate) t.body.updateAABB(); const high = t.body.aabb.upperBound.y - 0.02;
    for (const r of [0.6, 1.3, 2, 2.8, 3.6]) for (let i = 0; i < 16; i++) { const x = a.x + Math.sin(i * 0.3927) * r; const z = a.z + Math.cos(i * 0.3927) * r; if (!clear(x, z)) continue; from.set(x, 2.35, z); if (from.distanceTo(a) > REACH) continue; for (const y of [a.y, high]) { hit.reset(); if (!world.raycastAny(from, new C.Vec3(a.x, Math.max(y, 0.03), a.z), { collisionFilterMask: HARD, collisionFilterGroup: LOOSE, skipBackfaces: true }, hit)) return true; } }
    return false;
  }
  function home(t) { put(t, ...t.home); t.body.sleep(); t.still = true; near(t.body, 0.02); save(); }
  function save() { const out = {}; loose.forEach((t) => { if (t !== held && t.still !== false && !isHome(t)) { const { position: a, quaternion: b } = t.body; out[t.name] = [a.x, a.y, a.z, b.x, b.y, b.z, b.w].map((n) => Math.round(n * 1e4) / 1e4); } }); write(out); }

  // Everything goes back to its place, in a small arc
  function tidy(calm) {
    if (!world) return; drop(); const list = loose.filter((t) => !isHome(t)); loose.forEach((t) => { t.body.sleep(); t.still = true; }); write({}); if (calm) { list.forEach((t) => put(t, ...t.home)); return; }
    flying = { t: 0, list: list.map((t, i) => ({ t, wait: i * 0.04, at: t.body.position.clone(), turn: t.body.quaternion.clone() })) };
  }
  function fly(dt) {
    flying.t += Math.min(dt, 0.05); let left = 0; flying.list.forEach((f) => { const k = clamp((flying.t - f.wait) / 0.6, 0, 1); if (k < 1) left += 1; const e = k * k * (3 - 2 * k); const at = f.at.lerp ? new C.Vec3() : null; f.at.lerp(f.t.home[0], e, at); at.y += Math.sin(e * Math.PI) * 0.5; put(f.t, at, f.turn.slerp(f.t.home[1], e)); });
    if (!left) { flying.list.forEach((f) => { put(f.t, ...f.t.home); f.t.body.sleep(); f.t.still = true; }); flying = null; }
  }

  return {
    build, follow, seen, step, take, drop, toss, tidy, stop() { world = null; loose = []; hard = []; held = null; },
    busy: () => Boolean(flying || held || loose.some((t) => t.body.sleepState !== C.Body.SLEEPING || t.still === false)), held: () => held && held.name, label: (name) => { const t = loose.find((x) => x.name === name); return t ? t.label : ''; }, at: (name) => { const t = loose.find((x) => x.name === name); return t && t.group.position; },
    nearer: (by) => { if (held) far = clamp(far + by, turning ? Math.max(0.55, held.body.boundingRadius + 0.3) : 1, 3); }, look, twist, right, far: () => far, untidy: () => loose.filter((t) => t === held || !isHome(t)).length, all: () => loose,
  };
}
