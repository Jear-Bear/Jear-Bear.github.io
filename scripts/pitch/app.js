// app.js — Pitch Mirror orchestration.
import { CLIPS, KINDS } from './data/clips.js?v=4';
import { detectPitch } from './engine/pitch-detect.js?v=4';
import {
  moraPattern, dropIndex, synthContour, normalizeTrace, resample,
} from './engine/contour.js?v=4';
import { alignedScore, ALIGN_PASS as PASS, ALIGN_GREAT as GREAT } from './engine/scoring.js?v=7';
import * as Store from './store.js?v=3';
import * as Dub from './dub.js?v=2';

const PM_VERSION = 3;
console.info(`[Pitch Mirror] v${PM_VERSION}`);

const $ = (id) => document.getElementById(id);
const store = Store.load();

// ------------------------------------------------------------ audio context
let actx = null;
const audio = () => (actx || (actx = new (window.AudioContext || window.webkitAudioContext)()));

// ------------------------------------------------------------ state
let mode = store.settings.lastMode || 'repeat';
let pool = [];
let idx = 0;
let current = null;       // active clip (+ derived target)
let micStream = null;
let recording = false;
let rafId = 0;
let liveSamples = [];     // {t, hz}
let player = null;        // current target <audio>
let recStart = 0;
let session = { dialogue: false, results: [], from: 'dashboard' };
let take = null;          // your last take for this clip: { url, peaks }
let result = null;        // last scored attempt: { norm, shift, res } for drawing + dragging
let takeRec = null;       // MediaRecorder handle while recording
const waveCache = new Map(); // clip id → target peaks
const KIND_LABEL = Object.fromEntries(KINDS);
// Real recordings only: words nobody has recorded yet (guide tones) stay out.
const REAL = CLIPS.filter((c) => c.audio);
const allClips = () => REAL;
// Minimal pairs need at least two recorded members of the same pair. Real
// recordings count, and so do the VOICEVOX ones (lib/pairs.json, made by
// scripts/pitch/build/voicevox-pairs.mjs, labelled synthetic on the card).
let PAIRS = [];
let PAIR_COUNTS = {};
function countPairs() {
  PAIR_COUNTS = {};
  const words = new Map();
  for (const c of REAL.concat(PAIRS)) if (c.pair) { const k = c.pair + '|' + c.text.replace(/が$/, ''); words.set(k, c.pair); }
  for (const pair of words.values()) PAIR_COUNTS[pair] = (PAIR_COUNTS[pair] || 0) + 1;
}
countPairs();
const hasPair = (c) => c.pair && PAIR_COUNTS[c.pair] >= 2;
const pairsReady = fetch('lib/pairs.json', { cache: 'no-cache' })
  .then((r) => (r.ok ? r.json() : { clips: [] }))
  .then((d) => {
    PAIRS = (d.clips || []).map((c) => ({ ...c, audio: `lib/vv/${c.id}.mp3`, synthetic: true }));
    countPairs();
    const btn = document.querySelector('[data-mode="pairs"]');
    if (btn) btn.hidden = !REAL.concat(PAIRS).some(hasPair);
    renderStats();
  })
  .catch(() => {});

// The bigger sentence library (Tatoeba + LibriVox), built by
// scripts/pitch/build/library/ and loaded on demand.
let LIB = [];
const libReady = fetch('lib/index.json', { cache: 'no-cache' })
  .then((r) => (r.ok ? r.json() : { clips: [] }))
  .then((d) => {
    LIB = (d.clips || []).map((c) => ({
      id: `lib-${c.id}`, text: c.text, reading: '', moras: [], type: 'sentence', unit: c.unit, pattern: {},
      audio: `lib/a/${c.id}.mp3`, contour: c.contour, duration: c.dur, voice: c.voice, voiceId: c.voiceId,
      credit: c.credit && { author: c.credit.author, license: c.credit.license, url: c.credit.url },
    }));
    renderRouletteNote();
  })
  .catch(() => {});

// derive target contour + drop for a clip
function prep(clip) {
  const n = clip.moras.length;
  const hl = clip.pattern.kind ? moraPattern(clip.pattern.kind, clip.pattern.drop, n) : null;
  const target = clip.contour && clip.contour.length
    ? clip.contour
    : synthContour(hl || moraPattern('heiban', 0, n));
  const drop = dropIndex(clip.pattern.kind || 'heiban', clip.pattern.drop || 0);
  return { ...clip, target, targetResampled: resample(target.map((v, i) => ({ t: i / (target.length - 1), v })), 64), drop, hl };
}

// ------------------------------------------------------------ views
function show(view) {
  for (const v of ['pm-dashboard', 'pm-review', 'pm-permission', 'pm-editor']) $(v).hidden = v !== view;
  document.body.classList.toggle('pm-focus', view === 'pm-review');
  if (view === 'pm-review') { window.scrollTo(0, 0); lockScroll(); } else unlockScroll();
}
let savedY = 0;
function lockScroll() { savedY = window.scrollY; window.scrollTo(0, 0); }
function unlockScroll() { window.scrollTo(0, savedY); }

// ------------------------------------------------------------ toasts
function toast(html, cls = '') {
  const el = document.createElement('div');
  el.className = `kt-toast ${cls}`;
  el.innerHTML = html;
  $('pm-toasts').appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 350); }, 2400);
}

// ------------------------------------------------------------ dashboard
function renderKinds() {
  const g = $('kind-group');
  g.innerHTML = `<button class="pm-chip is-active" data-filter="kind" data-val="all">Any pattern</button>` +
    KINDS.map(([x, label]) => `<button class="pm-chip" data-filter="kind" data-val="${x}">${label}</button>`).join('');
}

function applyFilterActive() {
  document.querySelectorAll('.pm-chip').forEach((c) => {
    c.classList.toggle('is-active', store.settings[c.dataset.filter] === c.dataset.val);
  });
  document.querySelectorAll('.pm-mode').forEach((m) => m.classList.toggle('is-active', m.dataset.mode === mode));
  $('pm-clips-section').hidden = mode !== 'mine';
  $('pm-dub-section').hidden = mode !== 'dub';
  $('pm-start').parentElement.hidden = mode === 'dub';
  document.querySelector('.pm-filters').hidden = mode === 'dub';
  renderDubPanel();
}

function buildPool() {
  const s = store.settings;
  if (mode === 'free') return [{ id: 'free', text: '—', reading: '', moras: [], type: 'free', pattern: {} }];
  if (mode === 'mine') return store.userClips.slice();
  let p = allClips();
  if (mode === 'shadow') p = p.filter((c) => c.type === 'sentence').concat(LIB);
  if (mode === 'pairs') p = p.concat(PAIRS).filter(hasPair);
  if (mode === 'repeat') {
    if (s.type !== 'all') p = p.filter((c) => c.type === s.type);
  }
  if (s.kind !== 'all') p = p.filter((c) => c.pattern.kind === s.kind);
  // shuffle
  for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  // pairs mode: interleave members of each pair adjacently
  if (mode === 'pairs') p.sort((a, b) => (a.pair || '').localeCompare(b.pair || ''));
  return p;
}

function renderStats() {
  const ids = Object.keys(store.progress);
  const attempts = ids.reduce((a, id) => a + store.progress[id].attempts, 0);
  const patternHits = ids.filter((id) => store.progress[id].bestPattern).length;
  const contours = ids.map((id) => store.progress[id].bestContour).filter((x) => x > 0);
  const avgContour = contours.length ? Math.round(contours.reduce((a, b) => a + b, 0) / contours.length) : 0;
  const cells = [
    [attempts, 'total attempts'],
    [`${patternHits}`, 'clips passed'],
    [contours.length ? `${avgContour}` : '—', 'avg best shape'],
    [store.userClips.length, 'your clips'],
  ];
  $('pm-stats').innerHTML = cells.map(([v, l]) =>
    `<div class="kt-stat"><span class="kt-stat-v">${v}</span><span class="kt-stat-l">${l}</span></div>`).join('');
}

function renderClipList() {
  const list = $('pm-clip-list');
  if (!store.userClips.length) {
    list.innerHTML = `<li class="pm-empty">No clips yet. Add mined audio above to practice your own sentences.</li>`;
    return;
  }
  list.innerHTML = store.userClips.map((c) => `
    <li class="pm-clip-item">
      <span lang="ja">${String(c.text || '(untitled)').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))}</span>
      <button class="btn-link kt-danger" data-del="${c.id}">Remove</button>
    </li>`).join('');
  list.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.dataset.del;
    store.userClips = store.userClips.filter((c) => c.id !== id);
    await Store.deleteAudio(id);
    Store.save(store, { now: true });
    renderClipList(); renderStats();
  }));
}

// ------------------------------------------------------------ session
async function startSession() {
  if (mode === 'dub') { if (store.settings.dubSrc === 'roulette') spin(); return; }
  session = { dialogue: false, results: [], from: 'dashboard' };
  pool = buildPool();
  if (!pool.length) {
    toast(mode === 'mine' ? 'Add a clip first — see "Your clips" below.' : 'No clips match those filters.');
    return;
  }
  // mic needed for everything except pure listening; ask once up front
  if (!micStream) { pendingStart = true; show('pm-permission'); return; }
  idx = 0;
  setModeLabel();
  show('pm-review');
  loadClip();
}

let pendingStart = false;
function setModeLabel() {
  $('pm-mode-label').textContent = document.querySelector(`[data-mode="${mode}"] .pm-mode-name`)?.textContent || 'Practice';
}
async function grantMic() {
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    audio(); // unlock AudioContext within the user gesture
    if (pendingStart) { pendingStart = false; idx = 0; setModeLabel(); show('pm-review'); loadClip(); }
    else show($('pm-review').dataset.back || 'pm-dashboard');
  } catch {
    toast('Microphone access denied — you can still play targets, but not record.', 'kt-toast-error');
    show('pm-dashboard');
  }
}

function loadClip() {
  const raw = pool[idx % pool.length];
  current = prep(raw);
  $('pm-text').textContent = current.text;
  $('pm-reading').textContent = current.reading || '';
  $('pm-pattern-label').textContent = current.type === 'free' ? 'free record'
    : current.source === 'you' ? 'your clip · rise & fall'
    : current.type === 'sentence' ? 'sentence · rise & fall'
    : `${KIND_LABEL[current.pattern.kind] || '—'}${current.drop ? ' · drops after mora ' + current.drop : ''}`;
  $('pm-credit').textContent = '';
  if (current.credit) {
    const a = document.createElement('a');
    a.href = current.credit.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = current.credit.license;
    $('pm-credit').append(current.synthetic ? `Synthetic voice: ${current.credit.author} · ` : `Recording: ${current.credit.author} · `, a);
  } else if (current.source === 'dub') {
    $('pm-credit').textContent = current.sourceLabel || '';
  }
  $('pm-progress').textContent = `${session.dialogue ? 'Line ' : ''}${(idx % pool.length) + 1} / ${pool.length}`;
  $('pm-verdict').innerHTML = '';
  $('pm-summary').hidden = true;
  $('pm-review').classList.remove('pm-summing');
  liveSamples = [];
  take = null;
  result = null;
  $('pm-align-wrap').hidden = true;
  $('pm-diff').hidden = true;
  $('pm-mine').hidden = true;
  loadTargetWave(current);
  drawStaff();
  if (current.type !== 'free') setTimeout(playTarget, 250);
}

function nextClip() {
  if (recording) stopRecord();
  if (session.dialogue && idx >= pool.length - 1) { showSummary(); return; }
  idx++; loadClip();
}

// ------------------------------------------------------------ target playback
function playTarget() {
  if (current.type === 'free') return;
  // real audio file?
  if (current.audio) {
    if (player) player.pause();
    player = new Audio(current.audio);
    player.play().catch(() => toast('Couldn’t play that recording.', 'kt-toast-error'));
    followPlayhead(player, 'theirs');
    return player;
  }
  // synthetic: glide a tone through the normalized contour
  const ac = audio();
  const dur = Math.max(0.6, current.moras.length * 0.34);
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'triangle';
  const base = 165; // a comfortable middle register
  const span = base * 0.5;
  const freqs = new Float32Array(current.target.length);
  for (let i = 0; i < current.target.length; i++) freqs[i] = base + current.target[i] * span;
  const t0 = ac.currentTime + 0.02;
  osc.frequency.setValueCurveAtTime(freqs, t0, dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.04);
  gain.gain.setValueAtTime(0.22, t0 + dur - 0.06);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}

// ------------------------------------------------------------ recording loop
async function toggleRecord() {
  if (recording) { stopRecord(); return; }
  if (!micStream) { pendingStart = true; show('pm-permission'); return; }
  recording = true;
  liveSamples = [];
  $('pm-rec-label').textContent = 'Stop';
  $('pm-record').classList.add('is-recording');
  $('pm-verdict').innerHTML = '';
  const ac = audio();
  if (ac.state === 'suspended') await ac.resume();
  const src = ac.createMediaStreamSource(micStream);
  const analyser = ac.createAnalyser();
  analyser.fftSize = 2048;
  src.connect(analyser);
  const talkOver = store.settings.talkOver && current.audio && current.type !== 'free';
  if (player) player.pause();
  let along = null;
  if (talkOver) along = playTarget();
  try { takeRec = Dub.recordStream(micStream); } catch { takeRec = null; }
  const buf = new Float32Array(analyser.fftSize);
  recStart = performance.now();
  const dur = (current.duration || 0) * 1000;
  const maxMs = current.type === 'free' ? 15000
    : talkOver && dur ? dur + 1500
    : Math.max(4000, dur ? dur * 2 + 1500 : (current.moras.length || 4) * 900);
  let lastVoiced = 0, voicedCount = 0;

  const loop = () => {
    if (!recording) return;
    analyser.getFloatTimeDomainData(buf);
    const r = detectPitch(buf, ac.sampleRate);
    const now = performance.now();
    const t = (now - recStart) / 1000;
    liveSamples.push({ t, hz: r ? r.hz : 0 });
    if (r) { lastVoiced = now; voicedCount++; }
    drawStaff();
    // stop on its own once you've said something and gone quiet for a moment
    const quiet = voicedCount > 8 && now - lastVoiced > 700;
    const targetPlaying = along && !along.paused && !along.ended;
    if (now - recStart > maxMs || (quiet && current.type !== 'free' && !targetPlaying)) { stopRecord(); return; }
    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);
}

function stopRecord() {
  recording = false;
  cancelAnimationFrame(rafId);
  $('pm-rec-label').textContent = 'Record';
  $('pm-record').classList.remove('is-recording');
  if (takeRec) { const r = takeRec; takeRec = null; r.stop().then(keepTake).catch(() => {}); }
  if (current.type === 'free') { drawStaff(true); return; }
  score();
}

// ------------------------------------------------------------ scoring + verdict
function score() {
  const norm = normalizeTrace(liveSamples);
  if (norm.points.length < 3) {
    $('pm-verdict').innerHTML = `<span class="pm-v-miss">Didn't catch much — try again, a little louder.</span>`;
    drawStaff(true);
    return;
  }
  result = { norm, shift: 0 };
  const c = rescore();
  const pass = c >= PASS;
  Store.recordAttempt(store, current.id, pass, c);
  if (session.results) session.results[idx % pool.length] = Math.max(session.results[idx % pool.length] || 0, c);
  const tip = c >= GREAT ? 'really close'
    : pass ? 'close — keep shadowing it'
    : current.type === 'word' && current.pattern.kind ? `listen again: ${TIP[current.pattern.kind]}`
    : 'listen again and copy the rises and falls';
  renderVerdict(c, tip);
  $('pm-align-wrap').hidden = false;
  diffCursor = 0;
  updateDiffButton();
  if (c >= GREAT) toast('<strong>✓</strong> nailed the pitch', '');
  drawStaff(true);
  renderStats();
}

// Score the last attempt: rises and falls, lined up in time (or not, plus a
// manual shift). Words average the native recording and the textbook pattern
// so one speaker's quirk can't carry a wrong pattern.
function rescore() {
  const auto = $('pm-align').checked;
  const opt = { band: auto ? 0.1 : 0, shift: auto ? 0 : result.shift };
  result.res = alignedScore(result.norm.points, current.target, opt);
  let c = result.res.score;
  if (current.type === 'word' && current.hl && current.contour?.length) {
    c = Math.round((c + alignedScore(result.norm.points, synthContour(current.hl), opt).score) / 2);
  }
  result.score = c;
  return c;
}
function renderVerdict(c, tip) {
  const pass = c >= PASS;
  // where your direction went the other way, if anywhere
  const ag = result.res.agree, miss = ag.findIndex((v, i) => v === 0 && ag[i + 1] === 0 && ag[i + 2] === 0);
  const where = miss >= 0 ? ` · first mix-up about ${Math.round((miss / ag.length) * 100)}% in` : '';
  $('pm-verdict').innerHTML = `<span class="pm-v-pattern ${pass ? 'ok' : 'miss'}">${pass ? '✓' : '✗'} rise &amp; fall match <strong>${c}</strong> / 100</span>
    <span class="pm-v-contour">${tip}${pass ? '' : where}</span>`;
}

const TIP = {
  heiban: 'start low, go up, and stay up to the end',
  atamadaka: 'start high and fall right after the first mora',
  nakadaka: 'go up, then fall after the marked mora',
  odaka: 'go up and stay up; the fall comes on the next particle',
};

// ------------------------------------------------------------ the pitch staff
const cv = $('pm-staff');
function sizeCanvas() {
  const wrap = cv.parentElement;
  const dpr = window.devicePixelRatio || 1;
  const w = wrap.clientWidth, h = wrap.clientHeight;
  cv.width = w * dpr; cv.height = h * dpr;
  cv.style.width = w + 'px'; cv.style.height = h + 'px';
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function cssVar(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function drawStaff(finished = false) {
  if (!current) return;
  const { ctx, w, h } = sizeCanvas();
  const padX = 22, padY = 26;
  const gw = w - padX * 2, gh = h - padY * 2;
  const accent = cssVar('--page-color', '#8b7bd8');
  const ink = cssVar('--ink', '#1c1c22');
  const muted = cssVar('--muted', '#8a8a92');
  const border = cssVar('--border', '#e5e3dd');
  ctx.clearRect(0, 0, w, h);

  const X = (t) => padX + t * gw;          // t 0..1
  const Y = (v) => padY + (1 - v) * gh;    // v 0..1 (high = up)

  // mora track + downstep markers (skip for free mode)
  const moras = current.moras || [];
  if (moras.length) {
    ctx.font = '500 15px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    for (let m = 0; m < moras.length; m++) {
      const t = (m + 0.5) / moras.length;
      ctx.fillStyle = muted;
      ctx.fillText(moras[m], X(t), padY - 8);
      if (m < moras.length - 1) {
        ctx.strokeStyle = border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(X((m + 1) / moras.length), padY);
        ctx.lineTo(X((m + 1) / moras.length), padY + gh);
        ctx.stroke();
      }
    }
    // downstep notch after the drop mora
    if (current.drop > 0 && current.drop <= moras.length) {
      const t = current.drop / moras.length;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(X(t) - 10, Y(0.82));
      ctx.lineTo(X(t), Y(0.82));
      ctx.lineTo(X(t), Y(0.30));
      ctx.stroke();
    }
  }

  // target band (synthetic contour) — calm filled area
  const tgt = current.target;
  if (tgt && tgt.length) {
    ctx.beginPath();
    ctx.moveTo(X(0), Y(tgt[0]));
    for (let i = 1; i < tgt.length; i++) ctx.lineTo(X(i / (tgt.length - 1)), Y(tgt[i]));
    ctx.lineTo(X(1), Y(0)); ctx.lineTo(X(0), Y(0)); ctx.closePath();
    ctx.fillStyle = accent + '22';
    ctx.fill();
    // band top stroke
    ctx.beginPath();
    ctx.moveTo(X(0), Y(tgt[0]));
    for (let i = 1; i < tgt.length; i++) ctx.lineTo(X(i / (tgt.length - 1)), Y(tgt[i]));
    ctx.strokeStyle = accent + '99';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // after scoring: your curve lined up with theirs, and where the directions agree
  if (finished && result && result.res) {
    const { aligned, agree } = result.res;
    const n = aligned.length;
    const okC = cssVar('--pm-ok', '#3fa372'), missC = cssVar('--pm-miss', '#d95f4c');
    // agreement strip along the bottom
    for (let k = 0; k < n; k++) {
      ctx.fillStyle = agree[k] === 1 ? okC + 'cc' : agree[k] === 0 ? missC + 'cc' : border;
      ctx.fillRect(X(k / n), padY + gh + 6, Math.ceil(gw / n), 4);
    }
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const x = X(k / (n - 1)), y = Y(Math.max(0, Math.min(1, aligned[k])));
      if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.stroke();
    return;
  }

  // live trace (normalized into its own range for relative comparison)
  if (liveSamples.length > 1) {
    const norm = normalizeTrace(liveSamples);
    const pts = norm.points;
    if (pts.length > 1) {
      ctx.beginPath();
      let started = false;
      for (const p of pts) {
        const x = X(p.t), y = Y(p.v);
        if (!started || p.gap) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = finished ? ink : accent;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.stroke();
      // leading dot while recording
      if (recording) {
        const last = pts[pts.length - 1];
        ctx.beginPath();
        ctx.arc(X(last.t), Y(last.v), 4, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();
      }
    }
  }
}

// ------------------------------------------------------------ import user clips
async function addUserClip(file) {
  const text = $('pm-clip-text').value.trim();
  const id = 'user-' + Date.now();
  const blob = file;
  const url = URL.createObjectURL(blob);
  // compute target contour from the audio itself
  let contour = [];
  let moras = [...text].filter((c) => c.trim());
  try {
    const ac = audio();
    const arrBuf = await file.arrayBuffer();
    const decoded = await ac.decodeAudioData(arrBuf);
    contour = contourFromBuffer(decoded);
  } catch { /* fall back to flat target */ }
  const clip = {
    id, text: text || file.name.replace(/\.[^.]+$/, ''), reading: '', moras: moras.length ? moras : ['—'],
    type: 'sentence', pattern: {}, audio: url, contour, source: 'you',
  };
  store.userClips.push(clip);
  await Store.putAudio(id, blob);
  Store.save(store, { now: true });
  $('pm-clip-text').value = '';
  renderClipList(); renderStats();
  toast('Clip added.');
}

// run the detector over a decoded buffer → normalized target contour
function contourFromBuffer(decoded) {
  const data = decoded.getChannelData(0);
  const sr = decoded.sampleRate;
  const win = 2048, hop = 1024;
  const samples = [];
  for (let i = 0; i + win < data.length; i += hop) {
    const r = detectPitch(data.subarray(i, i + win), sr);
    samples.push({ t: i / sr, hz: r ? r.hz : 0 });
  }
  const norm = normalizeTrace(samples);
  return resample(norm.points, 100);
}

// saved clips keep their audio in IndexedDB; blob: URLs die on reload, so rebuild them
async function restoreClipAudio() {
  for (const c of store.userClips) {
    const blob = await Store.getAudio(c.id);
    c.audio = blob ? URL.createObjectURL(blob) : null;
  }
}

function renderCredits() {
  const rec = REAL.filter((c) => c.credit);
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  $('pm-credits-sum').textContent = `Recording credits (${rec.length} clips)`;
  $('pm-credits-list').innerHTML = rec.map((c) =>
    `<li><a href="${esc(c.credit.url)}" target="_blank" rel="noopener" lang="ja">${esc(c.text)}</a> · ${esc(c.credit.author)} · ${esc(c.credit.license)}</li>`).join('');
}

// ------------------------------------------------------------ takes + waveform strip
function endSession() {
  if (recording) stopRecord();
  $('pm-review').classList.remove('pm-summing');
  if (player) player.pause();
  show(session.from === 'editor' ? 'pm-editor' : 'pm-dashboard');
  if (session.from === 'editor') requestAnimationFrame(drawEditor);
}

async function keepTake(blob) {
  if (!blob || !blob.size) return;
  const clip = current;
  const url = URL.createObjectURL(blob);
  let p = null, takeSpan = null;
  try {
    const decoded = await audio().decodeAudioData(await blob.arrayBuffer());
    const an = await Dub.analysisCopy(decoded);
    const t = Dub.trimSilence(an, 0, an.duration);
    p = Dub.normPeaks(Dub.peaks(an, t.start, t.end, 300));
    takeSpan = [t.start, t.end];
  } catch { /* still playable, just no waveform */ }
  if (clip !== current) { URL.revokeObjectURL(url); return; }
  if (take && take.url) URL.revokeObjectURL(take.url);
  take = { url, peaks: p, span: takeSpan };
  $('pm-mine').hidden = false;
  updateDiffButton();
  drawWave();
}

function playMine() {
  if (!take) return;
  if (player) player.pause();
  player = new Audio(take.url);
  player.play().catch(() => {});
  followPlayhead(player, 'yours');
}

// ---- scrub + hear the difference
// Stretches where your direction went the other way, as shares of the
// spoken part: { a, b } for theirs, { ya, yb } for the matching part of yours
// (from the timing alignment).
function mismatches() {
  if (!result || !result.res || !result.res.path) return [];
  const { agree, path } = result.res;
  const n = agree.length, out = [];
  for (let k = 0; k < n; k++) {
    if (agree[k] !== 0) continue;
    let e = k;
    while (e + 1 < n && agree[e + 1] === 0) e++;
    if (e - k >= 2) {
      const mine = path.filter(([, j]) => j >= k && j <= e).map(([i]) => i);
      out.push({ a: k / n, b: (e + 1) / n, ya: Math.min(...mine) / n, yb: (Math.max(...mine) + 1) / n });
    }
    k = e;
  }
  return out;
}
let diffCursor = 0;
function updateDiffButton() {
  const m = mismatches();
  $('pm-diff').hidden = !(m.length && current.audio && take);
  $('pm-diff').textContent = m.length > 1 ? `Hear the difference (${(diffCursor % m.length) + 1}/${m.length})` : 'Hear the difference';
}
// share of the spoken part → seconds in the file
const theirTime = (f) => { const s = current.span || [0, current.duration || 0]; return s[0] + f * (s[1] - s[0]); };
const yourTime = (f) => { const s = take && take.span || [0, 0]; return s[0] + f * (s[1] - s[0]); };

function playSegment(url, from, to, whose, fFrom, fTo) {
  return new Promise((resolve) => {
    if (player) player.pause();
    player = new Audio(url);
    const el = player;
    el.addEventListener('loadedmetadata', () => {
      el.currentTime = Math.max(0, from - 0.08);
      el.play().catch(resolve);
      const tick = () => {
        if (el !== player) return resolve();
        const f = fFrom + (fTo - fFrom) * Math.max(0, Math.min(1, (el.currentTime - from) / Math.max(0.05, to - from)));
        drawPlayhead(f, whose);
        if (el.currentTime >= to + 0.08 || el.ended || el.paused) { el.pause(); drawPlayhead(null); return resolve(); }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, { once: true });
    el.addEventListener('error', resolve, { once: true });
  });
}
async function hearDiff(m) {
  await playSegment(current.audio, theirTime(m.a), theirTime(m.b), 'theirs', m.a, m.b);
  await new Promise((r) => setTimeout(r, 350));
  await playSegment(take.url, yourTime(m.ya), yourTime(m.yb), 'yours', m.a, m.b);
}
$('pm-diff').addEventListener('click', () => {
  const m = mismatches();
  if (!m.length) return;
  hearDiff(m[diffCursor % m.length]);
  diffCursor++;
  updateDiffButton();
});
// drag on the waveform: move the playhead; let go to play from there
// (top half = theirs, bottom half = yours). Clicking a red band plays the difference.
let scrub = null;
const waveCv = $('pm-wave');
const waveFrac = (e) => { const r = waveCv.getBoundingClientRect(); return { f: Math.max(0, Math.min(1, (e.clientX - r.left - 22) / (r.width - 44))), low: e.clientY - r.top > r.height / 2 }; };
waveCv.addEventListener('pointerdown', (e) => {
  if (recording) return;
  if (player) player.pause();
  scrub = { x: e.clientX, ...waveFrac(e) };
  waveCv.setPointerCapture(e.pointerId);
  drawPlayhead(scrub.f, scrub.low ? 'yours' : 'theirs');
});
waveCv.addEventListener('pointermove', (e) => {
  if (!scrub) return;
  Object.assign(scrub, waveFrac(e));
  drawPlayhead(scrub.f, scrub.low ? 'yours' : 'theirs');
});
waveCv.addEventListener('pointerup', (e) => {
  if (!scrub) return;
  const s = scrub; scrub = null;
  const clicked = Math.abs(e.clientX - s.x) < 4;
  const hit = clicked && mismatches().find((m) => s.f >= m.a && s.f <= m.b);
  if (hit && current.audio && take) { hearDiff(hit); return; }
  if (s.low && take) playSegment(take.url, yourTime(s.f), yourTime(1), 'yours', s.f, 1);
  else if (current.audio) playSegment(current.audio, theirTime(s.f), theirTime(1), 'theirs', s.f, 1);
});

// A line that moves across the chart and the waveform while a clip plays.
// Position is the share of the clip played (both are drawn edge to edge).
let headRaf = 0;
function followPlayhead(el, whose) {
  cancelAnimationFrame(headRaf);
  const clip = current;
  const tick = () => {
    if (clip !== current) return;
    const d = el.duration;
    const playing = !el.paused && !el.ended;
    if (d && isFinite(d)) drawPlayhead(playing ? el.currentTime / d : null, whose);
    if (playing || !d) headRaf = requestAnimationFrame(tick);
  };
  headRaf = requestAnimationFrame(tick);
}
function drawPlayhead(f, whose) {
  if (!recording) drawStaff(!!(result && result.res));
  drawWave();
  if (f == null) return;
  const color = whose === 'yours' ? cssVar('--ink', '#1c1c22') : cssVar('--page-color', '#8b7bd8');
  const line = (canvas) => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const x = 22 + Math.max(0, Math.min(1, f)) * (w - 44);
    ctx.fillStyle = color;
    ctx.fillRect(x - 1, 4, 2, h - 8);
  };
  if (!recording) line(cv);
  if (!$('pm-wave-wrap').hidden) line($('pm-wave'));
}

async function loadTargetWave(clip) {
  $('pm-wave-wrap').hidden = !(clip.audio || clip.wave);
  if (clip.wave || !clip.audio) { drawWave(); return; }
  if (waveCache.has(clip.id)) { clip.wave = waveCache.get(clip.id); drawWave(); return; }
  try {
    const res = await fetch(clip.audio);
    const decoded = await audio().decodeAudioData(await res.arrayBuffer());
    const an = await Dub.analysisCopy(decoded);
    const t = Dub.trimSilence(an, 0, an.duration);
    clip.wave = Dub.normPeaks(Dub.peaks(an, t.start, t.end, 300));
    clip.span = [t.start, t.end];
    clip.duration = clip.duration || decoded.duration;
    waveCache.set(clip.id, clip.wave);
  } catch { /* no waveform for this one */ }
  if (clip === current) drawWave();
}

function drawWave() {
  const wrap = $('pm-wave-wrap');
  if (!current || wrap.hidden) return;
  const cvw = $('pm-wave');
  const dpr = window.devicePixelRatio || 1;
  const w = wrap.clientWidth, h = cvw.clientHeight || 96;
  cvw.width = w * dpr; cvw.height = h * dpr;
  const ctx = cvw.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const padX = 22, mid = h / 2;
  ctx.fillStyle = cssVar('--border', '#e5e3dd');
  ctx.fillRect(padX, mid, w - padX * 2, 1);
  for (const m of mismatches()) {
    ctx.fillStyle = cssVar('--pm-miss', '#d95f4c') + '2e';
    ctx.fillRect(padX + m.a * (w - padX * 2), 0, Math.max(3, (m.b - m.a) * (w - padX * 2)), h);
  }
  if (current.wave) Dub.drawPeaks(ctx, current.wave, padX, 4, w - padX * 2, mid - 6, cssVar('--page-color', '#8b7bd8'), 'up');
  if (take && take.peaks) Dub.drawPeaks(ctx, take.peaks, padX, mid + 2, w - padX * 2, mid - 6, cssVar('--ink', '#1c1c22'), 'down');
}

function showSummary() {
  if (player) player.pause();
  const r = session.results;
  const done = pool.map((c, i) => ({ c, s: r[i] }));
  const scored = done.filter((d) => typeof d.s === 'number');
  const avg = scored.length ? Math.round(scored.reduce((a, d) => a + d.s, 0) / scored.length) : 0;
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  $('pm-summary').innerHTML = `
    <p class="eyebrow">dialogue done</p>
    <p class="pm-sum-avg"><strong>${scored.length ? avg : '—'}</strong> average rise &amp; fall match · ${scored.length} of ${pool.length} lines recorded</p>
    <ol class="pm-sum-lines">${done.map((d, i) => `<li><span lang="ja">${esc(d.c.text || 'Line ' + (i + 1))}</span>
      <span class="pm-sum-score ${typeof d.s !== 'number' ? '' : d.s >= PASS ? 'ok' : 'miss'}">${typeof d.s === 'number' ? d.s : 'skipped'}</span>
      <button class="btn-link" data-line="${i}">Redo</button></li>`).join('')}</ol>
    <div class="kt-summary-actions">
      <button class="btn btn-primary" id="pm-sum-again">Run it again</button>
      <button class="btn-link" id="pm-sum-back">Done</button>
    </div>`;
  $('pm-summary').hidden = false;
  $('pm-review').classList.add('pm-summing');
  $('pm-summary').querySelectorAll('[data-line]').forEach((b) => b.addEventListener('click', () => { idx = +b.dataset.line; loadClip(); }));
  $('pm-sum-again').addEventListener('click', () => { session.results = []; idx = 0; loadClip(); });
  $('pm-sum-back').addEventListener('click', endSession);
}

// Start practice on a ready-made list (dub lines, roulette).
function practice(list, { dialogue = false, from = 'dashboard', label = '' } = {}) {
  if (!list.length) { toast('Nothing to practice yet.'); return; }
  pool = list;
  idx = 0;
  session = { dialogue, results: [], from };
  $('pm-mode-label').textContent = label || 'Dub a clip';
  $('pm-review').dataset.back = from === 'editor' ? 'pm-editor' : 'pm-dashboard';
  if (!micStream) { pendingStart = true; show('pm-permission'); return; }
  show('pm-review');
  loadClip();
}

// ------------------------------------------------------------ dub panel
const UNIT_NOTE = {
  word: 'Pick a single word. Short clips work best.',
  phrase: 'Pick a short phrase, a few words long.',
  sentence: 'Longer clips are split into lines at the pauses, and each line is practiced on its own.',
  dialogue: 'Every line in order, one at a time, then a score for each.',
};
const UNIT_LABEL = { word: 'Word', phrase: 'Phrase', sentence: 'Sentence', dialogue: 'Dialogue' };

function renderDubPanel() {
  const st = store.settings;
  st.dubSrc = st.dubSrc || 'upload';
  st.dubUnit = st.dubUnit || 'sentence';
  if (!['any', 'lower', 'higher'].includes(st.dubG)) st.dubG = 'any';
  document.querySelectorAll('#pm-src-group .pm-chip').forEach((c) => c.classList.toggle('is-active', c.dataset.src === st.dubSrc));
  document.querySelectorAll('#pm-unit-group .pm-chip').forEach((c) => c.classList.toggle('is-active', c.dataset.unit === st.dubUnit));
  document.querySelectorAll('#pm-g-group .pm-chip').forEach((c) => c.classList.toggle('is-active', c.dataset.g === st.dubG));
  document.querySelectorAll('.pm-src-panel').forEach((p) => { p.hidden = p.dataset.panel !== st.dubSrc; });
  $('pm-unit-note').textContent = st.dubSrc === 'roulette' && st.dubUnit === 'dialogue'
    ? 'Roulette strings four short phrases together, in order.'
    : UNIT_NOTE[st.dubUnit];
  $('pm-talkover').checked = !!st.talkOver;
  renderRouletteNote();
}

document.getElementById('pm-dub-section').addEventListener('click', (e) => {
  const c = e.target.closest('.pm-chip');
  if (!c || c.closest('.pm-yt-marks')) return;
  const st = store.settings;
  if (c.dataset.src) st.dubSrc = c.dataset.src;
  else if (c.dataset.unit) st.dubUnit = c.dataset.unit;
  else if (c.dataset.g) st.dubG = c.dataset.g;
  else return;
  Store.save(store);
  renderDubPanel();
});
$('pm-talkover').addEventListener('change', (e) => { store.settings.talkOver = e.target.checked; Store.save(store); });

// ------------------------------------------------------------ media → editor
const ed = { buffer: null, an: null, name: '', sel: null, lines: [], overlay: [], overlayFor: '', playing: null, playStart: 0 };

async function openMedia(buffer, name) {
  const an = await Dub.analysisCopy(buffer);
  Object.assign(ed, { buffer, an, name, lines: [], overlay: [], overlayFor: '' });
  const d = buffer.duration;
  ed.sel = d <= 60 ? { a: 0, b: d } : { a: 0, b: Math.min(d, 20) };
  if (d > 60) toast('Long file: drag to pick the part you want (up to 60 seconds).');
  $('pm-ed-unit').textContent = UNIT_LABEL[store.settings.dubUnit];
  $('pm-ed-len').textContent = Dub.fmtTime(d);
  $('pm-ed-text').value = '';
  $('pm-ed-help').textContent = store.settings.dubUnit === 'word' || store.settings.dubUnit === 'phrase'
    ? 'Drag across the waveform around the word or phrase. The line on top is the speaker’s pitch.'
    : 'Drag across the waveform to choose a part; it’s split into lines at the pauses. The line on top is the speaker’s pitch.';
  show('pm-editor');
  selectionChanged();
}

async function handleMediaFile(file) {
  if (!file) return;
  toast('Reading the audio…');
  try {
    const buffer = await Dub.decodeFile(file, audio());
    await openMedia(buffer, file.name.replace(/\.[^.]+$/, ''));
  } catch (err) {
    toast(err.message || 'Couldn’t read that file.', 'kt-toast-error');
  }
}

function selectionChanged() {
  const { a, b } = ed.sel;
  ed.lineTexts = [];
  const unit = store.settings.dubUnit;
  if (b - a < 0.15) { ed.lines = []; }
  else if (unit === 'word' || unit === 'phrase') {
    const t = Dub.trimSilence(ed.an, a, b);
    ed.lines = [t];
  } else {
    ed.lines = Dub.splitByPauses(ed.an, a, b);
    if (!ed.lines.length) ed.lines = [Dub.trimSilence(ed.an, a, b)];
  }
  // speaker's pitch over the selection (kept short so it stays quick)
  const key = `${a.toFixed(2)}-${b.toFixed(2)}`;
  if (ed.overlayFor !== key) {
    ed.overlay = b - a <= 60 ? Dub.fixOctaves(Dub.pitchTrack(ed.an, a, b, 0.02)) : [];
    ed.overlayFor = key;
  }
  renderLines();
  drawEditor();
}

function renderLines() {
  const { a, b } = ed.sel;
  $('pm-ed-sel').textContent = `Selection ${Dub.fmtTime(a)} – ${Dub.fmtTime(b)} (${(b - a).toFixed(1)} s)`;
  const tooLong = b - a > 60;
  $('pm-ed-go').disabled = tooLong || !ed.lines.length;
  $('pm-ed-save').disabled = tooLong || !ed.lines.length;
  $('pm-ed-split').hidden = store.settings.dubUnit === 'word' || store.settings.dubUnit === 'phrase';
  const list = $('pm-ed-lines');
  if (tooLong) { list.innerHTML = '<li class="pm-empty">That’s more than 60 seconds. Pick a shorter part.</li>'; return; }
  list.innerHTML = ed.lines.map((l, i) => `<li class="pm-line">
      <span class="pm-line-n">${i + 1}</span>
      <span class="pm-line-t">${Dub.fmtTime(l.start)} – ${Dub.fmtTime(l.end)}${ed.lineTexts && ed.lineTexts[i] ? ` <span class="pm-line-say" lang="ja">${ed.lineTexts[i].replace(/[&<>"]/g, '')}</span>` : ''}</span>
      <button class="btn-link" data-play="${i}">Play</button>
      ${ed.lines.length > 1 ? `<button class="btn-link kt-danger" data-drop="${i}">Remove</button>` : ''}
    </li>`).join('') || '<li class="pm-empty">No speech found in that part.</li>';
}

$('pm-ed-lines').addEventListener('click', (e) => {
  const p = e.target.closest('[data-play]'), d = e.target.closest('[data-drop]');
  if (p) { const l = ed.lines[+p.dataset.play]; playSpan(l.start, l.end); }
  if (d) { ed.lines.splice(+d.dataset.drop, 1); if (ed.lineTexts) ed.lineTexts.splice(+d.dataset.drop, 1); renderLines(); drawEditor(); }
});

function playSpan(a, b) {
  if (ed.playing) { try { ed.playing.stop(); } catch {} }
  const ac = audio();
  if (ac.state === 'suspended') ac.resume();
  const src = ac.createBufferSource();
  src.buffer = ed.buffer;
  src.connect(ac.destination);
  src.start(0, a, Math.max(0.05, b - a));
  ed.playing = src; ed.playFrom = a; ed.playStart = ac.currentTime; ed.playEnd = b;
  src.onended = () => { if (ed.playing === src) { ed.playing = null; drawEditor(); } };
  const tick = () => { if (ed.playing === src) { drawEditor(); requestAnimationFrame(tick); } };
  requestAnimationFrame(tick);
}

// editor canvas: waveform, selection, lines, pitch on top, playhead
const ecv = $('pm-ed-canvas');
function edGeom() {
  const wrap = ecv.parentElement;
  const dpr = window.devicePixelRatio || 1;
  const w = wrap.clientWidth, h = wrap.clientHeight;
  return { w, h, dpr, padX: 10, waveTop: h * 0.42, waveH: h * 0.56 };
}
function drawEditor() {
  if (!ed.buffer) return;
  const { w, h, dpr, padX, waveTop, waveH } = edGeom();
  ecv.width = w * dpr; ecv.height = h * dpr;
  ecv.style.width = w + 'px'; ecv.style.height = h + 'px';
  const ctx = ecv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const d = ed.buffer.duration, gw = w - padX * 2;
  const X = (t) => padX + (t / d) * gw;
  const accent = cssVar('--page-color', '#8b7bd8'), ink = cssVar('--ink', '#1c1c22'), muted = cssVar('--muted', '#8a8a92');

  // selection band
  ctx.fillStyle = accent + '1f';
  ctx.fillRect(X(ed.sel.a), 0, Math.max(1, X(ed.sel.b) - X(ed.sel.a)), h);
  // lines
  ed.lines.forEach((l, i) => {
    ctx.fillStyle = accent + '33';
    ctx.fillRect(X(l.start), waveTop, Math.max(1, X(l.end) - X(l.start)), waveH);
    ctx.fillStyle = accent;
    ctx.font = '600 11px "Zen Kaku Gothic New", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(String(i + 1), X(l.start) + 3, waveTop + 12);
  });
  // waveform
  const cols = Math.max(50, Math.floor(gw / 2));
  if (!ed.peaksAll || ed.peaksAll.length !== cols * 2) ed.peaksAll = Dub.normPeaks(Dub.peaks(ed.an, 0, d, cols));
  Dub.drawPeaks(ctx, ed.peaksAll, padX, waveTop, gw, waveH, muted);
  // pitch over the selection
  const voiced = ed.overlay.filter((s) => s.hz > 0);
  if (voiced.length > 2) {
    const logs = voiced.map((s) => Math.log2(s.hz)).sort((a, b) => a - b);
    const lo = logs[Math.floor(logs.length * 0.05)], hi = logs[Math.floor(logs.length * 0.95)];
    const span = Math.max(0.3, hi - lo);
    const Y = (hz) => 8 + (1 - Math.max(0, Math.min(1, (Math.log2(hz) - lo) / span))) * (waveTop - 18);
    ctx.fillStyle = ink;
    for (const s of voiced) ctx.fillRect(X(s.t) - 1, Y(s.hz) - 1, 2.2, 2.2);
  }
  // selection edges
  ctx.fillStyle = accent;
  ctx.fillRect(X(ed.sel.a) - 1, 0, 2, h);
  ctx.fillRect(X(ed.sel.b) - 1, 0, 2, h);
  // playhead
  if (ed.playing) {
    const t = ed.playFrom + (audio().currentTime - ed.playStart);
    if (t <= ed.playEnd) { ctx.fillStyle = ink; ctx.fillRect(X(t), 0, 1.5, h); }
  }
}

// drag to select
let drag = null;
ecv.addEventListener('pointerdown', (e) => {
  if (!ed.buffer) return;
  const { padX, w } = edGeom();
  const r = ecv.getBoundingClientRect();
  const t = Math.max(0, Math.min(1, (e.clientX - r.left - padX) / (w - padX * 2))) * ed.buffer.duration;
  // grab an edge if close to one
  const px = (tt) => padX + (tt / ed.buffer.duration) * (w - padX * 2);
  const near = (tt) => Math.abs(px(tt) - (e.clientX - r.left)) < 8;
  drag = near(ed.sel.a) ? { edge: 'a' } : near(ed.sel.b) ? { edge: 'b' } : { from: t, x: e.clientX };
  if (!drag.edge) ed.sel = { a: t, b: t };
  ecv.setPointerCapture(e.pointerId);
});
ecv.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const { padX, w } = edGeom();
  const r = ecv.getBoundingClientRect();
  const t = Math.max(0, Math.min(1, (e.clientX - r.left - padX) / (w - padX * 2))) * ed.buffer.duration;
  if (drag.edge === 'a') ed.sel.a = Math.min(t, ed.sel.b - 0.05);
  else if (drag.edge === 'b') ed.sel.b = Math.max(t, ed.sel.a + 0.05);
  else ed.sel = { a: Math.min(drag.from, t), b: Math.max(drag.from, t) };
  ed.lines = [];
  renderLines();
  drawEditor();
});
ecv.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const clicked = !drag.edge && Math.abs(e.clientX - drag.x) < 4;
  drag = null;
  if (clicked) {
    // a click on a line selects that line; elsewhere keeps the old selection whole
    const t = ed.sel.a;
    const hit = ed.lines.find((l) => t >= l.start && t <= l.end) || Dub.splitByPauses(ed.an, Math.max(0, t - 6), Math.min(ed.buffer.duration, t + 6)).find((l) => t >= l.start && t <= l.end);
    ed.sel = hit ? { a: hit.start, b: hit.end } : { a: 0, b: Math.min(ed.buffer.duration, 60) };
  }
  selectionChanged();
});

$('pm-ed-play').addEventListener('click', () => playSpan(ed.sel.a, ed.sel.b));
$('pm-ed-all').addEventListener('click', () => { ed.sel = { a: 0, b: Math.min(ed.buffer.duration, 60) }; selectionChanged(); });
$('pm-ed-split').addEventListener('click', () => {
  ed.lines = Dub.splitByPauses(ed.an, ed.sel.a, ed.sel.b, { minGap: 0.3 });
  if (!ed.lines.length) ed.lines = [Dub.trimSilence(ed.an, ed.sel.a, ed.sel.b)];
  renderLines(); drawEditor();
  toast(`${ed.lines.length} line${ed.lines.length === 1 ? '' : 's'}`);
});
$('pm-ed-back').addEventListener('click', () => { if (ed.playing) try { ed.playing.stop(); } catch {} show('pm-dashboard'); });

// Whisper in the browser: fills in each line's text. The model downloads once
// (then the browser caches it); the audio never leaves the page.
let asr = null;
async function whisper() {
  if (!asr) {
    const { pipeline, env } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3');
    env.allowLocalModels = false;
    const gpu = !!navigator.gpu;
    asr = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-base', {
      device: gpu ? 'webgpu' : 'wasm',
      dtype: gpu ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8',
    });
  }
  return asr;
}
$('pm-ed-whisper').addEventListener('click', async () => {
  if (!ed.lines.length) return;
  const btn = $('pm-ed-whisper');
  btn.disabled = true;
  btn.textContent = asr ? 'Listening…' : 'Loading Whisper…';
  try {
    const model = await whisper();
    btn.textContent = 'Listening…';
    ed.lineTexts = [];
    for (let i = 0; i < ed.lines.length; i++) {
      const l = ed.lines[i];
      const data = ed.an.data.slice(Math.floor(l.start * 16000), Math.ceil(l.end * 16000));
      const r = await model(data, { language: 'japanese', task: 'transcribe' });
      ed.lineTexts[i] = String(r.text || '').replace(/\s+/g, '').trim();
      renderLines();
    }
    $('pm-ed-text').value = ed.lineTexts.join('');
    toast('Text filled in. Check it before you practice: Whisper can mishear.');
  } catch (err) {
    toast('Whisper couldn’t run here: ' + (err.message || err), 'kt-toast-error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Fill in text';
  }
});

// lines → practice clips
function linesToClips() {
  const ac = audio();
  const texts = splitText($('pm-ed-text').value, ed.lines.length);
  const stamp = Date.now();
  return ed.lines.map((l, i) => {
    const cut = Dub.slice(ac, ed.buffer, l.start, l.end);
    const blob = Dub.wavBlob(cut);
    return {
      id: `dub-${stamp}-${i}`, text: (ed.lineTexts && ed.lineTexts[i]) || texts[i] || (ed.lines.length > 1 ? `Line ${i + 1}` : (ed.name || 'Your clip')),
      reading: '', moras: [], type: 'sentence', pattern: {}, source: 'dub', unit: store.settings.dubUnit,
      audio: URL.createObjectURL(blob), blob, duration: l.end - l.start, span: [0, l.end - l.start],
      contour: Dub.contourOf(ed.an, l.start, l.end),
      wave: Dub.normPeaks(Dub.peaks(ed.an, l.start, l.end, 300)),
      sourceLabel: `${ed.name ? ed.name + ' · ' : ''}${Dub.fmtTime(l.start)}–${Dub.fmtTime(l.end)}`,
    };
  });
}
// one text per line: split on 。！？ / line breaks when the counts line up
function splitText(text, n) {
  const t = String(text || '').trim();
  if (!t) return [];
  if (n === 1) return [t];
  const parts = t.split(/(?<=[。！？!?])\s*|\n+/).map((x) => x.trim()).filter(Boolean);
  return parts.length === n ? parts : [];
}

$('pm-ed-go').addEventListener('click', () => {
  if (ed.playing) try { ed.playing.stop(); } catch {}
  const clips = linesToClips();
  practice(clips, { dialogue: store.settings.dubUnit === 'dialogue', from: 'editor', label: UNIT_LABEL[store.settings.dubUnit] });
});
$('pm-ed-save').addEventListener('click', async () => {
  const clips = linesToClips();
  for (const c of clips) {
    const { blob, ...meta } = c;
    meta.id = 'user-' + c.id.slice(4);
    meta.source = 'you';
    store.userClips.push(meta);
    await Store.putAudio(meta.id, blob);
  }
  Store.save(store, { now: true });
  renderClipList(); renderStats();
  toast(`Saved ${clips.length} clip${clips.length === 1 ? '' : 's'} to Your clips.`);
});

// upload
$('pm-media').addEventListener('change', (e) => { handleMediaFile(e.target.files[0]); e.target.value = ''; });
const drop = $('pm-drop');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('is-over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('is-over'); }));
drop.addEventListener('drop', (e) => handleMediaFile(e.dataTransfer.files[0]));

// ------------------------------------------------------------ YouTube
const yt = { player: null, id: '', start: 0, end: null, title: '' };
$('pm-yt-load').addEventListener('click', loadYouTube);
$('pm-yt-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadYouTube(); });

async function loadYouTube() {
  const raw = $('pm-yt-url').value;
  const id = Dub.youtubeId(raw);
  if (!id) { toast('That doesn’t look like a YouTube link.', 'kt-toast-error'); return; }
  const start = Dub.youtubeStart(raw);
  Object.assign(yt, { id, start, end: null });
  $('pm-yt').hidden = false;
  $('pm-yt-start-t').textContent = Dub.fmtTime(start);
  $('pm-yt-end-t').textContent = '—';
  if (!Dub.canCaptureTab()) toast('Grabbing YouTube audio needs desktop Chrome or Edge. You can still watch here.', 'kt-toast-error');
  try {
    const YT = await Dub.loadYouTubeApi();
    if (yt.player) { yt.player.cueVideoById({ videoId: id, startSeconds: start }); return; }
    yt.player = new YT.Player('pm-yt-player', {
      host: 'https://www.youtube-nocookie.com',
      videoId: id,
      playerVars: { start: Math.floor(start), rel: 0, playsinline: 1, modestbranding: 1 },
      events: { onReady: (ev) => { try { yt.title = ev.target.getVideoData().title || ''; } catch {} } },
    });
  } catch (err) {
    toast(err.message, 'kt-toast-error');
  }
}
$('pm-yt-random').addEventListener('click', async () => {
  try {
    const d = await fetch('../../data/pitch/youtube-pool.json', { cache: 'no-cache' }).then((r) => r.json());
    const v = d.videos[Math.floor(Math.random() * d.videos.length)];
    const start = Math.floor(v.dur * (0.15 + Math.random() * 0.6));
    $('pm-yt-url').value = `https://www.youtube.com/watch?v=${v.id}&t=${start}`;
    await loadYouTube();
    toast(`${v.channel}: ${v.title}`.replace(/[<>&]/g, ''));
  } catch {
    toast('The random video list isn’t available yet.', 'kt-toast-error');
  }
});
$('pm-yt-start').addEventListener('click', () => {
  if (!yt.player || !yt.player.getCurrentTime) return;
  yt.start = yt.player.getCurrentTime();
  if (yt.end != null && yt.end <= yt.start) yt.end = null;
  $('pm-yt-start-t').textContent = Dub.fmtTime(yt.start);
  $('pm-yt-end-t').textContent = yt.end != null ? Dub.fmtTime(yt.end) : '—';
});
$('pm-yt-end').addEventListener('click', () => {
  if (!yt.player || !yt.player.getCurrentTime) return;
  const t = yt.player.getCurrentTime();
  if (t <= yt.start + 0.3) { toast('The end has to come after the start.'); return; }
  yt.end = Math.min(t, yt.start + 60);
  if (t > yt.start + 60) toast('Capped at 60 seconds.');
  $('pm-yt-end-t').textContent = Dub.fmtTime(yt.end);
});
$('pm-yt-capture').addEventListener('click', captureYouTube);

async function captureYouTube() {
  if (!yt.player || !yt.player.seekTo) { toast('Load a video first.'); return; }
  if (!Dub.canCaptureTab()) { toast('Grabbing YouTube audio needs desktop Chrome or Edge.', 'kt-toast-error'); return; }
  if (yt.end == null) { toast('Set an end point first (play to it and press “Set end”).'); return; }
  let stream;
  try { stream = await Dub.requestTabAudio(); } catch (err) {
    toast(err.name === 'NotAllowedError' ? 'Sharing was cancelled.' : (err.message || 'Couldn’t share the tab’s sound.'), 'kt-toast-error');
    return;
  }
  const btn = $('pm-yt-capture');
  btn.disabled = true; btn.textContent = 'Grabbing…';
  const finish = () => { btn.disabled = false; btn.textContent = 'Grab this part'; stream.getTracks().forEach((t) => t.stop()); };
  try {
    const p = yt.player;
    p.seekTo(yt.start, true);
    p.playVideo();
    // start recording once it's actually playing
    const t0 = performance.now();
    while (p.getPlayerState() !== 1) {
      if (performance.now() - t0 > 15000) throw new Error('The video didn’t start playing.');
      await new Promise((r) => setTimeout(r, 50));
    }
    const rec = Dub.recordStream(stream);
    let last = p.getCurrentTime(), stall = performance.now();
    while (p.getCurrentTime() < yt.end) {
      await new Promise((r) => setTimeout(r, 40));
      const now = p.getCurrentTime();
      if (now !== last) { last = now; stall = performance.now(); }
      else if (performance.now() - stall > 8000) break;
      if (p.getPlayerState() === 0) break; // ended
    }
    p.pauseVideo();
    const blob = await rec.stop();
    finish();
    const buffer = await audio().decodeAudioData(await blob.arrayBuffer());
    let peak = 0;
    const ch = buffer.getChannelData(0);
    for (let i = 0; i < ch.length; i += 64) peak = Math.max(peak, Math.abs(ch[i]));
    if (peak < 0.005) { toast('The capture came out silent. Make sure “Share tab audio” is on and the video isn’t muted.', 'kt-toast-error'); return; }
    await openMedia(buffer, yt.title || 'YouTube clip');
  } catch (err) {
    finish();
    toast(err.message || 'Couldn’t grab that part.', 'kt-toast-error');
  }
}

// ------------------------------------------------------------ roulette
function roulettePool() {
  const st = store.settings;
  let p;
  if (st.dubUnit === 'word') p = REAL.filter((c) => c.type === 'word');
  else if (st.dubUnit === 'phrase') p = REAL.filter((c) => c.type === 'sentence').concat(LIB.filter((c) => c.unit === 'phrase'));
  else p = LIB.filter((c) => c.unit === 'sentence').concat(LIB.length ? [] : REAL.filter((c) => c.type === 'sentence'));
  if (st.dubG === 'lower' || st.dubG === 'higher') p = p.filter((c) => c.voice === st.dubG);
  return p;
}
function renderRouletteNote() {
  if (!$('pm-roulette-note')) return;
  const n = roulettePool().length;
  const voices = new Set(LIB.map((c) => c.voiceId)).size;
  $('pm-roulette-note').textContent = LIB.length
    ? `${n.toLocaleString()} clip${n === 1 ? '' : 's'} match · library: ${LIB.length.toLocaleString()} sentences from ${voices} voices, plus ${REAL.length} checked words and phrases.`
    : `Draws from the checked library: ${REAL.filter((c) => c.type === 'word').length} words and ${REAL.filter((c) => c.type === 'sentence').length} short phrases.${store.settings.dubG !== 'any' ? ' Voice filters work once the sentence library is in.' : ''}`;
}
function spin() {
  const st = store.settings;
  const p = roulettePool();
  if (!p.length) { toast(store.settings.dubUnit === 'word' && store.settings.dubG !== 'any' ? 'Word clips don’t have voice info yet; pick Any.' : 'No clips match that yet.'); return; }
  for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  const dialogue = st.dubUnit === 'dialogue';
  let picks = p.slice(0, 10);
  if (dialogue) {
    // a run of lines from one voice reads more like a conversation turn
    const v = p[0].voiceId;
    const same = v ? p.filter((c) => c.voiceId === v) : [];
    picks = (same.length >= 4 ? same : p).slice(0, 4);
  }
  practice(picks, { dialogue, from: 'dashboard', label: `Roulette · ${UNIT_LABEL[st.dubUnit]}` });
}
$('pm-spin').addEventListener('click', spin);

// ------------------------------------------------------------ wiring
if (!REAL.some(hasPair)) {
  document.querySelector('[data-mode="pairs"]').hidden = true;
  if (mode === 'pairs') { mode = 'repeat'; store.settings.lastMode = mode; }
}
restoreClipAudio();
renderCredits();
renderKinds();
applyFilterActive();
renderStats();
renderClipList();

document.querySelector('.pm-filters').addEventListener('click', (e) => {
  const chip = e.target.closest('.pm-chip');
  if (!chip) return;
  store.settings[chip.dataset.filter] = chip.dataset.val;
  Store.save(store);
  applyFilterActive();
});

document.querySelector('.pm-modes').addEventListener('click', (e) => {
  const m = e.target.closest('.pm-mode');
  if (!m) return;
  mode = m.dataset.mode;
  store.settings.lastMode = mode;
  Store.save(store);
  applyFilterActive();
});

$('pm-start').addEventListener('click', startSession);
$('pm-grant').addEventListener('click', grantMic);
$('pm-perm-cancel').addEventListener('click', () => { pendingStart = false; show('pm-dashboard'); });
$('pm-end').addEventListener('click', endSession);
$('pm-play').addEventListener('click', playTarget);
$('pm-record').addEventListener('click', toggleRecord);
$('pm-next').addEventListener('click', nextClip);
$('pm-mine').addEventListener('click', playMine);
$('pm-align').addEventListener('change', () => {
  if (!result) return;
  $('pm-align-hint').textContent = $('pm-align').checked
    ? 'Your line is lined up with theirs, so speed doesn’t count.'
    : 'Drag the chart left or right to line your start up with theirs.';
  if (!$('pm-align').checked) result.shift = 0;
  renderVerdict(rescore(), '');
  drawStaff(true); drawWave(); updateDiffButton();
});
// manual timing: with auto-align off, drag the chart to slide your line
let staffDrag = null;
cv.addEventListener('pointerdown', (e) => {
  if (!result || $('pm-align').checked) return;
  staffDrag = { x: e.clientX, shift: result.shift };
  cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', (e) => {
  if (!staffDrag) return;
  const w = cv.clientWidth - 44;
  result.shift = Math.max(-0.35, Math.min(0.35, staffDrag.shift + (e.clientX - staffDrag.x) / w));
  renderVerdict(rescore(), '');
  drawStaff(true);
});
cv.addEventListener('pointerup', () => { staffDrag = null; });

$('pm-add-clip').addEventListener('click', () => $('pm-file').click());
$('pm-file').addEventListener('change', (e) => { if (e.target.files[0]) addUserClip(e.target.files[0]); e.target.value = ''; });

$('pm-export').addEventListener('click', () => Store.exportJSON(store));
$('pm-reset').addEventListener('click', () => {
  if (!confirm('Reset all Pitch Mirror progress and remove your clips?')) return;
  Object.assign(store, Store.reset(store));
  renderStats(); renderClipList(); applyFilterActive();
  toast('Reset done.');
});

document.addEventListener('keydown', (e) => {
  if ($('pm-review').hidden || e.target.closest('input, textarea')) return;
  if (e.code === 'Space') { e.preventDefault(); playTarget(); }
  else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); toggleRecord(); }
  else if (e.key === 'n' || e.key === 'N') { nextClip(); }
  else if (e.key === 'm' || e.key === 'M') { playMine(); }
  else if (e.key === 'Escape') endSession();
});

window.addEventListener('resize', () => {
  if (!$('pm-review').hidden) { drawStaff(true); drawWave(); }
  if (!$('pm-editor').hidden) drawEditor();
});
// some browsers populate voices async
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => {};

show('pm-dashboard');
