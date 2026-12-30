// run.mjs — draws the pictures for the bot's daily posts (.github/workflows/discord-pictures.yml).
//
//   node scripts/pictures/run.mjs crossword   every coming day the site has → images/discord/crossword/
//   node scripts/pictures/run.mjs results     yesterday's results card → D1 (bot_pictures)
//
// The repository and its logs are public, so nothing about the results is printed or committed.

import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { crosswordPicture } from './crossword.mjs';
import { resultsPicture } from './results.mjs';

const ROOT = new URL('../../../../', import.meta.url);
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function crosswords() {
  const from = new URL('data/crossword/puzzles/', ROOT), to = new URL('images/discord/crossword/', ROOT);
  fs.mkdirSync(to, { recursive: true });
  for (const day of fs.readdirSync(from).map((f) => f.slice(0, -5)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= today()).sort()) {
    const png = await crosswordPicture(JSON.parse(fs.readFileSync(new URL(`${day}.json`, from), 'utf8')));
    if (!png) { console.log(day, 'has no Beginner daily, so no picture'); continue; }
    fs.writeFileSync(new URL(`${day}.png`, to), png);
    console.log(day, `${Math.round(png.length / 1024)} KB`);
  }
}

// D1 over Cloudflare's API, with the parts of the Worker's binding that the shared code uses
export async function database() {
  const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
  if (!token || !account) throw new Error('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are needed');
  const api = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database`;
  const call = async (path, init) => {
    const res = await fetch(`${api}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.success) throw new Error(`Cloudflare said ${res.status} (${(body.errors || []).map((e) => e.code).join(', ') || 'no code'})`);
    return body.result;
  };
  const found = (await call('?name=sponsor-crm')).find((d) => d.name === 'sponsor-crm');
  if (!found) throw new Error('No database called sponsor-crm');
  const stmt = (sql, params = []) => {
    const run = async () => (await call(`/${found.uuid}/query`, { method: 'POST', body: JSON.stringify({ sql, params }) }))[0];
    return { bind: (...a) => stmt(sql, a), all: run, run, first: async () => (await run()).results[0] ?? null };
  };
  return { prepare: (sql) => stmt(sql) };
}

export async function results(env) {
  // The Worker's own code decides what's on the card; its drawing for other cards isn't needed here
  registerHooks({ resolve: (id, ctx, next) => (id === './board-cards.js' ? { url: 'data:text/javascript,export const leaderboardCard = null, statsCard = null;', shortCircuit: true } : next(id, ctx)) });
  const { buildPost, GAMES } = await import('../../src/board.js');
  const { savePicture, pictureIsSaved } = await import('../../src/board-results.js');
  const { addDays } = await import('../../../../scripts/crossword/streak.js');
  const day = addDays(today(), -1), all = Object.keys(GAMES);
  let drawn = 0;
  // Together, and each game by itself, since Kana Wordle can have its own channel
  for (const games of [all, ...all.map((g) => [g])]) {
    const post = await buildPost(env, day, games);
    if (!post || await pictureIsSaved(env, day, games, post.card)) continue;
    const png = await resultsPicture(post.card);
    if (png.length > 1400000) { console.log('A picture came out too big, so that post stays text'); continue; }      // D1 takes 2 MB a row, and base64 adds a third
    await savePicture(env, day, games, post.card, png.toString('base64'));
    drawn++;
  }
  console.log(drawn ? `Drew ${drawn}` : 'Nothing new to draw');
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  if (process.argv[2] === 'crossword') await crosswords();
  else if (process.argv[2] === 'results') await results({ DB: await database() });
  else { console.error('Use: run.mjs crossword | results'); process.exit(1); }
}
