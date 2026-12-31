// studio-sound.js: everything the studio plays. No recordings: the rain is shaped noise and drops, the music is written
// here and played by a small sequencer, so nobody else holds a right to any of it and there is no file to load.
// Rain comes from the window and music from the two speakers on the desk, wherever he looks and stands in first person;
// from outside the room both are a plain quiet mix. Each of the three has its own switch and volume, kept on the device.

const KEY = 'crm.sounds'; const START = { rain: { on: true, vol: 60 }, music: { on: true, vol: 50 }, fx: { on: true, vol: 70 } };
export const PARTS = [['rain', 'Rain'], ['music', 'Music'], ['fx', 'Effects']];
export const WINDOW = [-0.05, 3.9, 7.25]; export const SPEAKERS = [[5.33, 2.05, 0.7], [10.4, 2.05, 0.7]];      // where they are in the 3D room
const kept = (() => { try { const x = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; const out = { mute: Boolean(x.mute) }; Object.entries(START).forEach(([k, d]) => { const y = x[k] || {}; out[k] = { on: typeof y.on === 'boolean' ? y.on : d.on, vol: y.vol >= 0 && y.vol <= 100 ? y.vol : d.vol }; }); return out; } catch { return { mute: false, ...structuredClone(START) }; } })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* storage blocked */ } };
export const part = (id) => ({ ...kept[id] }); export const muted = () => kept.mute; export const plays = (id) => !kept.mute && kept[id].on && kept[id].vol > 0;
export const raining = () => kept.rain.on;                 // the window shows it too, also with the sound off
export const any = () => ['rain', 'music', 'fx'].some(plays);
export function setPart(id, to) { Object.assign(kept[id], to); if (to.on && kept.mute) { kept.mute = false; ['rain', 'music', 'fx'].forEach((k) => { if (k !== id) kept[k].on = false; }); } save(); if (now) now.level(); }
export function mute(on) { kept.mute = on; if (!on && !['rain', 'music', 'fx'].some((k) => kept[k].on)) ['rain', 'music', 'fx'].forEach((k) => { kept[k].on = true; }); save(); if (now) now.level(); }

// --- Noise and rain, worked out once as plain numbers ---
export const RATE = 32000; const chance = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const low = (x, hz, rate = RATE) => { const k = 1 - Math.exp((-2 * Math.PI * hz) / rate); let y = 0; for (let i = 0; i < x.length; i++) { y += (x[i] - y) * k; x[i] = y; } return x; };
const high = (x, hz) => { const k = 1 - Math.exp((-2 * Math.PI * hz) / RATE); let y = 0; for (let i = 0; i < x.length; i++) { y += (x[i] - y) * k; x[i] -= y; } return x; };
const even = (x, to) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; const k = to / Math.sqrt(s / x.length || 1); for (let i = 0; i < x.length; i++) x[i] *= k; return x; };
// Its end runs into its start, so the loop has no seam
const looped = (secs, seed, shape) => { const n = Math.round(secs * RATE); const f = Math.round(0.9 * RATE); const r = chance(seed); const x = new Float32Array(n + f * 2); for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1; shape(x); const out = x.slice(f, f + n); for (let i = 0; i < f; i++) { const k = (i / f) * (Math.PI / 2); out[i] = out[i] * Math.sin(k) + x[f + n + i] * Math.cos(k); } return out; };
// Drops on the glass and the sill: short, tuned, and round the loop's end
const drops = (x, seed, many, loud, [lo, hi], [short, long]) => { const r = chance(seed); for (let i = 0; i < many; i++) { const at = Math.floor(r() * x.length); const hz = lo * (hi / lo) ** r(); const n = Math.floor((short + (long - short) * r() ** 2) * RATE); const a = loud * (0.12 + r() ** 4); const bend = 1 + r() * 0.25; let w = 0; for (let j = 0; j < n; j++) { const k = j / n; w += (2 * Math.PI * hz * (1 + (bend - 1) * k)) / RATE; x[(at + j) % x.length] += Math.sin(w) * a * Math.exp(-6 * k) * Math.min(1, j / 6); } } return x; };
let rains = null;
export function makeRain() {
  return rains ||= {
    far: [11, 12].map((s) => even(looped(11.3, s, (x) => low(low(high(x, 90), 620), 1500)), 0.06)),
    hiss: even(looped(9.7, 21, (x) => low(high(x, 900), 5200)), 0.05),
    pat: drops(new Float32Array(Math.round(7.9 * RATE)), 31, 900, 0.1, [1500, 6200], [0.004, 0.022]),
    sill: drops(new Float32Array(Math.round(12.7 * RATE)), 41, 46, 0.24, [380, 1300], [0.03, 0.09]),
  };
}
const buffer = (ctx, ...sides) => { const b = ctx.createBuffer(sides.length, sides[0].length, RATE); sides.forEach((s, i) => b.copyToChannel(s, i)); return b; };
const gain = (ctx, v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
const filter = (ctx, type, hz, to, q = 0.5) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q; if (to) f.connect(to); return f; };
const loop = (ctx, b, v, to, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; s.connect(gain(ctx, v, to)); s.start(0, Math.min(1, b.duration / 3)); return s; };

// The rain: `all` is what falls round the house, `glass` what hits this window
export function openRain(ctx, all, glass) {
  const r = makeRain(); const on = [loop(ctx, buffer(ctx, ...r.far), 1, all), loop(ctx, buffer(ctx, r.hiss), 0.9, glass), loop(ctx, buffer(ctx, r.pat), 0.85, glass), loop(ctx, buffer(ctx, r.pat), 0.45, glass, 0.77), loop(ctx, buffer(ctx, r.sill), 0.8, glass)];
  [[0.071, 0.16], [0.113, 0.11]].forEach(([hz, deep], i) => { const o = ctx.createOscillator(); o.frequency.value = hz; o.connect(gain(ctx, deep * (i ? glass.gain.value : all.gain.value), i ? glass.gain : all.gain)); o.start(); on.push(o); });      // it comes and goes a little
  return () => on.forEach((s) => { try { s.stop(); } catch { /* never started */ } });
}

// --- The music: slow, soft and written here. Eight bars at a time, a new tune over the same chords every round, so it never loops ---
const BEAT = 60 / 73; export const BAR = BEAT * 4; const UP = 3; const hz = (n) => 440 * 2 ** ((n + UP - 69) / 12);
// bass note, then the hand
const CHORDS = { F: [41, 57, 60, 64, 67], E: [40, 55, 59, 62, 67], D: [38, 53, 57, 60, 64], C: [36, 52, 55, 59, 62], G: [43, 53, 57, 60, 64], A: [45, 55, 59, 60, 64], g: [43, 55, 59, 62, 64], f: [41, 57, 60, 64, 69] };
const A = 'FEDCFEDG'; const B = 'AFCgAFDG'; const C1 = 'fgEAfgCC';
// chords, drums, bass, tune
const FORM = [[A, 0, 0, 0], [A, 1, 1, 0], [A, 1, 1, 1], [B, 1, 1, 1], [A, 1, 1, 1], [C1, 0, 1, 1], [B, 1, 1, 1], [C1, 1, 1, 0]];
const SCALE = [72, 74, 76, 79, 81, 84, 86, 88];
const RHYTHM = [[0, 1.5, 2, 3.5], [0.5, 1, 2.5], [0, 2, 2.5, 3], [1, 1.5, 3], [0, 0.5, 2]];
export function openMusic(ctx, out) {
  const r0 = chance(7); const grain = ctx.createBuffer(1, RATE, RATE); { const d = grain.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = r0() * 2 - 1; }
  const bus = ctx.createDynamicsCompressor(); Object.entries({ threshold: -22, knee: 18, ratio: 2.6, attack: 0.02, release: 0.28 }).forEach(([k, v]) => { bus[k].value = v; }); const tone = filter(ctx, 'lowpass', 7200, out); bus.connect(tone);
  // A small warm room, and a tape that runs a little unevenly
  const hall = ctx.createConvolver(); { const n = Math.round(1.9 * ctx.sampleRate); const b = ctx.createBuffer(2, n, ctx.sampleRate); [0, 1].forEach((s) => { const d = b.getChannelData(s); const q = chance(90 + s); for (let i = 0; i < n; i++) d[i] = (q() * 2 - 1) * Math.exp((-5.2 * i) / n) * Math.min(1, i / 200); low(d, 2600, ctx.sampleRate); }); hall.buffer = b; } hall.connect(gain(ctx, 0.55, bus)); const send = gain(ctx, 0.3, hall);
  const tape = ctx.createDelay(0.05); tape.delayTime.value = 0.014; [[0.37, 0.0011], [5.3, 0.00007]].forEach(([f, d]) => { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(gain(ctx, d, tape.delayTime)); o.start(); running.push(o); }); const keys = filter(ctx, 'lowpass', 3400); keys.connect(tape); tape.connect(gain(ctx, 1.05, bus)); tape.connect(send);
  const echo = ctx.createDelay(1); echo.delayTime.value = BEAT * 0.75; const again = gain(ctx, 0.3, echo); echo.connect(filter(ctx, 'lowpass', 1800, again)); const tune = gain(ctx, 0.72, bus); tune.connect(send); tune.connect(gain(ctx, 0.5, echo)); again.connect(gain(ctx, 0.7, bus)); const deep = filter(ctx, 'lowpass', 700, bus); const kit = gain(ctx, 0.62, bus);
  { const n = Math.round(6.7 * RATE); const x = new Float32Array(n); const q = chance(55); for (let i = 0; i < n; i++) x[i] = (q() * 2 - 1) * 0.0016; for (let i = 0; i < 64; i++) { const at = Math.floor(q() * n); const a = 0.015 + q() ** 5 * 0.07; for (let j = 0; j < 40; j++) x[(at + j) % n] += (q() * 2 - 1) * a * Math.exp(-j / 7); } running.push(loop(ctx, buffer(ctx, x), 0.8, bus)); }
  function wave(type, f, t, long, loud, to, rise = 0.004) { const o = ctx.createOscillator(); const g = ctx.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(loud, t + rise); g.gain.exponentialRampToValueAtTime(0.0001, t + long); o.connect(g); if (to) g.connect(to); o.start(t); o.stop(t + long + 0.02); return [o, g]; }
  // An electric piano: one wave bends another, more at the start of the note than at its end
  function key(n, t, loud, long) { const f = hz(n); const [o] = wave('sine', f, t, long, loud, keys, 0.006); const [m, g] = wave('sine', f, t, long, 1, null); g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(f * (0.7 + loud * 7), t); g.gain.exponentialRampToValueAtTime(f * 0.12, t + 0.5); g.connect(o.frequency); void m; wave('sine', f * 4, t, 0.22, loud * 0.1, keys); }
  function pluck(n, t, loud) { const f = hz(n); wave('triangle', f, t, 1.3, loud, tune, 0.003); wave('sine', f * 3.01, t, 0.24, loud * 0.22, tune, 0.002); }
  function burst(t, long, loud, type, f, q) { const s = ctx.createBufferSource(); s.buffer = grain; const g = ctx.createGain(); g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(0.0001, t + long); const b = filter(ctx, type, f, g, q); s.connect(b); g.connect(kit); s.start(t, (f * 0.00013) % 0.5, long + 0.02); }
  function kick(t, loud) { const [o] = wave('sine', 48, t, 0.26, loud, kit, 0.003); o.frequency.setValueAtTime(118, t); o.frequency.exponentialRampToValueAtTime(47, t + 0.08); }
  let motif = null; const swing = (b) => b * BEAT + (b % 1 === 0.5 ? BEAT * 0.09 : 0);
  // One bar from t
  function bar(n, t) {
    const round = Math.floor(n / 64); const part1 = Math.floor(n / 8) % 8; const [chords, drums, bass, sings] = FORM[part1]; const i = n % 8; const [root, ...hand] = CHORDS[chords[i]]; const r = chance(n * 31 + 5); const late = () => (r() - 0.35) * 0.014; const last = i === 7;
    hand.forEach((k, j) => key(k, t + j * 0.017 + 0.004 + r() * 0.006, 0.1 - j * 0.008 + r() * 0.012, 3)); if (r() < 0.7) hand.slice(1).forEach((k, j) => key(k, t + swing(2.5) + j * 0.012 + r() * 0.01, 0.052 + r() * 0.012, 1.7)); if (r() < 0.3) key(hand[3] + 12, t + swing(3.5), 0.03, 1.2);
    if (bass) { const low1 = (k, b, long, loud) => { wave('sine', hz(k), t + swing(b), long, loud, deep, 0.012); wave('triangle', hz(k), t + swing(b), long * 0.7, loud * 0.6, deep, 0.012); }; low1(root, 0, BEAT * 1.7, 0.17); if (r() < 0.75) low1(root, 1.5, BEAT * 0.6, 0.1); low1(r() < 0.4 ? root + 7 : root, 2.5, BEAT * 1.3, 0.13); }
    if (drums) { kick(t + late() + 0.006, 0.4); kick(t + swing(2.5) + late() + 0.006, 0.28); if (r() < 0.25) kick(t + swing(3.5), 0.17); [1, 3].forEach((b) => { burst(t + b * BEAT + 0.012 + r() * 0.006, 0.13, 0.17, 'bandpass', 1750, 0.8); wave('triangle', 196, t + b * BEAT + 0.012, 0.07, 0.09, kit); }); if (!(last && r() < 0.6)) for (let b = 0; b < 4; b += 0.5) burst(t + swing(b) + r() * 0.005, b % 1 ? 0.035 : 0.05, (b % 1 ? 0.034 : 0.055) * (0.75 + r() * 0.5), 'highpass', 6800, 0.6); }
    // The tune: two bars he remembers, the same again with another end, something new, and home
    if (sings) {
      if (i === 0 || !motif) { const q = chance((round * 8 + part1) * 101 + 3); let at = 2 + Math.floor(q() * 3); const step = () => { const s = q(); at = Math.max(0, Math.min(7, at + (s < 0.36 ? -1 : s < 0.72 ? 1 : s < 0.86 ? 2 : -2))); return at; }; const line = () => RHYTHM[Math.floor(q() * RHYTHM.length)].map((b) => [b, step()]); motif = [line(), line().slice(0, 2), line(), line().slice(0, 2)]; }
      const say = [0, 1, 0, 3, 2, 1, 0, 3][i]; motif[say].forEach(([b, deg], j) => { let k = SCALE[deg]; if (j === 0 && b < 1) { const ok = SCALE.filter((s) => hand.some((c) => (c - s) % 12 === 0)); if (ok.length) k = ok.reduce((a, c) => (Math.abs(c - k) < Math.abs(a - k) ? c : a)); } if (i === 7 && j > 0) return; pluck(k, t + swing(b) + r() * 0.012, 0.1 + r() * 0.035); });
    }
  }
  return { bar, stop: () => running.splice(0).forEach((o) => { try { o.stop(); } catch { /* over already */ } }) };
}
const running = [];

// --- What plays now ---
let now = null;
const close = (p, v, ctx, slow = 0.12) => p.setTargetAtTime(v, ctx.currentTime, slow);
function open() {
  const ctx = new AudioContext({ latencyHint: 'interactive' }); const lid = ctx.createDynamicsCompressor(); Object.entries({ threshold: -5, knee: 4, ratio: 20, attack: 0.002, release: 0.2 }).forEach(([k, v]) => { lid[k].value = v; }); lid.connect(ctx.destination); const all = gain(ctx, 1, lid); const calm = gain(ctx, 0, all); const fx = gain(ctx, 0, all); let tracks = {}; let bar = 0; let next = 0; let tick = 0; let scene = { inside: false, quiet: true }; let was = '';
  const spot = (at, near, fall, to) => { const p = ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = near; p.rolloffFactor = fall; p.maxDistance = 40; p.positionX.value = at[0]; p.positionY.value = at[1]; p.positionZ.value = at[2]; p.connect(to); return p; };
  // Rain: from the window in first person, a little to the left from outside
  function rain() {
    const top = gain(ctx, 0, calm); const inHere = gain(ctx, 0, top); const flat = gain(ctx, 1, top); const glass = gain(ctx, 1); const veil = filter(ctx, 'lowpass', 5000); glass.connect(veil); veil.connect(gain(ctx, 1.6, spot(WINDOW, 2.4, 1.1, inHere))); const side = ctx.createStereoPanner(); side.pan.value = -0.35; const some = gain(ctx, 0.42, side); glass.connect(some); side.connect(flat); const round = gain(ctx, 1); round.connect(gain(ctx, 0.5, flat)); round.connect(gain(ctx, 0.07, inHere)); round.connect(gain(ctx, 0.8, veil)); const off = openRain(ctx, round, glass);
    return { top, inHere, flat, veil, stop: off };
  }
  // Music: each speaker plays its own side
  function music() {
    const top = gain(ctx, 0, calm); const inHere = gain(ctx, 0, top); const flat = gain(ctx, 1, top); const mix = gain(ctx, 1); mix.connect(flat); const two = ctx.createChannelSplitter(2); const wide = gain(ctx, 1, two); wide.channelCount = 2; wide.channelCountMode = 'explicit'; mix.connect(wide); const at = SPEAKERS.map((p, i) => { const s = spot(p, 3, 0.55, inHere); two.connect(s, i); return s; }); const play = openMusic(ctx, mix);
    return { top, inHere, flat, play, at, stop: () => play.stop() };
  }
  const make = { rain, music }; const LOUD = { rain: 1.9, music: 1.25 };
  function level() {
    close(fx.gain, plays('fx') ? (kept.fx.vol / 70) : 0, ctx, 0.03);
    ['rain', 'music'].forEach((id) => {
      const want = plays(id); let t = tracks[id]; if (want && !t) { t = tracks[id] = make[id](); t.end = 0; t.fresh = true; if (id === 'music') next = ctx.currentTime + 0.25; }
      if (!t) return; close(t.top.gain, want ? LOUD[id] * (kept[id].vol / 100) ** 1.5 : 0, ctx, t.fresh ? 0.8 : 0.15); t.fresh = false; t.end = want ? 0 : t.end || ctx.currentTime + 1.2; });
    place(true);
  }
  function place(all1 = false) {
    const { inside, quiet, at, dir } = scene; const k = `${inside}|${quiet}`; if (k !== was || all1) { was = k; close(calm.gain, quiet ? 0 : 1, ctx, quiet ? 0.18 : 0.5); Object.values(tracks).forEach((t) => { close(t.inHere.gain, inside ? 1 : 0, ctx); close(t.flat.gain, inside ? 0 : 1, ctx); }); }
    if (!inside || !at) return; const l = ctx.listener; const put = (names, v) => { if (l[`${names[0]}`]) names.forEach((n, i) => close(l[n], v[i], ctx, 0.025)); };
    if (l.positionX) { put(['positionX', 'positionY', 'positionZ'], at); put(['forwardX', 'forwardY', 'forwardZ'], dir); } else { l.setPosition(...at); l.setOrientation(...dir, 0, 1, 0); }
    if (tracks.music && scene.speakers) tracks.music.at.forEach((s, i) => { const to = scene.speakers[i]; if (to) ['positionX', 'positionY', 'positionZ'].forEach((n, j) => { if (Math.abs(s[n].value - to[j]) > 0.01) close(s[n], to[j], ctx, 0.04); }); });      // he can pick them up and walk off with them
    if (tracks.rain) close(tracks.rain.veil.frequency, 1700 + 7600 / (1 + Math.max(0, Math.hypot(at[0] - WINDOW[0], at[2] - WINDOW[2]) - 1.4) * 0.55), ctx, 0.2);      // from across the room it's duller too
  }
  // Written well ahead, so a slow picture never leaves a hole in the music
  function write() {
    if (ctx.state !== 'running') return; const t = tracks.music; if (t && !t.end) { if (next < ctx.currentTime) next = ctx.currentTime + 0.1; while (next < ctx.currentTime + 2.6) { t.play.bar(bar, next); bar += 1; next += BAR; } }
    Object.entries(tracks).forEach(([id, x]) => { if (x.end && ctx.currentTime > x.end) { x.stop(); x.top.disconnect(); delete tracks[id]; if (id === 'music') bar += 8 - (bar % 8); } });
  }
  tick = setInterval(write, 200); const seen = () => { if (document.hidden) ctx.suspend(); else ctx.resume(); }; document.addEventListener('visibilitychange', seen); if (ctx.state !== 'running') ctx.resume(); level(); write();
  return {
    ctx, fx, level, hear(s) { const a = scene; scene = s; if (s.inside !== a.inside || s.quiet !== a.quiet) place(true); else if (s.inside) place(); }, state: () => ({ state: ctx.state, bar, tracks: Object.keys(tracks), quiet: scene.quiet, inside: scene.inside }),
    stop() { clearInterval(tick); document.removeEventListener('visibilitychange', seen); calm.gain.cancelScheduledValues(0); close(calm.gain, 0, ctx, 0.08); setTimeout(() => { Object.values(tracks).forEach((t) => t.stop()); tracks = {}; ctx.close().catch(() => {}); }, 350); },
  };
}
// A browser lets nothing sound before the first press or key, so that's what this waits for
let waiting = null; let last = 0;
export function begin() {
  if (now || waiting || !window.AudioContext) return; if (navigator.userActivation && navigator.userActivation.hasBeenActive) { try { now = open(); } catch { now = null; } return; } const go = () => { if (!waiting) return; const { off } = waiting; waiting = null; off(); try { now = open(); } catch { now = null; } }; const kinds = ['pointerup', 'keydown', 'touchend']; kinds.forEach((k) => document.addEventListener(k, go, true)); waiting = { off: () => kinds.forEach((k) => document.removeEventListener(k, go, true)) }; setTimeout(() => { if (plays('rain')) makeRain(); }, 1200);
}
export function end() { if (waiting) { waiting.off(); waiting = null; } if (now) { now.stop(); now = null; } }
// Where he is and what he looks along, for every picture; taken in about twenty times a second
export function hear(scene, sure = false) { if (!now) return; const t = performance.now(); if (!sure && t - last < 45) return; last = t; now.hear(scene); }
export const playing = () => (now ? now.state() : null);

// --- The small ones ---
const ready = () => (now && plays('fx') && now.ctx.state === 'running' ? now : null);
export function chime(kind) {
  const s = ready(); if (!s) return; const { ctx, fx } = s; const at = ctx.currentTime;
  ({ coin: [[988, 0], [1319, 0.07]], send: [[523, 0], [659, 0.06], [880, 0.12]], tap: [[660, 0]], level: [[523, 0], [659, 0.1], [784, 0.2], [1047, 0.3]] }[kind] || []).forEach(([f, wait]) => {
    const o = ctx.createOscillator(); const g = ctx.createGain(); o.type = 'square'; o.frequency.value = f; o.connect(g); g.connect(fx); g.gain.setValueAtTime(0.03, at + wait); g.gain.exponentialRampToValueAtTime(0.0001, at + wait + 0.16); o.start(at + wait); o.stop(at + wait + 0.17);
  });
}
// Something landed: a dull knock, lower and louder the heavier it is
export function thud(speed, weight) {
  const s = ready(); if (!s) return; const { ctx, fx } = s; const at = ctx.currentTime; const o = ctx.createOscillator(); const g = ctx.createGain(); const loud = Math.min(0.16, 0.012 * speed * (0.6 + weight * 0.25)); o.type = 'triangle'; o.frequency.setValueAtTime(260 / (1 + weight * 0.5), at); o.frequency.exponentialRampToValueAtTime(46, at + 0.09); o.connect(g); g.connect(fx); g.gain.setValueAtTime(loud, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.13); o.start(at); o.stop(at + 0.14);
}
