// finalize.mjs — turns OUT/clips.jsonl + OUT/raw/*.mp3 into the library the
// page loads: OUT/lib/index.json and OUT/lib/a/<id>.mp3.
//
// For every clip it runs the page's own pitch detector, drops clips it can't
// read (too little voiced speech, odd pitch), and stores:
//   text, unit ('phrase' ≤ 7 characters, else 'sentence'), duration,
//   voice ('lower' | 'higher', from the speaker's median pitch: a measurement,
//   not a guess at gender), the pitch contour (48 points), and the credit.
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { detectPitch } from '../../engine/pitch-detect.js';
import { normalizeTrace, resample } from '../../engine/contour.js';

const OUT = process.env.OUT || 'out';
const LIB = path.join(OUT, 'lib');
fs.mkdirSync(path.join(LIB, 'a'), { recursive: true });
const VOICE_SPLIT_HZ = 165; // between typical lower and higher speaking voices

const clips = fs.readFileSync(path.join(OUT, 'clips.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const seen = new Set();
const index = [];
let dropped = 0;
for (const c of clips) {
  if (seen.has(c.id)) continue;
  seen.add(c.id);
  const file = path.join(OUT, 'raw', `${c.id}.mp3`);
  if (!fs.existsSync(file)) { dropped++; continue; }
  let pcm;
  try {
    pcm = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { maxBuffer: 1 << 26 });
  } catch { dropped++; continue; }
  const x = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
  const sr = 16000, dur = x.length / sr;
  let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v));
  const g = pk ? 0.5 / pk : 1;
  const samples = [];
  for (let i = 0; i + 1024 < x.length; i += 160) {
    const r = detectPitch(x.subarray(i, i + 1024).map((v) => v * g), sr);
    samples.push({ t: i / sr, hz: r ? r.hz : 0 });
  }
  const voiced = samples.filter((s) => s.hz > 0);
  if (voiced.length < 15 || voiced.length / samples.length < 0.2) { dropped++; continue; }
  const hz = voiced.map((s) => s.hz).sort((a, b) => a - b);
  const median = hz[Math.floor(hz.length / 2)];
  if (median < 70 || median > 420) { dropped++; continue; }
  const norm = normalizeTrace(samples);
  if (norm.points.length < 8) { dropped++; continue; }
  const chars = [...c.text.replace(/[\s、。！？!?「」『』…・]/g, '')].length;
  fs.copyFileSync(file, path.join(LIB, 'a', `${c.id}.mp3`));
  index.push({
    id: c.id, text: c.text, unit: chars <= 7 ? 'phrase' : 'sentence', src: c.src,
    dur: Math.round(dur * 100) / 100, voice: median < VOICE_SPLIT_HZ ? 'lower' : 'higher', voiceId: c.voiceId,
    contour: resample(norm.points, 48).map((v) => Math.round(v * 100) / 100),
    credit: c.credit,
  });
}
// stable order: by source, then id
index.sort((a, b) => (a.src + a.id).localeCompare(b.src + b.id));
fs.writeFileSync(path.join(LIB, 'index.json'), JSON.stringify({ generatedAt: new Date().toISOString(), clips: index }));
const count = (f) => index.filter(f).length;
console.log(`library: ${index.length} clips (dropped ${dropped}) · tatoeba ${count((c) => c.src === 'tatoeba')} · librivox ${count((c) => c.src === 'librivox')}`
  + ` · phrase ${count((c) => c.unit === 'phrase')} · sentence ${count((c) => c.unit === 'sentence')}`
  + ` · lower ${count((c) => c.voice === 'lower')} · higher ${count((c) => c.voice === 'higher')}`
  + ` · voices ${new Set(index.map((c) => c.voiceId)).size}`);
