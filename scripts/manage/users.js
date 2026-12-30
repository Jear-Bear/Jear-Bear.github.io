// users.js — the numbers and filters behind the Users tab (users-view.js), with no page in them so
// they can be tested. An account (GET /api/plus) is a site user; some of them support the site, once
// or every month. Someone made a supporter here who hasn't signed in yet isn't a user, only invited.

const TZ = 'America/Chicago';
const dayIn = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
export const dayOf = (at) => dayIn.format(new Date(at));
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
// The Monday a day's week starts on
export const mondayOf = (day) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

export const ACTIVE_DAYS = 30;
export const PLANS = [['all', 'Everyone'], ['month', 'Monthly'], ['once', 'One time'], ['given', 'Given by you'], ['old', 'Old Crossword+'], ['none', 'Not supporting'], ['invited', 'Invited, not signed in']];

// How an account supports the site right now, one answer each
export function planOf(u) {
  if (!u.last_login) return 'invited';
  if (u.revoked) return 'none';
  if (u.sub && u.sub.live) return u.sub.old ? 'old' : 'month';
  if (u.granted) return 'given';
  return u.supporter ? 'once' : 'none';          // paid once, or used to pay monthly
}

export function summarizeUsers(all, now = Date.now(), weeks = 12) {
  const users = all.filter((u) => u.last_login);
  const thisWeek = mondayOf(dayOf(now)), first = addDays(thisWeek, -7 * (weeks - 1));
  const byWeek = new Map(Array.from({ length: weeks }, (_, i) => [addDays(first, i * 7), 0]));
  users.forEach((u) => { const w = mondayOf(dayOf(u.created_at)); if (byWeek.has(w)) byWeek.set(w, byWeek.get(w) + 1); });
  const since = now - ACTIVE_DAYS * 86400000;
  const plans = Object.fromEntries(PLANS.map(([id]) => [id, 0]));
  all.forEach((u) => { plans[planOf(u)] += 1; });
  plans.all = users.length;
  return {
    total: users.length, invited: plans.invited, plans,
    thisWeek: byWeek.get(thisWeek), lastWeek: byWeek.get(addDays(thisWeek, -7)) || 0,
    active: users.filter((u) => u.active_at && Date.parse(u.active_at) >= since).length,
    supporters: plans.month + plans.once + plans.given,
    // Money: what the monthly ones add up to, and everything given once (refunds are already out). Cents.
    monthly: users.reduce((t, u) => t + (planOf(u) === 'month' && !u.sub.ends ? u.sub.amount || 0 : 0), 0),
    once: all.reduce((t, u) => t + (u.once ? u.once.total : 0), 0), onceN: all.reduce((t, u) => t + (u.once ? u.once.n : 0), 0),
    weeks: [...byWeek].map(([week, n]) => ({ week, n, now: week === thisWeek })),
  };
}

export function filterUsers(all, { q = '', plan = 'all' } = {}) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return all.filter((u) => {
    // Everyone is everyone who has signed in; a search looks through the invited ones too
    if (plan === 'all' ? !u.last_login && !words.length : planOf(u) !== plan) return false;
    if (!words.length) return true;
    const text = [u.email, u.name, u.board_name, u.profile && u.profile.name, u.grant_note].filter(Boolean).join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
