// desk/sw.js: keeps the desk's page and code, so the studio opens without a connection (scripts/manage/offline.js).
// The network always comes first; the kept files are only for when there's none. It never keeps an answer from the
// desk's server, or the sign-in page. The site's own sw.js leaves /desk/ alone.
const CACHE = 'desk-code-v1';
const SLOW_MS = 9000;
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const PAGE = /^\/desk\/(sample\/)?$/;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const mine = (url) => { const u = new URL(url); return FONTS.test(url) || (u.origin === location.origin && !/^\/desk\/(sign-in|sw)/.test(u.pathname)); };
const name = (req) => { const u = new URL(req.url); return PAGE.test(u.pathname) ? u.origin + u.pathname : req.url; };
async function keep(req, res) {
  if (!(res.ok || res.type === 'opaque') || res.redirected || res.status === 206) return;
  try {
    const c = await caches.open(CACHE); const to = name(req); await c.put(to, res);
    const path = to.split('?')[0]; if (path !== to && !FONTS.test(to)) for (const k of await c.keys()) if (k.url !== to && k.url.split('?')[0] === path) await c.delete(k);      // the version before this one
  } catch { /* storage full: the network still works */ }
}
async function answer(e) {
  const kept = () => caches.open(CACHE).then((c) => c.match(name(e.request), { ignoreVary: true }));
  if (FONTS.test(e.request.url)) { const k = await kept(); if (k) return k; }
  const c = new AbortController(); const t = setTimeout(() => c.abort(), SLOW_MS);
  try { const res = await fetch(e.request, e.request.mode === 'navigate' ? {} : { signal: c.signal }); e.waitUntil(keep(e.request, res.clone())); return res; } catch (err) { const k = await kept(); if (k) return k; throw err; } finally { clearTimeout(t); }
}
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET' || r.headers.has('range') || !mine(r.url)) return;
  if (r.mode === 'navigate' && !PAGE.test(new URL(r.url).pathname)) return;
  e.respondWith(answer(e));
});
// The page says what it's made of, since the first visit loads before this is watching
self.addEventListener('message', (e) => {
  const list = e.data && Array.isArray(e.data.keep) ? e.data.keep.filter((u) => { try { return mine(u); } catch { return false; } }).slice(0, 200) : []; if (!list.length) return;
  e.waitUntil((async () => { const c = await caches.open(CACHE); for (const u of list) { const req = new Request(u, FONTS.test(u) && u.includes('googleapis') ? { mode: 'no-cors' } : {}); if (!(await c.match(name(req), { ignoreVary: true }))) await fetch(req).then((r) => keep(req, r)).catch(() => {}); } })());
});
