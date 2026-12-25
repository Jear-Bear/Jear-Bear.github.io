// offline.js — downloads for using the site without a connection. Pages you visit are kept
// anyway (sw.js); this saves whole sets up front, in a cache of their own that sw.js falls
// back to and never clears.
//
// A download reads its pages, follows their styles, scripts and images, and adds the data
// files listed in data/offline.json (scripts/app/build-offline.py).

const CACHE = 'jd-offline-v1';
const STATE = 'jareddesu.offline.v1';
const ORIGIN = location.origin;
const COMMON = ['/', '/tools/', '/account/'];
export const PACKS = {
  trainers: { name: 'Trainers', what: 'Kana, Kanji, Nandoku and JIS Grind, with stroke order for every jōyō and jinmeiyō kanji', pages: ['/tools/kana/', '/tools/kanji/', '/tools/nandoku/', '/tools/jis/'] },
  games: { name: 'Crossword and Wordle', what: 'Today’s puzzles and the next few days', pages: ['/tools/crossword/', '/tools/wordle/'] },
  guide: { name: 'The guide', what: 'All the chapters, with pictures and audio', pages: ['/guide/'] },
};
export const supported = 'caches' in window && 'serviceWorker' in navigator && window.isSecureContext;

const read = () => { try { return JSON.parse(localStorage.getItem(STATE) || '{}') || {}; } catch { return {}; } };
const write = (s) => { try { localStorage.setItem(STATE, JSON.stringify(s)); } catch { /* private mode */ } dispatchEvent(new CustomEvent('jd-offline')); };
export const state = () => read();
let listCache = null;
export const lists = () => listCache || (listCache = fetch('/data/offline.json').then((r) => { if (!r.ok) throw new Error('offline.json'); return r.json(); }).catch((e) => { listCache = null; throw e; }));

const pad = (n) => String(n).padStart(2, '0');
const days = (n) => Array.from({ length: n }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; });
const JS = /(?:\bfrom\s*|\bimport\s*\(?\s*|new URL\(\s*)(['"`])([^'"`${}\s]+?\.m?js(?:\?[^'"`]*)?)\1/g;
const CSS = /url\(\s*['"]?([^'")]+)['"]?\s*\)/g;
const SKIP = /^\/(sponsor|sponsorships|discord|activity|workers|hako-|tools\/pitch)/;

// What a file asks for next
function links(url, type, body) {
  const out = [], add = (u, base = url) => { try { out.push(new URL(u, base).href); } catch { /* not an address */ } };
  if (/html/.test(type)) {
    const doc = new DOMParser().parseFromString(body, 'text/html');
    doc.querySelectorAll('script[src], img[src], audio[src], source[src]').forEach((n) => add(n.getAttribute('src')));
    doc.querySelectorAll('link[rel~="stylesheet"], link[rel~="icon"], link[rel="manifest"], link[rel="apple-touch-icon"]').forEach((n) => add(n.getAttribute('href')));
  } else if (/javascript/.test(type)) {
    for (const m of body.matchAll(JS)) if (/^[./]|^https?:/.test(m[2])) add(m[2]);
  } else if (/css/.test(type)) for (const m of body.matchAll(CSS)) if (!m[1].startsWith('data:')) add(m[1]);
  return out;
}

// Google's font files come in slices; the ones with Latin letters and kana cover the pages
async function fonts(cssUrl, cache) {
  const res = await fetch(cssUrl, { mode: 'cors' });
  if (!res.ok) return;
  const css = await res.clone().text();
  await cache.put(cssUrl, res);
  const faces = css.split('@font-face').filter((f) => /U\+0000-00ff|U\+(20|21)(,|;|-)|U\+304\d|U\+30a\d/i.test(f)).map((f) => (f.match(/url\(([^)]+)\)/) || [])[1]).filter(Boolean);
  await each(faces, 4, async (u) => { if (!(await cache.match(u))) { const r = await fetch(u, { mode: 'cors' }); if (r.ok) await cache.put(u, r); } });
}

async function each(items, n, run) {
  const q = [...items];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) await run(q.shift()); }));
}

async function clean(res) {                        // a redirected answer can't be replayed for a page
  return res.redirected ? new Response(await res.clone().blob(), { status: res.status, headers: res.headers }) : res.clone();
}

let stop = null;
export const busy = () => Boolean(stop);
export function cancel() { if (stop) stop.abort(); }

// onStep(share): 0 to 1
export async function download(id, { onStep = () => {}, light = false } = {}) {
  if (stop) throw new Error('Another download is running');
  const ctl = stop = new AbortController();
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    const list = (await lists())[id], cache = await caches.open(CACHE), seen = new Set(), failed = [];
    let bytes = 0, todo = 0, done = 0;
    const step = () => onStep(Math.min(0.99, (done / Math.max(1, todo)) * (list.strokes && !light ? 0.6 : 1)));
    const take = async (url) => {
      const u = new URL(url); u.hash = '';
      if (seen.has(u.href) || u.origin !== ORIGIN || SKIP.test(u.pathname)) { if (/^https:\/\/fonts\.googleapis/.test(url) && !seen.has(url)) { seen.add(url); await fonts(url, cache).catch(() => {}); } return []; }
      seen.add(u.href); todo++; step();
      try {
        const res = await fetch(u.href, { cache: 'no-cache', signal: ctl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const type = res.headers.get('content-type') || '', text = /html|javascript|css/.test(type) ? await res.clone().text() : null;
        const blob = text == null ? await res.clone().blob() : null;
        bytes += blob ? blob.size : text.length;
        await cache.put(/html/.test(type) ? u.origin + u.pathname : u.href, await clean(res));
        return text ? links(u.href, type, text) : [];
      } catch (e) { if (ctl.signal.aborted) throw e; if (!/^404$/.test(e.message)) failed.push(u.pathname); return []; } finally { done++; step(); }
    };
    let next = [...COMMON, ...PACKS[id].pages].map((p) => ORIGIN + p);
    if (id === 'guide') next.push(...(await (await fetch('/guide/chapters.json')).json()).map((c) => `${ORIGIN}/guide/${c.slug}/`));
    if (id === 'games') next.push(...days(8).map((d) => `${ORIGIN}/data/crossword/puzzles/${d}.json`));
    next.push(...list.files.map((f) => ORIGIN + f));
    while (next.length) {
      const found = [];
      await each([...new Set(next)], 6, async (u) => { found.push(...await take(u)); });
      next = found.filter((u) => !seen.has(u));
    }
    if (failed.length) throw new Error(failed.length > 3 || !navigator.onLine ? 'The connection dropped. Try again: what’s already saved is kept.' : `Couldn’t get ${failed[0]}. Try again in a bit.`);
    if (list.strokes && !light) {
      const res = await fetch(list.strokes, { signal: ctl.signal });
      if (!res.ok) throw new Error('Couldn’t get the kanji strokes. Try again in a bit.');
      const all = Object.entries(await res.json());
      let n = 0;
      await each(all, 12, async ([hex, d]) => {
        if (ctl.signal.aborted) throw new DOMException('Stopped', 'AbortError');
        const body = JSON.stringify(d); bytes += body.length;
        await cache.put(`${ORIGIN}/data/kanji/k/${hex}.json`, new Response(body, { headers: { 'Content-Type': 'application/json' } }));
        if (++n % 60 === 0) onStep(0.6 + 0.39 * (n / all.length));
      });
    }
    await prune(cache, id);
    const s = read(), old = s[id];
    s[id] = { at: light && old ? old.at : Date.now(), checked: Date.now(), bytes: light && old ? old.bytes : bytes, urls: [...seen].map((u) => u.replace(ORIGIN, '')) };
    write(s);
    onStep(1);
  } finally { stop = null; }
}

// Past days' puzzles don't need keeping
async function prune(cache, id) {
  if (id !== 'games') return;
  const today = days(1)[0];
  for (const k of await cache.keys()) { const m = k.url.match(/\/puzzles\/(\d{4}-\d{2}-\d{2})\.json/); if (m && m[1] < today) await cache.delete(k); }
}

export async function remove(id) {
  const s = read(), mine = s[id];
  if (!mine) return;
  delete s[id];
  const kept = new Set(Object.values(s).flatMap((p) => p.urls || [])), cache = await caches.open(CACHE);
  if (!Object.keys(s).length) await caches.delete(CACHE);
  else {
    for (const u of mine.urls || []) if (!kept.has(u)) { await cache.delete(ORIGIN + u, { ignoreSearch: false }); await cache.delete(ORIGIN + u.split('?')[0]); }
    if (id === 'trainers') for (const k of await cache.keys()) if (/\/data\/kanji\/k\//.test(k.url)) await cache.delete(k);
  }
  write(s);
}

// Once a day: new versions of the pages and the coming days' puzzles, not the big stroke file
export async function refresh() {
  for (const [id, p] of Object.entries(read())) if (PACKS[id] && Date.now() - p.checked > 20 * 3600000) await download(id, { light: true });
}
