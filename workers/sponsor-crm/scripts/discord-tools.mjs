#!/usr/bin/env node
// discord-tools.mjs — registers まだまだ日本語's commands (src/discord-tools.js) during the deploy.
//
//   node scripts/discord-tools.mjs connect   registers them
//   node scripts/discord-tools.mjs commands  prints them and calls nothing
//
// It uses the client secret the Activity already has (DISCORD_CLIENT_SECRET), so there's no
// token to make. Where they show up is the GitHub variable DISCORD_TOOLS_COMMANDS:
//   not set       only in one server, the bot's (DISCORD_BOT_GUILD_ID, looked up earlier in the deploy)
//   everywhere    in every server and DM the app can be used in
//   off           nothing is registered or changed
// A problem is a warning and never fails the site's deploy. Never prints the secret or a token.

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { COMMANDS as BOT } from './discord-bot.mjs';

const API = process.env.DISCORD_API_BASE || 'https://discord.com/api/v10';
const ID = /^\d{5,25}$/;
const open = (name, description, ja) => ({ name, type: 1, description, description_localizations: { ja } });
export const MENU = { name: 'tools', description: 'Every Japanese study tool, in one menu', description_localizations: { ja: '日本語の練習ツールを開く' } };
export const COMMANDS = [
  open('wordle', 'Open Kana Wordle', 'かなワードルを開く'),
  open('crossword', 'Open the Daily Kana Crossword', '今日のかなクロスワードを開く'),
  open('kanji-crossword', 'Open the Kanji Crossword', '漢字クロスワードを開く'),
  open('kana', 'Open the Kana Trainer', 'ひらがなとカタカナの練習を開く'),
  open('kanji', 'Open the Kanji Trainer', '漢字の練習を開く'),
  open('nandoku', 'Open the Nandoku Trainer: the hard readings from 漢字でGO!', '難読漢字の練習を開く'),
];
// /leaderboard and /mystats work here too (src/discord-tools.js), with the bot's own words and choices, but
// aren't registered while the bot has them: the same names twice in one list would be confusing
export const RESULTS = BOT.filter((c) => c.name === 'leaderboard' || c.name === 'mystats').map(({ contexts, integration_types, ...c }) => c);
// In one server, /tools is a command like the others. Everywhere, it's the app's "Entry Point",
// the one Discord runs from the App Launcher (type 4; handler 2: Discord opens the Activity itself)
export const forServer = () => [{ ...MENU, type: 1 }, ...COMMANDS];
export const everywhere = () => [{ ...MENU, type: 4, handler: 2 }, ...COMMANDS].map((c) => ({ ...c, integration_types: [0, 1], contexts: [0, 1, 2] }));

async function call(method, path, headers, body) {
  const res = await fetch(`${API}${path}`, { method, headers, body });
  const data = await res.json().catch(() => null);
  if (!res.ok) { const e = new Error(`Discord answered ${res.status} to ${method} ${path.replace(/\d{5,}/g, '…')}`); e.status = res.status; throw e; }
  return data;
}

export async function connect({ id, secret, guild, where }) {
  const form = new URLSearchParams({ grant_type: 'client_credentials', scope: 'applications.commands.update' });
  const { access_token: token } = await call('POST', '/oauth2/token', { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' }, form.toString());
  const put = (path, list) => call('PUT', path, { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, JSON.stringify(list));
  if (where === 'everywhere') {
    await put(`/applications/${id}/commands`, everywhere());
    if (guild) await put(`/applications/${id}/guilds/${guild}/commands`, []).catch((e) => { if (e.status !== 403) throw e; });    // or they'd show twice there
    return 'everywhere';
  }
  await put(`/applications/${id}/guilds/${guild}/commands`, forServer());
  return 'in one server';
}

async function main(what) {
  if (what === 'commands') { console.log(JSON.stringify({ server: forServer(), everywhere: everywhere() }, null, 2)); return; }
  if (what !== 'connect') { console.error('Usage: discord-tools.mjs connect | commands'); return; }
  const where = process.env.DISCORD_TOOLS_COMMANDS || '', secret = process.env.DISCORD_CLIENT_SECRET, guild = process.env.DISCORD_BOT_GUILD_ID || '';
  const id = (/^DISCORD_CLIENT_ID = "(\d+)"/m.exec(fs.readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8')) || [])[1];
  if (where === 'off' || !secret || !id) { console.error('Discord tools: commands skipped'); return; }
  if (where !== 'everywhere' && !ID.test(guild)) { console.error('::notice::Discord tools: no server to register the commands in yet'); return; }
  try {
    console.error(`Discord tools: commands registered ${await connect({ id, secret, guild: ID.test(guild) ? guild : null, where })}`);
  } catch (err) {
    console.error(`::warning::Discord tools: ${err.message}.${err.status === 403 ? ` The app has to be added to the server first: https://discord.com/oauth2/authorize?client_id=${id}&integration_type=0&scope=applications.commands` : ''}`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
