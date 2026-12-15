// youtube-pool.mjs — a pool of embeddable Japanese YouTube videos for Pitch
// Mirror's "Random video" button: IDs, titles and lengths only (no audio is
// downloaded; the page plays them in YouTube's own player). Refreshed weekly so
// nothing stored is more than a few days old (YouTube API terms).
//
// Env: YT_API_KEY. Writes data/pitch/youtube-pool.json.
import fs from 'fs';

const KEY = process.env.YT_API_KEY;
if (!KEY) { console.error('Missing YT_API_KEY'); process.exit(1); }
const OUT = new URL('../../../data/pitch/youtube-pool.json', import.meta.url);

// Everyday spoken Japanese: talk, vlogs, interviews, cooking, travel, explainers
const QUERIES = ['日常 vlog', '雑談 ラジオ', '街頭インタビュー', '料理 作り方 解説', '旅行 vlog 日本', '一人暮らし ルーティン', 'ゲーム実況 雑談', '解説 わかりやすく'];

async function api(path, params) {
  const u = new URL(`https://www.googleapis.com/youtube/v3/${path}`);
  Object.entries({ ...params, key: KEY }).forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u);
  const b = await r.json();
  if (!r.ok) throw new Error(`${path}: ${r.status} ${b.error && b.error.message}`);
  return b;
}
const seconds = (iso) => { const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || ''); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0; };
const KANA = /[぀-ヿ]/;

const ids = new Set();
for (const q of QUERIES) {
  // a random publish window keeps each refresh from returning the same top hits
  const after = new Date(Date.now() - (30 + Math.random() * 700) * 86400000);
  const body = await api('search', {
    part: 'id', type: 'video', q, maxResults: 50, regionCode: 'JP', relevanceLanguage: 'ja',
    videoEmbeddable: 'true', videoSyndicated: 'true', videoDuration: 'medium', safeSearch: 'strict',
    publishedAfter: after.toISOString(), publishedBefore: new Date(after.getTime() + 120 * 86400000).toISOString(),
  });
  (body.items || []).forEach((i) => i.id && i.id.videoId && ids.add(i.id.videoId));
}
const list = [...ids];
const videos = [];
for (let i = 0; i < list.length; i += 50) {
  const body = await api('videos', { part: 'snippet,contentDetails,status', id: list.slice(i, i + 50).join(',') });
  for (const v of body.items || []) {
    const dur = seconds(v.contentDetails.duration);
    const lang = v.snippet.defaultAudioLanguage || v.snippet.defaultLanguage || '';
    if (!v.status.embeddable || v.status.privacyStatus !== 'public' || v.status.madeForKids) continue;
    if (v.snippet.liveBroadcastContent !== 'none' || dur < 180 || dur > 1800) continue;
    if (!(lang.startsWith('ja') || (!lang && KANA.test(v.snippet.title)))) continue;
    videos.push({ id: v.id, title: v.snippet.title, channel: v.snippet.channelTitle, dur });
  }
}
fs.mkdirSync(new URL('.', OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), videos }, null, 1) + '\n');
console.log(`YouTube pool: ${videos.length} videos from ${ids.size} search results`);
