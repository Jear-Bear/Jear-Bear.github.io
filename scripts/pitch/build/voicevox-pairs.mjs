// voicevox-pairs.mjs — synthetic recordings for Pitch Mirror's minimal pairs.
//
// No native speaker has recorded both words of most classic pairs (雨/飴,
// 箸/橋/端…), so this makes them with VOICEVOX, setting the accent by hand
// (AquesTalk kana: ' after the mora where pitch drops) so each clip says the
// intended pattern rather than a dictionary guess. Each word is said with が
// after it, because odaka and heiban words (花/鼻) only differ on the
// particle. Every clip is checked with the page's own scorer against its
// textbook pattern; ones that miss are left out.
//
// Needs a VOICEVOX engine at VV (default http://localhost:50021).
// Writes OUT/vv/<id>.mp3 and OUT/pairs.json.
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { CLIPS } from '../data/clips.js';
import { detectPitch } from '../engine/pitch-detect.js';
import { normalizeTrace, resample, moraPattern, synthContour } from '../engine/contour.js';
import { alignedScore } from '../engine/scoring.js';
import { fixOctaves } from '../dub.js';

const VV = process.env.VV || 'http://localhost:50021';
const OUT = process.env.OUT || 'out';
fs.mkdirSync(path.join(OUT, 'vv'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'rejected'), { recursive: true });

// Characters whose terms allow use on a site like this with a credit line
// ("VOICEVOX:<name>"). Normal style of each.
const WANT = ['ずんだもん', '四国めたん', '春日部つむぎ', '玄野武宏', '青山龍星'];

const kata = (s) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
// pattern with the particle as one more mora
function withParticle(p, n) {
  if (!p.drop) return { kind: 'heiban', drop: 0 };          // stays high through が
  if (p.drop === 1) return { kind: 'atamadaka', drop: 1 };
  return { kind: 'nakadaka', drop: p.drop };               // odaka: drops onto が
}

async function get(url, init) {
  const r = await fetch(url, init);
  if (!r.ok) throw new Error(`${r.status} ${url}: ${await r.text()}`);
  return r;
}

const speakers = await (await get(`${VV}/speakers`)).json();
const voices = [];
for (const name of WANT) {
  const sp = speakers.find((s) => s.name === name);
  const st = sp && (sp.styles.find((x) => x.name === 'ノーマル') || sp.styles[0]);
  if (st) voices.push({ name, id: st.id });
}
console.log('voices:', voices.map((v) => `${v.name}#${v.id}`).join(', '));

const pairWords = CLIPS.filter((c) => c.pair);
const out = [];
let made = 0, rejected = 0;
for (const w of pairWords) {
  // nouns get が (odaka/heiban only differ on a following particle); verbs
  // like 切る/着る already differ on their own and が after a verb isn't natural
  const verb = /[\u4e00-\u9fff]る$/.test(w.text);
  const moras = verb ? [...w.moras] : [...w.moras, 'が'];
  const pat = verb ? { kind: w.pattern.kind, drop: w.pattern.drop } : withParticle(w.pattern, moras.length);
  // kana with the accent mark after the drop mora; heiban marks the last mora (no drop inside)
  const k = kata(moras.join(''));
  const markAt = pat.drop || moras.length;
  const chars = [...k];
  const kana = chars.slice(0, markAt).join('') + "'" + chars.slice(markAt).join('');
  const target = synthContour(moraPattern(pat.kind, pat.drop, moras.length));
  for (const v of voices) {
    const id = `vv-${w.id}-${v.id}`;
    try {
      const phrases = await (await get(`${VV}/accent_phrases?text=${encodeURIComponent(kana)}&speaker=${v.id}&is_kana=true`, { method: 'POST' })).json();
      const query = await (await get(`${VV}/audio_query?text=${encodeURIComponent(k)}&speaker=${v.id}`, { method: 'POST' })).json();
      query.accent_phrases = phrases;
      query.prePhonemeLength = 0.1; query.postPhonemeLength = 0.15; query.outputSamplingRate = 24000;
      const wav = Buffer.from(await (await get(`${VV}/synthesis?speaker=${v.id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(query),
      })).arrayBuffer());
      const wavFile = path.join(OUT, 'vv', `${id}.wav`);
      fs.writeFileSync(wavFile, wav);
      // check it with the page's scorer
      const pcm = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', wavFile, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-']);
      const x = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
      const samples = [];
      for (let i = 0; i + 1024 < x.length; i += 160) { const r = detectPitch(x.subarray(i, i + 1024), 16000); samples.push({ t: i / 16000, hz: r ? r.hz : 0 }); }
      const norm = normalizeTrace(fixOctaves(samples));
      const score = norm.points.length > 5 ? alignedScore(norm.points, target).score : 0;
      if (score < 70) {
        rejected++; console.log(`  reject ${w.text} ${v.name}: ${score}`);
        fs.renameSync(wavFile, path.join(OUT, 'rejected', `${id}.wav`));
        fs.writeFileSync(path.join(OUT, 'rejected', `${id}.json`), JSON.stringify({ kana, score, hz: samples.map((x) => Math.round(x.hz)) }));
        continue;
      }
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', wavFile, '-ac', '1', '-ar', '22050', '-b:a', '40k', path.join(OUT, 'vv', `${id}.mp3`)]);
      fs.rmSync(wavFile);
      out.push({
        id, text: verb ? w.text : `${w.text}が`, reading: verb ? w.reading : `${w.reading}が`, moras, pattern: pat, pair: w.pair, type: 'word',
        contour: resample(norm.points, 48).map((n) => Math.round(n * 100) / 100), score,
        credit: { author: `VOICEVOX:${v.name}`, license: 'Synthetic voice (VOICEVOX)', url: 'https://voicevox.hiroshiba.jp/' },
      });
      made++;
    } catch (e) {
      rejected++; console.log(`  fail ${w.text} ${v.name}: ${e.message}`);
    }
  }
}
fs.writeFileSync(path.join(OUT, 'pairs.json'), JSON.stringify({ generatedAt: new Date().toISOString(), clips: out }));
console.log(`VOICEVOX pairs: ${made} clips, ${rejected} left out, ${new Set(out.map((c) => c.pair)).size} pairs`);
