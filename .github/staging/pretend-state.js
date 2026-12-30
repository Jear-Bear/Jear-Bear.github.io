// What's made up on staging: shared by the pretend Discord (pretend.js) and the pretend server (link-api.js)
export const ME = { id: '700000000000000001', username: 'your.discord', avatar: null }, OLD = { id: '700000000000000002', username: 'your.old.discord', avatar: null };
// user: signed in on the site already. used: opened the tools in Discord before, so Discord has their OK
export const PEOPLE = {
  new: { name: 'New: no account yet' },
  has: { name: 'Already on the site: signed in, played today', user: 'you@example.com', played: true, used: true },
  out: { name: 'Already on the site, but signed out here', played: true, used: true },
  replace: { name: 'Has another Discord linked', user: 'you@example.com', discord: OLD, played: true },
  taken: { name: 'This Discord is on another account', user: 'you@example.com', taken: true, used: true },
};
const KEY = 'jareddesu.link.preview';
export const fresh = (kind) => {
  const p = PEOPLE[kind] || PEOPLE.new;
  try { ['jareddesu.link.auto', 'jareddesu.link.pending'].forEach((k) => sessionStorage.removeItem(k)); localStorage.removeItem('jareddesu.link.board'); } catch { /* private mode */ }
  return { kind: PEOPLE[kind] ? kind : 'new', bot: 'bot', user: p.user ? { email: p.user } : null, discord: p.discord || null, played: Boolean(p.played), ok: Boolean(p.used), on: false, pending: null, presses: 0 };
};
export function load() { try { return JSON.parse(sessionStorage.getItem(KEY)) || fresh('new'); } catch { return fresh('new'); } }
export function save(s) { try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } }
export const presses = (s) => `Presses so far: ${s.presses}`;
