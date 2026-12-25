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

  let W = 16, S = 80, R = 0.08, world, system, ground, floats = [], jellies = [];
  let raf = 0, last = 0, acc = 0, onScreen = true, still = 0, steps = 0, epoch = 0, size = '';
  const mouse = { x: 0, y: 0, vx: 0, vy: 0, t: 0, on: false };
  let held = null;               // { joint } or { group, ox, oy }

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
        box(body, L + x0 * u, T - y1 * u, L + x1 * u, T - y0 * u, true); };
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
    held = null; jellies = [];
  }

  function build(first) {
    const w = hero.clientWidth, h = hero.clientHeight, era = ++epoch;
    size = `${w}x${h}`;
    steps = 0; todo = [];
    clearWorld();
    S = h / TALL; W = w / S; R = W > 11 ? 0.084 : 0.07;
    canvas.style.height = `${h}px`;
    draw.size(w, h);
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
    after(still_ ? 0 : 300, () => box(ground, -W, TALL + 0.1, W, TALL + 1));
    if (!still_) { after(200, jelly); after(235, jelly); }
    wake();
  }

  // ------------------------------------------------------------- jellies
  function jelly() {
    if (!system) return;
    if (jellies.length >= 14) jellies.shift().DestroyParticles(false);
    // liquidfun.js can only fill circles and shapes with exactly four corners
    const q = W > 11 ? 1 : 0.8, kind = Math.floor(Math.random() * 5);
    let s;
    if (kind === 0) { s = new b2CircleShape(); s.position.Set(0, 0); s.radius = 0.66 * q; }
    else {
      s = new b2PolygonShape();
      [null,
        [[-0.55, -0.55], [0.55, -0.55], [0.55, 0.55], [-0.55, 0.55]],       // block
        [[-0.24, -1.2], [0.24, -1.2], [0.24, 1.2], [-0.24, 1.2]],           // stick
        [[-0.8, -0.55], [0.8, -0.55], [0.16, 0.75], [-0.16, 0.75]],         // onigiri
        [[-0.8, -0.4], [0.8, -0.4], [0.5, 0.45], [-0.5, 0.45]],             // pudding
      ][kind].forEach(([x, y]) => s.vertices.push(new b2Vec2(x * q, y * q)));
    }
    const g = new b2ParticleGroupDef(), c = JELLIES[Math.floor(Math.random() * JELLIES.length)];
    g.flags = b2_elasticParticle; g.groupFlags = b2_solidParticleGroup; g.shape = s;
    g.position.Set(W > 11 ? W * (0.27 + Math.random() * 0.14) : (Math.random() - 0.5) * W * 0.6, TALL - 1.2); g.angle = Math.random() * 3; g.angularVelocity = 2;
    g.color.Set(c[0], c[1], c[2], JELLY);
    jellies.push(system.CreateParticleGroup(g));
    const clear = hero.querySelector('[data-clear]'); if (clear) clear.hidden = false;
    wake();
  }

  function grab(p) {
    const pos = system.GetPositionBuffer(); let best = null, near = 0.07;
    jellies.forEach((g) => {
      const n = g.GetParticleCount(), at0 = g.GetBufferIndex(); let cx = 0, cy = 0, hit = false;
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
  }
  function release() {
    if (held && held.joint) { world.DestroyJoint(held.joint); held.el.classList.remove('is-held'); }
    held = null; wake();
  }

  function hands() {
    hero.addEventListener('pointermove', move);
    hero.addEventListener('pointerleave', () => { mouse.on = false; });
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
    hero.addEventListener('pointerdown', (e) => {
      if (e.button || e.target.closest('a, button, input')) return;
      move(e); mouse.vx = mouse.vy = 0;
      held = grab(mouse); wake();
      if (held) e.preventDefault();
    });
    // While a finger holds a jelly or a float, it moves that, not the page
    hero.addEventListener('touchmove', (e) => { if (held && e.cancelable) e.preventDefault(); }, { passive: false });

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
    if (add) add.addEventListener('click', jelly);
    if (clear) clear.addEventListener('click', () => { jellies.forEach((g) => g.DestroyParticles(false)); jellies = []; held = null; clear.hidden = true; wake(); });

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
