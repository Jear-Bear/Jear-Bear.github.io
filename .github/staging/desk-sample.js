// The Sponsor desk with made-up data and no sign-in, at staging's /desk/sample/: the real page and code,
// with the server's answers coming from sample-data.js (desk-data.mjs; a script, since the
// page's policy lets it fetch from nowhere but the server). Staging only; what you do is kept in this browser.
// A button takes the connection away, to try playing offline: while it's gone, one brand writes again.
(() => {
  const real = window.fetch.bind(window), read = Storage.prototype.getItem, KEPT = 'desk-sample';
  Storage.prototype.getItem = function (k) { return k === 'crm.session' ? JSON.stringify({ token: 'sample', expiresAt: Date.now() + 3600000 }) : read.call(this, k); };
  const answer = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const no = (error, status = 400) => answer({ error }, status);
  // The pretend server: what was done here, on top of the made-up data. The same rules as offline play
  let server = { sent: {}, done: {}, away: null, keys: {}, items: [], gone: false };
  try { server = { ...server, ...JSON.parse(localStorage.getItem(KEPT)) }; } catch { /* new here */ }
  const save = () => { try { localStorage.setItem(KEPT, JSON.stringify(server)); } catch { /* only until it closes */ } };
  const all = window.deskSample; const mods = Promise.all([import('./pretend.js'), import('../../scripts/manage/offline-rules.js'), import('../../scripts/manage/game.js')]);

  window.fetch = async (url, init = {}) => {
    const at = String(url).indexOf('/api/');
    if (at < 0) return real(url, init);
    if (server.gone) { await new Promise((r) => { setTimeout(r, 60); }); throw new TypeError('No connection (pretend)'); }
    const [p, rules, game] = await mods; const path = decodeURIComponent(String(url).slice(at + 5)), [name, query] = path.split('?'), [area, what, id] = name.split('/'), method = init.method || 'GET', body = init.body ? JSON.parse(init.body) : {};
    const get = (x) => rules.overlay(x, all[x], server.items); const desk = get('state');
    const threads = p.conversations(desk, server), one = (x) => threads.find((t) => t.id === x) || null;
    const calendar = () => rules.overlay('calendar?', all[Object.keys(all).find((k) => k.startsWith('calendar'))] || { items: [], series: [] }, server.items);
    const made = (i) => {
      const list = [i]; const from = i.kind === 'decide' && i.of === 'proposal' && i.yes && all.review.proposals.find((x) => x.id === i.id);
      if (from && (from.proposed.company || {}).name) { const co = crypto.randomUUID(); list.push({ key: co, at: Date.now(), kind: 'new', type: 'companies', id: co, data: from.proposed.company }); if (from.proposed.deal) { const d = crypto.randomUUID(); list.push({ key: d, at: Date.now(), kind: 'new', type: 'deals', id: d, data: { ...from.proposed.deal, company_id: co } }); } }
      list.forEach((x) => { server.items = rules.fold(server.items, x); }); save();
    };
    const send = (b) => { if (server.keys[b.key]) return; server.keys[b.key] = 'sent'; if (b.thread) server.sent[b.thread] = [...(server.sent[b.thread] || []), { text: b.text, at: Date.now() }]; save(); };
    const facts = () => {
      const g = get('game'), c = calendar(); const decided = {}; for (const k of ['proposals', 'ideas', 'suggestions']) all.review[k].forEach((x) => { decided[x.id] = { status: 'open', brand: x.kind === 'new_company_deal' ? (x.proposed.company || {}).name : null }; });
      server.items.filter((i) => i.kind === 'decide').forEach((i) => { decided[i.id] = { status: i.yes ? 'yes' : 'no' }; });
      return { ms: Date.now(), state: desk, steps: new Set(g.steps), items: g.items, room: g.picks, files: Object.fromEntries(g.files.map((f) => [f.brand, f])), decided, cal: Object.fromEntries(c.items.map((x) => [x.id, x])), occurrences: Object.fromEntries(c.items.filter((x) => x.series_id).map((x) => [`${x.series_id}:${x.original_date}`, x])), ids: new Set([...c.items, ...all.activities].map((x) => x.id).concat(server.items.map((i) => i.id))), sent: server.keys, threads: Object.fromEntries(threads.map((t) => [t.id, t])) };
    };

    if (area === 'health') return answer({ ok: true });
    if (area === 'offline') {
      if (what === 'check') {
        const results = rules.lookAll(body.items, facts()); const mails = body.items.filter((i, n) => ['ok', 'yours'].includes(results[n].state) && ['mail', 'gmail'].includes(i.kind) && !i.sure);
        Object.entries(p.pretendCheck(mails)).forEach(([key, why]) => Object.assign(results.find((r) => r.key === key), { state: 'changed', why, can: 'accept', by: 'claude' }));
        return answer({ results, claude: { on: mails.length > 0, read: mails.length, failed: null } });
      }
      const i = body.item, r = rules.look(i, facts()); if (r.state !== 'ok') return answer({ key: i.key, ...r });
      if (i.kind === 'mail') send(i); else if (i.kind === 'put-away') { server.done[i.thread] = i.message; save(); } else made(i);
      return answer({ key: i.key, state: 'done' });
    }
    // The inbox and Claude: the same made-up ones the staging Worker uses (src/pretend.js)
    if (area === 'mail' || (area === 'claude' && what !== 'grants')) {
      if (area === 'mail') {
        if (!what) return answer({ ready: true, connected: true, pretend: true, threads: p.listed(threads) });
        if (what === 'thread') return one(id) ? answer(one(id)) : no('That email is gone', 404);
        if (what === 'send') { send(body); return answer({ sent: true }); }
        if (what === 'done') { server.done[body.thread] = body.message; save(); return answer({ done: true }); }
      } else {
        if (!what) return answer({ on: true, pretend: true, level: 'best', limit: 5, voice: '', used: 0, uses: 0 });
        if (what === 'write') return p.spoken(p.pretendEmail(desk, body, one(body.thread)));
        if (what === 'plan') return answer(p.pretendPlan(desk, body, one(body.thread)));
        if (what === 'ask') return p.spoken(p.pretendAnswer(desk, body.question || ''));
      }
    }
    if (method !== 'GET' && area === 'game' && /^selfie/.test(what)) {
      if (what === 'selfie-drop') { all.game.shots = all.game.shots.filter((x) => x.key !== body.key); return answer({ ok: true }); }
      const at = new Date().toISOString(), shot = { key: `me:${at}`, at, on: all.game.today, label: 'Selfie', stage: all.game.room.stage, items: get('game').items }; all.game.shots = [shot, ...(all.game.shots || [])]; return answer(shot);
    }
    if (method !== 'GET') {
      let items = null;
      try { items = rules.toItem(method, name, body, { state: desk, game: get('game'), review: get('review'), mail: { threads }, thread: one, calItem: (x) => calendar().items.find((q) => q.id === x) || null, occurrence: () => null }, { key: crypto.randomUUID(), at: Date.now() }); } catch (err) { return no(err.message, err.status || 400); }
      if (!items) return no('This is the sample: that isn’t part of it.');
      items.forEach(made); const i = items[0]; const list = what === 'pass-batch' ? { results: items.map((x) => ({ id: x.id })) } : null;
      return answer(list || (['new', 'edit', 'archive'].includes(i.kind) && rules.TYPES[i.type][1] ? get('state')[i.type].find((x) => x.id === i.id) : { ok: true }) || {});
    }
    if (name === 'activities') {
      const q = new URLSearchParams(query); return answer(rules.overlay(path, all.activities.filter((a) => ['company_id', 'deal_id'].every((k) => !q.get(k) || a[k] === q.get(k))), server.items));
    }
    if (name === 'game') {
      const g = get('game'), more = server.items.filter((i) => i.kind === 'step' && i.done && !all.game.steps.includes(`${i.video_id}:${i.step}`)).reduce((n, i) => n + (game.POINTS[i.step] || 0), 0), lv = game.levelFor(g.total + more);
      return answer({ ...g, ...lv, total: g.total + more, week: g.week + more });
    }
    if (name === 'calendar') return answer({ ...calendar(), from: new URLSearchParams(query).get('from'), to: new URLSearchParams(query).get('to') });
    const hit = all[path] ?? all[name] ?? all[`${name}?post=crossword`];
    return hit && !hit.error ? answer(rules.overlay(name, hit, server.items)) : no((hit && hit.error) || 'Not in the sample', 404);
  };

  // The switch, for trying it without pulling a cable
  addEventListener('DOMContentLoaded', () => {
    const box = document.createElement('div'); Object.assign(box.style, { position: 'fixed', left: '92px', bottom: '6px', zIndex: 9999, display: 'flex', gap: '6px' }); new MutationObserver(() => { box.style.display = document.body.classList.contains('has-os') ? 'none' : 'flex'; }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const make = (fn) => { const b = document.createElement('button'); b.type = 'button'; Object.assign(b.style, { padding: '3px 9px', font: '600 11px/1.4 system-ui,sans-serif', color: '#fff', background: '#1f1c18', border: '1px solid #fff', borderRadius: '4px', cursor: 'pointer' }); b.onclick = fn; box.append(b); return b; };
    const flip = make(async () => {
      server.gone = !server.gone; if (server.gone) server.away = Date.now(); save(); name();
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg && reg.active) reg.active.postMessage({ gone: server.gone });
      dispatchEvent(new Event(server.gone ? 'offline' : 'online'));
    });
    const name = () => { flip.textContent = server.gone ? 'Bring the connection back' : 'Pretend the connection is gone'; }; name();
    make(() => { if (server.gone) return; localStorage.removeItem(KEPT); indexedDB.deleteDatabase('desk-offline-sample'); location.reload(); }).textContent = 'Start the sample over';
    document.body.append(box);
  });
})();
