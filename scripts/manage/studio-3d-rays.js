// studio-3d-rays.js: the shaders behind the Ultra picture (studio-3d-ultra.js), in WGSL. Every pixel follows real
// rays through the room's triangles: one from the eye to find what's there, then shadow rays to the lamps, one that
// bounces on for indirect light and one for what a shiny surface reflects. A browser can't use a graphics card's ray
// tracing units, so the rays are worked out on its ordinary cores, over two layers of boxes (a BVH for the room as a
// whole and one for each thing in it). A few rays give a grainy picture, so each frame is added to the ones before
// it, wherever the same spot can be found again, and smoothed along surfaces, never across an edge.

export const SCENE = /* wgsl */`
struct Frame {
  inv: mat4x4f, vp: mat4x4f, pvp: mat4x4f, eye: vec4f, was: vec4f,   // eye.w: which frame, was.w: 1 when there's nothing to go on from
  size: vec4f, light: vec4f,                                          // the picture's size, then the light's
  jit: vec4f, up: vec4f, down: vec4f, back0: vec4f, back1: vec4f,      // up.w: how many frames to keep, down.w: how strong the surface detail is
  main: vec4f, cfg: vec4f,                                            // cfg: angle of a pixel, lights, things, exposure
  how: vec4f, lens: vec4f, more: vec4f,                               // how: shadow rays (0 is none), bounces, how rough a surface still reflects, rays for that. lens: depth of field, what's sharp, motion, grain. more.x: how big the lamps are
}
struct Node { lo: vec3f, a: u32, hi: vec3f, n: u32 }
struct Inst { inv: mat4x4f, cur: mat4x4f, prev: mat4x4f, root: u32, base: u32, p0: u32, p1: u32 }
struct Shade { n0: u32, n1: u32, n2: u32, mat: u32, uv0: vec2f, uv1: vec2f, uv2: vec2f, r: f32, g: f32, b: f32, p0: f32, p1: f32, p2: f32 }
struct Mat { a: vec4f, rect: vec4f, tint: vec4f, d: vec4f }           // a: rough, metal, layer, texels in a unit. d: kind (0 lit, 1 light, 2 glass, 3 picture that glows), bumps, crisp, repeats
struct Lamp { pos: vec3f, kind: f32, col: vec3f, r: f32, dir: vec3f, outer: f32, u: vec3f, inner: f32, v: vec3f, cut: f32, decay: f32, p0: f32, p1: f32, p2: f32 }
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> nodes: array<Node>;
@group(0) @binding(2) var<storage, read> tris: array<vec4f>;
@group(0) @binding(3) var<storage, read> shades: array<Shade>;
@group(0) @binding(4) var<storage, read> insts: array<Inst>;
@group(0) @binding(5) var<storage, read> mats: array<Mat>;
@group(0) @binding(6) var<storage, read> lamps: array<Lamp>;
@group(0) @binding(7) var skins: texture_2d_array<f32>;
@group(0) @binding(8) var pics: texture_2d<f32>;
@group(0) @binding(9) var smp: sampler;

const PI = 3.14159265;
const FAR = 1e30;
struct Hit { t: f32, tri: u32, inst: u32, u: f32, v: f32 }

fn slab(lo: vec3f, hi: vec3f, o: vec3f, i: vec3f, far: f32) -> f32 {
  let a = (lo - o) * i; let b = (hi - o) * i; let n = min(a, b); let x = max(a, b);
  let t0 = max(max(n.x, n.y), max(n.z, 0.0)); let t1 = min(min(x.x, x.y), min(x.z, far));
  return select(FAR, t0, t0 <= t1);
}
fn safe(d: vec3f) -> vec3f { let e = 1e-7; return 1.0 / select(d, select(vec3f(-e), vec3f(e), d >= vec3f(0.0)), abs(d) < vec3f(e)); }

// skip: bits of what the ray goes through (1 lamps' own shades, 2 glass). first: any hit will do
fn walk(o0: vec3f, d0: vec3f, far: f32, skip: u32, first: bool) -> Hit {
  var h = Hit(far, 0u, 0u, 0.0, 0.0); let i0 = safe(d0);
  var top: array<u32, 20>; var tn = 0; var at = 0u;
  if (slab(nodes[0].lo, nodes[0].hi, o0, i0, far) >= FAR) { return h; }
  loop {
    let n = nodes[at];
    if (n.n > 0u) {
      for (var k = 0u; k < n.n; k++) {
        let id = n.a + k; let o = (insts[id].inv * vec4f(o0, 1.0)).xyz; let d = (insts[id].inv * vec4f(d0, 0.0)).xyz; let i = safe(d);
        var st: array<u32, 32>; var sn = 0; var b = insts[id].root;
        if (slab(nodes[b].lo, nodes[b].hi, o, i, h.t) >= FAR) { continue; }
        loop {
          let m = nodes[b];
          if (m.n > 0u) {
            for (var q = 0u; q < m.n; q++) {
              let t = (m.a + q) * 3u; let v0 = tris[t]; if ((bitcast<u32>(v0.w) & skip) != 0u) { continue; }
              let e1 = tris[t + 1u].xyz; let e2 = tris[t + 2u].xyz; let p = cross(d, e2); let det = dot(e1, p); if (abs(det) < 1e-12) { continue; }
              let f = 1.0 / det; let s = o - v0.xyz; let u = f * dot(s, p); if (u < 0.0 || u > 1.0) { continue; }
              let c = cross(s, e1); let v = f * dot(d, c); if (v < 0.0 || u + v > 1.0) { continue; }
              let w = f * dot(e2, c); if (w > 1e-4 && w < h.t) { h = Hit(w, m.a + q, id, u, v); if (first) { return h; } }
            }
            if (sn == 0) { break; } sn--; b = st[sn]; continue;
          }
          let l = m.a; let r = l + 1u; let tl = slab(nodes[l].lo, nodes[l].hi, o, i, h.t); let tr = slab(nodes[r].lo, nodes[r].hi, o, i, h.t);
          if (tl < FAR && tr < FAR) { let near = select(r, l, tl <= tr); if (sn < 32) { st[sn] = select(l, r, tl <= tr); sn++; } b = near; }
          else if (tl < FAR) { b = l; } else if (tr < FAR) { b = r; }
          else { if (sn == 0) { break; } sn--; b = st[sn]; }
        }
      }
      if (tn == 0) { break; } tn--; at = top[tn]; continue;
    }
    let l = n.a; let r = l + 1u; let tl = slab(nodes[l].lo, nodes[l].hi, o0, i0, h.t); let tr = slab(nodes[r].lo, nodes[r].hi, o0, i0, h.t);
    if (tl < FAR && tr < FAR) { if (tn < 20) { top[tn] = select(l, r, tl <= tr); tn++; } at = select(r, l, tl <= tr); }
    else if (tl < FAR) { at = l; } else if (tr < FAR) { at = r; }
    else { if (tn == 0) { break; } tn--; at = top[tn]; }
  }
  return h;
}

fn unoct(e: vec2f) -> vec3f { var v = vec3f(e, 1.0 - abs(e.x) - abs(e.y)); if (v.z < 0.0) { let s = select(vec2f(-1.0), vec2f(1.0), v.xy >= vec2f(0.0)); v = vec3f((1.0 - abs(v.yx)) * s, v.z); } return normalize(v); }
fn oct(n: vec3f) -> vec2f { let p = n.xy / (abs(n.x) + abs(n.y) + abs(n.z)); let s = select(vec2f(-1.0), vec2f(1.0), p >= vec2f(0.0)); return select((1.0 - abs(p.yx)) * s, p, n.z >= 0.0); }
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }

// A picture (a print, a screen): its own dots, or smoothed between them
fn picture(m: Mat, uv: vec2f) -> vec3f {
  let at = clamp(vec2f(uv.x, 1.0 - uv.y), vec2f(0.0), vec2f(0.99999)) * m.rect.zw; let top = m.rect.zw - 1.0;
  if (m.d.z > 0.5) { return textureLoad(pics, vec2i(m.rect.xy + min(floor(at), top)), 0).rgb; }
  let q = at - 0.5; let b = floor(q); let f = q - b; let a0 = clamp(b, vec2f(0.0), top); let a1 = clamp(b + 1.0, vec2f(0.0), top);
  return mix(mix(textureLoad(pics, vec2i(m.rect.xy + a0), 0).rgb, textureLoad(pics, vec2i(m.rect.xy + vec2f(a1.x, a0.y)), 0).rgb, f.x), mix(textureLoad(pics, vec2i(m.rect.xy + vec2f(a0.x, a1.y)), 0).rgb, textureLoad(pics, vec2i(m.rect.xy + a1), 0).rgb, f.x), f.y);
}

struct Spot { p: vec3f, n: vec3f, bump: vec3f, face: vec3f, col: vec3f, rough: f32, metal: f32, kind: u32 }
// What's at the end of a ray. angle: how wide the ray has grown, so far surfaces are read coarsely
fn look(h: Hit, o: vec3f, d: vec3f, angle: f32, detail: bool) -> Spot {
  let s = shades[h.tri]; let m = mats[s.mat]; let w = 1.0 - h.u - h.v; let e1 = tris[h.tri * 3u + 1u].xyz; let e2 = tris[h.tri * 3u + 2u].xyz; let inv = insts[h.inst].inv;
  var out: Spot; out.p = o + d * h.t; let turn = transpose(mat3x3f(inv[0].xyz, inv[1].xyz, inv[2].xyz));
  var g = normalize(turn * cross(e1, e2)); if (dot(g, d) > 0.0) { g = -g; }
  var n = normalize(turn * (unoct(unpack2x16snorm(s.n0)) * w + unoct(unpack2x16snorm(s.n1)) * h.u + unoct(unpack2x16snorm(s.n2)) * h.v)); if (dot(n, g) < 0.0) { n = -n; } if (dot(n, d) > -0.02) { n = normalize(n - d * (dot(n, d) + 0.02)); }
  let uv = s.uv0 * w + s.uv1 * h.u + s.uv2 * h.v; out.n = n; out.bump = n; out.face = g; out.col = vec3f(s.r, s.g, s.b) * m.tint.rgb; out.rough = m.a.x; out.metal = m.a.y; out.kind = u32(m.d.x);
  if (m.rect.z > 0.0) { out.col *= picture(m, uv); }
  else if (m.a.z >= 0.0) {
    let lod = log2(max(1.0, angle * h.t / max(0.25, abs(dot(g, d))) * m.a.w * m.d.w)); let t = textureSampleLevel(skins, smp, uv * m.d.w, i32(m.a.z), lod); out.col *= t.r * t.r; out.rough *= t.g;
    if (detail) {
      let d1 = s.uv1 - s.uv0; let d2 = s.uv2 - s.uv0; let q = d1.x * d2.y - d1.y * d2.x;
      if (abs(q) > 1e-12) { let tan = (insts[h.inst].cur * vec4f((e1 * d2.y - e2 * d1.y) / q, 0.0)).xyz; let bit = (insts[h.inst].cur * vec4f((e2 * d1.x - e1 * d2.x) / q, 0.0)).xyz; let a = (t.ba * 2.0 - 1.0) * m.d.y * F.down.w; out.bump = normalize(n * sqrt(max(0.05, 1.0 - dot(a, a))) + normalize(tan) * a.x + normalize(bit) * a.y); if (dot(out.bump, d) > -0.02) { out.bump = n; } }
    }
  }
  out.rough = clamp(out.rough, 0.03, 1.0); return out;
}
`;

const CHANCE = /* wgsl */`
var<private> seed: u32; var<private> turnBy: f32;
fn pcg() -> u32 { let s = seed; seed = s * 747796405u + 2891336453u; let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
fn rnd() -> f32 { return f32(pcg() >> 8u) / 16777216.0; }
fn begin(at: vec2u) { seed = at.x * 1973u + at.y * 9277u + 26699u; seed = pcg() ^ (u32(F.eye.w) * 26681u); _ = pcg(); }
fn basis(n: vec3f) -> mat3x3f { let s = select(-1.0, 1.0, n.z >= 0.0); let a = -1.0 / (s + n.z); let b = n.x * n.y * a; return mat3x3f(vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3f(b, s + n.y * n.y * a, -n.y), n); }
fn cosine(n: vec3f) -> vec3f { let a = rnd() * 2.0 * PI; let r = rnd(); let q = sqrt(r); return normalize(basis(n) * vec3f(cos(a) * q, sin(a) * q, sqrt(max(0.0, 1.0 - r)))); }
`;

// What's in front of each pixel
export const EYE = SCENE + CHANCE + /* wgsl */`
@group(1) @binding(0) var gpos: texture_storage_2d<rgba32float, write>;
@group(1) @binding(1) var gnor: texture_storage_2d<rgba16float, write>;
@group(1) @binding(2) var gcol: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2u(F.size.xy); if (any(id.xy >= size)) { return; } begin(id.xy);
  let q = (vec2f(id.xy) + 0.5 + F.jit.xy) / F.size.xy * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0); let far = F.inv * vec4f(q, 1.0, 1.0); let d = normalize(far.xyz / far.w - F.eye.xyz); let o = F.eye.xyz;
  var h = walk(o, d, FAR, 0u, false); var tint = vec3f(1.0); var s: Spot; var kind = 0u;
  for (var i = 0; i < 4; i++) {
    if (h.t >= FAR) { break; } s = look(h, o, d, F.cfg.x, true); if (s.kind != 2u) { break; }
    let c = 1.0 - abs(dot(s.face, d)); if (rnd() < 0.05 + 0.95 * c * c * c * c * c) { s.col = vec3f(1.0); s.metal = 0.85; s.rough = 0.05; s.kind = 0u; break; }     // glass: now and then the ray sees the shine on it, mostly what's behind
    tint *= mix(vec3f(1.0), s.col, 0.3); let next = walk(s.p + d * 0.002, d, FAR, 0u, false); h = next; h.t = next.t; if (h.t < FAR) { h.t += distance(o, s.p) + 0.002; }
  }
  if (h.t >= FAR) {
    let e = length((vec2f(id.xy) / F.size.xy - vec2f(0.5, 0.47)) * 1.0); let c = mix(F.back0.rgb, F.back1.rgb, clamp((e - 0.06) / 0.66, 0.0, 1.0));
    textureStore(gpos, id.xy, vec4f(o + d * 60.0, 0.0)); textureStore(gnor, id.xy, vec4f(oct(-d), oct(-d))); textureStore(gcol, id.xy, vec4f(c, 1.0)); return;
  }
  kind = select(select(1u, 2u, s.metal > 0.5), 3u, s.kind == 1u || s.kind == 3u);
  textureStore(gpos, id.xy, vec4f(s.p, f32(h.inst * 4u + kind))); textureStore(gnor, id.xy, vec4f(oct(s.n), oct(s.bump))); textureStore(gcol, id.xy, vec4f(s.col * tint, s.rough));
}`;

// The light at each spot: straight from the lamps (with a shadow ray), off another surface, and what a shiny surface shows
export const LIGHT = SCENE + CHANCE + /* wgsl */`
@group(1) @binding(0) var gpos: texture_2d<f32>;
@group(1) @binding(1) var gnor: texture_2d<f32>;
@group(1) @binding(2) var gcol: texture_2d<f32>;
@group(1) @binding(3) var lpos: texture_storage_2d<rgba32float, write>;
@group(1) @binding(4) var lnor: texture_storage_2d<rgba16float, write>;
@group(1) @binding(5) var soft: texture_storage_2d<rgba16float, write>;
@group(1) @binding(6) var shiny: texture_storage_2d<rgba16float, write>;

struct Ray { d: vec3f, far: f32, e: vec3f }
fn lampRay(i: u32, p: vec3f) -> Ray {
  let l = lamps[i]; var at = l.pos; var gain = 1.0;
  if (l.kind > 0.5) { at += (l.u * (rnd() * 2.0 - 1.0) + l.v * (rnd() * 2.0 - 1.0)) * F.more.x; }
  else { let z = rnd() * 2.0 - 1.0; let a = rnd() * 2.0 * PI; let r = sqrt(1.0 - z * z); at += vec3f(r * cos(a), r * sin(a), z) * l.r * F.more.x; }
  let w = at - p; let far = length(w); let d = w / far;
  if (l.kind > 0.5) { gain = max(0.0, -dot(d, l.dir)); } else if (l.outer > -1.0) { gain = smoothstep(l.outer, l.inner, dot(-d, l.dir)); }
  let q = select(1.0 / pow(max(far, 0.12), l.decay), 1.0, l.decay == 0.0); if (l.cut > 0.0) { let c = clamp(1.0 - pow(far / l.cut, 4.0), 0.0, 1.0); gain *= c * c; }
  return Ray(d, far, l.col * gain * q);
}
struct Pick { d: vec3f, e: vec3f }
// One of the lamps, the ones that matter here most often, and whether anything stands in between
fn lamp(p: vec3f, n: vec3f, face: vec3f) -> Pick {
  var sum = 0.0; var best = Ray(vec3f(0.0), 0.0, vec3f(0.0)); var mine = 0.0;
  for (var i = 0u; i < u32(F.cfg.y); i++) { let r = lampRay(i, p); let w = lum(r.e) * max(0.0, dot(n, r.d)) * select(0.0, 1.0, dot(face, r.d) > 0.0); if (w <= 0.0) { continue; } sum += w; if (rnd() * sum < w) { best = r; mine = w; } }
  if (mine <= 0.0) { return Pick(vec3f(0.0, 1.0, 0.0), vec3f(0.0)); }
  if (F.how.x > 0.5) { let h = walk(p + face * 0.003, best.d, best.far - 0.006, 3u, true); if (h.t < best.far - 0.006) { return Pick(best.d, vec3f(0.0)); } }
  return Pick(best.d, best.e * (sum / mine));
}
fn beyond(d: vec3f) -> vec3f { return mix(F.down.rgb, F.up.rgb, d.y * 0.5 + 0.5); }
// What comes back along a ray. glow: whether a lamp's own shade counts (the lamps are already counted when light is gathered)
fn arrives(h: Hit, o: vec3f, d: vec3f, angle: f32, glow: bool) -> vec3f {
  if (h.t >= FAR) { return beyond(d); } let s = look(h, o, d, angle, false); if (s.kind == 3u) { return s.col; } if (s.kind == 1u) { return select(vec3f(0.0), s.col, glow); }
  let l = lamp(s.p, s.n, s.face); return s.col * (l.e * max(0.0, dot(s.n, l.d)) / PI + beyond(s.n) * F.main.w);
}
// The same, with one more bounce behind it
fn arrives2(h: Hit, o: vec3f, d: vec3f, angle: f32, glow: bool) -> vec3f {
  if (F.how.y < 1.5 || h.t >= FAR) { return arrives(h, o, d, angle, glow); } let s = look(h, o, d, angle, false); if (s.kind == 3u) { return s.col; } if (s.kind == 1u) { return select(vec3f(0.0), s.col, glow); }
  let l = lamp(s.p, s.n, s.face); let w = cosine(s.n); let p = s.p + s.face * 0.004; return s.col * (l.e * max(0.0, dot(s.n, l.d)) / PI + min(arrives(walk(p, w, FAR, 2u, false), p, w, 0.3, false), vec3f(6.0)));
}
fn blend(rough: f32, nv: f32, f0: vec3f) -> vec3f { let r = rough * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04); let a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; let ab = vec2f(-1.04, 1.04) * a + r.zw; return f0 * ab.x + ab.y; }

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2u(F.light.xy); if (any(id.xy >= size)) { return; } begin(id.xy + 7919u);
  let px = min(vec2u((vec2f(id.xy) + F.jit.zw) * F.size.xy / F.light.xy), vec2u(F.size.xy) - 1u);
  let g = textureLoad(gpos, px, 0); let gn = textureLoad(gnor, px, 0); let c = textureLoad(gcol, px, 0); let kind = u32(g.w) & 3u;
  let n = unoct(gn.xy); textureStore(lpos, id.xy, g); textureStore(lnor, id.xy, vec4f(gn.xy, c.a, f32(kind)));
  if (kind == 0u || (kind == 3u && c.a > 0.3)) { textureStore(soft, id.xy, vec4f(0.0)); textureStore(shiny, id.xy, vec4f(0.0)); return; }
  let v = normalize(F.eye.xyz - g.xyz); let p = g.xyz; let b = unoct(gn.zw); let start = p + n * 0.004;
  let l = lamp(p, n, n); var even = vec3f(0.0); var direct = l.e * max(0.0, dot(n, l.d)); for (var i = 1.0; i < F.how.x; i += 1.0) { let k = lamp(p, n, n); direct += k.e * max(0.0, dot(n, k.d)); } direct /= max(1.0, F.how.x);
  if (kind != 3u) { even = direct / PI; if (F.how.y < 0.5) { even += beyond(n) * F.main.w; } else { let d = cosine(n); let h = walk(start, d, FAR, 2u, false); even += min(arrives2(h, start, d, 0.12, false), vec3f(6.0)); } }
  var s = vec4f(even, 0.0); let rough = c.a;
  if (rough < max(0.62, F.how.z)) {
    // A reflection: which way this surface throws light depends on how rough it is
    let a = max(0.002, rough * rough); let m = basis(b); let ve = v * m; let vh = normalize(vec3f(a * ve.x, a * ve.y, max(ve.z, 0.01))); let len = vh.x * vh.x + vh.y * vh.y;
    let t1 = select(vec3f(1.0, 0.0, 0.0), vec3f(-vh.y, vh.x, 0.0) / sqrt(len), len > 1e-9); let t2 = cross(vh, t1); var sum = vec3f(0.0); var away = 60.0; let rays = max(1.0, F.how.w);
    for (var i = 0.0; i < rays; i += 1.0) { let r = sqrt(rnd()); let f = rnd() * 2.0 * PI; let x = r * cos(f); let k = 0.5 * (1.0 + vh.z); let y = mix(sqrt(max(0.0, 1.0 - x * x)), r * sin(f), k);
    let nh = x * t1 + y * t2 + sqrt(max(0.0, 1.0 - x * x - y * y)) * vh; let hv = normalize(m * vec3f(a * nh.x, a * nh.y, max(1e-6, nh.z))); var w = reflect(-v, hv); if (dot(w, n) < 0.01) { w = normalize(w + n * (0.02 - dot(w, n))); }
    let nl = max(0.001, dot(b, w)); let g1 = 2.0 * nl / (nl + sqrt(a * a + (1.0 - a * a) * nl * nl)); if (rough >= F.how.z) { sum += beyond(w) * g1 * 0.6; continue; } let hit = walk(start, w, FAR, 2u, false); sum += min(arrives2(hit, start, w, 0.02 + a, true), vec3f(12.0)) * g1; away = min(hit.t, 60.0); }
    s = vec4f(sum / rays, away);
    // and the lamp's own shine on it
    let half = normalize(v + l.d); let nh1 = max(0.0, dot(b, half)); let a1 = max(a, 0.03); let q = nh1 * nh1 * (a1 * a1 - 1.0) + 1.0; let nv = max(0.05, dot(b, v)); let nld = max(0.0, dot(b, l.d));
    s = vec4f(s.rgb + min(l.e * (a1 * a1 / (PI * q * q)) * nld / (4.0 * mix(nv * nld * 4.0, 1.0, 0.5) + 0.02), vec3f(12.0)), s.a);
  }
  textureStore(soft, id.xy, vec4f(even, 1.0)); textureStore(shiny, id.xy, s);
}`;

const AGAIN = /* wgsl */`
fn unoct(e: vec2f) -> vec3f { var v = vec3f(e, 1.0 - abs(e.x) - abs(e.y)); if (v.z < 0.0) { let s = select(vec2f(-1.0), vec2f(1.0), v.xy >= vec2f(0.0)); v = vec3f((1.0 - abs(v.yx)) * s, v.z); } return normalize(v); }
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
`;
const FRAME = SCENE.slice(0, SCENE.indexOf('struct Node')) + /* wgsl */`
struct Inst { inv: mat4x4f, cur: mat4x4f, prev: mat4x4f, root: u32, base: u32, p0: u32, p1: u32 }
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(4) var<storage, read> insts: array<Inst>;
fn before(p: vec3f, tag: u32) -> vec3f { if (tag < 4u) { return p; } let i = tag / 4u; return (insts[i].prev * (insts[i].inv * vec4f(p, 1.0))).xyz; }
` + AGAIN;

// Add this frame to the ones before it, where the same spot was in sight then
export const KEEP = FRAME + /* wgsl */`
@group(1) @binding(0) var lpos: texture_2d<f32>;
@group(1) @binding(1) var lnor: texture_2d<f32>;
@group(1) @binding(2) var soft: texture_2d<f32>;
@group(1) @binding(3) var shiny: texture_2d<f32>;
@group(1) @binding(4) var pos0: texture_2d<f32>;
@group(1) @binding(5) var nor0: texture_2d<f32>;
@group(1) @binding(6) var soft0: texture_2d<f32>;
@group(1) @binding(7) var shiny0: texture_2d<f32>;
@group(1) @binding(8) var sums0: texture_2d<f32>;
@group(1) @binding(9) var softA: texture_storage_2d<rgba16float, write>;
@group(1) @binding(10) var shinyA: texture_storage_2d<rgba16float, write>;
@group(1) @binding(11) var sumsA: texture_storage_2d<rgba16float, write>;
struct Found { soft: vec4f, shiny: vec4f, sums: vec4f, w: f32 }
fn find(at: vec3f, spot: vec3f, n: vec3f, tag: u32, slack: f32) -> Found {
  var f = Found(vec4f(0.0), vec4f(0.0), vec4f(0.0), 0.0); let c = F.pvp * vec4f(at, 1.0); if (c.w <= 0.0) { return f; }
  let uv = (c.xy / c.w * vec2f(0.5, -0.5) + 0.5) * F.light.xy - 0.5; let b = floor(uv); let r = uv - b;
  for (var i = 0; i < 4; i++) {
    let o = vec2f(f32(i & 1), f32(i >> 1)); let q = b + o; if (any(q < vec2f(0.0)) || any(q >= F.light.xy)) { continue; } let qi = vec2i(q); let g = textureLoad(pos0, qi, 0); let m = textureLoad(nor0, qi, 0);
    if ((u32(g.w) >> 2u) != (tag >> 2u) || abs(dot(g.xyz - spot, n)) > slack || distance(g.xyz, spot) > slack * 6.0 || dot(unoct(m.xy), n) < 0.7) { continue; }
    let w = mix(1.0 - r.x, r.x, o.x) * mix(1.0 - r.y, r.y, o.y) + 0.001; f.soft += textureLoad(soft0, qi, 0) * w; f.shiny += textureLoad(shiny0, qi, 0) * w; f.sums += textureLoad(sums0, qi, 0) * w; f.w += w;
  }
  if (f.w > 0.02) { f.soft /= f.w; f.shiny /= f.w; f.sums /= f.w; } else { f.w = 0.0; } return f;
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(F.light.xy))) { return; } let g = textureLoad(lpos, id.xy, 0); let m = textureLoad(lnor, id.xy, 0); let now = textureLoad(soft, id.xy, 0); let glint = textureLoad(shiny, id.xy, 0); let tag = u32(g.w); let kind = tag & 3u;
  if (kind == 0u || (kind == 3u && m.z > 0.3)) { textureStore(softA, id.xy, vec4f(0.0)); textureStore(shinyA, id.xy, vec4f(0.0)); textureStore(sumsA, id.xy, vec4f(0.0)); return; }
  let far = distance(g.xyz, F.eye.xyz); let n = unoct(m.xy); let old = before(g.xyz, tag); let slack = 0.012 + far * F.cfg.x * (F.size.x / F.light.x) * 2.5; var a = Found(vec4f(0.0), vec4f(0.0), vec4f(0.0), 0.0); var b = a;
  if (F.was.w < 0.5) { a = find(old, old, n, tag, slack); b = a; if (m.z < 0.3 && glint.a > 0.0) { let v = normalize(g.xyz - F.eye.xyz); let c = find(old + v * glint.a * (1.0 - m.z * 2.0), old, n, tag, slack * 40.0); if (c.w > 0.0) { b = c; } } }
  let most = F.up.w; let na = select(0.0, min(a.sums.x, most), a.w > 0.0) + 1.0; let nb = select(0.0, min(b.sums.w, select(most, min(most, 14.0 + most * 0.5), m.z < 0.3)), b.w > 0.0) + 1.0;
  let y = lum(now.rgb); let k = 1.0 / na; let c = mix(a.soft.rgb, now.rgb, k); let m1 = mix(a.sums.y, y, k); let m2 = mix(a.sums.z, y * y, k); let s = mix(b.shiny.rgb, glint.rgb, 1.0 / nb);
  var spread = max(0.0, m2 - m1 * m1); if (na < 5.0) { var x1 = 0.0; var x2 = 0.0; var w = 0.0; for (var j = -2; j <= 2; j++) { for (var i = -2; i <= 2; i++) { let q = clamp(vec2i(id.xy) + vec2i(i, j), vec2i(0), vec2i(F.light.xy) - 1); let l = lum(textureLoad(soft, q, 0).rgb); x1 += l; x2 += l * l; w += 1.0; } } spread = max(spread, x2 / w - (x1 / w) * (x1 / w)); }
  textureStore(softA, id.xy, vec4f(c, spread / na)); textureStore(shinyA, id.xy, vec4f(s, glint.a)); textureStore(sumsA, id.xy, vec4f(na, m1, m2, nb));
}`;

// Smooth it along each surface, wider every round
export const SMOOTH = FRAME + /* wgsl */`
@group(1) @binding(0) var lpos: texture_2d<f32>;
@group(1) @binding(1) var lnor: texture_2d<f32>;
@group(1) @binding(2) var soft: texture_2d<f32>;
@group(1) @binding(3) var shiny: texture_2d<f32>;
@group(1) @binding(4) var sums: texture_2d<f32>;
@group(1) @binding(5) var softB: texture_storage_2d<rgba16float, write>;
@group(1) @binding(6) var shinyB: texture_storage_2d<rgba16float, write>;
@group(1) @binding(7) var<uniform> wide: vec4f;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let top = vec2i(F.light.xy); let at = vec2i(id.xy); if (any(at >= top)) { return; } let g = textureLoad(lpos, at, 0); let m = textureLoad(lnor, at, 0); let c = textureLoad(soft, at, 0); let s = textureLoad(shiny, at, 0); let kind = u32(g.w) & 3u;
  if (kind == 0u || (kind == 3u && m.z > 0.3)) { textureStore(softB, at, c); textureStore(shinyB, at, s); return; }
  let n = unoct(m.xy); let step = i32(wide.x); let far = distance(g.xyz, F.eye.xyz); let px = far * F.cfg.x * F.size.x / F.light.x; let kept = textureLoad(sums, at, 0); let l = lum(c.rgb); let ls = lum(s.rgb); let sig = 3.5 * sqrt(max(c.a, 0.0)) + 0.012 * l + 0.0004;
  // A clear reflection is smoothed less, and less still once it has settled
  let blur = clamp(m.z * m.z * 90.0, 0.35, 40.0) / (1.0 + kept.w * 0.04); var a = vec4f(c.rgb, c.a) * 0.25; var wa = 0.25; var b = s.rgb * 0.25; var wb = 0.25;
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    if (i == 0 && j == 0) { continue; } let q = at + vec2i(i, j) * step; if (any(q < vec2i(0)) || any(q >= top)) { continue; } let gq = textureLoad(lpos, q, 0); let mq = textureLoad(lnor, q, 0); let kq = u32(gq.w) & 3u; if (kq == 0u || (kq == 3u) != (kind == 3u)) { continue; }
    let k = select(0.125, 0.0625, i != 0 && j != 0); let nn = max(0.0, dot(n, unoct(mq.xy))); let e = k * pow(nn, 48.0) * exp(-abs(dot(n, gq.xyz - g.xyz)) / (px * f32(step) * 0.6 + 0.002)); let cq = textureLoad(soft, q, 0); let sq = textureLoad(shiny, q, 0);
    let w = e * exp(-abs(lum(cq.rgb) - l) / sig); a += vec4f(cq.rgb * w, cq.a * w * w); wa += w; let r = length(vec2f(f32(i), f32(j)) * f32(step)); let u = e * exp(-r * r / (blur * blur)) * exp(-abs(mq.z - m.z) * 12.0) * exp(-abs(lum(sq.rgb) - ls) / (0.35 * ls + 0.15)); b += sq.rgb * u; wb += u;
  } }
  textureStore(softB, at, vec4f(a.rgb / wa, a.a / (wa * wa))); textureStore(shinyB, at, vec4f(b / wb, s.a));
}`;

// Put light and surfaces together, then steady the edges with the frames before
export const JOIN = FRAME + /* wgsl */`
@group(1) @binding(0) var gpos: texture_2d<f32>;
@group(1) @binding(1) var gnor: texture_2d<f32>;
@group(1) @binding(2) var gcol: texture_2d<f32>;
@group(1) @binding(3) var lpos: texture_2d<f32>;
@group(1) @binding(4) var lnor: texture_2d<f32>;
@group(1) @binding(5) var soft: texture_2d<f32>;
@group(1) @binding(6) var shiny: texture_2d<f32>;
@group(1) @binding(7) var out: texture_storage_2d<rgba16float, write>;
fn blend(rough: f32, nv: f32, f0: vec3f) -> vec3f { let r = rough * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04); let a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; let ab = vec2f(-1.04, 1.04) * a + r.zw; return f0 * ab.x + ab.y; }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(F.size.xy))) { return; } let g = textureLoad(gpos, id.xy, 0); let c = textureLoad(gcol, id.xy, 0); let kind = u32(g.w) & 3u; if (kind == 0u || (kind == 3u && c.a > 0.3)) { textureStore(out, id.xy, vec4f(c.rgb, 1.0)); return; }
  let gn = textureLoad(gnor, id.xy, 0); let n = unoct(gn.xy); let b = unoct(gn.zw); let far = distance(g.xyz, F.eye.xyz); let px = far * F.cfg.x * F.size.x / F.light.x; let at = (vec2f(id.xy) + 0.5) * F.light.xy / F.size.xy - 0.5; let f = floor(at + 0.5); let r = at - f;
  var e = vec3f(0.0); var s = vec3f(0.0); var w = 0.0;
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    let o = vec2f(f32(i), f32(j)); let q = clamp(vec2i(f + o), vec2i(0), vec2i(F.light.xy) - 1); let p = textureLoad(lpos, q, 0); let kq = u32(p.w) & 3u; if (kq == 0u || (kq == 3u) != (kind == 3u)) { continue; } let away = abs(o - r); let k = max(0.0, 1.6 - away.x) * max(0.0, 1.6 - away.y); let nq = unoct(textureLoad(lnor, q, 0).xy);
    let u = k * k * (pow(max(0.0, dot(n, nq)), 24.0) * exp(-abs(dot(n, p.xyz - g.xyz)) / (px * 0.5 + 0.002)) + 1e-5) * select(0.02, 1.0, u32(p.w) / 4u == u32(g.w) / 4u); e += textureLoad(soft, q, 0).rgb * u; s += textureLoad(shiny, q, 0).rgb * u; w += u;
  } }
  if (w > 0.0) { e /= w; s /= w; } let v = normalize(F.eye.xyz - g.xyz); if (kind == 3u) { textureStore(out, id.xy, vec4f(c.rgb + s * blend(c.a, max(0.02, dot(n, v)), vec3f(0.05)), 1.0)); return; } let to = normalize(F.main.xyz - g.xyz); e *= (0.45 + 0.55 * max(0.0, dot(b, to))) / (0.45 + 0.55 * max(0.0, dot(n, to)));      // the grain, which the smoothing took out
  let metal = select(0.0, 0.85, kind == 2u); let f0 = mix(vec3f(0.04), c.rgb, metal); textureStore(out, id.xy, vec4f(c.rgb * (1.0 - metal) * e + s * blend(c.a, max(0.02, dot(b, v)), f0), 1.0));
}`;

export const STEADY = FRAME + /* wgsl */`
@group(1) @binding(0) var gpos: texture_2d<f32>;
@group(1) @binding(1) var now: texture_2d<f32>;
@group(1) @binding(2) var old: texture_2d<f32>;
@group(1) @binding(3) var out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(4) var smp: sampler;
fn squash(c: vec3f) -> vec3f { let k = c / (1.0 + max(c.r, max(c.g, c.b))); return vec3f(dot(k, vec3f(0.25, 0.5, 0.25)), dot(k, vec3f(0.5, 0.0, -0.5)), dot(k, vec3f(-0.25, 0.5, -0.25))); }
fn open(y: vec3f) -> vec3f { let t = y.x - y.z; let k = max(vec3f(0.0), vec3f(t + y.y, y.x + y.z, t - y.y)); return k / max(0.02, 1.0 - max(k.r, max(k.g, k.b))); }
fn sharp(uv: vec2f) -> vec4f {
  let p = uv * F.size.xy; let c = floor(p - 0.5) + 0.5; let f = p - c; let w0 = f * (-0.5 + f * (1.0 - 0.5 * f)); let w1 = 1.0 + f * f * (-2.5 + 1.5 * f); let w2 = f * (0.5 + f * (2.0 - 1.5 * f)); let w3 = f * f * (-0.5 + 0.5 * f); let w12 = w1 + w2; let t0 = (c - 1.0) / F.size.xy; let t3 = (c + 2.0) / F.size.xy; let t12 = (c + w2 / w12) / F.size.xy;
  var s = textureSampleLevel(old, smp, vec2f(t12.x, t0.y), 0.0) * w12.x * w0.y + textureSampleLevel(old, smp, vec2f(t0.x, t12.y), 0.0) * w0.x * w12.y + textureSampleLevel(old, smp, t12, 0.0) * w12.x * w12.y + textureSampleLevel(old, smp, vec2f(t3.x, t12.y), 0.0) * w3.x * w12.y + textureSampleLevel(old, smp, vec2f(t12.x, t3.y), 0.0) * w12.x * w3.y;
  return max(vec4f(0.0), s / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y));
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(F.size.xy))) { return; } let c = textureLoad(now, id.xy, 0).rgb; if (F.was.w > 0.5) { textureStore(out, id.xy, vec4f(c, 1.0)); return; }
  var near = 1e9; var g = vec4f(0.0); var m1 = vec3f(0.0); var m2 = vec3f(0.0); let top = vec2i(F.size.xy) - 1; var lo = vec3f(9.0); var hi = vec3f(-9.0);
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) { let q = clamp(vec2i(id.xy) + vec2i(i, j), vec2i(0), top); let p = textureLoad(gpos, q, 0); let d = distance(p.xyz, F.eye.xyz); if (d < near) { near = d; g = p; } let y = squash(textureLoad(now, q, 0).rgb); m1 += y; m2 += y * y; lo = min(lo, y); hi = max(hi, y); } }
  m1 /= 9.0; let sd = sqrt(max(vec3f(0.0), m2 / 9.0 - m1 * m1)); lo = max(lo, m1 - sd * 1.4); hi = min(hi, m1 + sd * 1.4); let was = before(g.xyz, u32(g.w)); let a = F.vp * vec4f(g.xyz, 1.0); let b = F.pvp * vec4f(was, 1.0);
  let went = (b.xy / b.w - a.xy / a.w) * vec2f(0.5, -0.5); let uv = (vec2f(id.xy) + 0.5) / F.size.xy + went; let y = squash(c); if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { textureStore(out, id.xy, vec4f(c, 1.0)); return; }
  let h = sharp(uv); let n = min(h.a, select(24.0, 9.0, length(went * F.size.xy) > 0.05)); let k = clamp(squash(h.rgb), lo, hi); textureStore(out, id.xy, vec4f(open(mix(k, y, 1.0 / (n + 1.0))), n + 1.0));
}`;

// The soft glow around what's bright
export const GLOW = /* wgsl */`
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var<uniform> how: vec4f;              // 1: only what's bright, 2: add the wider one under it
@group(0) @binding(4) var under: texture_2d<f32>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(out); if (any(id.xy >= size)) { return; } let uv = (vec2f(id.xy) + 0.5) / vec2f(size);
  if (how.x > 1.5) { let px = 1.0 / vec2f(textureDimensions(under)); var c = vec3f(0.0); for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) { c += textureSampleLevel(under, smp, uv + vec2f(f32(i), f32(j)) * px, 0.0).rgb * f32((2 - abs(i)) * (2 - abs(j))); } } textureStore(out, id.xy, vec4f(textureSampleLevel(src, smp, uv, 0.0).rgb * 0.6 + c / 16.0, 1.0)); return; }
  let px = 1.0 / vec2f(textureDimensions(src)); var c = vec3f(0.0); var w = 0.0;
  for (var j = -1.5; j < 2.0; j += 1.0) { for (var i = -1.5; i < 2.0; i += 1.0) { var s = min(textureSampleLevel(src, smp, uv + vec2f(i, j) * px * how.y, 0.0).rgb, vec3f(20.0)); if (how.x > 0.5) { let l = dot(s, vec3f(0.2126, 0.7152, 0.0722)); s *= smoothstep(how.z, how.z + 0.4, l); } let k = (2.0 - abs(i)) * (2.0 - abs(j)); c += s * k; w += k; } }
  textureStore(out, id.xy, vec4f(c / w, 1.0));
}`;

// Onto the screen: the same film look as the other picture settings (three.js's ACES curve)
export const SHOW = /* wgsl */`
@group(0) @binding(0) var pic: texture_2d<f32>;
@group(0) @binding(1) var glow: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var<uniform> how: vec4f;
@group(0) @binding(4) var<uniform> film: vec4f;              // grain, and which frame
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, f32(i & 2u) * 2.0 - 1.0, 0.0, 1.0); }
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let uv = at.xy / how.zw; var c = textureSampleLevel(pic, smp, uv, 0.0).rgb + textureSampleLevel(glow, smp, uv, 0.0).rgb * how.y; if (film.x > 0.0) { c *= 1.0 + (fract(sin(dot(at.xy + film.y, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5) * film.x * 0.55; } c *= how.x / 0.6;
  c = mat3x3f(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c; c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.432951) + 0.238081);
  c = clamp(mat3x3f(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, vec3f(0.0), vec3f(1.0)); c = select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308));
  let grain = fract(52.9829189 * fract(dot(at.xy, vec2f(0.06711056, 0.00583715)))) - 0.5; return vec4f(c + grain / 255.0, 1.0);
}`;

// The camera's own touches: depth of field and motion blur, over the finished light
export const LENS = FRAME + /* wgsl */`
@group(1) @binding(0) var gpos: texture_2d<f32>;
@group(1) @binding(1) var src: texture_2d<f32>;
@group(1) @binding(2) var out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(3) var smp: sampler;
fn blur(d: f32) -> f32 { return min(F.size.y * 0.016, F.size.y * 0.022 * F.lens.x * max(0.0, abs(d - F.lens.y) / max(d, 0.1) - 0.05)); }
fn dice(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(F.size.xy))) { return; } let at = (vec2f(id.xy) + 0.5) / F.size.xy; var c = min(textureLoad(src, id.xy, 0).rgb, vec3f(40.0)); let g = textureLoad(gpos, id.xy, 0); let d0 = distance(g.xyz, F.eye.xyz); let r0 = blur(d0); var went = vec2f(0.0);
  if (F.lens.z > 0.0 && F.was.w < 0.5) { let a = F.vp * vec4f(g.xyz, 1.0); let q = F.pvp * vec4f(before(g.xyz, u32(g.w)), 1.0); if (q.w > 0.0) { went = (a.xy / a.w - q.xy / q.w) * vec2f(0.5, -0.5) * F.lens.z; let l = length(went); if (l > 0.045) { went *= 0.045 / l; } if (l * F.size.y < 0.75) { went = vec2f(0.0); } } }
  let most = select(0.0, F.size.y * 0.016, F.lens.x > 0.0);
  if (most > 0.0 || dot(went, went) > 0.0) {
    let turn = (dice(vec2f(id.xy)) - 0.5) * 0.35; var sum = c; var n = 1.0; let slip = dice(vec2f(id.xy) + 31.7);
    for (var i = 0; i < 48; i++) {
      let f = (f32(i) + 0.5) / 48.0; let r = sqrt(f) * most; let a = f32(i) * 2.3999632 + turn; let uv = at + vec2f(cos(a), sin(a)) * r / F.size.xy + went * (fract(f32(i) * 0.618034 + slip) - 0.5); if (any(uv < vec2f(0.0)) || any(uv >= vec2f(1.0))) { continue; }
      let s = min(textureSampleLevel(src, smp, uv, 0.0).rgb, vec3f(12.0)); var w = 1.0; if (most > 0.0) { let d = distance(textureLoad(gpos, vec2i(uv * F.size.xy), 0).xyz, F.eye.xyz); var b = blur(d); if (d > d0) { b = min(b, r0 * 2.0); } w = smoothstep(r - 1.0, r + 1.0, b + 0.5); } sum += mix(sum / n, s, w); n += 1.0;
    }
    c = sum / n;
  }
  textureStore(out, id.xy, vec4f(c, 1.0));
}`;
