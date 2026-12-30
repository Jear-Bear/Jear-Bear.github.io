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
    // The inbox and Claude: the same made-up ones the staging Worker uses (src/pretend.js), kept in memory
    const [area, what, id] = String(url).slice(at + 5).split('?')[0].split('/');
    if (area === 'mail' || (area === 'claude' && what !== 'grants')) {
      const p = await import('./pretend.js'), desk = window.deskSample.state, body = init.body ? JSON.parse(init.body) : {}, saved = window.deskMail || (window.deskMail = { sent: {}, done: {} });
      const threads = p.conversations(desk, saved), one = (x) => threads.find((t) => t.id === x) || null;
      if (area === 'mail') {
        if (!what) return answer({ ready: true, connected: true, pretend: true, threads: p.listed(threads) });
        if (what === 'thread') return one(id) ? answer(one(id)) : answer({ error: 'That email is gone' }, 404);
        if (what === 'send') { if (body.thread) saved.sent[body.thread] = [...(saved.sent[body.thread] || []), { text: body.text, at: Date.now() }]; return answer({ sent: true }); }
        if (what === 'done') { saved.done[body.thread] = body.message; return answer({ done: true }); }
      } else {
        if (!what) return answer({ on: true, pretend: true, level: 'best', limit: 5, voice: '', used: 0, uses: 0 });
        if (what === 'write') return p.spoken(p.pretendEmail(desk, body, one(body.thread)));
        if (what === 'plan') return answer(p.pretendPlan(desk, body, one(body.thread)));
        if (what === 'ask') return p.spoken(p.pretendAnswer(desk, body.question || ''));
      }
    }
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
