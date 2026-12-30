// game.js: the studio's rules, shared by the page and the Worker (no DOM, no database).
// Points come only from real events the desk can see, each counted once under its own key.
// Nothing takes points away, days off never matter, and pitching past five a week earns nothing.

import { WON_STAGES } from './schema.js';
import { addDays, daysBetween, weekStart } from './rules.js';
import { avoidFrom, prospectingRules, REPITCH_DAYS } from './pitching.js';

export const POINTS = {
  video: 100, won: 60, wonAtPrice: 20, edited: 60, stream: 40, paid: 40, beat: 30, pitch: 25,
  filmed: 20, script: 20, invoiced: 20, vet: 15, short: 15, clear: 10, followUp: 10, reply: 10, item: 2,
};
export const PITCHES_THAT_COUNT = 5;      // a week
export const VETS_THAT_COUNT = 5;         // a day at full points, then the same as any decision
export const REPLIES_THAT_COUNT = 5;      // a day, and only answers to somebody who was waiting
export const PACK = 10;                   // new brands come ten at a time

export const need = (level) => 150 + 25 * level;       // points from this level to the next
export function levelFor(total) {
  let level = 1; let left = Math.max(0, Math.floor(total || 0));
  while (left >= need(level)) { left -= need(level); level += 1; }
  return { level, into: left, need: need(level) };
}
export const RANKS = [[1, 'Desk corner'], [5, 'Bedroom studio'], [10, 'Proper setup'], [18, 'Own studio'], [24, 'Small team'], [30, 'Full-time']];
// The last rank is earned by six straight months at the income goal, never by points
export function rankFor(level, isFullTime = false) {
  if (isFullTime) return 'Full-time';
  return RANKS.slice(0, -1).filter(([at]) => level >= at).pop()[1];
}

export const ITEMS = [
  { id: 'cat', name: 'A studio cat', why: 'Naps on the rug once tonight’s three are done' },
  { id: 'onair', name: 'An “on air” sign', why: 'Lights up while you work on a video' },
  { id: 'soda', name: 'A can of soda', why: 'Next to the mic, like on camera' },
  { id: 'bonsai', name: 'A bonsai', why: 'For the spot by the paper screen' },
  { id: 'neon', name: 'A pink neon 日本', why: 'Over the shelves' },
  { id: 'fish', name: 'A goldfish', why: 'Swims even when you’re away' },
  { id: 'turntable', name: 'A record player', why: 'Spins under the phone' },
  { id: 'arcade', name: 'An arcade cabinet', why: 'Goes where the guest bed was' },
];

// The room grows with the average of the last three full months against the income goal
export const STAGE_AT = [0, 25, 50, 75, 100];
export function roomStage(average, goal) {
  if (!goal || !average) return { stage: 0, percent: 0, next: goal ? goal * 0.25 : null };
  const percent = Math.min(100, Math.floor((average / goal) * 100));
  const stage = STAGE_AT.filter((p) => percent >= p).length - 1;
  return { stage, percent, next: stage < 4 ? goal * (STAGE_AT[stage + 1] / 100) : null };
}
export function threeMonthAverage(months) {
  const full = (months || []).filter((m) => !m.partial).slice(-3);
  return full.length ? Math.round((full.reduce((n, m) => n + m.total, 0) / 3) * 100) / 100 : 0;
}

// --- Points ---------------------------------------------------------------------------------------
const live = (r) => r && !r.archived;
const day = (iso) => (iso ? String(iso).slice(0, 10) : null);

// Everything the desk's data shows as done: [{ key, kind, points, label, on, loose }]. loose: the desk only
// knows that it happened by `on` or later, so it counts on the day it's first seen
export function earned(data) {
  const out = [];
  const add = (key, kind, points, label, on, loose = false) => out.push({ key, kind, points, label, on: day(on), loose });
  const companies = new Map((data.companies || []).map((c) => [c.id, c]));
  const name = (d) => (companies.get(d.company_id) || {}).name || 'A sponsor';
  const deals = (data.deals || []).filter(live);

  (data.uploads || []).forEach((u) => {
    if (!u.duration_s || (u.privacy && u.privacy !== 'public')) return;      // a scheduled or cut-off stream has no length
    const kind = u.duration_s <= 180 ? 'short' : u.duration_s >= 3000 ? 'stream' : 'video';
    add(`up:${u.youtube_id}`, kind, POINTS[kind], { short: 'Short out', stream: 'Stream done', video: 'Video out' }[kind], u.published_at);
  });
  const views = new Map((data.uploads || []).map((u) => [u.youtube_id, u.views_30d]));
  (data.videos || []).filter(live).forEach((v) => {
    if (v.youtube_id && v.view_estimate && views.get(v.youtube_id) > v.view_estimate) add(`beat:${v.id}`, 'beat', POINTS.beat, 'Beat your own estimate', addDays(day(v.publish_date) || '2026-01-01', 30));
  });

  // The first five good-fit pitches of each week; the rest are recorded at nothing
  const weeks = {};
  deals.filter((d) => d.pitched_on).sort((a, b) => a.pitched_on.localeCompare(b.pitched_on) || a.id.localeCompare(b.id)).forEach((d) => {
    const w = weekStart(d.pitched_on); const good = (companies.get(d.company_id) || {}).fit !== 'Low';
    const counts = good && (weeks[w] || 0) < PITCHES_THAT_COUNT;
    if (counts) weeks[w] = (weeks[w] || 0) + 1;
    add(`pitch:${d.id}`, 'pitch', counts ? POINTS.pitch : 0, `Pitched ${name(d)}`, d.pitched_on);
  });
  const standard = new Map((data.rateCard || []).filter(live).map((r) => [String(r.package).toLowerCase(), r.standard]));
  const paidOn = new Map((data.payments || []).filter((p) => live(p) && p.paid_on).map((p) => [p.deal_id, p.paid_on]));
  deals.forEach((d) => {
    if (['Follow-up 1 sent', 'Follow-up 2 sent'].includes(d.stage)) add(`fu1:${d.id}`, 'followUp', POINTS.followUp, `Followed up with ${name(d)}`, d.pitched_on && addDays(d.pitched_on, 14), true);
    if (d.stage === 'Follow-up 2 sent') add(`fu2:${d.id}`, 'followUp', POINTS.followUp, `Second follow-up to ${name(d)}`, d.pitched_on && addDays(d.pitched_on, 14), true);
    if (WON_STAGES.includes(d.stage) && d.final != null) {
      const price = standard.get(String(d.package || '').toLowerCase());
      const full = price != null && d.final >= price;
      add(`won:${d.id}`, 'won', POINTS.won + (full ? POINTS.wonAtPrice : 0), `${name(d)} agreed${full ? ' at your price' : ''}`, [paidOn.get(d.id), d.publish_date].filter(Boolean).sort()[0], true);
    }
  });
  const byId = new Map(deals.map((d) => [d.id, d]));
  (data.payments || []).filter(live).forEach((p) => {
    const who = byId.has(p.deal_id) ? name(byId.get(p.deal_id)) : 'a sponsor';
    if (p.invoiced_on) add(`inv:${p.id}`, 'invoiced', POINTS.invoiced, `Invoiced ${who}`, p.invoiced_on);
    if (p.paid_on) add(`paid:${p.id}`, 'paid', POINTS.paid, `${who} paid`, p.paid_on);
  });
  // An email answered while they waited on him. Mail he starts, and more than five a day, earns nothing
  const perDay = {};
  (data.answers || []).forEach((a) => {
    perDay[a.on] = (perDay[a.on] || 0) + 1;
    add(`reply:${a.answers}`, 'reply', perDay[a.on] <= REPLIES_THAT_COUNT ? POINTS.reply : 0, `Answered ${a.name || 'an email'}`, a.on);
  });
  (data.decided || []).forEach((p) => add(`item:${p.id}`, 'item', POINTS.item, 'Inbox item', p.decided_at));
  return out;
}

// --- Vetting ----------------------------------------------------------------------------------------
// What only Jared (or research) can answer. "no" on a deal-breaker is a pass
export const CHECKS = [
  { id: 'flat_fee', ask: 'Do they pay a flat fee?', no: 'Commission only isn’t worth a slot', breaker: true },
  { id: 'niche', ask: 'Does it fit your viewers or your desk?', no: 'Outside the channel’s niche', breaker: true },
  { id: 'use_it', ask: 'Would you use it yourself?', no: 'You wouldn’t use it' },
  { id: 'track', ask: 'Have they sponsored creators like you?', no: 'No sponsorships found' },
  { id: 'trusted', ask: 'Do their customers seem happy?', no: 'Customers complain' },
];
export const ANSWERS = ['yes', 'no', 'unsure'];
export const VERDICTS = ['keep', 'maybe', 'pass'];

// One brand, one file, whether it's still a proposal or already a company
export const brandKey = (name) => String(name || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 80);

export function suggestVerdict(checks = {}, auto = []) {
  const no = CHECKS.filter((c) => checks[c.id] === 'no'); const yes = CHECKS.filter((c) => checks[c.id] === 'yes');
  const breaker = no.find((c) => c.breaker);
  if (breaker) return { verdict: 'pass', why: breaker.no };
  if (no.length >= 2) return { verdict: 'pass', why: no.map((c) => c.no).join(', ').toLowerCase().replace(/^./, (m) => m.toUpperCase()) };
  const blocked = auto.find((a) => a.state === 'bad');
  if (blocked) return { verdict: 'maybe', why: blocked.text };
  if (yes.length >= 4) return { verdict: 'keep', why: 'It passes your checks' };
  return { verdict: null, why: `${CHECKS.length - yes.length - no.length} still to answer` };
}

const nice = (iso) => new Date(`${String(iso).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const STOP = new Set(['days', 'apps', 'offers', 'direct', 'fluent', 'only', 'with', 'that', 'competitors']);
const words = (s) => String(s || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3 && !STOP.has(w));

// What the desk already knows about a brand: [{ id, state: good | bad | warn | none, text }]
export function autoChecks(state, brand, today) {
  const out = []; const add = (id, st, text) => out.push({ id, state: st, text });
  const about = new Set(words([brand.name, brand.category, brand.notes].join(' ')));
  const avoid = avoidFrom(state.settings).find((a) => words(a).some((w) => about.has(w)));
  if (avoid) add('avoid', 'warn', `Mentions something on your avoid list: ${avoid}`);
  if (brand.fit) add('fit', brand.fit === 'High' ? 'good' : brand.fit === 'Low' ? 'warn' : 'none', `First guess: ${brand.fit.toLowerCase()} fit`);

  const rules = prospectingRules(state, today);
  const cool = brand.category && rules.cooldowns[brand.category];
  if (cool && cool.because !== brand.name) add('gap', 'warn', `${brand.category} is taken until ${nice(cool.until)} (${cool.because})`);
  const ex = brand.category && rules.exclusivity.find((e) => e.category === brand.category && e.company !== brand.name);
  if (ex) add('exclusive', 'bad', `${ex.company} has exclusivity until ${nice(ex.until)}`);

  const mine = brand.company_id ? state.deals.filter((d) => live(d) && d.company_id === brand.company_id) : [];
  const paid = mine.filter((d) => d.stage === 'Paid').length; const lost = mine.filter((d) => d.stage === 'Lost');
  if (paid) add('history', 'good', `Paid you ${paid === 1 ? 'once' : `${paid} times`}`);
  const silent = mine.filter((d) => d.pitched_on && !d.replied_on).sort((a, b) => b.pitched_on.localeCompare(a.pitched_on))[0];
  if (silent && daysBetween(silent.pitched_on, today) < REPITCH_DAYS) add('silent', 'warn', `Pitched ${nice(silent.pitched_on)}, no answer. Leave it until ${nice(addDays(silent.pitched_on, REPITCH_DAYS))}`);
  if (lost.length) add('lost', 'warn', `Said no before${lost[0].lost_reason ? `: ${lost[0].lost_reason}` : ''}`);

  if (brand.email) add('route', 'good', 'You have an address to write to');
  else if (brand.form_url || brand.contact_method === 'form') add('route', 'none', 'Reached through their web form');
  else add('route', 'warn', 'No way to reach them yet');
  const slot = state.videos.filter((v) => live(v) && v.publish_date && v.publish_date > today && (v.format || 'guide') === 'guide' && (v.sponsor_status || 'open') === 'open')
    .sort((a, b) => a.publish_date.localeCompare(b.publish_date))[0];
  if (slot) add('slot', 'none', `Next open video: ${slot.title}, ${nice(slot.publish_date)}`);
  return out;
}

// --- Tonight --------------------------------------------------------------------------------------------
// Three jobs at most, the ones where somebody waits or money is due first
export function tonight({ mail = [], review = 0, turns = [], video = null, unvetted = 0, toInvoice = [] }) {
  const jobs = [];
  if (toInvoice.length) jobs.push({ id: 'bank', name: toInvoice.length === 1 ? 'Send an invoice' : `Send ${toInvoice.length} invoices`, note: 'The work is delivered' });
  if (mail.length) jobs.push({ id: 'mail', name: mail.length === 1 ? 'Answer one email' : `${mail.length} emails to answer`, note: mail[0].note });
  else if (turns.length) jobs.push({ id: 'phone', name: turns.length === 1 ? 'Answer one brand' : `${turns.length} brands to answer`, note: turns[0].note });
  if (review) jobs.push({ id: 'desk', name: review > PACK ? `Open a pack of ${PACK}` : `Clear ${review} from Review`, note: review > PACK ? `${review} waiting, ten is plenty for one night` : 'Then the desk is clear' });
  if (video) jobs.push({ id: 'camera', name: video.step, note: video.title });
  if (unvetted) jobs.push({ id: 'research', name: 'Look into one brand', note: `${unvetted} not checked yet` });
  return jobs.slice(0, 3);
}

// --- Email ------------------------------------------------------------------------------------------------
// What to look at before Send: [{ state: good | warn | bad, text }]. It reads the words, it never changes them
export function preflight(text, { floor = null, price = null, offer = null, move = null, to = '', known = true } = {}) {
  const out = []; const add = (st, t) => out.push({ state: st, text: t }); const words = String(text || '').trim();
  const amounts = [...words.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)(k\b)?/gi)].map((m) => Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1));
  const blank = /\[[^\]\n]{2,}\]|\{\{[^}]*\}\}/.exec(words);
  if (!words) return [];
  if (blank) add('bad', `Fill in ${blank[0]}`);
  if (/\b(my|our) (floor|minimum|lowest)\b|\blowest I can go\b/i.test(words)) add('bad', 'This gives away your lowest price');
  if (floor != null && price != null && floor < price && amounts.includes(floor)) add('bad', `Names $${floor}, which is your floor`);
  const under = floor != null && amounts.filter((n) => n >= 20 && n < floor && n !== offer);
  if (under && under.length) add('warn', `$${under[0]} is under your floor for this package`);
  if (['hold', 'counter', 'lock'].includes(move) && !amounts.length) add('bad', 'The price isn’t written out');
  else if (amounts.length && move !== 'pass') { const each = [...new Set(amounts)]; add('good', each.length === 1 ? `Price in writing: $${each[0]}` : `Prices named: ${each.map((n) => `$${n}`).join(', ')}`); }
  if (/\b(happy|glad) to (include|add|throw in)\b|\bfor free\b|\bno extra (cost|charge)\b/i.test(words)) add('warn', 'Gives something away for free');
  if (/\bexclusiv/i.test(words)) add('warn', 'Talks about exclusivity. Say for how long and in which category');
  if (!to) add('bad', 'No address to send it to'); else if (!known) add('warn', `First email to ${to}`);
  if (words.split(/\s+/).length > 180) add('warn', 'Long for an email. Most answers fit in six sentences');
  return out;
}
// Signs that an email isn't what it says it is
export function careful(thread) {
  const theirs = (thread.messages || []).filter((m) => !m.mine).map((m) => m.text).join('\n'); const out = [];
  if (/\b(password|verification code|bank (details|account|login)|gift cards?|wire (transfer|us)|seed phrase)\b/i.test(theirs)) out.push('It asks for a password or bank details. Sponsors never need your password.');
  if (/\.(exe|scr|zip|rar)\b/i.test(theirs) || (thread.messages || []).some((m) => !m.mine && (m.files || []).some((f) => /\.(exe|scr|js|bat|cmd|zip|rar|7z|iso|html?)$/i.test(f)))) out.push('It comes with a file that could be a program. Don’t open it.');
  if (thread.reply && thread.reply.asks) out.push(`It wants answers sent to ${thread.reply.asks}, which isn’t where it came from.`);
  return out;
}

// --- Selfies: the moments worth one -----------------------------------------------------------------
// Only moments the desk holds a day for: a payment's day, a video's day, a full week of pitches. on: that day
export const EARNED_AT = [500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
const years = (on, n) => { const [y, m, d] = on.split('-').map(Number); const day = m === 2 && d === 29 && new Date(Date.UTC(y + n, 2, 0)).getUTCDate() === 28 ? 28 : d; return `${y + n}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`; };
export function milestones(state, { today, stamps = [] }) {
  const out = []; const alive = (x) => !x.archived; const add = (key, on, label) => { if (on && on <= today) out.push({ key, on, label }); };
  const paid = state.payments.filter((p) => alive(p) && p.paid_on && p.paid_on <= today && Number(p.amount) > 0).sort((a, b) => a.paid_on.localeCompare(b.paid_on));
  let sum = 0; let i = 0;
  if (paid[0]) add('pay:first', paid[0].paid_on, 'First sponsor payment in your desk');
  paid.forEach((p) => { sum += Number(p.amount); for (; i < EARNED_AT.length && sum >= EARNED_AT[i]; i += 1) add(`earned:${EARNED_AT[i]}`, p.paid_on, `$${EARNED_AT[i].toLocaleString('en-US')} in sponsor payments`); });
  const won = new Set(state.deals.filter((d) => alive(d) && d.video_id && WON_STAGES.includes(d.stage)).map((d) => d.video_id));
  const video = state.videos.filter((v) => alive(v) && v.youtube_id && v.publish_date && v.publish_date <= today && won.has(v.id)).sort((a, b) => a.publish_date.localeCompare(b.publish_date))[0];
  if (video) add('video:first', video.publish_date, 'First sponsored video in your desk');
  stamps.filter((s) => ['pitch_week', 'streak4'].includes(s.id) && s.on).forEach((s) => add(`stamp:${s.id}`, s.on, s.label));
  [['pay:first', 'your first sponsor payment'], ['video:first', 'your first sponsored video']].forEach(([key, what]) => { const from = out.find((x) => x.key === key); if (from) for (let n = 1; n < 40 && years(from.on, n) <= today; n += 1) add(`${key}:${n}`, years(from.on, n), `${n === 1 ? 'One year' : `${n} years`} since ${what}`); });
  return out.sort((a, b) => a.on.localeCompare(b.on));
}
