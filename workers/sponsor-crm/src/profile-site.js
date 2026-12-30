// profile-site.js — public profiles and following (/tools/profile/).
//
//   GET  /public/board/person?id=…        someone's profile, if it's on
//   GET  /public/board/me                 your own, on or off: { made, on, … }
//   POST /public/board/me   { name, bio, … }   make it, or change only what's sent (LOOK below)
//   POST /public/board/me   { remove: true }   delete it, its pictures and its followers
//   POST /public/board/pic?kind=avatar|banner|backdrop   the picture itself → { id }; me attaches it
//   POST /public/board/pic?still=<id>     a small frame of it that doesn't move
//   GET  /public/board/pic/<id>[?s=1]     a picture (or its still)
//   POST /public/board/report { id, reason }
//   GET  /public/board/find?q=…           people by name, if they chose to be found (signed in only)
//   POST /public/board/follow { id, on }, GET follows, POST follower { id, remove }
//
// Separate from the leaderboards (board-site.js): either works without the other, and they
// share one name. Never sends out an email or account ID. Off keeps everything; only the owner
// can see it. Pictures are shown at once, so there's a Report button: three people reporting a
// profile takes its pictures down until I've looked (Sponsor desk → Users).

import { HttpError } from './data.js';
import { needUser, sessionUser, limit, sendEmail, supportEmail, isSupporter, isMonthly } from './plus.js';
import { text } from './public.js';
import { BOARDS, split, cleanName, nameTaken, newId, numbersFor, forget, siteProfile, tidy } from './board-site.js';

const PID = /^[0-9a-f]{12}$/;
const MID = /^[0-9a-f]{32}$/;
const HEX = /^#[0-9a-f]{6}$/i;
const PATTERNS = ['seigaiha', 'asanoha', 'shippo', 'ichimatsu', 'yagasuri', 'kikko'];
// For people supporting the site every month (scripts/app/patterns.js, profile-card.js). They stay saved
// when that stops and show again if it comes back; until then the profile shows its plain self
const EXTRA_PATTERNS = ['uroko', 'tatewaku', 'same', 'karakusa', 'hanabishi', 'sakura'];
const FRAMES = ['kinpaku', 'mizuhiki', 'take', 'nami', 'hana'];
const extra = (v) => typeof v === 'string' && v.startsWith('p:') && EXTRA_PATTERNS.includes(v.slice(2));
const LOOKS = ['sumi', 'ai', 'sakura', 'matcha', 'yuyake', 'fuji', 'yuki', 'own'];
const KINDS = { avatar: 2000000, banner: 2000000, backdrop: 600000 };      // biggest file, in bytes
const PART = 1400000;                  // base64 characters a row
const ROOM = 250000000;                // all pictures together: they share the database with everything else
const REASONS = ['picture', 'words', 'pretending', 'other'];
const HOLD_AT = 3;
const COLS = 'user_id, site_name, site_games, site_since, site_id, site_hidden, profile_on, profile_games, bio, now_text, kanji, jlpt, look, avatar, banner, backdrop, frame, seal, pics_held, findable';

async function readBody(request) { try { return JSON.parse((await request.text()).slice(0, 8000)) || {}; } catch { return {}; } }
const row = (env, id) => env.DB.prepare(`SELECT ${COLS} FROM board_profiles WHERE user_id = ?`).bind(id).first();
const openBy = (env, id) => (PID.test(id || '') ? env.DB.prepare(`SELECT ${COLS} FROM board_profiles WHERE site_id = ? AND profile_on = 1 AND site_hidden = 0 AND profile_games IS NOT NULL`).bind(id).first() : null);
const GONE = 'This profile isn’t here. It may have been turned off.';
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };

// --- what people write -----------------------------------------------------------------------------
const LINK = /https?:|www\.|\/\/|\b[\w-]+\.(com|net|org|io|gg|co|me|tv|app|dev|link|ly|xyz|site|shop|info|jp|uk|de|ru)\b/i;
const RUDE = /nigg|faggot|\bkike|\bchink|\bgook|tranny|hitler|\bcunt|死ね|ちんこ|まんこ/i;
function words(v, max, what) {
  const s = text(v, max * 4).normalize('NFC').replace(/\s+/g, ' ').trim();
  if ([...s].length > max) throw new HttpError(400, `Keep ${what} to ${max} characters.`);
  if (LINK.test(s)) throw new HttpError(400, `Links can’t go in ${what}.`);
  if (RUDE.test(s)) throw new HttpError(400, `Something in ${what} can’t be used. Please change it.`);
  return s || null;
}
function kanjiOf(v) {
  const s = text(v, 8).trim();
  if (!s) return null;
  if ([...s].length !== 1 || !/\p{Script=Han}/u.test(s)) throw new HttpError(400, 'Your favorite kanji should be one kanji.');
  return s;
}
// { id, mode, accent, paper, ink }: a theme from the site (scripts/app/look.js) or their own colors
function lookOf(v) {
  if (!v || typeof v !== 'object' || !LOOKS.includes(v.id)) return null;
  const own = v.id === 'own';
  if (own && !(HEX.test(v.paper) && HEX.test(v.ink))) return null;
  return JSON.stringify({ id: v.id, mode: ['light', 'dark'].includes(v.mode) ? v.mode : 'auto', ...(HEX.test(v.accent || '') ? { accent: v.accent.toLowerCase() } : {}), ...(own ? { paper: v.paper.toLowerCase(), ink: v.ink.toLowerCase() } : {}) });
}

// --- one profile -------------------------------------------------------------------------------------
async function view(env, p, mine) {
  const show = split(p.profile_games);
  const u = await env.DB.prepare('SELECT granted, revoked, status, supporter_since FROM plus_users WHERE id = ?').bind(p.user_id).first();
  const looks = isMonthly(u);
  const pic = (v) => (v && (extra(v) ? looks : v.startsWith('p:') || mine || !p.pics_held) ? v : null);
  return {
    id: p.site_id, name: p.site_name, since: String(p.site_since || '').slice(0, 7) || null, shared: show, games: await numbersFor(env.DB, p.user_id, show),
    bio: p.bio || '', now: p.now_text || '', kanji: p.kanji || '', jlpt: p.jlpt || '', look: json(p.look),
    avatar: pic(p.avatar), banner: pic(p.banner), backdrop: pic(p.backdrop), frame: (looks && p.frame) || '',
    seal: Boolean(p.seal) && isSupporter(u), ...(mine ? { looks, supporter: isSupporter(u) } : {}),
  };
}

export async function person(request, env) {
  const p = await openBy(env, new URL(request.url).searchParams.get('id'));
  if (!p) throw new HttpError(404, GONE);
  const u = request.headers.get('Authorization') ? await sessionUser(request, env) : null;
  const f = u && u.id !== p.user_id ? await env.DB.prepare('SELECT blocked FROM board_follows WHERE follower = ? AND followed = ?').bind(u.id, p.user_id).first() : null;
  const me = Boolean(u && u.id === p.user_id);
  return { ...(await view(env, p, me)), me, following: Boolean(f && !f.blocked), ...(me ? { on: true, held: Boolean(p.pics_held) } : {}) };
}

export async function getMe(request, env) {
  const u = await needUser(request, env);
  const p = await row(env, u.id);
  if (!p || p.profile_games == null) return { made: false, name: (p && p.site_games && p.site_name) || '', onBoards: Boolean(p && p.site_games) };
  return { ...(await view(env, p, true)), made: true, me: true, on: Boolean(p.profile_on), findable: Boolean(p.findable), onBoards: Boolean(p.site_games), held: Boolean(p.pics_held), hidden: Boolean(p.site_hidden) };
}

export async function putMe(request, env) {
  const u = await needUser(request, env);
  await limit(request, env, 'profile', 120);
  const b = await readBody(request);
  const p = await row(env, u.id);
  if (b.remove === true) { if (p) await removeProfile(env.DB, u.id, Boolean(p.site_games)); return { ok: true, made: false }; }
  const making = !p || p.profile_games == null;
  const at = new Date().toISOString(), set = {};
  if (making || 'name' in b) {
    set.site_name = cleanName(b.name, u.email);
    if (await nameTaken(env.DB, set.site_name, u.id)) throw new HttpError(409, 'Someone already uses that name. Please pick another.');
  }
  if ('bio' in b) set.bio = words(b.bio, 160, 'your bio');
  if ('now' in b) set.now_text = words(b.now, 60, '“Right now”');
  if ('kanji' in b) set.kanji = kanjiOf(b.kanji);
  if ('jlpt' in b) set.jlpt = /^N[1-5]$/.test(b.jlpt || '') ? b.jlpt : null;
  if ('look' in b) set.look = lookOf(b.look);
  if (making || Array.isArray(b.show)) set.profile_games = Object.keys(BOARDS).filter((g) => Array.isArray(b.show) && b.show.includes(g)).join(',');
  if (making || typeof b.on === 'boolean') set.profile_on = b.on === false ? 0 : 1;
  if (making || typeof b.findable === 'boolean') set.findable = b.findable === false ? 0 : 1;      // the page says so when making one
  const looks = isMonthly(u);
  if ('seal' in b) set.seal = b.seal === true && isSupporter(u) ? 1 : 0;      // their choice: nobody sees that they paid unless they say so
  if ('frame' in b) set.frame = looks && FRAMES.includes(b.frame) ? b.frame : null;
  for (const kind of Object.keys(KINDS)) {
    if (!(kind in b)) continue;
    const v = String(b[kind] || '');
    if (MID.test(v)) {
      if (!(await env.DB.prepare('SELECT 1 AS x FROM profile_media WHERE id = ? AND user_id = ? AND kind = ?').bind(v, u.id, kind).first())) throw new HttpError(400, 'That picture didn’t upload. Please pick it again.');
      set[kind] = v;
    } else set[kind] = kind !== 'avatar' && v.startsWith('p:') && (PATTERNS.includes(v.slice(2)) || (looks && extra(v))) ? v : null;
  }
  if (!p) await env.DB.prepare("INSERT INTO board_profiles (user_id, nickname, opt_in, updated_at) VALUES (?, '', 0, ?)").bind(u.id, at).run();
  if (making) { set.site_id = (p && p.site_id) || newId(6); set.site_since = (p && p.site_since) || at; }
  const keys = Object.keys(set);
  if (keys.length) await env.DB.prepare(`UPDATE board_profiles SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE user_id = ?`).bind(...keys.map((k) => set[k]), at, u.id).run();
  if (Object.keys(KINDS).some((k) => k in b)) await dropMedia(env.DB, u.id, true);
  if ('profile_games' in set) await tidy(env.DB, u.id);
  // Only what the boards show: a new bio doesn't change them
  if (!p || ['site_name', 'site_id', 'avatar', 'profile_on'].some((k) => k in set && String(set[k] ?? '') !== String(p[k] ?? ''))) await forget(env.DB);
  return { ok: true, ...(await getMe(request, env)), share: (await siteProfile(env.DB, u.id)) };
}

const EMPTY = 'profile_games = NULL, profile_on = 0, findable = 0, bio = NULL, now_text = NULL, kanji = NULL, jlpt = NULL, look = NULL, avatar = NULL, banner = NULL, backdrop = NULL, frame = NULL, seal = 0';
// Off the boards too: nothing left to show a name on, so the name and who they follow go as well
async function removeProfile(db, id, onBoards) {
  await db.prepare(`UPDATE board_profiles SET ${EMPTY}${onBoards ? '' : ', site_name = NULL, site_id = NULL, site_since = NULL'} WHERE user_id = ?`).bind(id).run();
  await db.prepare(`DELETE FROM board_follows WHERE blocked = 0 AND (followed = ?${onBoards ? '' : ' OR follower = ?'})`).bind(...(onBoards ? [id] : [id, id])).run();
  await dropMedia(db, id);
  await tidy(db, id);
  await forget(db);
}

// --- pictures ------------------------------------------------------------------------------------------
// unused: only the ones the profile no longer shows
export async function dropMedia(db, id, unused = false) {
  const which = `user_id = ?${unused ? " AND id NOT IN (SELECT COALESCE(avatar, '') FROM board_profiles WHERE user_id = ?1 UNION SELECT COALESCE(banner, '') FROM board_profiles WHERE user_id = ?1 UNION SELECT COALESCE(backdrop, '') FROM board_profiles WHERE user_id = ?1)" : ''}`.replace('user_id = ?', 'user_id = ?1');
  await db.prepare(`DELETE FROM profile_media_parts WHERE id IN (SELECT id FROM profile_media WHERE ${which})`).bind(id).run();
  await db.prepare(`DELETE FROM profile_media WHERE ${which}`).bind(id).run();
}
// What the file really is, from its first bytes, and a GIF's size on screen
function typeOf(b) {
  const at = (i, s) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && at(1, 'PNG')) return 'image/png';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
  if (at(0, 'GIF8')) return (b[6] | (b[7] << 8)) <= 1600 && (b[8] | (b[9] << 8)) <= 1600 ? 'image/gif' : null;
  return null;
}
export async function putPic(request, env) {
  const u = await needUser(request, env);
  await limit(request, env, 'profile-pic', 60);
  const q = new URL(request.url).searchParams, kind = q.get('kind'), still = q.get('still');
  const most = still ? 60000 : Object.prototype.hasOwnProperty.call(KINDS, kind) ? KINDS[kind] : 0;
  if (!most) throw new HttpError(400, 'Unknown kind of picture');
  const big = () => new HttpError(413, `That picture is too big. The limit is ${most / 1000000} MB.`);
  if (Number(request.headers.get('Content-Length') || 0) > most) throw big();
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.length > most) throw big();
  const type = typeOf(buf);
  if (!type || (still && type === 'image/gif')) throw new HttpError(400, 'Use a JPEG, PNG, WebP or GIF picture, up to 1600 pixels a side for GIFs.');
  const data = Buffer.from(buf.buffer, buf.byteOffset, buf.length).toString('base64');
  if (still) {
    if (!MID.test(still)) throw new HttpError(400, 'Unknown picture');
    await env.DB.prepare('UPDATE profile_media SET still = ?, still_type = ? WHERE id = ? AND user_id = ?').bind(data, type, still, u.id).run();
    return { ok: true, id: still };
  }
  const used = await env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM profile_media').first();
  if (used.n + buf.length > ROOM) { console.error('profile pictures: no room left', used.n); throw new HttpError(507, 'There’s no room for new pictures right now. The drawn patterns still work.'); }
  // Any left over from an edit that was never saved
  const old = await env.DB.prepare('SELECT m.id FROM profile_media m WHERE m.user_id = ? AND m.kind = ? AND NOT EXISTS (SELECT 1 FROM board_profiles p WHERE p.user_id = m.user_id AND m.id IN (p.avatar, p.banner, p.backdrop))').bind(u.id, kind).all();
  const id = newId(16), parts = [];
  for (let i = 0; i < data.length; i += PART) parts.push(data.slice(i, i + PART));
  await env.DB.batch([
    ...old.results.flatMap((m) => [env.DB.prepare('DELETE FROM profile_media_parts WHERE id = ?').bind(m.id), env.DB.prepare('DELETE FROM profile_media WHERE id = ?').bind(m.id)]),
    env.DB.prepare('INSERT INTO profile_media (id, user_id, kind, type, size, at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, u.id, kind, type, buf.length, new Date().toISOString()),
    ...parts.map((d, n) => env.DB.prepare('INSERT INTO profile_media_parts (id, n, data) VALUES (?, ?, ?)').bind(id, n, d)),
  ]);
  return { ok: true, id };
}

// Shown only while the profile is; the owner can always see their own
export async function getPic(request, env, id, origin) {
  if (!MID.test(id)) throw new HttpError(404, 'Not found');
  const m = await env.DB.prepare(`SELECT m.user_id, m.type, m.still, m.still_type, (p.profile_on = 1 AND p.site_hidden = 0 AND p.pics_held = 0 AND m.id IN (COALESCE(p.avatar, ''), COALESCE(p.banner, ''), COALESCE(p.backdrop, ''))) AS open
    FROM profile_media m JOIN board_profiles p ON p.user_id = m.user_id WHERE m.id = ?`).bind(id).first();
  if (!m) throw new HttpError(404, 'Not found');
  if (!m.open) {
    const u = request.headers.get('Authorization') ? await sessionUser(request, env) : null;
    if (!u || u.id !== m.user_id) throw new HttpError(404, 'Not found');
  }
  let type = m.still_type, data = m.still;
  if (!new URL(request.url).searchParams.get('s') || !data) {
    type = m.type;
    data = (await env.DB.prepare('SELECT data FROM profile_media_parts WHERE id = ? ORDER BY n').bind(id).all()).results.map((r) => r.data).join('');
  }
  return new Response(Buffer.from(data, 'base64'), {
    headers: {
      'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': m.open ? 'public, max-age=3600' : 'private, no-store', Vary: 'Origin, Authorization', ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
    },
  });
}

// --- reports --------------------------------------------------------------------------------------------
export async function report(request, env) {
  const u = await needUser(request, env);
  await limit(request, env, 'profile-report', 20);
  const b = await readBody(request);
  const p = await openBy(env, b.id);
  if (!p) throw new HttpError(404, GONE);
  if (p.user_id === u.id) throw new HttpError(400, 'That’s you.');
  const reason = REASONS.includes(b.reason) ? b.reason : 'other';
  const again = await env.DB.prepare('SELECT 1 AS x FROM profile_reports WHERE user_id = ? AND reporter = ?').bind(p.user_id, u.id).first();
  await env.DB.prepare('INSERT INTO profile_reports (user_id, reporter, reason, at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, reporter) DO UPDATE SET reason = excluded.reason').bind(p.user_id, u.id, reason, new Date().toISOString()).run();
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM profile_reports WHERE user_id = ?').bind(p.user_id).first();
  const hold = n >= HOLD_AT && !p.pics_held;
  if (hold) { await env.DB.prepare('UPDATE board_profiles SET pics_held = 1 WHERE user_id = ?').bind(p.user_id).run(); await forget(env.DB); }
  if (again) return { ok: true };
  // At most ten of these a day: they come out of the same daily allowance as the sign-in emails
  const today = await env.DB.prepare('SELECT COUNT(DISTINCT user_id) AS n FROM profile_reports WHERE at >= ?').bind(new Date(Date.now() - 86400000).toISOString()).first();
  if ((n === 1 || hold) && today.n <= 10) {
    await sendEmail(env, { to: supportEmail(env), subject: `Profile reported: ${p.site_name}`,
      text: `${p.site_name} was reported (${reason}).${hold ? ` That’s ${n} people, so the pictures are hidden until you’ve looked.` : ''}\n\nhttps://www.jareddesu.com/tools/profile/?id=${p.site_id}\n\nSponsor desk → Users: OK it, clear its pictures and words, or hide it.` }).catch(() => {});
  }
  return { ok: true };
}
// The Sponsor desk (PATCH /api/plus/:id { profile: 'ok' | 'clear' })
export async function reviewProfile(db, id, what) {
  if (what !== 'ok' && what !== 'clear') throw new HttpError(400, 'Nothing to change');
  if (what === 'clear') {
    await db.prepare('UPDATE board_profiles SET bio = NULL, now_text = NULL, avatar = NULL, banner = NULL, backdrop = NULL WHERE user_id = ?').bind(id).run();
    await dropMedia(db, id);
  }
  await db.prepare('UPDATE board_profiles SET pics_held = 0 WHERE user_id = ?').bind(id).run();
  await db.prepare('DELETE FROM profile_reports WHERE user_id = ?').bind(id).run();
  await forget(db);
}

// --- following --------------------------------------------------------------------------------------------
const MOST = 200;        // people you can follow
export async function follow(request, env) {
  const u = await needUser(request, env);
  await limit(request, env, 'board-follow', 90);
  const b = await readBody(request);
  const p = await openBy(env, b.id);
  if (!p) throw new HttpError(404, GONE);
  if (p.user_id === u.id) throw new HttpError(400, 'That’s you.');
  if (!b.on) { await env.DB.prepare('DELETE FROM board_follows WHERE follower = ? AND followed = ? AND blocked = 0').bind(u.id, p.user_id).run(); return { ok: true, following: false }; }
  // Following shows your name to the person, so you need one
  if (!(await siteProfile(env.DB, u.id)).name) throw new HttpError(403, 'Make your profile first, so they can see who’s following them.');
  const was = await env.DB.prepare('SELECT blocked FROM board_follows WHERE follower = ? AND followed = ?').bind(u.id, p.user_id).first();
  if (was && was.blocked) throw new HttpError(403, 'You can’t follow this person.');
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM board_follows WHERE follower = ? AND blocked = 0').bind(u.id).first();
  if (!was && n.n >= MOST) throw new HttpError(400, `You can follow up to ${MOST} people. Unfollow someone first.`);
  await env.DB.prepare('INSERT INTO board_follows (follower, followed, blocked, at) VALUES (?, ?, 0, ?) ON CONFLICT(follower, followed) DO NOTHING').bind(u.id, p.user_id, new Date().toISOString()).run();
  return { ok: true, following: true };
}

// Part of a name is enough. Nobody who turned it off, is hidden, or removed you as a follower.
export async function find(request, env) {
  const u = await needUser(request, env);
  await limit(request, env, 'profile-find', 300);
  const q = text(new URL(request.url).searchParams.get('q'), 60).normalize('NFKC').replace(/\s+/g, ' ').trim();
  if ([...q].length < (/^[\x20-\x7e]*$/.test(q) ? 2 : 1)) return { people: [] };
  const like = q.replace(/[\\%_]/g, '\\$&');
  const { results } = await env.DB.prepare(`SELECT p.site_id AS id, p.site_name AS name, p.jlpt, CASE WHEN p.pics_held = 0 THEN p.avatar END AS pic,
    EXISTS (SELECT 1 FROM board_follows f WHERE f.follower = ?1 AND f.followed = p.user_id AND f.blocked = 0) AS following,
    EXISTS (SELECT 1 FROM board_follows f WHERE f.follower = p.user_id AND f.followed = ?1 AND f.blocked = 0) AS follows
    FROM board_profiles p WHERE p.site_name LIKE ?2 ESCAPE '\\' AND p.findable = 1 AND p.profile_on = 1 AND p.site_hidden = 0 AND p.profile_games IS NOT NULL AND p.user_id <> ?1
    AND NOT EXISTS (SELECT 1 FROM board_follows f WHERE f.follower = ?1 AND f.followed = p.user_id AND f.blocked = 1)
    ORDER BY (lower(p.site_name) = lower(?3)) DESC, (p.site_name LIKE ?4 ESCAPE '\\') DESC, length(p.site_name), p.site_name LIMIT 20`).bind(u.id, `%${like}%`, q, `${like}%`).all();
  return { people: results.map((r) => ({ id: r.id, name: r.name, open: true, jlpt: r.jlpt || '', ...(r.pic ? { pic: r.pic } : {}), following: Boolean(r.following), follows: Boolean(r.follows) })) };
}

export async function follows(request, env) {
  const u = await needUser(request, env);
  const list = async (mine, theirs) => (await env.DB.prepare(`SELECT p.site_id AS id, p.site_name AS name, p.profile_on AS open, CASE WHEN p.profile_on = 1 AND p.pics_held = 0 THEN p.avatar END AS pic FROM board_follows f JOIN board_profiles p ON p.user_id = f.${theirs} WHERE f.${mine} = ? AND f.blocked = 0 AND p.site_name IS NOT NULL AND p.site_hidden = 0 ORDER BY f.at DESC LIMIT 500`).bind(u.id).all())
    .results.map((r) => ({ id: r.id, name: r.name, open: Boolean(r.open), ...(r.pic ? { pic: r.pic } : {}) }));
  return { following: await list('follower', 'followed'), followers: await list('followed', 'follower') };
}

export async function follower(request, env) {
  const u = await needUser(request, env);
  await limit(request, env, 'board-follow', 90);
  const b = await readBody(request);
  const p = PID.test(b.id || '') ? await env.DB.prepare('SELECT user_id FROM board_profiles WHERE site_id = ?').bind(b.id).first() : null;
  if (p) await env.DB.prepare('UPDATE board_follows SET blocked = ? WHERE follower = ? AND followed = ?').bind(b.remove ? 1 : 0, p.user_id, u.id).run();
  return { ok: true };
}
