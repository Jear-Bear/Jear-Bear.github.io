// discord.js — linking a Discord account to the site account, and signing in with it
// (the sponsor Worker's discord.js; docs/discord-activity.md).
//
// Linking is on /link/ (scripts/link/link.js) and only for someone signed in; signing in with
// Discord works only for an account that already has it linked (accounts are never merged). Both
// go to Discord and come back to /discord/ (finishDiscord), which returns to the page they left.
// Coming back never links anything by itself: /link/ shows both accounts and asks first.
// Only the Discord ID, username and avatar are kept; unlinking deletes them.

import { boardCall, refresh } from '../crossword/account.js?v=12';

const STORE = 'jareddesu.crossword.account';      // account.js's session (same shape it writes)
const BACK = 'jareddesu.discord.back';            // where to go back to if it fails
const PENDING = 'jareddesu.link.pending';         // what /link/ is about to ask (this tab only)
const HALF = 'jareddesu.link.half';               // back from Discord, but not signed in to the site here
const KEEP = 9 * 60000;                           // the Worker drops both after ten minutes
let cfg = null;
const put = (store, k, v) => { try { store.setItem(k, JSON.stringify({ ...v, at: Date.now() })); } catch { /* private mode */ } };
const get = (store, k) => { try { const v = JSON.parse(store.getItem(k)); return v && Date.now() - v.at < KEEP ? v : null; } catch { return null; } };
export const pendingLink = () => get(sessionStorage, PENDING);
export const halfLink = () => get(localStorage, HALF);
export const forgetLink = () => { try { sessionStorage.removeItem(PENDING); localStorage.removeItem(HALF); } catch { /* private mode */ } };

// { clientId } or { clientId: null } while it isn't set up
export function discordConfig() {
  if (!cfg) cfg = boardCall('discord/config', null, 'GET').catch(() => ({ clientId: null }));
  return cfg;
}

// mode: 'connect' (link it to the signed-in account) or 'signin'. pick: always show Discord's page, where
// they can change which account it is; without it, someone who's said yes there before comes straight
// back. Goes to Discord (the promise only settles on an error)
export async function startDiscord(mode, pick) {
  const back = `${location.pathname}${location.search}`;
  const r = await boardCall('discord/start', { mode, redirect: `${location.origin}/discord/`, back, pick: Boolean(pick) });
  try { sessionStorage.setItem(BACK, back); } catch { /* private mode */ }
  location.href = r.url;
  return new Promise(() => {});
}

export const DISCORD_APP = 'https://discord.com/channels/@me';        // back to Discord (its app, on a phone)
export const unlinkDiscord = () => boardCall('discord/unlink');

export const confirmLink = (ticket, show) => boardCall('discord/confirm', { ticket, show: Boolean(show) });

// The /discord/ page: finish what startDiscord began. → { kind: 'connect'|'signedIn', back } or throws
export async function finishDiscord() {
  const q = new URLSearchParams(location.search);
  history.replaceState(null, '', location.pathname);
  if (q.get('error')) { const e = new Error(q.get('error') === 'access_denied' ? 'cancelled' : 'failed'); e.code = q.get('error'); throw e; }
  return finishWith({ code: q.get('code') || '', state: q.get('state') || '' });
}
export async function finishWith({ code, state }) {
  let r;
  try { r = await boardCall('discord/finish', { code, state }); } catch (e) {
    // A phone can open Discord's own app and come back in another browser: /link/ asks them to sign
    // in there too, and carries on with this
    if (e.status !== 401) throw e;
    put(localStorage, HALF, { code, state });
    return { kind: 'connect', back: '/link/' };
  }
  forgetLink();
  if (r.mode === 'connect') { put(sessionStorage, PENDING, r); return { kind: 'connect', back: r.back || '/link/' }; }
  if (r.token) {
    try { localStorage.setItem(STORE, JSON.stringify({ token: r.token, uid: r.user && r.user.email ? r.user.email.toLowerCase() : undefined })); } catch { /* private mode */ }
    await refresh();
  }
  return { kind: r.mode === 'link' ? 'connect' : 'signedIn', back: r.back || '/' };
}

// The page they started from (for a link back when it didn't work)
export function discordBack() {
  try { const b = sessionStorage.getItem(BACK) || '/'; return /^\/(?!\/)/.test(b) ? b : '/'; } catch { return '/'; }
}

// A Discord avatar (64 px) from the ID and hash Discord gave, or Discord's default one
export function discordAvatar(d) {
  if (!d || !/^\d{5,25}$/.test(String(d.id || ''))) return null;
  if (d.avatar && /^(a_)?[0-9a-f]{20,40}$/.test(d.avatar)) return `https://cdn.discordapp.com/avatars/${d.id}/${d.avatar}.png?size=64`;
  return `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(d.id) >> 22n) % 6n)}.png`;
}
