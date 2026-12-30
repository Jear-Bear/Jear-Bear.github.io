// Made-up data for the Sponsor desk on staging: invented companies, deals and numbers, put in through the
// Worker's own routes so it's all valid. Nothing here is Jared's.
//   node .github/staging/desk-data.mjs json > sample-data.js  every page's data, for /desk/sample/
//   node .github/staging/desk-data.mjs sql  > seed.sql       the same, for the staging Worker's own database
import { world, GUILD, CHANNEL, WORDLE_CHANNEL, ROLE } from '../../workers/sponsor-crm/test/helpers.mjs';

const { default: app } = await import('../../workers/sponsor-crm/src/index.js');
const { issueToken } = await import('../../workers/sponsor-crm/src/auth.js');
const { createProposal, suggestVideoIdea, saveInsight, logEmail } = await import('../../workers/sponsor-crm/src/claude.js');
const { ingestStats } = await import('../../workers/sponsor-crm/src/stats.js');
const { createItem } = await import('../../workers/sponsor-crm/src/calendar.js');
const { saveVet, askResearch, saveResearch, setStep } = await import('../../workers/sponsor-crm/src/game.js');

const w = world(), { env } = w, db = env.DB, SITE = 'https://staging.jareddesu.com';
Object.assign(env, { ALLOWED_ORIGINS: SITE, CF_ANALYTICS_TOKEN: 'made-up', CF_ACCOUNT_ID: 'made-up' });
db.raw.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('desk_owner', ?, '')").run(JSON.stringify({ sub: 'sample', email: 'sample@example.com' }));       // only for the calls below
const { token } = await issueToken(env, 1, 'sample');
const today = new Date(), iso = (d) => d.toISOString().slice(0, 10);
const day = (n) => iso(new Date(today.getTime() + n * 86400000));
const month = (n) => iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + n, 1))).slice(0, 7);
const SQL = process.argv[2] === 'sql', span = (n, small) => (SQL ? small : n);       // fewer rows in a real database: D1's free plan counts writes
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };       // the same numbers every run

async function call(method, path, body) {
  const r = await app.fetch(new Request(`https://worker.test/api/${path}`, { method, headers: { Authorization: `Bearer ${token}`, Origin: SITE }, body: body && JSON.stringify(body) }), env, { waitUntil() {} });
  const out = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(out)}`);
  return out;
}
const add = (type, data) => call('POST', type, data);

// The pretend Discord server, for the Bot tab
const me = '900000000000000099';
Object.assign(w.answers, {
  'GET /users/@me': Response.json({ id: me }),
  'GET /users/@me/guilds': Response.json([{ id: GUILD, name: 'Sample server' }]),
  [`GET /guilds/${GUILD}`]: Response.json({ name: 'Sample server', approximate_member_count: 120 }),
  [`GET /guilds/${GUILD}/channels`]: Response.json([{ id: CHANNEL, type: 0, name: 'crossword', position: 0 }, { id: WORDLE_CHANNEL, type: 0, name: 'wordle', position: 1 }]),
  [`GET /guilds/${GUILD}/roles`]: Response.json([{ id: GUILD, name: '@everyone', position: 0, permissions: String(1024 + 2048 + 16384) }, { id: ROLE, name: 'Daily', position: 1, permissions: '0', mentionable: true }]),
  [`GET /guilds/${GUILD}/members/${me}`]: Response.json({ roles: [] }),
});

// --- companies, deals, payments --------------------------------------------------------------------
const company = async (name, category, fit, domain) => (await add('companies', { name, category, fit, domains: [domain], website: `https://${domain}`, contact_method: 'email' })).id;
const kumo = await company('Kumo Pens (sample)', 'Keyboards & desk', 'High', 'kumopens.example.com');
const tako = await company('Tako Tea Box (sample)', 'Snack boxes', 'Medium', 'takotea.example.com');
const hoshi = await company('Hoshi Lessons (sample)', 'Tutoring & lessons', 'High', 'hoshilessons.example.com');
const nami = await company('Nami Travel (sample)', 'Japan travel', 'High', 'namitravel.example.com');
const yuki = await company('Yuki Books (sample)', 'E-books, manga & import', 'Medium', 'yukibooks.example.com');
const kaze = await company('Kaze VPN (sample)', 'VPN', 'Low', 'kazevpn.example.com');
for (const [id, name, role] of [[kumo, 'Aoi Sample', 'Partnerships'], [tako, 'Ben Sample', 'Marketing'], [hoshi, 'Chika Sample', 'Creator lead'], [nami, 'Dai Sample', 'Marketing']]) {
  await add('contacts', { company_id: id, name, role, email: `${name.split(' ')[0].toLowerCase()}@${{ [kumo]: 'kumopens', [tako]: 'takotea', [hoshi]: 'hoshilessons', [nami]: 'namitravel' }[id]}.example.com` });
}
const video = async (title, publish_date, sponsor_status, extra = {}) => (await add('videos', { title, publish_date, sponsor_status, format: 'guide', ...extra })).id;
const vPast = await video('Sample: One notebook, thirty days', day(-40), 'booked', { youtube_id: 'sampleAAAAA', view_estimate: 9000 });
const vSoon = await video('Sample: My study desk tour', day(9), 'booked', { view_estimate: 8000 });
const vOpen = await video('Sample: Ten books in a year', day(23), 'open');
const vTalk = await video('Sample: Speaking every day', day(37), 'pitched');
await video('Sample: Year in numbers', day(2), 'sponsor_free');

const deal = async (company_id, stage, more) => (await add('deals', { company_id, stage, source: 'Cold', package: 'Integration', ...more })).id;
const dPaid = await deal(kumo, 'Paid', { video_id: vPast, quoted: 500, final: 480, pitched_on: day(-80), replied_on: day(-76), publish_date: day(-40) });
const dWon = await deal(hoshi, 'Won', { video_id: vSoon, source: 'Renewal', quoted: 650, final: 650, pitched_on: day(-30), replied_on: day(-27), publish_date: day(9), script_due: day(1), draft_due: day(5), deliverables: 'One 60-second integration and a pinned comment', next_action: 'Send the script', next_action_date: day(1) });
const dTalk = await deal(nami, 'Negotiating', { video_id: vTalk, source: 'Inbound', quoted: 700, pitched_on: day(-12), replied_on: day(-8), next_action: 'Answer about usage rights', next_action_date: day(-2) });
await deal(tako, 'Pitched', { quoted: 400, pitched_on: day(-6), pitch_style: 'Short' });
await deal(yuki, 'Follow-up 1 sent', { quoted: 450, pitched_on: day(-11), pitch_style: 'Story' });
await deal(kaze, 'No reply', { quoted: 600, pitched_on: day(-45) });
await deal(tako, 'Lost', { quoted: 350, pitched_on: day(-70), replied_on: day(-60), lost_reason: 'Budget moved to next quarter' });
const dOld = await deal(yuki, 'Paid', { quoted: 300, final: 300, pitched_on: day(-150), replied_on: day(-148), publish_date: day(-110) });
await deal(kumo, 'In conversation', { quoted: 550, pitched_on: day(-9), replied_on: day(-3), slot_note: 'Stream', next_action: 'Send stream numbers', next_action_date: day(3) });
await add('payments', { deal_id: dPaid, amount: 480, invoiced_on: day(-38), paid_on: day(-31), method: 'PayPal', fees: 14, net: 466, invoice_no: 'INV-SAMPLE-1' });
await add('payments', { deal_id: dOld, amount: 300, invoiced_on: day(-108), paid_on: day(-90), method: 'Wise', invoice_no: 'INV-SAMPLE-2' });
await add('payments', { deal_id: dWon, amount: 325, invoiced_on: day(-34), notes: 'Half up front' });
for (const [i, p] of [['Integration', 600, 450, '60 seconds in a guide video'], ['Short add-on', 150, 100, 'One vertical Short'], ['Stream', 150, 120, 'Logo on screen and a chat link'], ['Dedicated video', 1200, 1000, 'A whole video']].entries()) {
  await add('rate-card', { package: p[0], standard: p[1], floor: p[2], included: p[3], sort: i });
}
await add('activities', { company_id: nami, deal_id: dTalk, kind: 'call', title: 'Intro call', body: 'They want a spring trip video. Asked about usage rights for ads.' });
await add('links', { slug: 'sample-kumo', target: 'https://kumopens.example.com/', deal_id: dPaid, company_id: kumo });
for (let i = 0; i < 40; i++) db.raw.prepare('INSERT INTO link_clicks (slug, day, clicks) VALUES (?, ?, ?)').run('sample-kumo', day(-i), 2 + Math.floor(rnd() * 14));
await logEmail(db, { message_id: 'sample-1', company_id: nami, deal_id: dTalk, direction: 'in', date: `${day(-3)}T15:00:00Z`, from: 'dai@namitravel.example.com', to: ['you@example.com'], subject: 'Usage rights', snippet: 'Could we run the clip as an ad for 30 days?', note: 'They asked for 30 days of ad rights.' });

// --- calendar ------------------------------------------------------------------------------------------
const at = (n, t) => `${day(n)}T${t}`;
await createItem(db, { type: 'milestone', title: 'Sample: 15,000 subscribers', start: day(4), all_day: true }, { source: 'plan' });
await createItem(db, { type: 'task', title: 'Write the desk tour script', start: at(0, '18:00'), end: at(0, '20:00'), counts_hours: true });
await createItem(db, { type: 'event', kind: 'filming', title: 'Film the desk tour', start: at(1, '18:30'), end: at(1, '21:00'), counts_hours: true, video_id: vSoon });
await createItem(db, { type: 'event', kind: 'call', title: 'Call with Nami Travel (sample)', start: at(2, '17:30'), end: at(2, '18:00'), company_id: nami });
await createItem(db, { type: 'task', title: 'Edit the first cut', start: at(-1, '19:00'), end: at(-1, '21:00'), status: 'done', counts_hours: true });
await createItem(db, { type: 'deliverable', title: 'Send the draft to Hoshi Lessons (sample)', start: day(5), all_day: true, deal_id: dWon }, { source: 'plan' });
await createItem(db, { type: 'task', title: 'Pitch two travel brands', start: at(3, '18:00'), end: at(3, '19:00') }, { source: 'claude', suggested: 1 });
await add('cal-series', { type: 'task', title: 'Pitch block', dtstart: day(-21), start_time: '12:00', duration_min: 45, freq: 'weekly', byday: ['WE'], counts_hours: true });

// --- what Claude filed ----------------------------------------------------------------------------------
const evidence = (subject, quote) => ({ email_date: `${day(-1)}T14:00:00Z`, subject, quote, message_id: `sample-${subject}` });
await createProposal(db, { kind: 'stage_change', deal_id: dTalk, company_id: nami, values: { stage: 'Won' }, evidence: evidence('Re: Spring video', 'We’re happy to go ahead at $700.'), reason: 'They agreed to the price.', confidence: 'high' });
await createProposal(db, { kind: 'new_company_deal', values: { company: { name: 'Mori Keyboards (sample)', category: 'Keyboards & desk', domains: ['morikeys.example.com'] }, contact: { name: 'Emi Sample', email: 'emi@morikeys.example.com' }, deal: { quoted: 500, notes: 'Asked about a desk setup video' } }, evidence: evidence('Working together', 'We’d love to be part of a desk video this spring.'), reason: 'A new brand asking to sponsor.', confidence: 'medium' });
await createProposal(db, { kind: 'income', values: { month: month(-1), source: 'affiliates', amount: 85.5, program: 'Sample affiliate' }, evidence: evidence('Your payout', 'You’ve been paid $85.50'), reason: 'An affiliate payout.', confidence: 'low' });
// Brands Claude found, for the studio's packs of ten, and two of their files
const FOUND = [['Sora Notebooks', 'Keyboards & desk', 'High', 'Grid paper made for writing kanji. Two study channels carried them last year.'], ['Umi Audio', 'Keyboards & desk', 'Medium', 'Quiet headphones. No sign yet that they pay creators.'], ['Hana Bento Club', 'Snack boxes', 'Medium', 'A monthly lunch box from Osaka.'], ['Fuji Phrase Cards', 'Tutoring & lessons', 'High', 'Printed cards with native audio.'], ['Tsuki Rail Passes', 'Japan travel', 'High', 'Regional passes, with a creator page on their site.'], ['Kawa Readers', 'E-books, manga & import', 'High', 'Graded readers by level, sent worldwide.'], ['Nagi Lamps', 'Keyboards & desk', 'Medium', 'Paper desk lamps.'], ['Riku AI Tutor', 'Tutoring & lessons', 'Low', 'AI tutors that promise fast results.'], ['Asa Coffee', 'Snack boxes', 'Low', 'Commission only, no flat fee listed.'], ['Yama Backpacks', 'Japan travel', 'Medium', 'Carry-on packs for long trips.'], ['Kiri Stationery', 'Keyboards & desk', 'High', 'Pens and ink, already in one of your videos.'], ['Mizu Phone Plans', 'Japan travel', 'Medium', 'Travel data plans for visitors.']];
for (const [i, [name, category, fit, notes]] of FOUND.entries()) {
  const domain = `${name.toLowerCase().replace(/[^a-z]+/g, '')}.example.com`;
  await createProposal(db, { kind: 'new_company_deal', values: { company: { name: `${name} (sample)`, category, fit, notes, domains: [domain], website: `https://${domain}`, contact_method: 'email' }, contact: { name: 'Creator team', email: `hello@${domain}` }, deal: { source: 'Cold', stage: 'Researching' } }, evidence: { email_date: `${day(-2 - (i % 4))}T14:00:00Z`, subject: 'Found while looking for sponsors' }, reason: 'Fits a video you have planned.', confidence: 'medium' });
}
const file = await askResearch(db, { name: 'Tsuki Rail Passes (sample)', website: 'https://tsukirailpasses.example.com', ask: 'Do they pay for videos or only give passes?' });
await saveResearch(db, { brand: file.brand, summary: 'They sell regional rail passes and run a creator page with an application form. Two travel channels had paid segments last spring.', pays: 'Their creator page says a flat fee, amount not listed.', sponsored: ['A Kyushu travel channel', 'A slow-travel vlog'], good: ['Flat fee on their own creator page'], flags: ['Refunds take up to six weeks'], sources: [{ title: 'Creator page', url: 'https://tsukirailpasses.example.com/creators' }], suggests: { flat_fee: 'yes', niche: 'yes', track: 'yes', trusted: 'unsure' } });
await askResearch(db, { name: 'Umi Audio (sample)', website: 'https://umiaudio.example.com' });
await saveVet(db, { name: 'Kumo Pens (sample)', checks: { flat_fee: 'yes', niche: 'yes', use_it: 'yes', track: 'yes' }, verdict: 'keep' });
await setStep(db, { video_id: vSoon, step: 'script' });
await suggestVideoIdea(db, { title: 'Sample: A week of reading manga on the train', why: 'Reading videos did better than the average last month, and two brands asked for travel topics.', source: 'both', evidence: ['Reading video: 12,400 views', 'Nami Travel (sample) asked for a trip topic'] });
const monday = day(-((today.getUTCDay() + 6) % 7));
await saveInsight(db, { kind: 'weekly', week_of: monday, text: 'Two pitches went out last week against a target of five, and one brand is close to a yes. The open slot in three weeks still has no sponsor. The one thing to do this week: answer the usage rights question.' });
await saveInsight(db, { kind: 'traffic', week_of: monday, text: 'Visits are up on last week, mostly to the crossword. The jump on Friday follows the reading video.' });

// --- numbers --------------------------------------------------------------------------------------------
const days = Array.from({ length: span(180, 70) }, (_, i, n = span(180, 70)) => ({ day: day(i - n), views: Math.round(900 + i * 4 + rnd() * 700), subsGained: Math.round(8 + rnd() * 20), subsLost: Math.round(rnd() * 5) }));
await ingestStats(db, { asOf: day(-1), days, subscribers: 14100, subscribersExact: true, totalViews: 1200000 });
for (let m = -8; m < 0; m++) for (const [source, base] of [['adsense', 60], ['affiliates', 70], ['memberships', 20], ['other', 10]]) await call('PUT', 'income', { month: month(m), source, amount: Math.round((base + rnd() * base) * 100) / 100 });
await call('PUT', 'settings/finance', { value: { takeHome: 3000, expenses: 1800, savings: 5000, taxRate: 0.25, healthInsurance: 300 } }).catch(() => {});
const uploads = [['sampleAAAAA', 'Sample: One notebook, thirty days', -40, 12400], ['sampleBBBBB', 'Sample: Reading my first novel', -26, 9100], ['sampleCCCCC', 'Sample: Kanji without flashcards', -12, 5200], ['sampleDDDDD', 'Sample: A quiet study stream', -5, 1450]];
for (const [id, title, n, views] of uploads) db.raw.prepare('INSERT INTO uploads (youtube_id, title, published_at, duration_s, views, likes, comments, privacy, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, title, `${day(n)}T16:00:00Z`, 720, views, Math.round(views / 22), Math.round(views / 150), 'public', today.toISOString());
const traffic = db.raw.prepare('INSERT INTO site_traffic (day, dim, key, views, visits) VALUES (?, ?, ?, ?, ?)');
const PARTS = { path: [['/tools/crossword/', 0.42], ['/', 0.2], ['/tools/wordle/', 0.16], ['/guide/', 0.12], ['/sponsorships/', 0.04]], referer: [['www.youtube.com', 0.4], ['www.google.com', 0.3], ['discord.com', 0.1]], country: [['US', 0.44], ['JP', 0.2], ['GB', 0.09], ['CA', 0.06]], device: [['mobile', 0.58], ['desktop', 0.38], ['tablet', 0.04]], browser: [['Chrome', 0.5], ['MobileSafari', 0.35]], os: [['iOS', 0.38], ['Windows', 0.3], ['Android', 0.2]] };
for (let i = 1; i <= span(90, 30); i++) {
  const views = Math.round(420 - i * 2 + rnd() * 160), visits = Math.round(views * 0.6);
  traffic.run(day(-i), 'total', '', views, visits);
  for (const [dim, list] of Object.entries(PARTS)) for (const [key, share] of list) traffic.run(day(-i), dim, key, Math.round(views * share), Math.round(visits * share));
  for (const [event, n] of [['visit', 90], ['solve', 40], ['account', 4], ['offer', 6], ['plan', 2], ['checkout', 1]]) db.raw.prepare('INSERT INTO plus_funnel (day, event, n) VALUES (?, ?, ?)').run(day(-i), event, Math.round(n * (0.6 + rnd())));
}
for (let i = 0; i < span(60, 15); i++) for (const via of ['tools', 'crossword', 'wordle', 'guide']) db.raw.prepare('INSERT INTO partner_views (slug, via, day, views) VALUES (?, ?, ?, ?)').run('sample-kumo', via, day(-i), Math.round(10 + rnd() * 30));

// --- people with accounts, for the Users tab: made-up names at example.com ---------------------------------
const FIRST = ['Mika', 'Ken', 'Sofia', 'Daniel', 'Aoi', 'Lucas', 'Emma', 'Ravi', 'Yuna', 'Oskar', 'Priya', 'Tom', 'Nina', 'Leo', 'Hana', 'Marta'];
const when = (n) => new Date(today.getTime() - n * 86400000).toISOString();
const person = db.raw.prepare('INSERT INTO plus_users (id, email, name, google_sub, created_at, last_login, granted, grant_note, revoked, stripe_customer, stripe_subscription, stripe_mode, status, plan, period_end, supporter_since, sub_kind, sub_amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const once = db.raw.prepare("INSERT INTO support_payments (id, user_id, amount, mode, at) VALUES (?, ?, ?, 'test', ?)");
const board = db.raw.prepare("INSERT INTO board_profiles (user_id, nickname, opt_in, updated_at, discord_id, discord_username, site_name, site_games, site_id, profile_on, profile_games) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
const tool = db.raw.prepare("INSERT INTO tool_saves (user_id, game, data, updated_at) VALUES (?, ?, '{}', ?)");
for (let i = 0; i < span(140, 24); i++) {
  const id = `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, first = FIRST[i % FIRST.length], google = rnd() < 0.7;
  const joined = i < 3 ? i * 0.4 : Math.pow(rnd(), 1.6) * 110, invited = i % 47 === 10, login = joined * rnd() * 0.8;
  // Every ninth one pays monthly (one of them an old Crossword+ subscription), every seventh paid once
  const paying = i % 9 === 4, old = i === 13, gave = !paying && !invited && i % 7 === 2, free = !paying && (invited || i % 23 === 7), off = i === 20;
  person.run(id, i === 30 ? 'a.very.long.address.for.somebody.with.many.names@mail.sample-university.example.com' : `${first.toLowerCase()}${i + 1}@example.com`, google ? first : null, google ? `sample-${i}` : null, when(joined), invited ? null : when(login),
    free ? 1 : 0, free ? 'Tester' : null, off ? 1 : 0, paying ? `sample-c${i}` : null, paying ? `sample-s${i}` : null, 'test', paying ? (i === 22 ? 'canceled' : 'active') : null, paying ? 'month' : null, paying ? when(-20) : null, (paying && !old) || gave ? when(login) : null, paying && !old ? 'support' : null, paying && !old ? [300, 500, 1000][i % 3] : null);
  if (gave) once.run(`sample-p${i}`, id, [300, 500, 1000, 2500][i % 4], when(login));
  if (!invited && rnd() < 0.6) tool.run(id, 'kana', when(login * rnd()));
  if (!invited && i % 3 === 0) board.run(id, i % 6 ? '' : first, i % 6 ? 0 : 1, when(login), i % 6 ? null : `90000000000000${1000 + i}`, i % 6 ? null : first.toLowerCase(), i % 4 ? null : `${first} ${i + 1}`, i % 4 ? null : 'crossword', i % 4 ? null : `sample${i}`, i % 4 ? 0 : 1, i % 4 ? null : 'crossword');
}
db.raw.prepare('INSERT INTO profile_reports (user_id, reporter, reason, at) VALUES (?, ?, ?, ?)').run('00000000-0000-4000-8000-000000000013', '00000000-0000-4000-8000-000000000002', 'picture', when(1));

if (SQL) {
  // Everything but the sign-in's own rows, which belong to whoever signs in on staging
  const q = (v) => (v == null ? 'NULL' : typeof v === 'number' || typeof v === 'bigint' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
  const tables = db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all().map((t) => t.name).filter((t) => !['auth_throttle', 'public_hits', 'd1_migrations'].includes(t));
  db.raw.prepare("DELETE FROM settings WHERE key = 'desk_owner'").run();       // staging keeps whoever signed in there
  const out = ['PRAGMA defer_foreign_keys = true;'];
  for (const t of [...tables].reverse()) out.push(t === 'settings' ? "DELETE FROM settings WHERE key NOT IN ('desk_owner', 'session_epoch');" : `DELETE FROM ${t};`);
  for (const t of tables) for (const r of db.raw.prepare(`SELECT * FROM ${t}`).all()) out.push(`INSERT OR REPLACE INTO ${t} (${Object.keys(r).map((c) => `"${c}"`).join(', ')}) VALUES (${Object.values(r).map(q).join(', ')});`);
  process.stdout.write(`${out.join('\n')}\n`);
} else {
  const out = {};
  for (const p of ['game', 'state', 'review', 'insights', 'drafts', 'uploads', 'plus', 'crossword-bonus', 'sponsor-cards?months=12', 'bot', 'bot/preview?post=crossword']) out[p] = await call('GET', p).catch((e) => ({ error: e.message }));
  for (const d of [7, 28, 90, 365]) { out[`traffic?days=${d}`] = await call('GET', `traffic?days=${d}`); out[`plus/funnel?days=${d}`] = await call('GET', `plus/funnel?days=${d}`); }
  out.calendar = await call('GET', `calendar?from=${day(-60)}&to=${day(60)}`);
  out.activities = [];
  for (const c of [kumo, tako, hoshi, nami, yuki, kaze]) out.activities.push(...await call('GET', `activities?company_id=${c}`));
  out['claude/grants'] = [{ id: 'sample', client: 'Claude (sample)', createdAt: Date.now() - 86400000 * 20, expiresAt: null, scope: ['crm'] }];
  process.stdout.write(JSON.stringify(out));
}
export { app, env, token, SITE };
