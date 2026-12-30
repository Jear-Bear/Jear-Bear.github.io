// The Sponsor desk with made-up data and no sign-in, at staging's /desk/sample/: the real page and code,
// with the server's answers coming from sample-data.js (desk-data.mjs; a script, since the
// page's policy lets it fetch from nowhere but the server). Staging only; nothing is saved.
(() => {
  const real = window.fetch.bind(window), read = Storage.prototype.getItem;
  Storage.prototype.getItem = function (k) { return k === 'crm.session' ? JSON.stringify({ token: 'sample', expiresAt: Date.now() + 3600000 }) : read.call(this, k); };
  const answer = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  window.fetch = async (url, init = {}) => {
    const at = String(url).indexOf('/api/');
    if (at < 0) return real(url, init);
    if ((init.method || 'GET') !== 'GET') return answer({ error: 'This is the sample: nothing is saved here.' }, 400);
    const all = window.deskSample, path = decodeURIComponent(String(url).slice(at + 5)), [name, query] = path.split('?');
    if (name === 'activities') {
      const q = new URLSearchParams(query);
      return answer(all.activities.filter((a) => ['company_id', 'deal_id'].every((k) => !q.get(k) || a[k] === q.get(k))));
    }
    const hit = all[path] ?? all[name] ?? all[`${name}?post=crossword`];
    return hit && !hit.error ? answer(hit) : answer({ error: (hit && hit.error) || 'Not in the sample' }, 404);
  };
})();
