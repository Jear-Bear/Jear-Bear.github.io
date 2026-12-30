// sw.js — offline support for the tools, the guide and the main pages (registered by scripts/app/shell.js).
// Network first, so a deploy shows up straight away; the saved copy is only used
// when the network fails or is very slow. Images and fonts come from the cache first.
const PAGES = 'jd-pages-v1';
const ASSETS = 'jd-assets-v1';
const PACKS = 'jd-offline-v1';                 // downloads from /account/ (scripts/app/offline.js); only removed there
const MAX_ASSETS = 700;
const SLOW_MS = 3500;
const SKIP = /^\/(desk\/|sponsor|sponsorships|discord|activity|workers|hako-)/;   // private or embedded pages
const OFFLINE = /^\/($|(tools|guide|about|projects|contact|account)\/)/;           // pages that open without a connection once visited
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('jd-') && k !== PAGES && k !== ASSETS && k !== PACKS) await caches.delete(k);
  await self.clients.claim();
})()));

const usable = (r) => r && (r.ok || r.type === 'opaque') && !r.redirected && r.status !== 206;

async function put(name, req, res) {
  try {
    const c = await caches.open(name);
    await c.put(req, res);
    if (name === ASSETS) {
      const keys = await c.keys();
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await c.delete(k);
    }
  } catch { /* storage full: carry on without a saved copy */ }
}

// From a download, any version will do: it's only asked when there's no connection
const packed = async (req) => (await caches.open(PACKS)).match(req, { ignoreSearch: true });

async function networkFirst(e, name) {
  const page = name === PAGES;
  const saved = await (await caches.open(name)).match(e.request, { ignoreSearch: page });
  const net = fetch(e.request).then((res) => {
    if (usable(res)) e.waitUntil(put(name, page ? new URL(e.request.url).pathname : e.request, res.clone()));
    return res;
  });
  if (!saved) return net.catch(async (err) => { const p = await packed(e.request); if (p) return p; throw err; });
  net.catch(() => {});
  let timer;
  const slow = new Promise((r) => { timer = setTimeout(() => r(saved), SLOW_MS); });
  return Promise.race([net.catch(() => saved), slow]).finally(() => clearTimeout(timer));
}

async function cacheFirst(e) {
  const saved = await caches.match(e.request);
  if (saved) return saved;
  let res;
  try { res = await fetch(e.request); } catch (err) { const p = await packed(e.request); if (p) return p; throw err; }
  if (usable(res)) e.waitUntil(put(ASSETS, e.request, res.clone()));
  return res;
}

self.addEventListener('fetch', (e) => {
  const { request: r } = e;
  if (r.method !== 'GET' || r.headers.has('range')) return;
  if (FONTS.test(r.url)) { e.respondWith(cacheFirst(e)); return; }
  const u = new URL(r.url);
  if (u.origin !== location.origin || SKIP.test(u.pathname)) return;
  if (r.mode === 'navigate') {
    // Sign-in links carry a token: leave them alone
    if (/[?&](login|token|code)=/.test(u.search)) return;
    if (OFFLINE.test(u.pathname)) e.respondWith(networkFirst(e, PAGES));
    return;
  }
  if (/^(image|font)$/.test(r.destination)) { e.respondWith(cacheFirst(e)); return; }
  if (/\.(css|js|mjs|json|webmanifest)$/.test(u.pathname)) e.respondWith(networkFirst(e, ASSETS));
});

// The first visit loads before this worker is in charge, so the page sends
// over what it used; from then on that tool opens offline.
self.addEventListener('message', (e) => {
  if (!e.data || e.data.type !== 'warm') return;
  e.waitUntil((async () => {
    const assets = await caches.open(ASSETS);
    for (const url of e.data.urls.slice(0, 150)) {
      const u = new URL(url);
      if (u.origin !== location.origin && !FONTS.test(url)) continue;
      if (SKIP.test(u.pathname) || await assets.match(url)) continue;
      try { const res = await fetch(url, FONTS.test(url) ? { mode: 'cors' } : {}); if (usable(res)) await assets.put(url, res); } catch { /* next time */ }
    }
    const path = new URL(e.data.page).pathname;
    if (OFFLINE.test(path)) { try { const res = await fetch(path); if (usable(res)) await put(PAGES, path, res); } catch { /* next time */ } }
  })());
});
