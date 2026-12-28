// hero.js — the water on the homepage.
//
// LiquidFun (liquidfun.js) does the physics. Drawing is a small WebGL program
// of our own: every particle is a soft dot, and wherever the dots add up to
// enough, it's water. Without WebGL the same thing is drawn on a plain canvas,
// and if the physics can't load at all the page still has its heading, links
// and a printed band of water (.no-sim in styles/home.css).
//
//   [data-solid]     text the water runs into (its real letter shapes)
//   .float           links that bob on the water; you can throw them
//   [data-jelly] [data-clear] [data-gravity]   the controls
//
// Hold down anywhere that isn't a jelly and swipe to slice them (hands, slice); press on a jelly to
// drag it. On a phone only a steep swipe up that isn't aimed at a jelly scrolls the page (slices).
(function () {
  const hero = document.querySelector('.hero');
  const canvas = hero && hero.querySelector('.hero-water');
  if (!canvas) return;
  const src = new URL('../liquidfun.js', document.currentScript.src).href;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  const TALL = 10;               // the hero is always 10 world units tall
  const G = 9.8;
  const STEP = 1 / 60;
  const JELLY = 200;             // alpha byte that marks jelly particles
  // 朱 vermilion, 山吹 yellow rose, 若竹 young bamboo, 藤 wisteria, 桜 cherry
  const JELLIES = [[214, 76, 48], [224, 164, 52], [92, 168, 122], [142, 124, 190], [228, 150, 166]];
  // The water's colours come from the page's theme (--water, --water-top, --water-foam)
  let tint = null;
  function dye() {
    const cs = getComputedStyle(document.documentElement);
    const v = (n, or) => { const m = /^#([0-9a-f]{6})$/i.exec(cs.getPropertyValue(n).trim()); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : or; };
    tint = { deep: v('--water', [23, 62, 99]), top: v('--water-top', [66, 124, 163]), foam: v('--water-foam', [214, 228, 230]) };
  }
  const theme = () => { if (!tint) dye(); return tint; };
  const LETTER = 2;              // water and jellies land on the letters; the links fall past them

  let W = 16, S = 80, R = 0.08, world, system, ground, lid = null, walls = [], chutes = [], floats = [], jellies = [];
  let raf = 0, last = 0, acc = 0, onScreen = true, still = 0, steps = 0, epoch = 0, size = '';
  const mouse = { x: 0, y: 0, vx: 0, vy: 0, t: 0, on: false };
  let held = null;               // { joint } or { group, ox, oy }
  let blade = null, swipes = []; // the pointer while it's slicing, and where it's been since the last step

  const sx = (x) => (x + W / 2) * S;
  const sy = (y) => (TALL - y) * S;
  const at = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / S - W / 2, y: TALL - (e.clientY - r.top) / S }; };

  // ------------------------------------------------------------- drawing
  const draw = makeGL() || make2D();

  function makeGL() {
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) return null;
    const prog = (vs, fs) => {
      const p = gl.createProgram();
      [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([t, s]) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); });
      gl.bindAttribLocation(p, 0, 'p'); gl.bindAttribLocation(p, 1, 'c');
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
      return { p, u };
    };
    let dots, ink;
    try {
      dots = prog(
        'attribute vec2 p;attribute vec4 c;uniform vec2 half_;uniform float size;varying vec4 v;void main(){gl_Position=vec4(p.x/half_.x,p.y/half_.y-1.,0.,1.);gl_PointSize=size;v=c;}',
        'precision mediump float;varying vec4 v;void main(){float d=length(gl_PointCoord-.5)*2.;float a=max(0.,1.-d*d);a=a*a*.62;gl_FragColor=vec4(v.rgb*a,a);}');
      ink = prog(
        'attribute vec2 p;varying vec2 uv;void main(){uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}',
        `precision mediump float;varying vec2 uv;uniform sampler2D field;uniform vec2 px;uniform vec3 deep,top,foam;uniform float jelly;
        void main(){vec4 t=texture2D(field,uv);float e=smoothstep(.44,.54,t.a);if(e<=0.)discard;vec3 c;
          if(jelly>.5){c=t.rgb/max(t.a,.01);
            vec2 g=vec2(texture2D(field,uv+vec2(px.x,0.)).a-texture2D(field,uv-vec2(px.x,0.)).a,texture2D(field,uv+vec2(0.,px.y)).a-texture2D(field,uv-vec2(0.,px.y)).a);
            float l=dot(g,vec2(.6,-.8));
            c=mix(c,vec3(1.),smoothstep(.07,.12,l)*.55);c*=1.-smoothstep(.07,.12,-l)*.22;
          }else{
            c=mix(deep,top,smoothstep(.02,.34,uv.y));
            float f=t.r/max(t.a,.01);
            c=mix(c,foam,max(1.-smoothstep(.68,.76,t.a),smoothstep(.42,.56,f)*.62));
            c=mix(deep,c,smoothstep(.54,.6,t.a));   // the printed line around it
          }
          gl_FragColor=vec4(c*e,e);}`);
    } catch (err) { console.warn('Water shader failed:', err); return null; }
    const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const pb = gl.createBuffer(), cb = gl.createBuffer(), tex = gl.createTexture(), fb = gl.createFramebuffer();
    let fw = 0, fh = 0, lost = false;
    canvas.addEventListener('webglcontextlost', () => { lost = true; hero.classList.add('no-sim'); hero.classList.remove('is-live'); });
    return {
      size(w, h) {
        const d = Math.min(devicePixelRatio || 1, 2);
        canvas.width = Math.round(w * d); canvas.height = Math.round(h * d);
        fw = Math.round(canvas.width / 2); fh = Math.round(canvas.height / 2);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, fw, fh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      },
      frame(water, jelly) {
        if (lost) return;
        const t = theme(), f3 = (a) => a.map((v) => v / 255);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.clearColor(0, 0, 0, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clear(gl.COLOR_BUFFER_BIT);
        [water, jelly].forEach((s, i) => {
          if (!s.n) return;
          gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, fw, fh); gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(dots.p); gl.uniform2f(dots.u.half_, W / 2, TALL / 2); gl.uniform1f(dots.u.size, R * 5.4 * fh / TALL);
          gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
          gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, s.p.subarray(0, s.n * 2), gl.DYNAMIC_DRAW); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, cb); gl.bufferData(gl.ARRAY_BUFFER, s.c.subarray(0, s.n * 4), gl.DYNAMIC_DRAW); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0);
          gl.drawArrays(gl.POINTS, 0, s.n);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
          gl.useProgram(ink.p); gl.disableVertexAttribArray(1);
          gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
          gl.uniform1i(ink.u.field, 0); gl.uniform2f(ink.u.px, 2 / fw, 2 / fh); gl.uniform1f(ink.u.jelly, i);
          gl.uniform3fv(ink.u.deep, f3(t.deep)); gl.uniform3fv(ink.u.top, f3(t.top)); gl.uniform3fv(ink.u.foam, f3(t.foam));
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        });
      },
    };
  }

  // No WebGL: add the dots up on a small canvas and cut the shape out by hand
  function make2D() {
    const out = canvas.getContext('2d');
    if (!out) return null;
    const lo = document.createElement('canvas'), g = lo.getContext('2d', { willReadFrequently: true });
    const cut = document.createElement('canvas'), c2 = cut.getContext('2d');
    const K = 2;
    const sprite = (rgb, r) => {
      const c = document.createElement('canvas'); c.width = c.height = r * 2;
      const x = c.getContext('2d'), gr = x.createRadialGradient(r, r, 0, r, r, r);
      [[0, 0.62], [0.35, 0.48], [0.6, 0.25], [0.8, 0.08], [1, 0]].forEach(([s, a]) => gr.addColorStop(s, `rgba(${rgb},${a})`));
      x.fillStyle = gr; x.fillRect(0, 0, r * 2, r * 2);
      return c;
    };
    return {
      size(w, h) { canvas.width = Math.round(w); canvas.height = Math.round(h); lo.width = cut.width = Math.ceil(w / K); lo.height = cut.height = Math.ceil(h / K); },
      frame(water, jelly) {
        const t = theme(), w = lo.width, h = lo.height, r = Math.max(2, Math.round(R * 2.7 * S / K)), sprites = {};
        out.clearRect(0, 0, canvas.width, canvas.height);
        [water, jelly].forEach((s, isJelly) => {
          if (!s.n) return;
          g.clearRect(0, 0, w, h);
          for (let i = 0; i < s.n; i++) {
            const key = isJelly ? `${s.c[i * 4]},${s.c[i * 4 + 1]},${s.c[i * 4 + 2]}` : (s.c[i * 4] > 110 ? '255,0,0' : '0,0,0');
            g.drawImage(sprites[key] || (sprites[key] = sprite(key, r)), (s.p[i * 2] + W / 2) * S / K - r, (TALL - s.p[i * 2 + 1]) * S / K - r);
          }
          const im = g.getImageData(0, 0, w, h), d = im.data;
          for (let i = 0, y = 0; y < h; y++) {
            const m = Math.max(0, Math.min(1, ((1 - y / h) - 0.02) / 0.32));
            for (let x = 0; x < w; x++, i += 4) {
              const a = d[i + 3];
              if (a < 110) { d[i + 3] = 0; continue; }
              if (!isJelly) { const line = a < 146, f = a < 184 ? 1 : d[i] > 120 ? 0.6 : 0; for (let k = 0; k < 3; k++) { const c = t.deep[k] + (t.top[k] - t.deep[k]) * m; d[i + k] = line ? t.deep[k] : c + (t.foam[k] - c) * f; } }
              d[i + 3] = Math.min(255, (a - 110) * 8);
            }
          }
          c2.putImageData(im, 0, 0);
          out.imageSmoothingEnabled = true;
          out.drawImage(cut, 0, 0, w * K, h * K);
        });
      },
    };
  }

  // ------------------------------------------------------------- the blade
  // Its own canvas over everything, only drawn on while there's a swipe or juice in the air
  const edge = (() => {
    const c = document.createElement('canvas'), g = c.getContext('2d'); c.className = 'hero-blade'; c.setAttribute('aria-hidden', 'true');
    hero.append(c);
    const LIFE = 190;            // how long a bit of the trail lasts, ms
    let trail = [], drops = [], frame = 0, before = 0, d = 1, w = 0, h = 0, wide = 17;
    const rgb = (a, o = 1) => `rgba(${a.map(Math.round).join(',')},${o})`;
    const go = () => { if (!frame) { before = 0; frame = requestAnimationFrame(run); } };
    // A smooth line through the last few points, the same distance apart
    function path(now) {
      trail = trail.filter((p) => now - p.t < LIFE);
      const pts = [];
      for (let i = 0; i < trail.length - 1; i++) {
        const a = trail[Math.max(0, i - 1)], b = trail[i], e = trail[i + 1], f = trail[Math.min(trail.length - 1, i + 2)], n = Math.max(1, Math.ceil(Math.hypot(e.x - b.x, e.y - b.y) / 6));
        for (let k = 0; k < n; k++) { const t = k / n, t2 = t * t, t3 = t2 * t, q = (m) => 0.5 * (2 * b[m] + (e[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * e[m] - f[m]) * t2 + (3 * b[m] - a[m] - 3 * e[m] + f[m]) * t3); pts.push([q('x'), q('y')]); }
      }
      if (trail.length) { const l = trail[trail.length - 1]; pts.push([l.x, l.y]); }
      return pts;
    }
    // Thin at the tail, widest near the hand, and a point at the front
    function sword(pts, width) {
      const n = pts.length - 1, one = [], two = [];
      pts.forEach(([x, y], i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = i / n;
        const k = width / 2 * (u < 0.8 ? (u / 0.8) ** 1.15 : Math.sqrt(Math.max(0, 1 - ((u - 0.8) / 0.2) ** 2))), nx = -(b[1] - a[1]) / l * k, ny = (b[0] - a[0]) / l * k;
        one.push([x + nx, y + ny]); two.push([x - nx, y - ny]);
      });
      g.beginPath(); one.concat(two.reverse()).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
    }
    function run(now) {
      frame = 0;
      const dt = Math.min(0.04, before ? (now - before) / 1000 : 0.016), t = theme(); before = now;
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
      drops = drops.filter((p) => (p.life -= dt) > 0);
      drops.forEach((p) => {
        p.vy += 1500 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        const k = Math.min(1, p.life / p.of * 1.8), v = Math.min(1.5, 1 + Math.hypot(p.vx, p.vy) / 1600);
        g.save(); g.translate(p.x, p.y); g.rotate(Math.atan2(p.vy, p.vx)); g.fillStyle = rgb(p.c); g.beginPath(); g.ellipse(0, 0, p.r * k * v, p.r * k / Math.sqrt(v), 0, 0, Math.PI * 2); g.fill(); g.restore();
      });
      const pts = path(now);
      let long = 0; for (let i = 1; i < pts.length; i++) long += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (long > 10) {
        const size = wide * Math.min(1, 0.35 + long / 160), [tx, ty] = pts[0], [hx, hy] = pts[pts.length - 1];
        g.save(); g.shadowColor = rgb(t.top, 0.75); g.shadowBlur = 16 * d; g.fillStyle = rgb(t.deep); sword(pts, size); g.fill(); g.restore();
        const steel = g.createLinearGradient(tx, ty, hx, hy); steel.addColorStop(0, rgb(t.foam, 0.4)); steel.addColorStop(0.45, rgb(t.foam)); steel.addColorStop(0.8, '#fff');
        g.fillStyle = steel; sword(pts, size - Math.min(4.5, size * 0.4)); g.fill();
      }
      // Held still: a glint, so there's something to aim with while the cursor's hidden
      if (blade && blade.on) {
        const a = 1 - Math.min(1, long / 40), z = wide * 0.85 * a, x = blade.x, y = blade.y;
        if (z > 1) { g.beginPath(); for (let i = 0; i < 8; i++) { const q = i * Math.PI / 4, m = i % 2 ? z * 0.3 : z; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(q) * m, y + Math.sin(q) * m); } g.closePath(); g.fillStyle = '#fff'; g.strokeStyle = rgb(t.deep); g.lineWidth = 1.6; g.lineJoin = 'round'; g.shadowColor = rgb(t.top, 0.7); g.shadowBlur = 10 * d; g.stroke(); g.shadowBlur = 0; g.fill(); }
      }
      if (trail.length || drops.length || (blade && blade.on)) frame = requestAnimationFrame(run);
      else g.clearRect(0, 0, w, h);
    }
    return {
      size(W_, H_) { d = Math.min(devicePixelRatio || 1, 2); w = W_; h = H_; c.width = Math.round(w * d); c.height = Math.round(h * d); trail = []; drops = []; },
      start(touch) { wide = touch ? 20 : 17; trail = []; go(); },
      add(x, y, t) { trail.push({ x, y, t }); go(); },
      // Which way it's going: from a little way back, so a shaky hand doesn't matter
      way() { const l = trail[trail.length - 1]; for (let i = trail.length - 2; i >= 0; i--) { const x = l.x - trail[i].x, y = l.y - trail[i].y, n = Math.hypot(x, y); if (n > 14 || (!i && n > 3)) return [x / n, y / n]; } return null; },
      juice(x, y, dx, dy, colour, n) {
        if (calm.matches) return;
        for (let i = 0; i < n; i++) {
          const side = i % 2 ? 1 : -1, out = 40 + Math.random() ** 1.5 * 420, on = -60 + Math.random() * 520, life = 0.4 + Math.random() * 0.45, back = (Math.random() - 0.5) * 0.9;
          drops.push({ x: sx(x + dx * back), y: sy(y + dy * back), vx: dx * on - dy * side * out, vy: -(dy * on + dx * side * out) - 90, r: (1.8 + Math.random() ** 2 * 8) * (W > 11 ? 1.15 : 1), c: colour.map((v) => v + (255 - v) * (i % 3 ? 0 : 0.35)), life, of: life });
        }
        go();
      },
    };
  })();

  // ------------------------------------------------------------- the world
  const box = (body, x0, y0, x1, y1, letter) => {
    // Box2D swaps shapes thinner than 0.05 for a 2×2 box at the origin: keep strokes above that
    const s = new b2PolygonShape();
    s.SetAsBoxXYCenterAngle(Math.max(0.035, (x1 - x0) / 2), Math.max(0.035, (y1 - y0) / 2), new b2Vec2((x0 + x1) / 2, (y0 + y1) / 2), 0);
    const d = new b2FixtureDef(); d.shape = s; d.density = 0;
    if (letter) d.filter.categoryBits = LETTER;
    return body.CreateFixtureFromDef(d);
  };

  // Read the shapes of the letters off the page and build them out of small boxes
  function letters(body) {
    const cr = canvas.getBoundingClientRect(), cell = Math.max(3, Math.round(S * 0.045));
    hero.querySelectorAll('[data-solid]').forEach((el) => {
      const b = el.getBoundingClientRect();
      if (!b.width) return;
      const c = document.createElement('canvas');
      c.width = Math.ceil(b.width / cell) + 2; c.height = Math.ceil(b.height / cell) + 2;
      const x = c.getContext('2d', { willReadFrequently: true }), cs = getComputedStyle(el);
      x.scale(1 / cell, 1 / cell);
      x.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const up = x.measureText('J').fontBoundingBoxAscent, range = document.createRange();
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        for (let i = 0; i < n.length; i++) {
          range.setStart(n, i); range.setEnd(n, i + 1);
          const r = range.getClientRects()[0];
          if (r && r.width) x.fillText(n.data[i], r.left - b.left, r.top - b.top + up);
        }
      }
      const px = x.getImageData(0, 0, c.width, c.height).data, open = new Map();
      const put = (k, y1) => { const [x0, x1] = k.split(',').map(Number), y0 = open.get(k); open.delete(k);
        const L = (b.left - cr.left) / S - W / 2, T = TALL - (b.top - cr.top) / S, u = cell / S;
        walls.push({ f: box(body, L + x0 * u, T - y1 * u, L + x1 * u, T - y0 * u, true), x0: L + x0 * u, x1: L + x1 * u, y0: T - y1 * u, open: 0 }); };
      for (let y = 0; y <= c.height; y++) {
        const runs = new Set();
        for (let i = 0, from = -1; y < c.height && i <= c.width; i++) {
          const on = i < c.width && px[(y * c.width + i) * 4 + 3] > 110;
          if (on && from < 0) from = i;
          if (!on && from >= 0) { runs.add(`${from},${i}`); from = -1; }
        }
        [...open.keys()].forEach((k) => { if (!runs.has(k)) put(k, y); });
        runs.forEach((k) => { if (!open.has(k)) open.set(k, y); });
      }
    });
  }

  // Things that happen after so many physics steps, so a slow phone sees them in the same order
  let todo = [];
  const after = (n, run) => { if (n) todo.push({ n, run }); else run(); };

  function pour(x, y, hw, hh, vy) {
    const s = new b2PolygonShape(); s.SetAsBoxXYCenterAngle(hw, hh, new b2Vec2(x, y), 0);
    const g = new b2ParticleGroupDef(); g.shape = s; g.color.Set(0, 0, 0, 255); g.linearVelocity.Set(0, vy);
    system.CreateParticleGroup(g);
  }

  function clearWorld() {
    if (!world) return;
    while (world.joints.length) world.DestroyJoint(world.joints[0]);
    while (world.particleSystems.length) world.DestroyParticleSystem(world.particleSystems[0]);
    while (world.bodies.length) world.DestroyBody(world.bodies[0]);
    held = null; jellies = []; walls = []; chutes = []; swipes = []; lid = null;
  }

  function build(first) {
    const w = hero.clientWidth, h = hero.clientHeight, era = ++epoch;
    size = `${w}x${h}`;
    steps = 0; todo = [];
    clearWorld();
    S = h / TALL; W = w / S; R = W > 11 ? 0.084 : 0.07;
    canvas.style.height = `${h}px`;
    draw.size(w, h); edge.size(w, h);
    if (!world) window.world = world = new b2World(new b2Vec2(0, -G));      // liquidfun.js looks the global up by name
    setGravity();
    ground = world.CreateBody(new b2BodyDef());
    box(ground, -W, -1.2, W, -0.14);
    box(ground, -W / 2 - 1.1, -1, -W / 2 - 0.1, 24);
    box(ground, W / 2 + 0.1, -1, W / 2 + 1.1, 24);
    letters(ground);
    const psd = new b2ParticleSystemDef(); psd.radius = R; psd.dampingStrength = 0.35;
    system = world.CreateParticleSystem(psd);

    const level = W > 11 ? 2.35 : 2.05, still_ = calm.matches || !first;
    const mid = Math.min(0, -W / 2 + W * 0.36);
    if (still_) pour(0, level / 2, W / 2 - 0.1, level / 2, 0);
    else { const hw = W * 0.17; pour(mid, TALL + 0.6 + level * W / (4 * hw), hw, level * W / (4 * hw), -3); }

    const r = W > 11 ? 0.66 : 0.52, links = [...hero.querySelectorAll('.float')];
    floats = [];
    links.forEach((el, i) => {
      el.classList.remove('is-in');
      el.style.width = el.style.height = `${r * 2 * S}px`;
      const add = () => {
        if (era !== epoch) return;
        const bd = new b2BodyDef(); bd.type = b2_dynamicBody;
        bd.position.Set((i + 0.5) / links.length * W * 0.8 - W * 0.4, still_ ? level + 1 : 0.8); bd.angle = (i - 1.5) * 0.3;
        const body = world.CreateBody(bd), s = new b2PolygonShape();
        for (let k = 0; k < 5; k++) { const a = Math.PI / 2 + k * Math.PI * 0.4; s.vertices.push(new b2Vec2(r * Math.cos(a), r * Math.sin(a))); }
        const fd = new b2FixtureDef(); fd.shape = s; fd.density = 0.5; fd.filter.maskBits = 0xffff & ~LETTER;
        body.CreateFixtureFromDef(fd);
        floats.push({ el, body });
        wake();
      };
      if (still_) add(); else after(150 + i * 22, add);         // they surface once the pool has filled
    });
    // Once the pour is through, close the top so the water stays in when gravity flips
    after(still_ ? 0 : 300, () => { lid = box(ground, -W, TALL + 0.1, W, TALL + 1); });
    if (!still_) { after(200, jelly); after(235, jelly); }
    wake();
  }

  // ------------------------------------------------------------- jellies
  // One jelly, or a piece of one: { g: its particles, make: fills its whole shape, ids: which of those
  // particles this piece has, in order, drop: the way down it's using, cutAt: the step it was last cut }
  const solid = (kind, q) => {
    // liquidfun.js can only fill circles and shapes with exactly four corners
    if (kind === 0) { const c = new b2CircleShape(); c.position.Set(0, 0); c.radius = 0.66 * q; return c; }
    const s = new b2PolygonShape();
    [null,
      [[-0.55, -0.55], [0.55, -0.55], [0.55, 0.55], [-0.55, 0.55]],       // block
      [[-0.24, -1.2], [0.24, -1.2], [0.24, 1.2], [-0.24, 1.2]],           // stick
      [[-0.8, -0.55], [0.8, -0.55], [0.16, 0.75], [-0.16, 0.75]],         // onigiri
      [[-0.8, -0.4], [0.8, -0.4], [0.5, 0.45], [-0.5, 0.45]],             // pudding
    ][kind].forEach(([x, y]) => s.vertices.push(new b2Vec2(x * q, y * q)));
    return s;
  };
  function mold(shape, c, x, y, angle, vy, spin, firm = 1) {
    const g = new b2ParticleGroupDef(); g.strength = firm;
    g.flags = b2_elasticParticle; g.groupFlags = b2_solidParticleGroup; g.shape = shape;
    g.position.Set(x, y); g.angle = angle; g.linearVelocity.Set(0, vy); g.angularVelocity = spin;
    g.color.Set(c[0], c[1], c[2], JELLY);
    return system.CreateParticleGroup(g);
  }

  function jelly() {
    if (!system) return;
    let all = jellies.reduce((n, j) => n + j.ids.length, 0);
    while (jellies.length && all > 1100) { const j = jellies.shift(); all -= j.ids.length; j.g.DestroyParticles(false); }
    const q = W > 11 ? 1 : 0.8, shape = solid(Math.floor(Math.random() * 5), q), c = JELLIES[Math.floor(Math.random() * JELLIES.length)];
    const x = W > 11 ? W * (0.27 + Math.random() * 0.14) : (Math.random() - 0.5) * W * 0.6, falls = !dial || Number(dial.value) > 0.08;
    // It comes in over the top edge, and the letters under it let it through (like the links), or on a
    // phone it would land inside the title and hang there
    const y = falls ? TALL + 1.1 : W > 11 ? TALL - 1.2 : TALL * 0.42;
    const g = mold(shape, c, x, y, Math.random() * 3, falls ? -4 : 0, 2);
    jellies.push({ g, shape, color: c, ids: Array.from({ length: g.GetParticleCount() }, (_, i) => i), drop: falls ? chute(x) : null, cutAt: -99 });
    const clear = hero.querySelector('[data-clear]'); if (clear) clear.hidden = false;
    wake();
  }

  // The way down: the lid, and the letters in its path, stop being solid until it's through
  function chute(x) {
    const w = 1.05 * (W > 11 ? 1.25 : 1), mine = walls.filter((k) => k.x1 > x - w && k.x0 < x + w);
    mine.forEach((k) => { if (!k.open++) k.f.SetSensor(true); });
    const c = { mine, under: mine.reduce((y, k) => Math.min(y, k.y0), TALL) - 0.12, from: steps, lid: true };
    if (lid) lid.SetSensor(true);
    chutes.push(c);
    return c;
  }
  function chuteCheck() {
    const pos = system.GetPositionBuffer(), top = new Map();
    jellies.forEach((j) => { if (!j.drop) return; const a = j.g.GetBufferIndex(); let y = top.has(j.drop) ? top.get(j.drop) : -99; for (let i = a; i < a + j.ids.length; i++) y = Math.max(y, pos[i * 2 + 1]); top.set(j.drop, y); });
    chutes = chutes.filter((c) => {
      const y = top.has(c) ? top.get(c) : -99, old = steps - c.from > 480;
      if (c.lid && (y < TALL || old)) c.lid = false;
      if (y > c.under && !old) return true;
      c.lid = false;
      c.mine.forEach((k) => { if (!--k.open) k.f.SetSensor(false); });
      jellies.forEach((j) => { if (j.drop === c) j.drop = null; });
      return false;
    });
    if (lid && !chutes.some((c) => c.lid)) lid.SetSensor(false);
  }

  // While the lid lets a jelly in, a splash can't get out
  function splashGuard() {
    if (!lid || !chutes.some((c) => c.lid)) return;
    const pos = system.GetPositionBuffer(), vel = system.GetVelocityBuffer(), col = system.GetColorBuffer();
    for (let i = 0; i < pos.length / 2; i++) if (pos[i * 2 + 1] > TALL && col[i * 4 + 3] !== JELLY) { pos[i * 2 + 1] = TALL; vel[i * 2 + 1] = Math.min(vel[i * 2 + 1], 0); }
  }

  // Cut a jelly along the line through (px, py) going (dx, dy). The physics can't split a soft body, so
  // each side is made again: the whole shape is filled somewhere out of sight (its springs remember the
  // uncut shape), the particles this side doesn't have are taken out, and the rest go where they just were.
  // Has to happen right before a step, which is when the taken-out ones really go.
  function cut(j, px, py, dx, dy) {
    const a = j.g.GetBufferIndex(), n = j.ids.length, nx = -dy, ny = dx;
    let pos = system.GetPositionBuffer(), vel = system.GetVelocityBuffer(), col = system.GetColorBuffer();
    const was = j.ids.map((id, i) => ({ id, x: pos[(a + i) * 2], y: pos[(a + i) * 2 + 1], vx: vel[(a + i) * 2], vy: vel[(a + i) * 2 + 1], c: [col[(a + i) * 4], col[(a + i) * 4 + 1], col[(a + i) * 4 + 2]] }));
    was.forEach((p) => { p.d = (p.x - px) * nx + (p.y - py) * ny; });
    const touched = Math.min(was.filter((p) => p.d > 0).length, was.filter((p) => p.d <= 0).length);
    // Off to one side, the cut moves over a little, so it's two good pieces and never a sliver
    const order = was.map((p) => p.d).sort((l, m) => l - m), shift = Math.max(order[Math.floor(n * 0.36)], Math.min(order[Math.floor(n * 0.64)], 0));
    was.forEach((p) => { p.d -= shift; });
    const sides = [was.filter((p) => p.d > 0), was.filter((p) => p.d <= 0)], bit = n < 13;
    if (!bit && touched < 3) return false;      // only a graze
    const mx = was.reduce((v, p) => v + p.x, 0) / n, my = was.reduce((v, p) => v + p.y, 0) / n;
    if (held && held.group === j.g) held = null;
    j.g.DestroyParticles(false);
    jellies.splice(jellies.indexOf(j), 1);
    play(1600);
    edge.juice(mx, my, dx, dy, j.color, bit ? 14 : 24);
    if (bit) return true;                            // too small to halve: it just bursts
    const dot = new b2CircleShape(); dot.radius = 0.02; dot.position.Set(0, 0);
    const xf = new b2Transform(); xf.SetIdentity();
    sides.forEach((side, k) => {
      const g = mold(j.shape, j.color, 0, 60, 0, 0, 0, 2.4), at0 = g.GetBufferIndex(), all = g.GetParticleCount(), mine = new Map(side.map((p) => [p.id, p]));
      pos = system.GetPositionBuffer();
      const gone = [];
      for (let i = 0; i < all; i++) if (!mine.has(i)) gone.push([pos[(at0 + i) * 2], pos[(at0 + i) * 2 + 1]]);
      gone.forEach(([x, y]) => { xf.p.Set(x, y); system.DestroyParticlesInShape(dot, xf); });
      pos = system.GetPositionBuffer(); vel = system.GetVelocityBuffer(); col = system.GetColorBuffer();
      const s = k ? -1 : 1, cx = side.reduce((v, p) => v + p.x, 0) / side.length, cy = side.reduce((v, p) => v + p.y, 0) / side.length;
      side.forEach((p) => {
        const i = at0 + p.id, spin = s * 1.9, on = k ? -1.1 : 1.9;      // one half goes with the blade, the other against it
        pos[i * 2] = p.x + nx * s * R * 0.7; pos[i * 2 + 1] = p.y + ny * s * R * 0.7;
        vel[i * 2] = p.vx + nx * s * 2.4 + dx * on - (p.y - cy) * spin; vel[i * 2 + 1] = p.vy + ny * s * 2.4 + dy * on + 1.9 + (p.x - cx) * spin;
        const f = Math.abs(p.d) < R * 1.9 ? 0.52 : 0;                 // the inside is paler
        for (let q = 0; q < 3; q++) col[i * 4 + q] = Math.round((p.c[q] + (255 - p.c[q]) * f) * (k ? 0.94 : 1));      // and a shade apart, so they read as two when they touch
        col[i * 4 + 3] = JELLY;
      });
      jellies.push({ g, shape: j.shape, color: j.color, ids: side.map((p) => p.id), drop: j.drop, cutAt: steps });
    });
    while (jellies.length > 44) { const i = jellies.reduce((m, x, k) => (x.ids.length < jellies[m].ids.length ? k : m), 0); jellies[i].g.DestroyParticles(false); jellies.splice(i, 1); }
    return true;
  }

  // Everything the blade went through, just now or a moment ago: a jelly falling into a fresh swipe counts
  function slice() {
    swipes = swipes.filter((w) => steps - w.at < 11);           // about as long as the trail shows
    const pos = system.GetPositionBuffer().slice(), hits = [];
    jellies.forEach((j) => {
      if (steps - j.cutAt < 15) return;              // the same swipe doesn't cut the halves again on its way out
      const a = j.g.GetBufferIndex(), near = (R * 1.7) ** 2;
      for (const w of swipes) {
        const lx = w.x1 - w.x0, ly = w.y1 - w.y0, len = lx * lx + ly * ly || 1e-6;
        let best = near, hx = 0, hy = 0;
        for (let i = a; i < a + j.ids.length; i++) {
          const t = Math.max(0, Math.min(1, ((pos[i * 2] - w.x0) * lx + (pos[i * 2 + 1] - w.y0) * ly) / len)), qx = w.x0 + lx * t, qy = w.y0 + ly * t, d = (pos[i * 2] - qx) ** 2 + (pos[i * 2 + 1] - qy) ** 2;
          if (d < best) { best = d; hx = qx; hy = qy; }
        }
        if (best < near) { hits.push([j, hx, hy, w]); break; }
      }
    });
    hits.forEach(([j, x, y, w]) => { if (jellies.includes(j)) cut(j, x, y, w.dx, w.dy); });      // the cut before may have crowded it out
  }

  function grab(p) {
    const pos = system.GetPositionBuffer(); let best = null, near = 0.07;
    jellies.forEach(({ g, ids }) => {
      const n = ids.length, at0 = g.GetBufferIndex(); let cx = 0, cy = 0, hit = false;
      for (let i = at0; i < at0 + n; i++) { const dx = pos[i * 2] - p.x, dy = pos[i * 2 + 1] - p.y, d = dx * dx + dy * dy; cx += pos[i * 2]; cy += pos[i * 2 + 1]; if (d < near) { near = d; hit = true; } }
      if (hit) best = { group: g, ox: p.x - cx / n, oy: p.y - cy / n };
    });
    return best;
  }

  // The spot you grabbed follows the pointer closely and the rest trails behind, so it wobbles
  function pull() {
    const g = held.group, n = g.GetParticleCount(), a = g.GetBufferIndex();
    if (!n) { held = null; return; }
    const pos = system.GetPositionBuffer(), vel = system.GetVelocityBuffer(); let cx = 0, cy = 0;
    for (let i = a; i < a + n; i++) { cx += pos[i * 2]; cy += pos[i * 2 + 1]; }
    const gx = cx / n + held.ox, gy = cy / n + held.oy;
    let vx = (mouse.x - gx) * 10, vy = (mouse.y - gy) * 10; const sp = Math.hypot(vx, vy); if (sp > 26) { vx *= 26 / sp; vy *= 26 / sp; }
    for (let i = a; i < a + n; i++) {
      const dx = pos[i * 2] - gx, dy = pos[i * 2 + 1] - gy, k = 0.25 + 0.35 * Math.max(0, 1 - (dx * dx + dy * dy) / 0.6);
      vel[i * 2] += (vx - vel[i * 2]) * k; vel[i * 2 + 1] += (vy - vel[i * 2 + 1]) * k;
    }
  }

  // Moving the pointer through the water pushes it along
  function stir() {
    const pos = system.GetPositionBuffer(), vel = system.GetVelocityBuffer(), n = pos.length, r2 = 0.75;
    for (let i = 0; i < n; i += 2) {
      const dx = pos[i] - mouse.x, dy = pos[i + 1] - mouse.y, d = dx * dx + dy * dy;
      if (d < r2) { const k = (1 - d / r2) * 0.22; vel[i] += (mouse.vx - vel[i]) * k; vel[i + 1] += (mouse.vy - vel[i + 1]) * k; }
    }
  }

  // ------------------------------------------------------------- the loop
  const sets = [{ n: 0, p: new Float32Array(16000), c: new Uint8Array(32000) }, { n: 0, p: new Float32Array(16000), c: new Uint8Array(32000) }];
  function paint() {
    const pos = system.GetPositionBuffer(), vel = system.GetVelocityBuffer(), col = system.GetColorBuffer(), n = Math.min(pos.length / 2, 8000);
    sets[0].n = sets[1].n = 0;
    let speed = 0;
    for (let i = 0; i < n; i++) {
      const isJelly = col[i * 4 + 3] === JELLY, s = sets[isJelly ? 1 : 0], k = s.n++, v = Math.hypot(vel[i * 2], vel[i * 2 + 1]);
      s.p[k * 2] = pos[i * 2]; s.p[k * 2 + 1] = pos[i * 2 + 1];
      speed += v;
      if (isJelly) { s.c[k * 4] = col[i * 4]; s.c[k * 4 + 1] = col[i * 4 + 1]; s.c[k * 4 + 2] = col[i * 4 + 2]; }
      else s.c[k * 4] = Math.max(0, Math.min(255, (v - 8) * 34));
      s.c[k * 4 + 3] = 255;
    }
    draw.frame(sets[0], sets[1]);
    floats.forEach(({ el, body }) => {
      el.classList.add('is-in');
      const p = body.GetPosition(), half = el.offsetWidth / 2;
      el.style.transform = `translate(${(sx(p.x) - half).toFixed(1)}px,${(sy(p.y) - half).toFixed(1)}px) rotate(${(-body.GetAngle()).toFixed(3)}rad)`;
    });
    return n ? speed / n : 0;
  }

  function tick(t) {
    raf = 0;
    if (!onScreen || document.hidden) { last = 0; return; }
    acc = Math.min(acc + (last ? (t - last) / 1000 : STEP), STEP * 2.5);
    last = t;
    let moved = false;
    while (acc >= STEP) {
      acc -= STEP; steps++; moved = true;
      if (todo.length) { const now = todo.filter((x) => x.n <= steps); todo = todo.filter((x) => x.n > steps); now.forEach((x) => x.run()); }
      if (chutes.length) { splashGuard(); if (steps % 4 === 0) chuteCheck(); }
      if (swipes.length) slice();
      if (held && held.group) pull();
      else if (mouse.on && Math.abs(mouse.vx) + Math.abs(mouse.vy) > 0.4) stir();
      mouse.vx *= 0.86; mouse.vy *= 0.86;
      world.Step(STEP, 6, 2);
    }
    if (moved && !(calm.matches && steps < 150)) {
      const speed = paint();
      if (!hero.classList.contains('is-live')) hero.classList.add('is-live');
      // Nothing moving and nobody touching it: stop working until someone does
      still = speed < 0.12 && !held ? still + 1 : 0;
      if ((still > 150 || (calm.matches && steps > 260)) && floats.length) { last = 0; return; }
    }
    raf = requestAnimationFrame(tick);
  }
  function wake() { still = 0; if (calm.matches && steps > 260) steps = 151; if (!raf && world) { last = 0; raf = requestAnimationFrame(tick); } }

  // ------------------------------------------------------------- hands
  const dial = hero.querySelector('[data-gravity]');
  function setGravity() {
    let v = dial ? Number(dial.value) : 1;
    if (Math.abs(v) < 0.08) v = 0;
    if (world) world.SetGravity(new b2Vec2(0, -G * v));
    floats.forEach(({ body }) => body.SetAwake(true));
    wake();
  }
  if (dial) dial.addEventListener('input', setGravity);

  function move(e) {
    const p = at(e), t = performance.now(), dt = Math.max(8, t - mouse.t) / 1000;
    if (mouse.t && dt < 0.12) { const lim = (v) => Math.max(-14, Math.min(14, v)); mouse.vx = lim((p.x - mouse.x) / dt); mouse.vy = lim((p.y - mouse.y) / dt); }
    mouse.x = p.x; mouse.y = p.y; mouse.t = t; mouse.on = true;
    if (held && held.joint) held.joint.SetTarget(new b2Vec2(p.x, p.y));
    if (held || p.y < TALL * 0.5) wake();
    if (held && held.group && !held.sure && e.pointerType === 'touch' && e.type === 'pointermove') flick(e);
    if (blade) swing(e);
  }
  // Slicing. The blade cuts while it's moving at a decent speed; slower than that it only stirs the water
  function trace(e) {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, t = performance.now();
    edge.add(x, y, t);
    const dx = x - blade.x, dy = y - blade.y, far = Math.hypot(dx, dy), way = edge.way();
    if (far > 1 && way && far / Math.max(4, e.timeStamp - blade.t) > 0.22) swipes.push({ x0: blade.x / S - W / 2, y0: TALL - blade.y / S, x1: x / S - W / 2, y1: TALL - y / S, dx: way[0], dy: -way[1], at: steps });
    blade.x = x; blade.y = y; blade.t = e.timeStamp;
  }
  function unsheathe() {
    blade.on = true; clearTimeout(blade.wait);
    hero.classList.add('is-slicing');
    edge.start(blade.touch); edge.add(blade.x, blade.y, performance.now());
    try { hero.setPointerCapture(blade.id); } catch { /* already up */ }
    wake();
  }
  // A finger: slice, or scroll the page? The browser wants to know at the very first movement, so it's
  // decided there. Up is the only way the page can go from the top, so everything else slices; and so does
  // up, if there's a jelly in the way or they're in the middle of playing.
  function slices(dx, dy) {
    if (playing || Math.abs(dx) > Math.abs(dy) * 0.7) return true;
    if (scrollY > 8) return false;
    if (dy > 0) return true;
    return blade.up = misses < 2 && aimed(dx, dy);        // two misses in a row and up scrolls again, so nobody gets stuck here
  }
  let misses = 0;
  function aimed(dx, dy) {
    if (!system) return false;
    const pos = system.GetPositionBuffer(), vel = system.GetVelocityBuffer(), n = Math.hypot(dx, dy), ux = dx / n, uy = dy / n;
    return jellies.some((j) => {
      const a = j.g.GetBufferIndex(), m = j.ids.length; let x = 0, y = 0, vx = 0, vy = 0, r = 0;
      for (let i = a; i < a + m; i++) { x += pos[i * 2] / m; y += pos[i * 2 + 1] / m; vx += vel[i * 2] / m; vy += vel[i * 2 + 1] / m; }
      for (let i = a; i < a + m; i++) r = Math.max(r, Math.hypot(pos[i * 2] - x, pos[i * 2 + 1] - y));
      return [0, 0.15].some((t) => {               // where it is, and where it's about to be
        const lx = sx(x + vx * t) - blade.x, ly = sy(y + vy * t) - blade.y, on = lx * ux + ly * uy;
        return on > 0 && on < 380 && Math.abs(lx * uy - ly * ux) < r * S + 26 + on * 0.12;
      });
    });
  }
  // For a moment after dropping or cutting one, the page stays put whichever way they swipe
  let playing = 0, until = 0;
  function play(ms) {
    until = Math.max(until, performance.now() + ms);
    hero.classList.add('is-playing');
    clearTimeout(playing);
    const check = () => { const left = until - performance.now(); if (left > 0) playing = setTimeout(check, left + 5); else { playing = 0; hero.classList.remove('is-playing'); } };
    playing = setTimeout(check, ms + 5);
  }

  function swing(e) {
    if (e.pointerId !== blade.id || !blade.on) return;
    const all = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    (all.length ? all : [e]).forEach(trace);
    wake();
  }
  // A finger's quick swipe that starts on a jelly cuts it too. Pressing first, then moving, drags it.
  function flick(e) {
    const h = held; if (Math.hypot(e.clientX - h.px, e.clientY - h.py) < 24) return;
    if (e.timeStamp - h.t > 110) { h.sure = true; return; }
    const r = canvas.getBoundingClientRect();
    held = null;
    blade = { id: h.id, x: h.px - r.left, y: h.py - r.top, px: h.px, py: h.py, t: h.t, touch: true, on: false, wait: 0 };
    unsheathe();
  }
  function sheathe() {
    if (!blade) return;
    clearTimeout(blade.wait);
    misses = blade.up && !playing ? misses + 1 : 0;
    blade = null; hero.classList.remove('is-slicing');
  }

  function release(e) {
    if (blade && (!e || e.pointerId === blade.id)) sheathe();
    if (held && held.joint) { world.DestroyJoint(held.joint); held.el.classList.remove('is-held'); }
    held = null; wake();
  }

  function hands() {
    hero.addEventListener('pointermove', move);
    hero.addEventListener('pointerleave', () => { mouse.on = false; });
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
    hero.addEventListener('pointerdown', (e) => {
      // A finger can start a swipe on a button or link too (jellies settle around them on a phone); a tap is still a tap
      const touch = e.pointerType === 'touch', on = e.target.closest('a, button');
      if (e.button || e.target.closest('input, .float') || (on && !touch)) return;
      move(e); mouse.vx = mouse.vy = 0;
      held = on ? null : grab(mouse); wake();
      if (held) { Object.assign(held, { id: e.pointerId, px: e.clientX, py: e.clientY, t: e.timeStamp }); e.preventDefault(); return; }
      if (!e.isPrimary) return;
      const r = canvas.getBoundingClientRect();
      blade = { id: e.pointerId, x: e.clientX - r.left, y: e.clientY - r.top, px: e.clientX, py: e.clientY, t: e.timeStamp, touch, on: false, wait: 0 };
      if (on) return;
      if (touch) blade.wait = setTimeout(() => { if (blade && !blade.on) unsheathe(); }, 150);      // held still: now any direction slices
      else { e.preventDefault(); unsheathe(); }
    });
    hero.addEventListener('contextmenu', (e) => { if (blade && blade.touch) e.preventDefault(); });
    // While a finger holds a jelly or a float, or is slicing, it does that and the page stays put
    hero.addEventListener('touchmove', (e) => {
      if (blade && blade.touch && !blade.on) {
        const f = e.touches[0], dx = f.clientX - blade.px, dy = f.clientY - blade.py;
        if (e.touches.length > 1 || !e.cancelable) sheathe();
        else if (Math.hypot(dx, dy) >= 3) { if (slices(dx, dy)) unsheathe(); else sheathe(); }
      }
      if ((held || (blade && blade.on)) && e.cancelable) e.preventDefault();
    }, { passive: false });

    hero.querySelectorAll('.float').forEach((el) => {
      let from = null, dragged = false;
      el.addEventListener('dragstart', (e) => e.preventDefault());
      el.addEventListener('pointerdown', (e) => {
        const f = floats.find((x) => x.el === el);
        dragged = false;
        if (e.button || !f) return;
        from = { x: e.clientX, y: e.clientY };
        move(e);
        const d = new b2MouseJointDef(); d.bodyA = ground; d.bodyB = f.body; d.target = new b2Vec2(mouse.x, mouse.y); d.maxForce = 900 * f.body.GetMass(); d.collideConnected = true;
        f.body.SetAwake(true);
        held = { joint: world.CreateJoint(d), el };
        el.classList.add('is-held');
        el.setPointerCapture(e.pointerId);
      });
      el.addEventListener('pointermove', (e) => { if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 7) dragged = true; });
      el.addEventListener('pointerup', () => { from = null; });
      el.addEventListener('click', (e) => { if (dragged) { e.preventDefault(); dragged = false; } });
    });

    const add = hero.querySelector('[data-jelly]'), clear = hero.querySelector('[data-clear]');
    if (add) add.addEventListener('click', () => { jelly(); play(2600); });
    if (clear) clear.addEventListener('click', () => { jellies.forEach((j) => j.g.DestroyParticles(false)); jellies = []; held = null; clear.hidden = true; wake(); });

    new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) wake(); }).observe(hero);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
    new MutationObserver(() => { dye(); wake(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-look', 'style'] });
    let later;
    new ResizeObserver(() => { clearTimeout(later); later = setTimeout(() => { if (`${hero.clientWidth}x${hero.clientHeight}` !== size) build(false); }, 220); }).observe(hero);
  }

  // ------------------------------------------------------------- start
  const load = () => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('liquidfun.js did not load')); document.head.append(s); });
  const fonts = document.fonts ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2500))]) : null;
  (async () => {
    try {
      if (!draw) throw new Error('no canvas');
      await Promise.all([load(), fonts]);
      build(true);
      hands();
    } catch (err) {
      console.warn('The water could not start:', err);
      cancelAnimationFrame(raf);
      hero.classList.add('no-sim');
    }
  })();
})();
