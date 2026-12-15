// tatoeba.mjs — Japanese sentences with native audio from Tatoeba.
//
// Only recordings whose contributor chose a license that allows reuse with
// credit (CC BY, CC BY-SA, CC0) are taken; NC/ND and unlicensed recordings are
// skipped, as Tatoeba's downloads page asks. Each clip keeps its contributor,
// license and attribution URL, which the page shows while you practice.
//
// Writes OUT/raw/<id>.mp3 and appends to OUT/clips.jsonl. Resumes: clips
// already listed are skipped. Stops after BUDGET_MIN minutes.
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const OUT = process.env.OUT || 'out';
const BUDGET_MS = (+process.env.BUDGET_MIN || 15) * 60000;
const MAX = +process.env.TATOEBA_MAX || 2500;      // clips in total
const PER_VOICE = +process.env.TATOEBA_PER_VOICE || 400; // keep the voice mix varied
const UA = 'JaredDesuSite/1.0 (https://jareddesu.com; jared@jareddesu.com) pitch-mirror-library';
const t0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(path.join(OUT, 'raw'), { recursive: true });
const TMP = path.join(OUT, 'tmp'); fs.mkdirSync(TMP, { recursive: true });

const LIST = path.join(OUT, 'clips.jsonl');
const have = new Map();
if (fs.existsSync(LIST)) for (const l of fs.readFileSync(LIST, 'utf8').split('\n')) { if (l.trim()) { const c = JSON.parse(l); have.set(c.id, c); } }
const done = new Set(have.keys());
const perVoice = {};
for (const c of have.values()) if (c.src === 'tatoeba') perVoice[c.voiceId] = (perVoice[c.voiceId] || 0) + 1;
let count = Object.values(perVoice).reduce((a, b) => a + b, 0);

async function download(url, file) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

// 1) which sentences have audio, and under what license
const audioTar = path.join(TMP, 'sentences_with_audio.tar.bz2');
if (!fs.existsSync(audioTar)) await download('https://downloads.tatoeba.org/exports/sentences_with_audio.tar.bz2', audioTar);
const audioCsv = execFileSync('tar', ['-xjOf', audioTar], { maxBuffer: 1 << 30 }).toString('utf8');

// 2) the Japanese sentences themselves
let jpn = new Map();
const perLang = path.join(TMP, 'jpn_sentences.tsv.bz2');
try {
  if (!fs.existsSync(perLang)) await download('https://downloads.tatoeba.org/exports/per_language/jpn/jpn_sentences.tsv.bz2', perLang);
  const tsv = execFileSync('bzip2', ['-dc', perLang], { maxBuffer: 1 << 30 }).toString('utf8');
  for (const line of tsv.split('\n')) { const [id, lang, text] = line.split('\t'); if (lang === 'jpn' && text) jpn.set(id, text); }
} catch (e) {
  console.warn('per-language export failed, using the full export:', e.message);
  const all = path.join(TMP, 'sentences.tar.bz2');
  if (!fs.existsSync(all)) await download('https://downloads.tatoeba.org/exports/sentences.tar.bz2', all);
  const tsv = execFileSync('tar', ['-xjOf', all], { maxBuffer: 1 << 31 }).toString('utf8');
  for (const line of tsv.split('\n')) { const [id, lang, text] = line.split('\t'); if (lang === 'jpn' && text) jpn.set(id, text); }
}
console.log(`Japanese sentences: ${jpn.size}`);

const OK_LICENSE = (l) => /^CC0/i.test(l) || (/^CC BY/i.test(l) && !/NC|ND/i.test(l));
const cand = [];
for (const line of audioCsv.split('\n')) {
  const [sid, aid, user, license, attribution] = line.split('\t');
  if (!sid || !jpn.has(sid) || !OK_LICENSE(license || '')) continue;
  const text = jpn.get(sid).trim();
  const len = [...text.replace(/[\s、。！？!?「」『』…・]/g, '')].length;
  if (len < 3 || len > 36) continue;           // a breath or two, not a paragraph
  if (/[A-Za-z0-9]/.test(text)) continue;      // romaji/numbers read unpredictably
  cand.push({ sid, aid, user, license, attribution: attribution && attribution !== '\\N' ? attribution : `https://tatoeba.org/user/profile/${user}`, text });
}
console.log(`candidates (reusable license): ${cand.length} from ${new Set(cand.map((c) => c.user)).size} voices`);
// shuffle deterministically so each run picks a fair mix of voices
cand.sort((a, b) => ((+a.aid * 2654435761) % 4294967296) - ((+b.aid * 2654435761) % 4294967296));

const out = fs.createWriteStream(LIST, { flags: 'a' });
let added = 0, failed = 0;
for (const c of cand) {
  if (count >= MAX || Date.now() - t0 > BUDGET_MS) break;
  const id = `t${c.aid}`;
  if (done.has(id) || (perVoice[c.user] || 0) >= PER_VOICE) continue;
  const src = path.join(TMP, `${id}.src`);
  try {
    await download(`https://tatoeba.org/audio/download/${c.aid}`, src);
    // mono 22 kHz MP3, silence trimmed at both ends
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', src,
      '-af', 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.08,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.12,areverse',
      '-ac', '1', '-ar', '22050', '-b:a', '40k', path.join(OUT, 'raw', `${id}.mp3`)]);
    fs.rmSync(src, { force: true });
    out.write(JSON.stringify({
      id, src: 'tatoeba', text: c.text, voiceId: c.user,
      credit: { author: c.user, license: c.license, url: c.attribution, sentence: `https://tatoeba.org/sentences/show/${c.sid}` },
    }) + '\n');
    done.add(id); perVoice[c.user] = (perVoice[c.user] || 0) + 1; count++; added++;
  } catch (e) {
    failed++;
    if (failed < 10) console.warn(`skip ${id}: ${e.message}`);
  }
  await sleep(250); // be gentle with Tatoeba's server
}
out.end();
console.log(`Tatoeba: +${added} clips (${count} total, ${failed} failed)`);
