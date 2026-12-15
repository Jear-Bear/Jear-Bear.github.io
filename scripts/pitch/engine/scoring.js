// scoring.js
//  · shapeScore: how closely your pitch shape follows the target (a native
//    recording, or the guide tone). This is what the page grades you on.
//  · patternScore: where the pitch falls, mora by mora. Only used when building
//    the clip library, to keep recordings whose shape matches the dictionary.
import { resample } from './contour.js?v=4';

// 0..100 from the correlation between the two pitch shapes (32 points each).
// Correlation ignores how high your voice is and how wide your range is, and
// only looks at where it rises and falls. Tested on the library: two native
// speakers saying the same word score ~88 (median); words with a different
// accent score ~0 (median). Against the library, a pass mark of 40 lets ~77%
// of correct-pattern attempts through and ~6% of wrong-pattern ones.
export const PASS = 40;
export const GREAT = 75;
export function shapeScore(attemptCurve, targetValues) {
  const a = resample(attemptCurve, 32);
  const b = resample(targetValues.map((v, i) => ({ t: i / (targetValues.length - 1 || 1), v })), 32);
  const ma = a.reduce((s, x) => s + x, 0) / 32, mb = b.reduce((s, x) => s + x, 0) / 32;
  let s = 0, sa = 0, sb = 0;
  for (let i = 0; i < 32; i++) { s += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; }
  const r = sa && sb ? s / Math.sqrt(sa * sb) : 0;
  return Math.max(0, Math.round(r * 100));
}

// Split the voiced span into n equal mora slices, call each slice high or low
// against the attempt's own mean, and find the first high→low step.
export function estimateDrop(curve, n) {
  if (curve.length < 2 || n < 1) return { drop: 0, levels: [] };
  const vs = resample(curve, n);
  const mean = vs.reduce((a, b) => a + b, 0) / n;
  const levels = vs.map((v) => (v >= mean ? 'H' : 'L'));
  let drop = 0;
  for (let i = 0; i < n - 1; i++) {
    if (levels[i] === 'H' && levels[i + 1] === 'L') { drop = i + 1; break; }
  }
  if (drop === 0 && levels[0] === 'H' && (n === 1 || levels[1] === 'L')) drop = 1;
  return { drop, levels };
}

// targetDrop: 0 for heiban (and odaka, whose fall lands on the next particle),
// else the mora after which pitch falls.
export function patternScore(attemptCurve, moraCount, targetDrop) {
  const { drop, levels } = estimateDrop(attemptCurve, moraCount);
  const diff = Math.abs(drop - targetDrop);
  const pass = diff === 0;
  let note;
  if (pass) note = 'pitch drop in the right place';
  else if (drop === 0 && targetDrop > 0) note = 'no clear drop';
  else if (targetDrop === 0 && drop > 0) note = 'fell where it should stay up';
  else note = `drop ${drop < targetDrop ? 'early' : 'late'} by ${diff} mora`;
  return { pass, diff, attemptDrop: drop, levels, note };
}

// ---------------------------------------------------------------- rise & fall
// alignedScore: do you rise and fall where the native speaker does?
//  · Pitch height and range don't matter: both curves are put on the same
//    footing (z-scores of their own normalized pitch).
//  · Timing doesn't either: your curve is lined up with theirs by dynamic time
//    warping (within ±10% of the clip), so saying a part faster or slower
//    isn't marked down.
//  · The score is the correlation along that alignment, 0..100.
// Calibrated on the word library: recordings with the same accent score 94
// (median), different accents 0; a pass mark of 70 lets 98% of same-accent
// pairs through and 7% of different-accent ones (heiban/odaka look-alikes,
// which sound the same in isolation, set aside). Also returns your curve
// re-timed onto theirs (`aligned`, target units) and, per point, whether your
// direction agrees (`agree`: 1 same, 0.5 level vs moving, 0 opposite).
export const ALIGN_PASS = 70;
export const ALIGN_GREAT = 85;
const AN = 64;
const sm5 = (a) => a.map((v, i) => (a[Math.max(0, i - 2)] + a[Math.max(0, i - 1)] + v + a[Math.min(a.length - 1, i + 1)] + a[Math.min(a.length - 1, i + 2)]) / 5);
const stats = (a) => { const m = a.reduce((s, x) => s + x, 0) / a.length; const sd = Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length) || 1; return { m, sd }; };
export function alignedScore(attemptCurve, targetValues, { band = 0.1, shift = 0 } = {}) {
  const ar = sm5(resample(attemptCurve.map((p) => ({ t: p.t + shift, v: p.v })).filter((p) => p.t >= 0 && p.t <= 1), AN));
  const br = sm5(resample(targetValues.map((v, i) => ({ t: i / (targetValues.length - 1 || 1), v })), AN));
  const sa = stats(ar), sb = stats(br);
  const a = ar.map((x) => (x - sa.m) / sa.sd), b = br.map((x) => (x - sb.m) / sb.sd);
  const w = Math.round(AN * band), INF = 1e18;
  const D = Array.from({ length: AN + 1 }, () => new Float64Array(AN + 1).fill(INF));
  D[0][0] = 0;
  for (let i = 1; i <= AN; i++) {
    for (let j = Math.max(1, i - w); j <= Math.min(AN, i + w); j++) {
      D[i][j] = (a[i - 1] - b[j - 1]) ** 2 + Math.min(D[i - 1][j], D[i][j - 1], D[i - 1][j - 1]);
    }
  }
  const path = [];
  let i = AN, j = AN;
  while (i > 0 && j > 0) {
    path.push([i - 1, j - 1]);
    const m = Math.min(D[i - 1][j - 1], D[i - 1][j], D[i][j - 1]);
    if (m === D[i - 1][j - 1]) { i--; j--; } else if (m === D[i - 1][j]) i--; else j--;
  }
  let mx = 0, my = 0;
  for (const [pi, pj] of path) { mx += a[pi]; my += b[pj]; }
  mx /= path.length; my /= path.length;
  let s = 0, sx = 0, sy = 0;
  for (const [pi, pj] of path) { s += (a[pi] - mx) * (b[pj] - my); sx += (a[pi] - mx) ** 2; sy += (b[pj] - my) ** 2; }
  const score = Math.max(0, Math.round(100 * (sx && sy ? s / Math.sqrt(sx * sy) : 0)));
  // your curve re-timed onto theirs, in their units
  const sum = new Array(AN).fill(0), cnt = new Array(AN).fill(0);
  for (const [pi, pj] of path) { sum[pj] += a[pi]; cnt[pj]++; }
  const aligned = sum.map((v, k) => sb.m + (cnt[k] ? v / cnt[k] : 0) * sb.sd);
  const dir = (arr, k) => { const d = arr[Math.min(AN - 1, k + 2)] - arr[Math.max(0, k - 2)]; return d > 0.03 ? 1 : d < -0.03 ? -1 : 0; };
  const agree = aligned.map((_, k) => { const x = dir(aligned, k), y = dir(br, k); return x === y ? 1 : x === 0 || y === 0 ? 0.5 : 0; });
  return { score, aligned, agree, target: br, path };
}
