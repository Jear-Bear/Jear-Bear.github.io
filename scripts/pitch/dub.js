// dub.js — audio helpers for "Dub a clip": load media (file or YouTube tab
// audio), find pitch and pauses, cut lines, and draw waveforms.
// Everything runs in the browser; nothing is uploaded.
import { detectPitch } from './engine/pitch-detect.js?v=4';
import { normalizeTrace, resample } from './engine/contour.js?v=4';

// ------------------------------------------------------------ loading
// Audio or video file → AudioBuffer. Browsers decode the audio track of
// common video files (mp4, webm, mov with AAC/Opus) the same way as audio.
export async function decodeFile(file, ac) {
  const buf = await file.arrayBuffer();
  try {
    return await ac.decodeAudioData(buf);
  } catch {
    throw new Error('Couldn’t read the sound in that file. Try an mp3, m4a, wav, mp4 or webm.');
  }
}

// ------------------------------------------------------------ analysis
// All analysis runs on a 16 kHz mono copy ("an" = {data, sr, duration}):
// plenty for voice pitch (70–500 Hz) and ~3x faster than 48 kHz.
export async function analysisCopy(buffer) {
  const sr = 16000;
  const len = Math.max(1, Math.ceil(buffer.duration * sr));
  const off = new OfflineAudioContext(1, len, sr);
  const src = off.createBufferSource();
  src.buffer = buffer;
  src.connect(off.destination);
  src.start();
  const out = await off.startRendering();
  return { data: out.getChannelData(0), sr, duration: buffer.duration };
}

// Pitch every `hop` seconds: [{t, hz}] (hz 0 = unvoiced).
export function pitchTrack(an, from = 0, to = an.duration, hop = 0.01) {
  const { data, sr } = an;
  const win = 1024, step = Math.max(1, Math.round(hop * sr));
  const out = [];
  const i0 = Math.max(0, Math.floor(from * sr)), i1 = Math.min(data.length, Math.floor(to * sr));
  for (let i = i0; i + win < i1; i += step) {
    const r = detectPitch(data.subarray(i, i + win), sr);
    out.push({ t: (i + win / 2) / sr, hz: r ? r.hz : 0 });
  }
  return out;
}

// Octave slips: pitch detectors sometimes report half (or double) the real
// pitch for a few frames. Fold anything more than ~0.6 octave from the
// local median back by whole octaves.
export function fixOctaves(track) {
  const v = track.filter((s) => s.hz > 0);
  if (v.length < 5) return track;
  const out = track.map((s) => ({ ...s }));
  const logs = out.map((s) => (s.hz > 0 ? Math.log2(s.hz) : null));
  const win = 25; // ~0.5 s either side at 20 ms hops
  for (let i = 0; i < out.length; i++) {
    if (logs[i] == null) continue;
    const near = [];
    for (let k = Math.max(0, i - win); k <= Math.min(out.length - 1, i + win); k++) if (logs[k] != null) near.push(logs[k]);
    near.sort((a, b) => a - b);
    const med = near[Math.floor(near.length / 2)];
    let l = logs[i];
    while (l < med - 0.6) l += 1;
    while (l > med + 0.6) l -= 1;
    out[i].hz = 2 ** l;
  }
  return out;
}

// Loudness per 10 ms frame (RMS), for finding pauses.
function energy(an, from, to) {
  const { data, sr } = an;
  const frame = Math.round(sr * 0.01);
  const out = [];
  for (let i = Math.floor(from * sr); i + frame <= Math.min(data.length, to * sr); i += frame) {
    let s = 0;
    for (let j = i; j < i + frame; j++) s += data[j] * data[j];
    out.push(Math.sqrt(s / frame));
  }
  return out;
}

// Split [from, to] into spoken lines at pauses of at least minGap seconds.
// The quiet threshold adapts to the clip: a bit above its background noise,
// well below its speech.
export function splitByPauses(an, from, to, { minGap = 0.45, minLine = 0.35, pad = 0.08 } = {}) {
  const e = energy(an, from, to);
  if (!e.length) return [];
  const sorted = [...e].sort((a, b) => a - b);
  const noise = sorted[Math.floor(sorted.length * 0.1)];
  const speech = sorted[Math.floor(sorted.length * 0.9)];
  const gate = Math.max(0.004, noise + (speech - noise) * 0.12);
  const voiced = e.map((v) => v > gate);
  const lines = [];
  let start = -1, lastOn = -1;
  const gapFrames = Math.round(minGap / 0.01);
  for (let i = 0; i < voiced.length; i++) {
    if (voiced[i]) {
      if (start < 0) start = i;
      lastOn = i;
    } else if (start >= 0 && i - lastOn >= gapFrames) {
      lines.push([start, lastOn]);
      start = -1;
    }
  }
  if (start >= 0) lines.push([start, lastOn]);
  return lines
    .map(([a, b]) => ({ start: Math.max(from, from + a * 0.01 - pad), end: Math.min(to, from + (b + 1) * 0.01 + pad) }))
    .filter((l) => l.end - l.start >= minLine);
}

// Trim silence off both ends of a span (keeps a little padding).
export function trimSilence(an, from, to) {
  const parts = splitByPauses(an, from, to, { minGap: 10, minLine: 0.05 });
  return parts.length ? { start: parts[0].start, end: parts[parts.length - 1].end } : { start: from, end: to };
}

// Normalized target contour (100 points) for a span: the same shape the
// trainer compares your voice against.
export function contourOf(an, from, to) {
  const norm = normalizeTrace(fixOctaves(pitchTrack(an, from, to)));
  return norm.points.length > 2 ? resample(norm.points, 100) : [];
}

// Min/max pairs for drawing a waveform at a given number of columns.
export function peaks(an, from, to, cols = 400) {
  const { data, sr } = an;
  const i0 = Math.max(0, Math.floor(from * sr)), i1 = Math.min(data.length, Math.floor(to * sr));
  const step = Math.max(1, (i1 - i0) / cols);
  const out = new Float32Array(cols * 2);
  for (let c = 0; c < cols; c++) {
    let lo = 0, hi = 0;
    const a = Math.floor(i0 + c * step), b = Math.min(i1, Math.floor(i0 + (c + 1) * step));
    for (let i = a; i < b; i++) { const v = data[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    out[c * 2] = lo; out[c * 2 + 1] = hi;
  }
  return out;
}

// Peaks scaled so the loudest column reaches 1 (clips recorded quietly still read).
export function normPeaks(p) {
  let m = 0;
  for (const v of p) m = Math.max(m, Math.abs(v));
  if (!m) return Array.from(p);
  return Array.from(p, (v) => Math.round((v / m) * 1000) / 1000);
}

// ------------------------------------------------------------ cutting
export function slice(ac, buffer, from, to) {
  const sr = buffer.sampleRate;
  const a = Math.max(0, Math.floor(from * sr)), b = Math.min(buffer.length, Math.floor(to * sr));
  const out = ac.createBuffer(1, Math.max(1, b - a), sr);
  const dst = out.getChannelData(0);
  // mix down to mono
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    for (let i = a; i < b; i++) dst[i - a] += src[i] / buffer.numberOfChannels;
  }
  return out;
}

// Mono 16-bit WAV blob (plays everywhere, stores in IndexedDB).
export function wavBlob(buffer) {
  const data = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const bytes = new ArrayBuffer(44 + data.length * 2);
  const v = new DataView(bytes);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + data.length * 2, true); w(8, 'WAVE');
  w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, data.length * 2, true);
  for (let i = 0; i < data.length; i++) {
    const s = Math.max(-1, Math.min(1, data[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([bytes], { type: 'audio/wav' });
}

// ------------------------------------------------------------ YouTube tab audio
// A page can't read a YouTube embed's audio directly, but the browser can share
// this tab's sound with the page (the "share tab audio" prompt). Desktop
// Chrome and Edge support it.
export function canCaptureTab() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) && !/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
}

// Ask for this tab's audio. Must be called from a click.
export async function requestTabAudio() {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true, // browsers require video to offer tab audio; it's dropped right away
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
    preferCurrentTab: true,
    selfBrowserSurface: 'include',
    systemAudio: 'exclude',
  });
  stream.getVideoTracks().forEach((t) => t.stop());
  if (!stream.getAudioTracks().length) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('No sound was shared. Pick “This tab” and leave “Share tab audio” switched on.');
  }
  return new MediaStream(stream.getAudioTracks());
}

// Record a stream until stop() is called → Blob.
export function recordStream(stream) {
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const done = new Promise((res) => { rec.onstop = () => res(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })); });
  rec.start(250);
  return { stop: () => { if (rec.state !== 'inactive') rec.stop(); return done; } };
}

// YouTube video id from any common link form (or a bare id).
export function youtubeId(input) {
  const s = String(input || '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    if (/(^|\.)youtu\.be$/.test(u.hostname)) return u.pathname.slice(1, 12);
    if (/(^|\.)youtube(-nocookie)?\.com$/.test(u.hostname)) {
      if (u.searchParams.get('v')) return u.searchParams.get('v').slice(0, 11);
      const m = u.pathname.match(/\/(embed|shorts|live|v)\/([\w-]{11})/);
      if (m) return m[2];
    }
  } catch { /* not a URL */ }
  return null;
}

// Start time in seconds from a link's t= / start= parameter (1m30s, 90, 1:30).
export function youtubeStart(input) {
  try {
    const u = new URL(String(input).trim());
    const t = u.searchParams.get('t') || u.searchParams.get('start');
    if (!t) return 0;
    if (/^\d+$/.test(t)) return +t;
    const m = t.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/);
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  } catch { return 0; }
}

let ytReady = null;
export function loadYouTubeApi() {
  if (ytReady) return ytReady;
  ytReady = new Promise((resolve, reject) => {
    if (window.YT && window.YT.Player) return resolve(window.YT);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if (prev) prev(); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { ytReady = null; reject(new Error('Couldn’t load the YouTube player.')); };
    document.head.appendChild(s);
  });
  return ytReady;
}

// ------------------------------------------------------------ drawing
export function fmtTime(s) {
  if (!isFinite(s)) return '0:00.0';
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
}

// Draw min/max peaks into a box. dir: 1 = both sides of the middle,
// 'up' = only above a baseline at the box bottom, 'down' = only below its top.
export function drawPeaks(ctx, p, x, y, w, h, color, dir = 1) {
  const cols = p.length / 2;
  ctx.fillStyle = color;
  for (let c = 0; c < cols; c++) {
    const lo = p[c * 2], hi = p[c * 2 + 1];
    const px = x + (c / cols) * w;
    const cw = Math.max(1, w / cols - 0.4);
    if (dir === 'up') {
      const a = Math.max(Math.abs(lo), Math.abs(hi));
      ctx.fillRect(px, y + h - a * h, cw, Math.max(1, a * h));
    } else if (dir === 'down') {
      const a = Math.max(Math.abs(lo), Math.abs(hi));
      ctx.fillRect(px, y, cw, Math.max(1, a * h));
    } else {
      const mid = y + h / 2;
      ctx.fillRect(px, mid - hi * (h / 2), cw, Math.max(1, (hi - lo) * (h / 2)));
    }
  }
}
