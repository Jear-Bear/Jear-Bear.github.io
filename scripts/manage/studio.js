// studio.js: the desk as a pixel studio. You walk to a place in the room and the real work opens
// beside it: Review as a stack, the deals that wait on you, the next video, the week, the money, and
// the research corner. The other tabs are the same data in full. Rules: game.js. Drawing: studio-art.js.

import { h, clear, fmtDate, fmtMoney } from './dom.js';
import { api, request } from './api.js';
import { store, reload, today, live, company, companyName, deal, dealTitle, dash, video } from './store.js';
import { WON_STAGES } from './schema.js';
import { addDays, weekStart, floorFor } from './rules.js';
import { ITEMS, CHECKS, PACK, brandKey, autoChecks, suggestVerdict, POINTS } from './game.js';
import { quests } from './studio-quests.js?v=1';
import { createComputer, THEMES, theme as osTheme, setTheme, worn } from './studio-os.js?v=2';
import { icon, arrowSheet } from './studio-os-art.js?v=2';
import { W, H, draw as paint, ground, FRONT, EDGE } from './studio-art.js?v=7';
import { refreshReviewCount, proposalCard } from './review.js?v=2';
import { openDeal, openCompany, openVideo, openPayment } from './panels.js';
import { fetchRange, itemsFor } from './cal-view.js';
import { openCalItem, openRuleItem } from './cal-panel.js';
import { invalidateInsights } from './insights-view.js';
import { button, toast, toastError, panelOpen } from './ui.js';
import { createInbox, waitingMail } from './inbox.js?v=4';
import { createOutbox, outboxCount, outboxOpen } from './outbox.js?v=1';
import { net, whenNet, sync, heldItems } from './offline.js';
import { playing, setPlaying, createPhone, createPause, createAlbum } from './studio-play.js?v=5';
import * as gfx from './studio-gfx.js?v=1';
import { mouseSpeed, setMouseSpeed, viewWidth, setViewWidth } from './studio-look.js?v=2';

// x: where a press walks him to. by: where he stands to open it from the keyboard, and box: what lights up then
const PLACES = {
  mail: { name: 'Inbox', x: 322, by: 342, box: [318, 87, 48, 30], pose: 'sit', mark: [342, 82], tab: ['pipeline', 'Pipeline tab'] },
  ask: { name: 'Ask Claude', x: 296, by: 299, box: [278, 89, 40, 27], tab: ['insights', 'Insights tab'] },
  desk: { name: 'Paper pile', x: 358, by: 367, box: [357, 98, 19, 33], mark: [366, 88], tab: ['review', 'Review tab'] },
  phone: { name: 'Phone', x: 189, by: 189, box: [174, 103, 30, 25], mark: [189, 105], tab: ['pipeline', 'Pipeline tab'] },
  camera: { name: 'Camera', x: 203, by: 221, box: [209, 99, 28, 61], mark: [221, 99], tab: ['videos', 'Videos tab'] },
  research: { name: 'Research corner', x: 156, by: 156, box: [143, 37, 25, 103], mark: [156, 41], tab: ['companies', 'Companies tab'] },
  bank: { name: 'Coin cat', x: 326, by: 319, box: [310, 62, 20, 23], mark: [318, 64], tab: ['payments', 'Payments tab'] },
  week: { name: 'Calendar', x: 262, by: 259, box: [249, 66, 23, 20], mark: [260, 66], tab: ['calendar', 'Calendar tab'] },
  shelf: { name: 'Trophies', x: 286, by: 282, box: [274, 31, 43, 16], tab: ['dashboard', 'Dashboard'] },
  city: { name: 'Window', x: 48, by: 27, box: [6, 20, 42, 88], reach: 34, tab: ['insights', 'Insights tab'] },
  pc: { name: 'Computer', x: 322, by: 342, box: [318, 87, 48, 30], pose: 'sit', mark: [342, 82], tab: ['pipeline', 'Pipeline tab'] },
  out: { name: 'Outbox', x: 322, by: 354, box: [318, 87, 48, 30], pose: 'sit', mark: [342, 82], tab: ['settings', 'Settings tab'] },      // only there after playing offline
};
// What only the computer has (the phone has them too, but in the room there's nothing to walk to), and the tabs with the same in full
const ON_PC = new Set(['mail', 'ask', 'out', 'quests', 'stats', 'album', 'tabs', 'look', 'gift']); const AT_PC = new Set(['mail', 'ask', 'out']);
const MORE = { quests: ['dashboard', 'Dashboard'], stats: ['insights', 'Insights tab'], album: ['dashboard', 'Dashboard'] };
const TABS = [['dashboard', 'Dashboard'], ['review', 'Review'], ['pipeline', 'Pipeline'], ['companies', 'Companies'], ['videos', 'Videos'], ['calendar', 'Calendar'], ['payments', 'Payments'], ['rates', 'Rate card'], ['insights', 'Insights'], ['traffic', 'Traffic'], ['users', 'Users'], ['bot', 'Bot'], ['settings', 'Settings']];
// What he has seen on the computer, so its screen only blinks for something new
const SEEN = 'crm.os.seen'; const seen = () => { try { return new Set(JSON.parse(localStorage.getItem(SEEN) || '[]')); } catch { return new Set(); } };
// Where a press on the picture goes, checked in this order
const HIT = [
  ['pc', 319, 82, 40, 36], ['ask', 278, 89, 40, 30],
  ['week', 249, 62, 23, 24], ['bank', 309, 60, 22, 27], ['shelf', 198, 16, 122, 34], ['research', 143, 34, 26, 116], ['research', 224, 56, 86, 30],
  ['phone', 172, 100, 34, 58], ['camera', 208, 98, 28, 62], ['desk', 250, 82, 134, 80], ['city', 0, 10, 116, 146],
];
const HOME = 190;
const num = new Intl.NumberFormat('en-US');
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Where you were survives a refresh of the data
let greeted = false;                      // the title shows once each time the app opens
const session = { at: null, brand: null, video: null, pack: null, later: [], x: HOME, y: FRONT, said: '', call: null, draft: null, find: '', thread: null, gmail: null, ask: '' };
let game = null; let review = null; let stop = null; let running = null;

export const studioOff = () => { try { return localStorage.getItem('crm.studio') === 'off'; } catch { return false; } };
export function setStudioOff(off) { try { if (off) localStorage.setItem('crm.studio', 'off'); else localStorage.removeItem('crm.studio'); } catch { /* storage blocked */ } }

// Three small sounds, off until he turns them on
const soundOn = () => { try { return localStorage.getItem('crm.sound') === 'on'; } catch { return false; } };
const setSound = (on) => { try { if (on) localStorage.setItem('crm.sound', 'on'); else localStorage.removeItem('crm.sound'); } catch { /* storage blocked */ } };
let audio = null;
function chime(kind) {
  if (!soundOn() || !window.AudioContext) return;
  try {
    audio = audio || new AudioContext(); const at = audio.currentTime;
    ({ coin: [[988, 0], [1319, 0.07]], send: [[523, 0], [659, 0.06], [880, 0.12]], tap: [[660, 0]], level: [[523, 0], [659, 0.1], [784, 0.2], [1047, 0.3]] }[kind] || []).forEach(([hz, wait]) => {
      const o = audio.createOscillator(); const g = audio.createGain(); o.type = 'square'; o.frequency.value = hz; o.connect(g); g.connect(audio.destination);
      g.gain.setValueAtTime(0.03, at + wait); g.gain.exponentialRampToValueAtTime(0.0001, at + wait + 0.16); o.start(at + wait); o.stop(at + wait + 0.17);
    });
  } catch { /* no sound here */ }
}

// Something landed: a dull knock, lower and louder the heavier it is
function thud(speed, weight) {
  if (!soundOn() || !window.AudioContext) return;
  try {
    audio = audio || new AudioContext(); const at = audio.currentTime; const o = audio.createOscillator(); const g = audio.createGain(); const loud = Math.min(0.16, 0.012 * speed * (0.6 + weight * 0.25)); o.type = 'triangle'; o.frequency.setValueAtTime(260 / (1 + weight * 0.5), at); o.frequency.exponentialRampToValueAtTime(46, at + 0.09); o.connect(g); g.connect(audio.destination); g.gain.setValueAtTime(loud, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.13); o.start(at); o.stop(at + 0.14);
  } catch { /* no sound here */ }
}

// --- What each place has waiting -------------------------------------------------------------------
const inbound = (p) => { const d = p.proposed.deal || {}; return d.stage !== 'Researching' || d.quoted != null || d.paid_amount != null; };
const isBrand = (p) => p.kind === 'new_company_deal' && !inbound(p);      // a brand Claude found, nobody has written yet

function waiting() {
  const r = review || { proposals: [], suggestions: [], ideas: [] };
  const later = new Set(session.later);
  const all = [
    ...r.proposals.filter((p) => !isBrand(p)).map((p) => ({ id: p.id, type: 'proposal', p })),
    ...r.suggestions.map((s) => ({ id: s.id, type: 'task', s })),
    ...r.ideas.map((i) => ({ id: i.id, type: 'idea', i })),
    ...r.proposals.filter(isBrand).map((p) => ({ id: p.id, type: 'brand', p })),
  ];
  return [...all.filter((x) => !later.has(x.id)), ...all.filter((x) => later.has(x.id))];
}

// Deals where the next move is his
export function turns() {
  const d = dash(); if (!d) return [];
  const out = new Map(); const add = (x, note, rank) => { if (x && !out.has(x.id)) out.set(x.id, { d: x, note, rank }); };
  live(store.state.deals).filter((x) => ['Negotiating', 'In conversation'].includes(x.stage) && (!x.next_action_date || x.next_action_date <= d.today))
    .forEach((x) => add(x, x.next_action || 'They wrote back', x.stage === 'Negotiating' ? 0 : 1));
  d.overdue.forEach((o) => add(deal(o.dealId), `${o.action || 'Next step'}, due ${fmtDate(o.date)}`, 2));
  d.followUpsDue.forEach((f) => add(deal(f.dealId), `${f.label}, due ${fmtDate(f.due)}`, 3));
  return [...out.values()].sort((a, b) => a.rank - b.rank);
}

const STEPS = [['script', 'Script', 'The words are ready'], ['filmed', 'Film', 'It’s on the card'], ['edited', 'Edit', 'The cut is done']];
const stepDone = (v, id) => Boolean(game && game.steps.includes(`${v.id}:${id}`));
function nextVideos() {
  const t = addDays(today(), -14);
  return live(store.state.videos).filter((v) => !v.youtube_id && v.publish_date && v.publish_date >= t).sort((a, b) => a.publish_date.localeCompare(b.publish_date)).slice(0, 4);
}
function currentVideo() { const all = nextVideos(); return all.find((v) => v.id === session.video) || all[0] || null; }

// Every brand once: the ones Claude found, then the companies, with their files
function brands() {
  const files = new Map((game ? game.files : []).map((f) => [f.brand, f])); const out = new Map();
  ((review && review.proposals) || []).filter((p) => p.kind === 'new_company_deal').forEach((p) => {
    const c = p.proposed.company || {}; const key = brandKey(c.name); if (!key) return;
    out.set(key, { ...c, brand: key, proposal: p, email: (p.proposed.contact || {}).email, file: files.get(key) || null });
  });
  live(store.state.companies).forEach((c) => {
    const key = brandKey(c.name); const has = out.get(key) || {};
    const who = live(store.state.contacts).find((x) => x.company_id === c.id && x.email);
    out.set(key, { ...has, ...c, brand: key, company_id: c.id, email: who ? who.email : has.email, file: files.get(key) || null });
  });
  files.forEach((f, key) => { if (!out.has(key)) out.set(key, { brand: key, name: f.name, website: f.website, file: f }); });
  const rank = (b) => { const f = b.file || {}; return f.research && !f.verdict && !f.waiting ? 0 : f.waiting ? 3 : !f.verdict && b.proposal ? 1 : !f.verdict && b.fit !== 'Low' ? 2 : 4; };
  return [...out.values()].map((b) => ({ ...b, rank: rank(b) })).sort((a, b) => a.rank - b.rank || String(a.name).localeCompare(String(b.name)));
}

// The quests: main ones first come first, then what can wait
function allQuests() {
  const d = dash() || { toInvoice: [] }; const v = currentVideo(); const left = v && STEPS.find(([id]) => !stepDone(v, id));
  const stuck = heldItems(); const first = stuck.length ? [{ id: 'out', main: true, points: 0, name: 'See what changed', note: `${stuck.length === 1 ? 'One thing' : `${stuck.length} things`} you did offline ${stuck.length === 1 ? 'waits' : 'wait'} for you`, say: 'Something changed while you were offline.' }] : [];
  return [...first, ...quests({
    mail: waitingMail().map((t) => ({ note: `${t.company_id ? companyName(t.company_id) : t.from.name}: ${t.subject}` })),
    review: waiting().length, turns: turns().map((t) => ({ note: `${companyName(t.d.company_id)}: ${t.note}` })), toInvoice: d.toInvoice,
    video: left ? { title: v.title, points: POINTS[left[0]], step: { script: 'Finish the script', filmed: 'Film your next video', edited: 'Finish the edit' }[left[0]] } : null,
    unvetted: brands().filter((b) => b.rank < 3).length,
  })];
}
const mains = () => allQuests().filter((q) => q.main); const jobs = () => { const all = allQuests(); return [...all.filter((q) => q.main), ...all.filter((q) => !q.main)].slice(0, 3); };
// One key for everything a main quest is about: a new email, a new deal to answer, the next step of the video
function fresh() {
  const d = dash() || { toInvoice: [] }; const v = currentVideo(); const left = v && STEPS.find(([id]) => !stepDone(v, id));
  return [...waitingMail().map((t) => `m:${t.id}:${t.last}`), ...turns().map((t) => `d:${t.d.id}:${t.note}`), ...d.toInvoice.map((id) => `i:${id}`), ...(left ? [`v:${v.id}:${left[0]}`] : []), ...heldItems().map((i) => `o:${i.key}`), ...(game && game.picks > 0 ? [`g:${game.level}`] : [])];
}
const news = () => { if (!game) return 0; const old = seen(); return fresh().filter((k) => !old.has(k)).length; };
const nothingNew = () => { try { localStorage.setItem(SEEN, JSON.stringify(fresh().slice(0, 300))); } catch { /* storage blocked */ } };

const safe = (url) => { try { const u = new URL(url); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; } };
const link = (url, text) => (safe(url) ? h('a', { href: safe(url), target: '_blank', rel: 'noopener noreferrer' }, text) : null);

// --- The view ------------------------------------------------------------------------------------------
export function studioView(root, params) {
  const ask = params && params.get('at');
  if (running && running.root === root && !ask && root.contains(running.canvas)) { running.load({ quiet: true }); return running.again; }      // a refresh, not a new visit
  if (stop) stop();
  const first = ask || session.at; const atPc = first === 'pc' || ON_PC.has(first); if (atPc) { session.at = null; session.x = PLACES.pc.x; session.y = FRONT; } else if (ask && PLACES[ask]) { session.at = ask; session.x = PLACES[ask].x; session.y = FRONT; }
  session.gmail = (params && params.get('gmail')) || null;
  let alive = true; let raf = 0; let last = 0; let t = 0; let stamp = null; let busyNow = false; let look = null;
  const at0 = PLACES[atPc ? 'pc' : session.at];
  const me = { x: session.x, y: session.y, pose: (at0 && at0.pose) || 'idle', flip: Boolean(at0 && at0.flip) }; let goal = null;

  const canvas = h('canvas', { role: 'img', 'aria-label': 'Your studio. The buttons under it open each place.' });
  const ctx = canvas.getContext('2d'); const buffer = document.createElement('canvas'); buffer.width = W; buffer.height = H; const bx = buffer.getContext('2d');
  const hud = h('div', { class: 'stu-hud' }); const above = h('div', { class: 'stu-top' }); const side = h('div', { class: 'stu-side', tabindex: '-1' }); const around = h('nav', { class: 'stu-around', 'aria-label': 'Places in the room' });
  const tip = h('p', { class: 'stu-tip', 'aria-hidden': 'true', hidden: true }); const hint = h('p', { class: 'stu-walk', hidden: true }, h('kbd', {}, 'W'), h('kbd', {}, 'A'), h('kbd', {}, 'S'), h('kbd', {}, 'D'), ' or arrow keys to walk');
  const flat = h('button', { type: 'button', onclick: () => setDeep(false) }, '2D'); const solid = h('button', { type: 'button', onclick: () => setDeep(true) }, '3D'); const own = h('button', { type: 'button', onclick: () => setDeep(true, { eyes: true }) }, 'First person'); const big = h('button', { type: 'button', class: 'stu-big', onclick: () => play(true) }, 'Play full screen'); const mode = h('div', { class: 'stu-mode', role: 'group', 'aria-label': 'How the room looks' }, flat, solid, own, big);
  const float = h('p', { class: 'stu-float', 'aria-live': 'polite' });
  const phone = createPhone(); let held1 = false; const edge = h('p', { class: 'stu-edge', 'aria-hidden': 'true', hidden: true }, arrowSheet(), h('span')); let pc = null; let want = null;      // pc: walking to the computer, leaning in, or on
  const ways1 = h('p', { class: 'stu-keysbar' }, h('button', { type: 'button', onclick: () => pull(true) }, h('kbd', {}, 'Q'), 'Phone'), h('button', { type: 'button', onclick: () => pause(true) }, h('kbd', {}, 'Esc'), 'Pause'));
  root.replaceChildren(h('div', { class: 'stu' }, h('h1', { class: 'stu-title' }, 'Studio'), above, hud,
    h('div', { class: 'stu-row' }, h('div', { class: 'stu-screen' }, canvas, tip, hint, float, edge, ways1, mode), side), phone.el, around,
    h('p', { class: 'stu-foot crm-muted' }, h('span', { class: 'stu-keys' }, 'Walk with the arrow keys or WASD, press E to open what you’re next to, and Esc to step away. Your quests are on the computer. '), 'The tabs above hold the same things in full. ',
      h('button', { type: 'button', class: 'crm-link-btn', onclick: () => { setStudioOff(!studioOff()); foot(); } }), ' ', h('button', { type: 'button', class: 'crm-link-btn', onclick: () => { setSound(!soundOn()); foot(); chime('coin'); } }), window.studioApp ? null : ' ', window.studioApp ? null : h('a', { class: 'crm-link-btn', href: '#/settings' }, 'Get the app for Mac or Windows 11'))));
  const foot = () => { const [a, b] = root.querySelectorAll('.stu-foot button'); a.textContent = studioOff() ? 'Open the desk here' : 'Open the desk on the dashboard instead'; b.textContent = soundOn() ? 'Turn sounds off' : 'Turn sounds on'; };
  foot();

  // The picture
  let view = W; let cam = 0; let plane = null; let thinking = 0; let deep = null; let opening = false;      // deep: the 3D room (studio-3d.js), when that's on
  const size = () => { const w = canvas.clientWidth || 700; const hh = canvas.clientHeight || Math.round((w * H) / W); view = Math.max(170, Math.min(W, Math.round((w / hh) * H))); canvas.width = view; canvas.height = H; drawRoom(); };
  function drawRoom() {
    const list = allQuests(); const d = dash() || { toInvoice: [] }; const near = beside(); const here = pc ? 'pc' : session.at; const goals = !game || look !== null || pc ? [] : mains().map((q) => q.id).filter((id) => id !== here);
    const now = {
      stage: look ?? (game ? game.room.stage : 0), items: game ? game.items : [], papers: Math.min(12, Math.ceil(waiting().length / 6)), ring: turns().length > 0 && here !== 'phone', coin: d.toInvoice.length > 0,
      stamps: game ? game.stamps.filter((s) => s.on || s.month).length : 0, daruma: game ? game.recent.some((e) => e.kind === 'video') : false,
      rec: here === 'camera', done: Boolean(game) && !list.slice(0, 3).length, day: window.deskTheme ? window.deskTheme.now() === 'light' : false,
      mail: pc ? 0 : news(), wear: worn(window.deskTheme ? window.deskTheme.now() === 'light' : false), think: thinking > 0, plane: plane === null ? null : (t - plane) / 22,
      me, near: near ? PLACES[near].box : null, t: calm() ? 0 : t, marks: goals.map((id) => ({ x: PLACES[id].mark[0], y: PLACES[id].mark[1] })), places: goals.map((id) => (id === 'pc' || AT_PC.has(id) ? 'mail' : id)),
    };
    hint.hidden = Boolean(session.at) || Boolean(pc) || !game || walked() || Boolean(deep && deep.inside());
    if (deep) { deep.show(now); return; }
    paint(bx, now);
    cam = Math.max(0, Math.min(W - view, Math.round(me.x - view / 2)));
    ctx.imageSmoothingEnabled = false; ctx.drawImage(buffer, -cam, 0);
    { const q = goals[0]; const x = q ? ((PLACES[q].mark[0] - cam) / view) * 100 : 50; point(!q || (x > 1 && x < 99) ? null : { x: x < 50 ? 7 : 93, y: (PLACES[q].mark[1] / H) * 100, turn: x < 50 ? 90 : -90, id: q }); }
    tell(near, Math.max(14, Math.min(86, ((me.x - cam) / view) * 100)), ((me.y - 56) / H) * 100);
  }
  // The arrow at the edge: which way to the first main quest when it's out of sight
  function point(e) { edge.hidden = !e; if (!e) return; edge.style.left = `${e.x}%`; edge.style.top = `${e.y}%`; edge.firstChild.style.transform = `rotate(${e.turn}deg)`; const name = PLACES[AT_PC.has(e.id) ? 'pc' : e.id].name; if (edge.lastChild.textContent !== name) edge.lastChild.textContent = name; }
  // The name over his head of what E would open
  function tell(near, left, top) {
    tip.hidden = !near; if (!near) return;
    if (tip.dataset.at !== near) { tip.dataset.at = near; tip.replaceChildren(h('kbd', {}, 'E'), PLACES[near].name); }
    tip.style.left = `${left}%`; tip.style.top = `${top}%`;
  }
  // 2D or 3D. The 3D room is loaded the first time it's wanted, and anything that goes wrong leaves the flat one
  async function setDeep(on, { quiet = false, eyes = false, keep = true } = {}) {
    if (opening || (!on && !deep)) return; const keepIt = (x) => { if (keep) try { localStorage.setItem('crm.3d', x ? (eyes ? 'eyes' : 'on') : 'off'); } catch { /* storage blocked */ } };
    letGo(); goal = null; if (on && deep) { deep.eyes(eyes); keepIt(true); drawMode(); drawRoom(); return; }
    if (!on) { keepIt(false); const near = pc ? 'pc' : session.at || deep.near(); deep.stop(); deep = null; canvas.hidden = false; me.x = near && PLACES[near] ? PLACES[near].x : HOME; me.y = Math.max(FRONT, floorAt(me.x)); goal = me.x; arrive(); size(); drawMode(); return; }
    opening = true; drawMode();
    try {
      const room = await import('./studio-3d.js?v=20'); if (!alive) return; if (!room.canShow()) throw new Error('no 3D here');
      deep = room.openRoom(root.querySelector('.stu-screen'), { at: pc ? 'mail' : session.at, near: beside(), eyes, calm, pick: (id, spot, stay) => { if (pc) return; if (id || spot || session.at) go(id === 'mail' ? 'pc' : id, { spot, stay: Boolean(stay) }); }, esc: () => { if (free()) pause(true); }, thud, news: (text) => { dropped = text; toast(text); menu.again(); }, back: (names) => toast(names.length > 1 ? `${names.length} things went out of reach, so they’re back in their places.` : `${names[0]}: out of reach, so it’s back in its place.`), lost: () => { if (!deep) return; setDeep(false); toast('The 3D room stopped, so this is the flat one.', { kind: 'error' }); } });
      canvas.hidden = true; keepIt(true); if (pc) { if (os.glass.offsetParent) os.close(); pc = 'walk'; want = session.at; } drawRoom();
    } catch (err) {
      if (deep) { deep.stop(); deep = null; } canvas.hidden = false; if (!alive) return; console.warn(err); solid.title = `It didn’t open: ${err.message}`;
      if (!quiet) toast(net.off ? 'The 3D room needs a connection the first time you open it.' : 'This device can’t show the room in 3D, so it stays 2D.', { kind: 'error' });
    } finally { opening = false; if (alive) drawMode(); }
  }
  // --- Playing it full screen ---
  // The room fills the window and everything else is tucked away: what's open lies over it, Esc pauses, Q is the phone
  let full = false; const seg = (label, on, fn) => [label, on, fn];
  function play(on, { save = true } = {}) {
    full = on; if (save) setPlaying(on); document.body.classList.toggle('is-game', on); if (!on) { pause(false); pull(false); } big.hidden = on;
    if (window.studioApp && window.studioApp.play) window.studioApp.play(on); const doc = document.documentElement; if (save && !window.studioApp) { if (on && doc.requestFullscreen) doc.requestFullscreen({ navigationUI: 'hide' }).then(() => navigator.keyboard && navigator.keyboard.lock && navigator.keyboard.lock(['Escape'])).catch(() => {}); else if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {}); }
    render(); size(); if (on && game) root.querySelector('.stu').focus({ preventScroll: true });
  }
  const again3d = async () => { if (!deep) return; const eyes = deep.inside(); await setDeep(false); await setDeep(true, { eyes }); };
  // How the 3D room is drawn: a preset, and on the picture page everything apart. Nothing here is saved anywhere but on this device
  let noUltra = null; let asked = false; let dropped = ''; const probe = (redraw) => { if (asked) return; asked = true; gfx.whyNot().then((why) => { noUltra = why; if (why && menu.live()) redraw(); }); };
  const setLevel = (x) => { const was = gfx.level(); dropped = ''; gfx.preset(x); if (deep && was === x && deep.level() !== 'ultra' === (x !== 'ultra') && x !== null) { deep.tune(); return Promise.resolve(); } return again3d(); };
  const presets = (redraw) => {
    probe(redraw); const then = (p) => Promise.resolve(p).then(redraw); const level = gfx.level(); const own = gfx.custom(); const name = { 0: 'Light', 2: 'Best', ultra: 'Ultra' }[level] || 'Automatic';
    return [['3D picture', [seg('Automatic', !own && level === null, () => then(setLevel(null))), seg('Best', !own && level === '2', () => then(setLevel('2'))), seg('Light', !own && level === '0', () => then(setLevel('0'))), seg('Ultra', !own && level === 'ultra', () => { if (noUltra) { toast(noUltra); return; } then(setLevel('ultra')); }), ...(own ? [seg('Custom', true, () => {})] : [])]],
      own ? `Custom is ${name} with your own changes. Pick ${name} to undo them.` : null, noUltra || (level === 'ultra' && dropped) || null];
  };
  const picture = (redraw) => {
    const now = gfx.values(); const ultra = gfx.level() === 'ultra' && !noUltra && !dropped; const change = (id, v) => { gfx.set(id, v); if (deep) deep.tune(); };
    const rate = (() => { try { return localStorage.getItem('crm.3d.fps'); } catch { return null; } })(); const shows = rate ? rate === 'on' : ultra; const setRate = (x) => { try { localStorage.setItem('crm.3d.fps', x); } catch { /* storage blocked */ } if (deep) deep.dirty(); redraw(); };
    const slide = ({ id, name, of: [least, most, step] }) => { const shown = h('output', {}, now[id] || id === 'bright' ? `${now[id]}%` : 'Off'); return [name, h('span', { class: 'pau-slide' }, h('input', { type: 'range', min: String(least), max: String(most), step: String(step), value: String(now[id]), 'aria-label': name, oninput: (e) => { const v = Number(e.target.value); shown.textContent = v || id === 'bright' ? `${v}%` : 'Off'; change(id, v); }, onchange: redraw }), shown)]; };
    return [...presets(redraw), deep ? null : 'These change the 3D room. You’re in the 2D one now.', { head: 'Light' },
      ...gfx.PICKS.map((o) => [o.name, o.ultra && !ultra ? 'Only with Ultra' : o.usual && ultra ? 'Ultra always smooths' : o.of.map(([v, label]) => seg(label, now[o.id] === v, () => { change(o.id, v); redraw(); }))]),
      { head: 'Camera' }, ...gfx.SLIDES.map(slide), ['Frame rate', [seg('Show', shows, () => setRate('on')), seg('Hide', !shows, () => setRate('off'))]]];
  };
  const menu = createPause({
    where: () => (game ? `Level ${game.level}, ${game.rank}. ${jobs().length ? `${jobs().length} ${jobs().length === 1 ? 'thing' : 'things'} for tonight.` : 'Nothing left tonight.'}` : 'Opening the studio…'),
    resume: () => { if (menu.title()) { begin(); return; } pause(false); if (deep && deep.inside()) deep.hold(); }, leave: () => { const on = !full; pause(false); play(on); }, full: () => full, tidy: () => (deep && deep.untidy() ? () => { menu.open(false); pause(false); deep.tidy(); if (deep.inside()) deep.hold(); } : null), quit: window.studioApp && window.studioApp.quit ? () => window.studioApp.quit() : null,
    picture, rows: (redraw) => {
      const then = (p) => Promise.resolve(p).then(redraw);
      const pace = h('input', { type: 'range', min: '0.2', max: '3', step: '0.05', value: String(mouseSpeed()), 'aria-label': 'Mouse speed', oninput: (e) => setMouseSpeed(Number(e.target.value)) }); const shown = h('output', {}, `${Math.round(viewWidth())}°`); const width = h('input', { type: 'range', min: '60', max: '120', step: '1', value: String(viewWidth()), 'aria-label': 'Field of view', oninput: (e) => { setViewWidth(Number(e.target.value)); shown.textContent = `${Math.round(viewWidth())}°`; if (deep) deep.dirty(); } });
     
      const paced = h('output', {}, `${Math.round(mouseSpeed() * 100)}%`); pace.addEventListener('input', () => { paced.textContent = `${Math.round(mouseSpeed() * 100)}%`; }); const now = window.deskTheme ? window.deskTheme.now() : 'dark';
      return [
        ['Room', [seg('2D', !deep, () => then(setDeep(false))), seg('3D', deep && !deep.inside(), () => then(setDeep(true))), seg('First person', deep && deep.inside(), () => then(setDeep(true, { eyes: true })))]],
        ['Mouse speed', h('span', { class: 'pau-slide' }, pace, paced)], ['Field of view', h('span', { class: 'pau-slide' }, width, shown)], ...presets(redraw),
        ['Sounds', [seg('On', soundOn(), () => { setSound(true); foot(); chime('coin'); redraw(); }), seg('Off', !soundOn(), () => { setSound(false); foot(); redraw(); })]],
        ['Time of day', [seg('Night', now === 'dark', () => { if (now !== 'dark') window.deskTheme.set('dark'); redraw(); }), seg('Day', now === 'light', () => { if (now !== 'light') window.deskTheme.set('light'); redraw(); })]],
      ];
    },
  });
  root.querySelector('.stu').append(menu.el); root.querySelector('.stu').tabIndex = -1;
  function pause(on) { if (on && menu.on()) return; if (on) { letGo(); if (deep) deep.letGo(); } menu.open(on); root.querySelector('.stu').classList.toggle('is-paused', on); if (deep) { deep.dirty(); if (game) render(); } if (!on) root.querySelector('.stu').focus({ preventScroll: true }); }
  // The app opens on its title, with the room turning slowly behind it. Continue goes into the room the way he last played it
  let after = null;
  async function greet() { greeted = true; after = (() => { try { return localStorage.getItem('crm.3d') || 'eyes'; } catch { return 'eyes'; } })(); menu.open(true, true); root.querySelector('.stu').classList.add('is-title'); if (after !== 'off') await setDeep(true, { quiet: true, keep: false }); if (deep && menu.title()) { deep.show3(true); deep.aside(window.innerWidth > 900 ? -340 : 0); } }
  async function begin() { menu.open(false); root.querySelector('.stu').classList.remove('is-title'); if (deep) deep.aside(0); render(true); chime('level'); if (deep) { deep.show3(false); if (after === 'eyes') await setDeep(true, { eyes: true }); else if (after === 'on') await setDeep(true); } root.querySelector('.stu').focus({ preventScroll: true }); if (deep && deep.inside()) deep.hold(); }
  // The phone: the side panel moves into its screen, and what he opens there leaves him where he stands
  function pull(on) {
    if (on === held1 || (on && (!game || busyNow || pc || menu.on()))) return; if (on && session.at) go(null, { stay: true }); letGo(); held1 = on; if (deep) { deep.letGo(); deep.phone(on); }
    if (!on) { session.at = null; session.said = ''; root.querySelector('.stu-row').append(side); } else phone.screen.append(side);
    phone.open(on); chime('tap'); render(true); if (!on) root.querySelector('.stu').focus({ preventScroll: true });
  }
  // --- The computer (studio-os.js): he walks to the chair, sits down and leans in, and then it's his. Esc closes a window, and with none open he gets up ---
  const os = createComputer({ side, go: (id) => go(id), leave: () => rise(), press: (...a) => press(...a), sound: chime, calm }); root.querySelector('.stu-screen').append(os.el);
  function sit(app = null, quick = false) {
    if (!game && !quick) return; letGo(); look = null; session.at = null; session.said = ''; want = app; pc = 'walk'; if (deep) { if (!quick) deep.go('mail'); } else if (!quick) { walk(PLACES.pc.x); session.x = PLACES.pc.x; }
    render(true);
  }
  // Every picture while he's on his way: is he there yet, and where on the picture is the monitor?
  function lean() {
    if (pc === 'walk' && game && (deep ? deep.seated() : goal === null && !opening)) { if (!deep) me.pose = 'sit'; pc = 'lean'; if (deep) deep.desk(true); }
    if (pc === 'lean' && (!deep || deep.screen())) { pc = 'on'; const news1 = news() > 0; const first = os.first(); fit(); const id = want || (news1 || first ? 'quests' : os.top()); want = null; nothingNew(); const box = root.querySelector('.stu-screen'); if (!full && box.getBoundingClientRect().bottom > window.innerHeight) box.scrollIntoView({ block: 'end', behavior: calm() ? 'auto' : 'smooth' }); os.open(() => { if (pc !== 'on') return; session.at = id; render(true); }); fit(); render(); }
    if (pc === 'on') fit();
  }
  let fitted = ''; function fit() {
    const box = root.querySelector('.stu-screen'); const W1 = box.clientWidth; const H1 = box.clientHeight; const r = deep && deep.screen(); const roomy = W1 >= 760 && H1 >= 430; const inIt = r && roomy && r.w >= 640 && r.h >= 380 ? r : null; const key = `${W1}|${H1}|${inIt ? [inIt.x, inIt.y, inIt.w, inIt.h].map(Math.round) : ''}|${roomy}|${full}|${window.innerWidth}|${window.innerHeight}`; if (key === fitted && !os.el.hidden) return; fitted = key; os.place(inIt, !roomy); document.body.classList.toggle('has-os', !roomy);
  }
  function rise() {
    if (!pc) return; const on = pc === 'on'; pc = null; want = null; os.show(null); os.close(); fitted = ''; document.body.classList.remove('has-os'); session.at = null; session.said = ''; root.querySelector('.stu-row').append(side); if (deep) { deep.desk(false); deep.go(null); } else { goal = null; me.pose = 'idle'; session.x = me.x; session.y = me.y; }
    if (on) chime('tap'); render(true); root.querySelector('.stu').focus({ preventScroll: true }); if (deep && deep.inside() && full) deep.hold();
  }
  function drawMode() { flat.setAttribute('aria-pressed', String(!deep)); const mine = Boolean(deep) && deep.inside(); solid.setAttribute('aria-pressed', String(Boolean(deep) && !mine)); own.setAttribute('aria-pressed', String(mine)); own.disabled = opening; solid.textContent = opening ? 'Opening…' : '3D'; solid.disabled = opening; }
  // What he's next to while nothing is open, or null
  function beside() {
    if (session.at || pc || !game || goal !== null || look !== null) return null;
    if (deep) { const id = deep.beside((q) => q !== 'out' || outboxOpen()); return id === 'mail' ? 'pc' : id; }
    let best = null; let gap = Infinity;
    Object.entries(PLACES).forEach(([id, p]) => { if (id === 'mail' || (id === 'out' && !outboxOpen())) return; const far = Math.abs(me.x - p.by); const d = id === 'pc' ? far - 6 : far; if (d < gap && far <= (p.reach || 15)) { best = id; gap = d; } });
    return best;
  }
  function tick(now) {
    if (!alive) return; raf = requestAnimationFrame(tick);
    if (!document.contains(canvas)) { stop(); return; }
    if (document.hidden) return; let moved = false;
    if (held.size && !free()) letGo();
    if (menu.on()) { point(null); if (deep && menu.live()) deep.frame(now); return; } if (pc) lean();
    if (deep) { const arrow = (k) => (held.has(k) ? 1 : 0); deep.frame(now, ...ways(deep.inside()), arrow('ArrowRight') - arrow('ArrowLeft')); const near = beside(); deep.point(near === 'pc' ? 'mail' : near); tell(near, ...(near ? deep.label() : [0, 0])); const q = deep.inside() && !session.at && !pc && !held1 && look === null && game ? mains()[0] : null; const e = q && near !== (AT_PC.has(q.id) ? 'pc' : q.id) && deep.edge(AT_PC.has(q.id) ? 'mail' : q.id); point(e ? { ...e, id: q.id } : null); return; }
    if (held.size && now - walkedAt >= 28) { stride(Math.min(0.07, (now - walkedAt) / 1000)); walkedAt = now; moved = true; }
    if (!calm() && now - last >= 70) { last = now; t += 1; moved = true; if (plane !== null && t - plane > 22) plane = null; if (goal !== null) toGoal(); }
    if (moved) drawRoom();
  }
  const floorAt = (x) => ground(x, game ? game.items : []);
  // A press on a place: he walks there by himself, around what's in the way
  function toGoal() {
    const gap = goal - me.x; const x = Math.abs(gap) <= 9 ? goal : me.x + Math.sign(gap) * 9; const need = floorAt(x);
    if (need > me.y) me.y = Math.min(need, me.y + 6); else { me.x = x; const lane = Math.max(FRONT, need); me.y += Math.max(-5, Math.min(5, lane - me.y)); if (x === goal && me.y === lane) { arrive(); return; } }
    me.pose = 'walk'; if (gap) me.flip = gap < 0;
  }
  function arrive() { if (goal !== null) { me.x = goal; me.y = Math.max(FRONT, floorAt(goal)); } goal = null; session.x = me.x; session.y = me.y; const p = PLACES[pc ? 'pc' : session.at]; me.pose = (p && p.pose) || 'idle'; me.flip = Boolean(p && p.flip); }
  function walk(x) { goal = x; session.x = x; session.y = FRONT; letGo(); if (calm()) { arrive(); drawRoom(); } }

  // The arrow keys and WASD: only while nothing is open and nobody is typing, so an open card keeps its letters
  const held = new Map(); let walkedAt = 0;
  const WAY = { w: [0, -1], a: [-1, 0], s: [0, 1], d: [1, 0], ArrowUp: [0, -1], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowRight: [1, 0] };
  const letter = (e) => (/^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : /^Key[A-Z]$/.test(e.code || '') ? e.code[3].toLowerCase() : e.key);      // a Japanese keyboard mode sends kana
  const free = () => Boolean(game) && !session.at && !pc && !held1 && !menu.on() && !busyNow && !panelOpen();
  const inSight = () => { const r = (deep ? deep.el : canvas).getBoundingClientRect(); return r.bottom > 90 && r.top < window.innerHeight - 90; };
  const walked = () => { try { return localStorage.getItem('crm.walked') === '1'; } catch { return true; } };
  function letGo() { if (!held.size) return; held.clear(); if (me.pose === 'walk' && goal === null) me.pose = 'idle'; session.x = me.x; session.y = me.y; }
  function ways(turns = false) { let dx = 0; let dy = 0; held.forEach(([a, b], k) => { if (turns && /^Arrow(Left|Right)$/.test(k)) return; dx += a; dy -= b; }); return [Math.sign(dx), Math.sign(dy)]; }      // right and up
  function stride(s) {
    let [dx, dy] = ways(); dy = -dy;
    if (!dx && !dy) { me.pose = 'idle'; return; }
    const x = Math.max(EDGE[0], Math.min(EDGE[1], me.x + dx * 112 * s)); const need = floorAt(x); me.pose = 'walk'; if (dx) me.flip = dx < 0;
    if (need > me.y) { me.y = Math.min(need, me.y + 70 * s); return; }                  // something is in the way: around it
    me.x = x; me.y = Math.max(need, Math.min(EDGE[2], me.y + dy * 60 * s));
  }
  // True when the key was for the room
  function roomKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || !free() || !inSight()) return false;
    const k = letter(e);
    if (WAY[k]) {
      e.preventDefault(); if (e.repeat || held.has(e.code || k)) return true;
      goal = null; held.set(e.code || k, WAY[k]); if (deep) hint.hidden = true; else { stride(0.05); walkedAt = 0; drawRoom(); }
      try { localStorage.setItem('crm.walked', '1'); } catch { /* storage blocked */ }
      return true;
    }
    if ((k === 'f' || k === 'r') && deep && deep.inside()) { e.preventDefault(); if (k === 'r') deep.stand(true); else if (!e.repeat && deep.grip()) chime('tap'); return true; }
    if (k === 'q' && !e.repeat) { e.preventDefault(); pull(true); return true; }
    const near = (k === 'e' || (e.key === 'Enter' && !/^(BUTTON|A|SUMMARY)$/.test(e.target.tagName))) && !e.repeat ? beside() : null;
    if (near) { e.preventDefault(); letGo(); go(near, { stay: true }); }
    return Boolean(near);
  }
  const keyUp = (e) => { if (deep && letter(e) === 'r') deep.stand(false); const k = e.code || letter(e); if (!held.has(k)) return; held.delete(k); if (!held.size) { me.pose = 'idle'; session.x = me.x; session.y = me.y; if (!deep) drawRoom(); } };

  function go(id, opts = {}) {
    if (pc === 'on') { look = null; const to = id === 'pc' ? 'quests' : id; if (to) { session.at = to; os.show(to); } else { const next = session.at ? os.shut(session.at) : null; session.at = next; } session.said = ''; if ('brand' in opts) session.brand = opts.brand; render(true); return; }
    if (!held1 && (id === 'pc' || ON_PC.has(id))) { if ('brand' in opts) session.brand = opts.brand; sit(id === 'pc' ? null : id); return; }
    if (pc) { pc = null; if (deep) deep.desk(false); }
    look = null; session.at = id; session.said = ''; if ('brand' in opts) session.brand = opts.brand; if (held1) { render(true); return; }
    if (deep) { deep.go(id, Boolean(opts.stay), opts.spot || null); session.x = id ? PLACES[id].x : HOME; session.y = FRONT; } else if (opts.stay && !(id && PLACES[id].pose)) { goal = null; me.pose = 'idle'; session.x = me.x; session.y = me.y; } else walk(id ? PLACES[id].x : HOME);
    render(true);
  }
  // A paper plane out of the window for every email that goes
  function fly() { if (pc === 'on') { os.fly(); chime('send'); return; } if (!calm()) { if (deep) deep.fly(); else plane = t; } chime('send'); }
  function pop(text) { float.textContent = text; float.classList.remove('is-up'); void float.offsetWidth; float.classList.add('is-up'); }

  // --- Reading and writing ---
  async function load({ quiet = false, focus = false } = {}) {
    const before = game;
    const [g, r] = await Promise.all([request('GET', 'game').catch((err) => { if (!quiet) toastError(err); return null; }), refreshReviewCount(), mailbox.load()]);
    if (g) game = g; if (r) review = r;
    if (!alive) return;
    if (before && g && g.total > before.total) {
      pop(`+${g.total - before.total}`); chime(g.level > before.level ? 'level' : 'coin');
    }
    const had = before && new Set((before.shots || []).map((x) => x.key)); const shot = had && g && (g.shots || []).find((x) => !had.has(x.key) && !x.key.startsWith('me:')); if (shot) toast(`New selfie in your album: ${shot.label}.`, { kind: 'ok', ms: 7000 });
    if (before && g && g.total > before.total) {
      if (g.level > before.level) toast(`Level ${g.level}. A present is waiting on your computer.`, { kind: 'ok', ms: 6000 });
    }
    render(focus); menu.again();
  }
  // One action at a time, then everything is read again so the room shows what's true
  async function act(fn, { mark = null, said = '', state = true } = {}) {
    if (busyNow) return false; busyNow = true;
    try {
      stamp = mark; if (mark) render();
      const res = await fn();
      if (state) { invalidateInsights(); await reload(); }
      stamp = null; session.said = said && net.off ? 'Saved here. It’s checked and done when you’re back online.' : said; busyNow = false; await load({ quiet: true, focus: true });
      return res === undefined ? true : res;
    } catch (err) { stamp = null; busyNow = false; toastError(err); render(); return false; }
  }

  // --- The bar on top ---
  function drawHud() {
    if (!game) { hud.replaceChildren(h('p', { class: 'crm-muted' }, 'Opening the studio…')); return; }
    const fill = h('i'); fill.style.width = `${Math.round((game.into / game.need) * 100)}%`;
    hud.replaceChildren(
      h('div', { class: 'stu-plate' }, h('b', {}, `Lv ${game.level}`), h('span', {}, game.rank),
        h('span', { class: 'stu-bar', role: 'img', 'aria-label': `${game.into} of ${game.need} points to level ${game.level + 1}` }, fill), h('small', {}, `${game.into} / ${game.need}`)),
      h('dl', { class: 'stu-purse' },
        h('div', {}, h('dt', {}, 'Received this month'), h('dd', {}, fmtMoney(game.money.received))),
        h('div', {}, h('dt', {}, 'Agreed, not paid yet'), h('dd', {}, fmtMoney(game.money.agreed))),
        h('div', {}, h('dt', {}, 'Points this week'), h('dd', {}, num.format(game.week)))));
  }
  const counts = () => ({ quests: mains().length, pc: news(), out: outboxCount(), mail: waitingMail().length, desk: waiting().length, phone: turns().length, research: brands().filter((b) => b.rank === 0).length });
  function drawAround() {
    const count = counts();
    around.replaceChildren(...[['pc', PLACES.pc], ...Object.entries(PLACES).filter(([id]) => id !== 'pc')].filter(([id]) => id !== 'out' || outboxOpen() || session.at === 'out').map(([id, p]) => h('button', { type: 'button', class: ['stu-chip', (session.at === id || (id === 'pc' && pc)) && 'is-on'], 'aria-pressed': String(session.at === id || (id === 'pc' && Boolean(pc))), onclick: () => go(id) },
      p.name, count[id] ? h('span', { class: 'stu-count' }, count[id] > 99 ? '99+' : count[id]) : null)));
  }

  // --- Pieces ---
  const press = (label, fn, { key, main, disabled, small, on } = {}) => h('button', { type: 'button', class: ['stu-btn', main && 'is-main', on && 'is-on'], disabled, dataset: key ? { key } : null, onclick: fn, 'aria-pressed': on === undefined ? null : String(Boolean(on)) },
    h('span', {}, label, small ? h('small', {}, small) : null), key ? h('kbd', {}, key) : null);
  const acts = (...kids) => h('div', { class: 'stu-acts' }, kids);
  const title = (text, sub) => [h('h2', {}, text), sub ? h('p', { class: 'stu-sub' }, sub) : null];
  const said = () => (session.said ? h('p', { class: 'stu-said' }, session.said) : null);
  const rows = (list) => h('ul', { class: 'stu-rows' }, list.map(([a, b, fn]) => h('li', {}, fn ? h('button', { type: 'button', onclick: fn }, h('b', {}, a), h('span', {}, b)) : [h('b', {}, a), h('span', {}, b)])));

  const mailbox = createInbox({
    press, acts, title, said, rows, session, link, render: (f) => render(f), go: (...a) => go(...a), price: (...a) => price(...a), alive: () => alive, fly,
    think: (on) => { thinking = Math.max(0, thinking + (on ? 1 : -1)); drawRoom(); }, reload: () => load({ quiet: true }),
  });

  const outbox = createOutbox({
    press, acts, title, rows, go: (...a) => go(...a), render: () => render(), sync: async () => { await sync(); await load({ quiet: true }); }, reload: () => act(async () => {}), signIn: () => window.dispatchEvent(new CustomEvent('desk-sign-in')),
    draft: async (i) => { await reload(); await load({ quiet: true }); mailbox.draft(i); },
  });

  // --- Places ---
  // The quest log, on the computer
  function questCard() {
    const all = allQuests(); const main = all.filter((q) => q.main); const side1 = all.filter((q) => !q.main); const fill = h('i'); fill.style.width = `${Math.round((game.into / game.need) * 100)}%`; const done = game.recent.filter((e) => String(e.on_day).slice(0, 10) === today()).slice(0, 5); let n = 0;
    const row = (q) => { n += 1; return h('li', { class: q.main ? 'is-main' : '' }, icon(q.id), h('div', {}, h('b', {}, q.name), h('small', {}, q.note, q.points ? [' ', h('em', {}, `+${q.points}`)] : null)), press('Go', () => go(q.id), { key: String(n), main: q.main && n === 1 })); };
    const grow = game.room.goal ? game.room.next ? `The room grows at ${fmtMoney(game.room.next)} a month. Your last three months average ${fmtMoney(game.room.average)}.` : 'The room is as big as it gets. You did that.' : null;
    return [title(main.length ? 'Main quests' : 'All main quests done', main.length ? 'Somebody is waiting, or it’s your next video. The arrows in the room point to these.' : 'Nobody is waiting on you.'), main.length ? h('ul', { class: 'osq' }, main.map(row)) : null,
      game.picks > 0 && ITEMS.some((i) => !game.items.includes(i.id)) ? h('ul', { class: 'osq' }, h('li', { class: 'is-main' }, icon('gift'), h('div', {}, h('b', {}, `A present for level ${game.level}`), h('small', {}, 'Pick something for the room')), press('Open', () => go('gift'), { key: 'O' }))) : null,
      side1.length ? [h('h3', {}, 'Side quests'), h('p', { class: 'stu-sub' }, 'These can always wait.'), h('ul', { class: 'osq' }, side1.map(row))] : null,
      done.length ? [h('h3', {}, 'Done today'), h('ul', { class: 'osq' }, done.map((e) => h('li', { class: 'is-done' }, h('i', { 'aria-hidden': 'true' }, '✓'), h('b', {}, e.label || e.kind), h('em', {}, `+${e.points}`))))] : null,
      h('h3', {}, `Level ${game.level}, ${game.rank}`), h('span', { class: 'stu-bar', role: 'img', 'aria-label': `${game.into} of ${game.need} points` }, fill), h('p', { class: 'stu-sub' }, `${game.need - game.into} points to level ${game.level + 1}.`), grow ? h('p', { class: 'crm-muted' }, grow) : h('p', { class: 'crm-muted' }, 'The room grows with your income once you set your monthly goal in ', h('a', { href: '#/insights' }, 'Insights'), '.'), recent()];
  }
  const tabsCard = () => [title('Desk tabs', 'The same things in full, as on the normal desk.'), h('div', { class: 'ost' }, TABS.map(([id, name]) => h('a', { href: `#/${id}` }, h('i', { 'aria-hidden': 'true' }), name)))];
  function lookCard() {
    const now = window.deskTheme ? window.deskTheme.now() : 'dark'; const pick = (list) => h('div', { class: 'stu-tweaks' }, list.map(([name, on, fn]) => press(name, fn, { on, main: on })));
    return [title('Settings'), h('h3', {}, 'Colors'), pick(THEMES.map(([id, name]) => [name, osTheme() === id, () => { setTheme(id); chime('tap'); render(); }])),
      h('h3', {}, 'Sounds'), pick([['On', soundOn(), () => { setSound(true); foot(); chime('coin'); render(); }], ['Off', !soundOn(), () => { setSound(false); foot(); render(); }]]),
      window.deskTheme ? [h('h3', {}, 'Outside it’s'), pick([['Night', now === 'dark', () => { window.deskTheme.set('dark'); render(); }], ['Day', now === 'light', () => { window.deskTheme.set('light'); render(); }]])] : null,
      h('p', { class: 'crm-muted' }, 'The mouse, the 3D picture and the rest are in the pause menu: stand up and press Esc.')];
  }
  const recent = () => (game.recent.length ? h('details', { class: 'stu-recent' }, h('summary', {}, 'Where your points came from'),
    rows(game.recent.slice(0, 8).map((e) => [e.label || e.kind, `+${e.points}, ${fmtDate(e.on_day)}`]))) : null);
  const gift = () => (!(game.picks > 0) || !ITEMS.some((i) => !game.items.includes(i.id)) ? [title('It’s in the room', 'Stand up and have a look.'), acts(press('Close', () => go(null), { main: true, key: '1' }))] : [title(`Level ${game.level}`, 'Pick something for the room.'),
    h('div', { class: 'stu-jobs' }, ITEMS.filter((i) => !game.items.includes(i.id)).slice(0, 3).map((i, n) => press(i.name, () => act(() => request('POST', 'game/item', { id: i.id }), { state: false }), { key: String(n + 1), small: i.why, main: !n }))),
    acts(press('Later', () => go(null)))]);

  function deskCard() {
    const list = waiting(); if (!list.length) return [title('Inbox clear', 'New mail gets sorted for you on weekday mornings.'), said()];
    const next = list[0]; const others = list.filter((x) => x.type !== 'brand').length; const brandsLeft = list.length - others;
    if (next.type === 'brand') {
      if (!session.pack || session.pack.day !== today()) session.pack = { day: today(), done: 0, size: PACK };
      if (session.pack.done >= session.pack.size) {
        return [title('That’s the pack', `${brandsLeft} more for another night.`), said(), acts(press(pc ? 'Close' : 'Back to the room', () => go(null), { main: true, key: '1' }), press('Open another ten', () => { session.pack.size += PACK; render(true); }, { key: '2' }))];
      }
      return brandCard(next, brandsLeft);
    }
    const mark = stampEl();
    if (next.type === 'proposal') {
      const card = proposalCard(next.p, { selected: new Set(), onDone: (o = {}) => { if (!o.selectionOnly) act(async () => {}, { said: '' }); } });
      return [title('From your email', `${others} to go through${brandsLeft ? `, then ${Math.min(PACK, brandsLeft)} new brands` : ''}.`), said(), h('div', { class: 'stu-sheet is-full' }, card, mark), laterBtn(next)];
    }
    const task = next.type === 'task'; const x = task ? next.s : next.i;
    const yes = () => act(() => request('POST', task ? `cal-items/${x.id}/accept` : `ideas/${x.id}/keep`), { mark: 'yes' });
    const no = () => act(() => request('POST', task ? `cal-items/${x.id}/dismiss` : `ideas/${x.id}/dismiss`), { mark: 'no' });
    return [title(task ? 'A task for your calendar' : 'A video idea', `${others} to go through.`), said(),
      h('div', { class: 'stu-sheet' }, h('h3', {}, x.title), task ? h('p', { class: 'crm-muted' }, `${fmtDate(x.start, { year: true })}${x.start.length > 10 ? `, ${x.start.slice(11)}` : ''}`) : null,
        h('p', {}, (task ? x.suggestion_reason : x.why) || ''), !task && x.evidence && x.evidence.length ? h('ul', {}, x.evidence.map((e) => h('li', {}, e))) : null, mark),
      acts(press(task ? 'Add it' : 'Add to Videos', yes, { main: true, key: 'A' }), press('No thanks', no, { key: 'P' }), press('Later', () => later(next), { key: 'S' }))];
  }
  const stampEl = () => (stamp ? h('i', { class: ['stu-hanko', `is-${stamp}`], lang: 'ja', 'aria-hidden': 'true' }, stamp === 'yes' ? '済' : '却') : null);
  const later = (x) => { session.later = [...session.later.filter((i) => i !== x.id), x.id]; render(true); };
  const laterBtn = (x) => acts(press('Later', () => later(x), { key: 'S' }));

  const FIT = { High: 'Good fit', Medium: 'Could fit', Low: 'Weak fit' };
  function brandCard(x, left) {
    const p = x.p; const b = brands().find((q) => q.proposal && q.proposal.id === p.id) || { ...p.proposed.company, proposal: p };
    const auto = autoChecks(store.state, b, today()).filter((a) => a.state === 'warn' || a.state === 'bad');
    const done = (n) => { session.pack.done += 1; return n; };
    const keep = () => act(async () => done(await request('POST', `proposals/${p.id}/pass`, {})), { mark: 'yes', said: `${b.name} is in your pipeline.` });
    const drop = () => act(async () => done(await request('POST', `proposals/${p.id}/dismiss`, { reason: 'Not for the channel' })), { mark: 'no', said: `${b.name} is out.` });
    return [title(b.name || 'A new brand', `${Math.min(session.pack.done + 1, session.pack.size)} of ${Math.min(session.pack.size, left + session.pack.done)} in this pack`), said(),
      h('div', { class: 'stu-sheet' }, h('p', { class: 'stu-tags' }, b.fit ? h('span', { class: `is-${b.fit}` }, FIT[b.fit]) : null, b.category ? h('span', {}, b.category) : null),
        h('p', {}, b.notes || p.reason || ''), b.notes && p.reason ? h('p', { class: 'crm-muted' }, p.reason) : null,
        auto.length ? h('ul', { class: 'stu-auto' }, auto.map((a) => h('li', { class: `is-${a.state}` }, a.text))) : null, link(b.website, 'Open their site'), stampEl()),
      acts(press('Keep', keep, { main: true, key: 'A' }), press('Not for me', drop, { key: 'P' }), press('Look into them', () => go('research', { brand: b.brand || brandKey(b.name) }), { key: 'R' }), press('Later', () => later(x), { key: 'S' }))];
  }

  // The phone: deals on his turn, and for one in talks, the price and what to say
  function phoneCard() {
    const list = turns();
    if (session.call && deal(session.call)) return callCard(deal(session.call));
    if (!list.length) return [title('The phone is quiet', 'Every deal is waiting on someone else.'), said()];
    return [title(list.length === 1 ? 'One brand is waiting on you' : `${list.length} brands are waiting on you`), said(),
      h('div', { class: 'stu-jobs' }, list.slice(0, 6).map((x, i) => press(companyName(x.d.company_id), () => (['Negotiating', 'In conversation'].includes(x.d.stage) ? call(x.d) : openDeal(x.d)), { key: String(i + 1), small: x.note, main: !i })))];
  }
  function call(d) { const t = mailbox.forDeal(d); if (t) { go('mail'); mailbox.pick(t.id); return; } session.call = d.id; render(true); mail(d); }
  const mails = new Map();
  async function mail(d) {
    if (mails.has(d.id)) return;
    try { const list = await api.activities({ deal_id: d.id }); mails.set(d.id, list.find((a) => a.kind === 'email' && a.direction === 'in') || null); if (alive && session.call === d.id) render(); } catch { mails.set(d.id, null); }
  }
  const callCard = (d) => mailbox.dealCard(d, mails.get(d.id));
  function price(now, floor, std) {
    if (std == null && floor == null) return null;
    const top = Math.max(now || 0, std || 0, floor || 0) * 1.15; const spot = (n) => `${Math.round((n / top) * 100)}%`;
    const fill = h('i', { class: now != null && floor != null && now < floor ? 'is-low' : '' }); fill.style.width = now != null ? spot(now) : '0';
    const tickAt = (n) => { const e = h('b'); e.style.left = spot(n); return e; };
    return h('div', { class: 'stu-price' }, h('p', {}, now != null ? [h('strong', {}, fmtMoney(now)), ' on the table'] : 'No number on the table yet'),
      h('div', { class: 'stu-track' }, fill, floor != null ? tickAt(floor) : null, std != null ? tickAt(std) : null),
      h('p', { class: 'crm-muted' }, [floor != null ? `Your floor ${fmtMoney(floor)}` : null, std != null ? `your price ${fmtMoney(std)}` : null].filter(Boolean).join(', ')));
  }

  function cameraCard() {
    const v = currentVideo(); if (!v) return [title('No video planned', 'Add one with a date and it shows up here.'), acts(press('Plan a video', () => openVideo(null), { main: true }))];
    const n = STEPS.filter(([id]) => stepDone(v, id)).length; const fill = h('i'); fill.style.width = `${(n / 4) * 100}%`;
    const next = STEPS.find(([id]) => !stepDone(v, id)); const more = nextVideos().filter((x) => x.id !== v.id);
    const sponsor = live(store.state.deals).find((d) => d.video_id === v.id && WON_STAGES.includes(d.stage));
    return [title(v.title, `Planned for ${fmtDate(v.publish_date, { year: true })}${sponsor ? `, with ${companyName(sponsor.company_id)}` : ''}`), said(),
      h('span', { class: 'stu-bar', role: 'img', 'aria-label': `${n} of 4 steps done` }, fill),
      h('div', { class: 'stu-jobs' }, STEPS.map(([id, name, note], i) => { const ok = stepDone(v, id); return press(name, () => act(() => request('POST', 'game/step', { video_id: v.id, step: id, done: !ok }), { state: false }), { key: String(i + 1), small: ok ? 'Done. Press again to undo' : note, main: next && next[0] === id, on: ok }); }),
        h('p', { class: 'crm-muted' }, 'The last step is publishing. That counts by itself once it’s on YouTube.')),
      acts(press('Open the plan', () => openVideo(v)), more.map((x) => press(x.title.length > 34 ? `${x.title.slice(0, 32)}…` : x.title, () => { session.video = x.id; render(true); }, { small: fmtDate(x.publish_date) })))];
  }

  let week = null;
  function weekCard() {
    const from = weekStart(today()); const to = addDays(from, 6);
    if (!week || week.from !== from) { week = { from, list: null }; fetchRange(from, to).then((data) => { week.list = itemsFor(data, from, to).filter((i) => i.status !== 'cancelled'); if (alive && session.at === 'week') render(); }).catch((err) => { week.list = []; toastError(err); }); }
    if (!week.list) return [title('This week'), h('p', { class: 'crm-muted' }, 'Loading…')];
    return [title('This week', 'A day with nothing on it is a day off. It never costs you anything.'), h('ul', { class: 'stu-week' }, Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => {
      const mine = week.list.filter((i) => i.start.slice(0, 10) === d);
      return h('li', { class: d === today() ? 'is-now' : '' }, h('b', {}, new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })),
        h('span', {}, mine.length ? mine.map((i) => h('button', { type: 'button', class: i.status === 'done' ? 'is-done' : '', onclick: () => (i.source === 'rules' ? openRuleItem(i) : openCalItem(i)) }, i.title)) : h('em', {}, 'Off')));
    }))];
  }

  function bankCard() {
    const d = dash(); const unpaid = d.invoicedUnpaid.paymentIds.map((id) => store.byId.payments.get(id));
    return [title('Coin cat', `${fmtMoney(game.money.received)} received this month.`), said(),
      d.toInvoice.length ? [h('h3', {}, 'Ready to invoice'), rows(d.toInvoice.map((id) => [dealTitle(deal(id)), fmtMoney(deal(id).final ?? deal(id).quoted) || 'No price yet', () => openDeal(deal(id))]))] : null,
      unpaid.length ? [h('h3', {}, 'On its way'), rows(unpaid.map((p) => [`${fmtMoney(p.amount)} from ${companyName((deal(p.deal_id) || {}).company_id)}`, `Invoiced ${fmtDate(p.invoiced_on)}`, () => openPayment(p)]))] : null,
      !d.toInvoice.length && !unpaid.length ? h('p', { class: 'crm-muted' }, 'Nothing to invoice and nothing owed to you.') : null];
  }
  const shelfCard = () => [title('Trophies', `${game.stamps.filter((s) => s.on || s.month).length} of ${game.stamps.length} so far.`),
    rows(game.stamps.map((s) => [s.label, s.month || s.on ? fmtDate(s.on || `${s.month}-28`, { year: true }) : 'Still to come'])),
    h('h3', {}, 'What the room looks like next'), acts(['Now', '25%', '50%', '75%', 'Full-time'].map((n, i) => press(n, () => { look = i === game.room.stage ? null : i; render(); }, { on: (look ?? game.room.stage) === i })))];
  // Selfies are drawn by the 3D room. With the flat one on, a room of their own is opened out of sight for them
  let studio2 = null;
  const album = createAlbum({
    press, acts, title, date: (d) => fmtDate(d, { year: true }), again: () => render(true),
    draw: async (shot) => { try { if (deep) return deep.selfie(shot); if (!studio2) { const room = await import('./studio-3d.js?v=20'); if (!room.canShow()) return null; const box = h('div', { class: 'alb-dark' }); root.querySelector('.stu').append(box); studio2 = room.openRoom(box, { calm, pick() {}, lost() { studio2 = null; } }); studio2.box = box; studio2.show({ stage: 0, items: [], papers: 0, stamps: 0, mail: 0, places: [], day: false }); } return studio2.selfie(shot); } catch (err) { console.warn(err); return null; } },
    take: async () => { let shot = null; await act(async () => { shot = await request('POST', 'game/selfie'); }, { state: false }); if (shot) chime('coin'); return shot; },
    drop: (shot) => act(() => request('POST', 'game/selfie-drop', { key: shot.key }), { state: false }),
  });
  const statsCard = () => {
    const d = dash(); const fill = h('i'); fill.style.width = `${Math.round((game.into / game.need) * 100)}%`; const v = currentVideo();
    return [title(`Level ${game.level}, ${game.rank}`, `${game.need - game.into} points to level ${game.level + 1}.`), h('span', { class: 'stu-bar', role: 'img', 'aria-label': `${game.into} of ${game.need} points` }, fill),
      rows([[num.format(game.week), 'points this week'], [fmtMoney(game.money.received), 'received this month'], [fmtMoney(game.money.agreed), 'agreed, not paid yet'], [game.channel ? num.format(game.channel.subscribers) : 'Not yet', 'subscribers'], [num.format(game.views30), 'views in the last 30 days'], [num.format(turns().length), 'brands waiting on you'], v ? [`${STEPS.filter(([id]) => stepDone(v, id)).length} of 4`, `steps done on ${v.title}`] : null, d && d.toInvoice.length ? [num.format(d.toInvoice.length), 'ready to invoice'] : null].filter(Boolean)), recent()];
  };
  const cityCard = () => [title('The sky is your audience', 'More stars come out as the channel earns more, or birds by day. None ever leave.'),
    rows([[game.channel ? num.format(game.channel.subscribers) : 'Not yet', 'subscribers'], [num.format(game.views30), 'views in the last 30 days'], [num.format(game.people), 'people with an account on your site']]), acts(press('People on your site', () => { location.hash = '#/users'; }), press('Website traffic', () => { location.hash = '#/traffic'; }))];

  // --- The research corner ---
  const label = (b) => { const f = b.file || {}; return f.waiting ? 'Claude is looking into it' : f.verdict ? { keep: 'Good fit', maybe: 'Maybe', pass: 'Turned down' }[f.verdict] : f.research ? 'Research is ready' : b.fit ? `First guess: ${b.fit.toLowerCase()} fit` : 'Not checked yet'; };
  function researchCard() {
    const all = brands(); const b = session.brand && all.find((x) => x.brand === session.brand);
    if (b) return fileCard(b);
    const box = h('div', {}); const find = h('input', { type: 'search', value: session.find, placeholder: 'Find a brand, or type a new one', 'aria-label': 'Find a brand', oninput: (e) => { session.find = e.target.value; list(); } });
    const list = () => {
      const q = brandKey(session.find); const hits = all.filter((x) => !q || x.brand.includes(q)); const exact = all.some((x) => x.brand === q);
      box.replaceChildren(...[q && !exact ? press(`Start a file on ${session.find.trim()}`, () => { game.files = [{ brand: q, name: session.find.trim(), checks: {} }, ...game.files]; session.find = ''; go('research', { brand: q }); }, { main: true }) : null,
        rows(hits.slice(0, 12).map((x) => [x.name, label(x), () => go('research', { brand: x.brand })])), hits.length > 12 ? h('p', { class: 'crm-muted' }, `${hits.length - 12} more. Type to find one.`) : null].filter(Boolean));
    };
    list();
    const ready = all.filter((x) => x.rank === 0).length;
    return [title('Research corner', ready ? `${ready} ${ready === 1 ? 'file is' : 'files are'} ready to decide.` : 'Check a brand before you give it a slot.'), said(), find, box];
  }
  function fileCard(b) {
    const f = b.file || {}; if (!session.draft || session.draft.brand !== b.brand) session.draft = { brand: b.brand, checks: { ...(f.checks || {}) }, notes: f.notes || '' };
    const auto = autoChecks(store.state, b, today()); const hint = suggestVerdict(session.draft.checks, auto); const r = f.research; const q = encodeURIComponent(b.name);
    const answer = (c, a) => { session.draft.checks[c.id] = session.draft.checks[c.id] === a ? undefined : a; render(); };
    const save = (verdict) => act(async () => {
      const res = await request('POST', 'game/vet', { name: b.name, website: b.website, checks: session.draft.checks, notes: session.draft.notes, verdict });
      const fit = { keep: 'High', maybe: 'Medium', pass: 'Low' }[verdict];
      if (b.company_id) { if (b.fit !== fit) await api.update('companies', b.company_id, { fit }); } else if (b.proposal && verdict !== 'maybe') {
        if (verdict === 'pass') await request('POST', `proposals/${b.proposal.id}/dismiss`, { reason: hint.verdict === 'pass' ? hint.why : 'Turned down after a check' });
        else await request('POST', `proposals/${b.proposal.id}/pass`, { values: { ...b.proposal.proposed, contact: b.proposal.proposed.contact || undefined, company: { ...b.proposal.proposed.company, fit } } });
      }
      session.brand = null; session.draft = null; return res;
    }, { mark: verdict === 'pass' ? 'no' : 'yes', said: verdict === 'pass' ? `${b.name} is turned down. That protects a slot.` : verdict === 'keep' ? `${b.name} is a good fit.` : `${b.name} stays as a maybe.` });
    const look2 = () => act(() => request('POST', 'game/research', { name: b.name, website: b.website, ask: session.draft.ask || null, cancel: Boolean(f.waiting) }), { state: false, said: f.waiting ? '' : 'Asked. Claude reads their site and public pages on its next run and never writes to them.' });
    return [title(b.name, [b.category, label(b)].filter(Boolean).join(', ')), said(),
      h('div', { class: 'stu-sheet' }, b.notes ? h('p', {}, b.notes) : null, auto.length ? h('ul', { class: 'stu-auto' }, auto.map((a) => h('li', { class: `is-${a.state}` }, a.text))) : null,
        h('p', { class: 'stu-links' }, link(b.website, 'Their site'), link(`https://www.youtube.com/results?search_query=${q}+sponsored`, 'Who they sponsor'), link(`https://www.reddit.com/search/?q=${q}`, 'What people say'), link(`https://www.google.com/search?q=${q}+creator+partnership`, 'Creator program')), stampEl()),
      r ? h('div', { class: 'stu-found' }, h('h3', {}, `What Claude found, ${fmtDate(f.researched_at)}`), h('p', {}, r.summary), r.pays ? h('p', {}, h('b', {}, 'Pay: '), r.pays) : null,
        r.sponsored && r.sponsored.length ? h('p', {}, h('b', {}, 'Has sponsored: '), r.sponsored.join(', ')) : null,
        h('ul', { class: 'stu-auto' }, [...(r.good || []).map((x) => h('li', { class: 'is-good' }, x)), ...(r.flags || []).map((x) => h('li', { class: 'is-bad' }, x))]),
        r.sources && r.sources.length ? h('p', { class: 'stu-links' }, r.sources.map((s) => link(s.url, s.title || 'Source'))) : null) : null,
      h('div', { class: 'stu-checks' }, CHECKS.map((c) => { const sug = r && r.suggests && r.suggests[c.id]; return h('fieldset', {}, h('legend', {}, c.ask, sug && !session.draft.checks[c.id] ? h('small', {}, sug === 'unsure' ? ' Claude couldn’t tell' : ` Claude thinks ${sug}`) : null),
        [['yes', 'Yes'], ['no', 'No'], ['unsure', 'Not sure']].map(([a, name]) => h('button', { type: 'button', class: [session.draft.checks[c.id] === a && 'is-on'], 'aria-pressed': String(session.draft.checks[c.id] === a), onclick: () => answer(c, a) }, name))); })),
      h('p', { class: ['stu-hint', hint.verdict && `is-${hint.verdict}`] }, hint.verdict ? `${{ keep: 'Looks like a good fit', maybe: 'Not right now', pass: 'I’d turn this one down' }[hint.verdict]}. ${hint.why}.` : `${hint.why}.`),
      acts(press('Good fit', () => save('keep'), { main: hint.verdict === 'keep', key: 'A' }), press('Maybe', () => save('maybe'), { main: hint.verdict === 'maybe' }), press('Turn down', () => save('pass'), { main: hint.verdict === 'pass', key: 'P' })),
      h('textarea', { rows: 2, placeholder: 'Notes, or what you want Claude to find out', 'aria-label': 'Notes', oninput: (e) => { session.draft.notes = e.target.value; session.draft.ask = e.target.value; } }, session.draft.notes),
      acts(press(f.waiting ? 'Stop the research' : r ? 'Look again' : 'Ask Claude to look into it', look2), b.company_id ? press('Open the company', () => openCompany(company(b.company_id))) : null, press('All brands', () => { session.brand = null; session.draft = null; session.said = ''; render(true); }))];
  }

  // --- Drawing it all ---
  function render(focus = false) {
    if (!alive) return; const line = outbox.strip(); above.replaceChildren(...(line ? [line] : [])); drawHud(); drawAround();
    if (!game) { drawRoom(); return; }
    const typing = side.contains(document.activeElement) && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName);
    if (typing && !focus) { drawRoom(); return; }
    const top = side.scrollTop;
    const on = pc === 'on'; if (on) os.show(session.at);
    const p = PLACES[session.at] || (session.at ? { tab: MORE[session.at] || null } : null); const cards = { quests: questCard, gift, tabs: tabsCard, look: lookCard, stats: statsCard, album: () => album.card(game.shots || []), out: outbox.card, mail: mailbox.listCard, ask: mailbox.askCard, desk: deskCard, phone: phoneCard, camera: cameraCard, week: weekCard, bank: bankCard, shelf: shelfCard, city: cityCard, research: researchCard };
    const body = p ? cards[session.at]() : held1 ? phone.home({ game, jobs: [...(game.picks > 0 ? [{ id: 'gift', name: `A present for level ${game.level}`, note: 'Pick something for the room' }] : []), ...jobs()], press, go, count: counts() }) : [];
    const beside1 = Boolean(p) && !held1 && !pc; const stu = root.querySelector('.stu'); stu.classList.toggle('is-open', beside1); stu.classList.toggle('is-pc', Boolean(pc)); stu.classList.toggle('is-left', beside1 && !deep && PLACES[session.at].x > 210);
    const wideOne = window.innerWidth >= 960; if (deep) deep.aside(menu.title() ? (window.innerWidth > 900 ? -340 : 0) : beside1 && !menu.on() && (full ? window.innerWidth > 719 : wideOne) ? (full ? 452 : 388) : 0);
    clear(side); side.append(...[p && !on ? h('div', { class: 'stu-back' }, press(held1 ? 'Home' : 'Room', () => go(null), { key: 'Esc' }), p.tab ? h('a', { href: `#/${p.tab[0]}` }, p.tab[1]) : null) : null, ...body].flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
    if (on) { const list = mains(); os.draw({ level: game.level, into: game.into, need: game.need, counts: counts(), mains: list.map((q) => q.id), next: list[0] || null, gift: game.picks > 0 && ITEMS.some((i) => !game.items.includes(i.id)), out: outboxOpen() || session.at === 'out', day: window.deskTheme ? window.deskTheme.now() === 'light' : false, tabs: { ...Object.fromEntries(Object.entries(PLACES).map(([id, q]) => [id, q.tab])), ...MORE } }); if (!session.at) { if (focus) os.glass.focus({ preventScroll: true }); drawRoom(); return; } }
    if (focus) {
      side.scrollTop = 0; side.focus({ preventScroll: true });
      const here = side.querySelector('.stu-here'); // a draft or a plan sits under the email it answers: bring it up
      if (here && side.scrollHeight > side.clientHeight + 4) side.scrollTop = here.getBoundingClientRect().top - side.getBoundingClientRect().top - 12;
      else if (here && here.scrollIntoView) here.scrollIntoView({ block: 'start' });
      else if (!here && !on && p) requestAnimationFrame(() => requestAnimationFrame(() => { if (alive && side.getBoundingClientRect().top < 96 && side.scrollHeight <= side.clientHeight + 4 && side.scrollIntoView) side.scrollIntoView({ block: 'start' }); })); // on a phone, the next one opens from its top
    } else side.scrollTop = top;
    drawRoom();
  }

  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect(); const x = ((e.clientX - r.left) / r.width) * view + cam; const y = ((e.clientY - r.top) / r.height) * H;
    const hit = HIT.find(([, a, b, w, hh]) => x >= a && x <= a + w && y >= b && y <= b + hh); go(hit ? hit[0] : null);
  });
  let g = 0;                // g then a letter is the desk's own shortcut
  const keys = (e) => {
    if (menu.on()) return; if (e.key === 'g') { g = Date.now(); return; }
    if (Date.now() - g < 1200) { g = 0; return; }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.defaultPrevented && !e.repeat && !panelOpen() && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { const send = side.querySelector('[data-send]'); if (send && !send.disabled) { e.preventDefault(); send.click(); } return; }
    if (!/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && roomKey(e)) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || panelOpen() || busyNow || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (pc && pc !== 'on') { if (e.key === 'Escape') { e.preventDefault(); rise(); } return; }
    if (e.key === 'Escape' && session.at) { e.preventDefault(); if (session.at === 'album' && album.back()) render(true); else if (session.at === 'mail' && session.thread) { session.thread = null; session.said = ''; render(true); } else if (session.at === 'research' && session.brand) { session.brand = null; session.draft = null; render(true); } else go(null, { stay: true }); return; }
    if (pc && e.key === 'Escape') { e.preventDefault(); rise(); return; }
    if (held1 && (e.key === 'Escape' || (letter(e) === 'q' && !session.at))) { e.preventDefault(); pull(false); return; }
    if (e.key === 'Escape' && (full || (deep && deep.inside())) && free()) { e.preventDefault(); pause(true); return; }
    const k = e.key.length === 1 ? e.key.toUpperCase() : ''; const b = k && [...side.querySelectorAll('[data-key]')].find((x) => x.dataset.key === k && !x.disabled);
    if (b) { e.preventDefault(); b.click(); }
  };
  const theme = () => drawRoom();
  document.addEventListener('keydown', keys); document.addEventListener('keyup', keyUp); window.addEventListener('blur', letGo); window.addEventListener('desk-theme', theme);
  const ro = window.ResizeObserver ? new ResizeObserver(size) : null; if (ro) ro.observe(canvas);
  stop = () => { alive = false; document.body.classList.remove('is-game', 'has-os'); os.stop(); if (studio2) studio2.stop(); cancelAnimationFrame(raf); if (deep) { deep.stop(); deep = null; } unhook(); if (ro) ro.disconnect(); document.removeEventListener('keydown', keys); document.removeEventListener('keyup', keyUp); window.removeEventListener('blur', letGo); window.removeEventListener('desk-theme', theme); stop = null; running = null; };
  const unhook = whenNet((what) => { if (alive && what !== 'keep') render(what === 'done' && session.at === 'out'); });
  const greet1 = Boolean(window.studioApp) && playing() && !greeted && !ask; if (playing()) play(true, { save: false }); if (greet1) greet(); if (atPc) sit(first === 'pc' ? null : first, true); drawMode(); size(); render(); load(); raf = requestAnimationFrame(tick);
  if (!greet1) try { const was = localStorage.getItem('crm.3d'); if (was === 'on' || was === 'eyes') setDeep(true, { quiet: true, eyes: was === 'eyes' }); } catch { /* storage blocked */ }
  const again = () => { if (alive && !busyNow) render(); };
  running = { root, canvas, load, again };
  return again;
}
