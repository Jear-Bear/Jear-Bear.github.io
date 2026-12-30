// api.js — talks to the sponsor CRM Worker. The session token lives in
// sessionStorage (gone when the tab closes) and is sent as a Bearer token.

const TOKEN_KEY = 'crm.session';
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

export const API_BASE = LOCAL
  ? `http://${location.hostname}:8787`
  : (document.querySelector('meta[name="crm-api"]') || {}).content || '';

export class ApiError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}

// The desktop app (desktop/) keeps the session between starts, encrypted by the computer
const app = window.studioApp || null;
let memorySession = app ? app.session() : null;   // also used when sessionStorage is blocked
function readSession() {
  let s = memorySession;
  try { s = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null') || memorySession; } catch { /* storage blocked */ }
  return s && s.token && s.expiresAt > Date.now() ? s : null;
}
export const hasSession = () => Boolean(readSession());
export function clearSession() {
  memorySession = null;
  if (app) app.keep(null);
  try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ }
}

let onSignedOut = () => {};
export function whenSignedOut(fn) { onSignedOut = fn; }

export async function request(method, path, body) {
  const session = readSession();
  const headers = {};
  if (session) headers.Authorization = `Bearer ${session.token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`${API_BASE}/api/${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'omit', cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'Can’t reach the CRM server. Check your connection.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('login')) { clearSession(); onSignedOut(); }
    throw new ApiError(res.status, (data && data.error) || `Request failed (${res.status})`, data && data.details);
  }
  return data;
}

// Keeps a session the Worker gave (sign-in.js)
export function saveSession(s) {
  memorySession = s;
  if (app) app.keep(s);
  try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify(s)); return true; } catch { return false; }
}

export const api = {
  state: () => request('GET', 'state'),
  activities: (q) => request('GET', `activities?${new URLSearchParams(q)}`),
  create: (type, data) => request('POST', type, data),
  update: (type, id, data) => request('PATCH', `${type}/${id}`, data),
  archive: (type, id, archived) => request('POST', `${type}/${id}/archive`, { archived }),
  setting: (key, value) => request('PUT', `settings/${key}`, { value }),
  import: (payload) => request('POST', 'import', payload),
  export: () => request('GET', 'export'),
  logoutAll: () => request('POST', 'logout-all'),
  plan: (data) => request('POST', 'plan', data),
  uploads: () => request('GET', 'uploads'),
  refreshUploads: () => request('POST', 'uploads/refresh'),
};

// Words as Claude writes them: calls each(text so far) and gives back { text, dollars, cut } (src/claude-api.js)
export async function stream(path, body, each, signal) {
  const session = readSession(); let res;
  try {
    res = await fetch(`${API_BASE}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.token}` } : {}) }, body: JSON.stringify(body), credentials: 'omit', cache: 'no-store', signal });
  } catch (err) { throw signal && signal.aborted ? err : new ApiError(0, 'Can’t reach the desk. Check your connection.'); }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    if (res.status === 401) { clearSession(); onSignedOut(); }
    throw new ApiError(res.status, (data && data.error) || `Request failed (${res.status})`);
  }
  const reader = res.body.getReader(); const dec = new TextDecoder(); let rest = '', text = '', end = null;
  for (;;) {
    const { value, done } = await reader.read();
    rest += dec.decode(value || new Uint8Array(), { stream: !done });
    const lines = rest.split('\n'); rest = lines.pop();
    for (const l of lines) {
      if (!l.trim()) continue; const o = JSON.parse(l);
      if (o.error) throw new ApiError(502, o.error);
      if (o.again) text = ''; else if (o.t) text += o.t; else if (o.done) end = o;
      each(text);
    }
    if (done) break;
  }
  if (!end) throw new ApiError(502, 'Claude stopped halfway. Try again.');
  return { text: text.trim(), dollars: end.dollars, cut: end.cut };
}
