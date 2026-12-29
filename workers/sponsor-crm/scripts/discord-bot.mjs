#!/usr/bin/env node
// discord-bot.mjs — connects the Discord bot (src/bot.js) as part of the deploy. The bot's token
// is the only thing to set by hand (GitHub secret DISCORD_BOT_TOKEN); the rest comes from Discord:
//
//   node scripts/discord-bot.mjs lookup    prints DISCORD_BOT_PUBLIC_KEY, DISCORD_BOT_OWNER_ID and,
//                                          once it's in a server, DISCORD_BOT_GUILD_ID as
//                                          NAME=value lines (none are secret) for $GITHUB_ENV
//   node scripts/discord-bot.mjs connect   points Discord at the Worker and registers the
//                                          commands, for servers and DMs (bot.js decides who may use them)
//   node scripts/discord-bot.mjs commands  prints the commands and calls nothing
//
// Without a token it does nothing. A problem is a warning and never fails the site's deploy.
// Never prints the token. Notes go to stderr, so stdout stays clean for $GITHUB_ENV.

import { pathToFileURL } from 'node:url';

const API = process.env.DISCORD_API_BASE || 'https://discord.com/api/v10';
const ENDPOINT = 'https://sponsor-crm.jared-65b.workers.dev/discord/interactions';
const ID = /^\d{5,25}$/;
// View Channel, Send Messages, Embed Links, Attach Files, Read Message History, and
// Mention Everyone, which Discord also requires for pinging a role (the bot only ever allows the one role)
const PERMISSIONS = 1024 + 2048 + 16384 + 32768 + 65536 + 131072;
const MANAGE_SERVER = String(0x20);

const text = (name, ja, description, extra) => ({ type: 3, name, description, description_localizations: { ja }, ...extra });
const choice = (name, ja, value) => ({ name, name_localizations: { ja }, value });
export const COMMANDS = [
  { name: 'crossword', type: 1, description: 'Today’s crossword: the theme, a warm-up clue and links to play', description_localizations: { ja: '今日のクロスワード' } },
  {
    name: 'leaderboard', type: 1, description: 'Results from the daily crossword and Kana Wordle', description_localizations: { ja: 'クロスワードとかなワードルのランキング' },
    options: [
      text('game', 'ゲーム（標準：クロスワード）', 'Which game (default: crossword)', { choices: [choice('Crossword', 'クロスワード', 'crossword'), choice('Kana Wordle', 'かなワードル', 'wordle'), choice('Both', '両方', 'all')] }),
      text('period', '期間（標準：今日）', 'Which days (default: today)', { choices: [choice('Today', '今日', 'today'), choice('This week', '今週', 'week'), choice('This month', '今月', 'month')] }),
      text('scope', '誰の結果か（標準：このサーバー）', 'Whose results (default: this server)', { choices: [choice('This server', 'このサーバー', 'server'), choice('Everyone', '全体', 'everyone')] }),
    ],
  },
  { name: 'mystats', type: 1, description: 'Your results today, streak and points. Only you see it', description_localizations: { ja: '自分の今日の結果、連続日数、ポイント（自分だけに表示）' } },
  {
    name: 'bot', type: 1, description: 'Set up the bot (Manage Server only)', default_member_permissions: MANAGE_SERVER,
    options: [
      { type: 1, name: 'status', description: 'What’s set up, and the last posts' },
      {
        type: 1, name: 'setup', description: 'Where the bot posts, and who it pings. Posts nothing',
        options: [
          { type: 7, name: 'channel', description: 'The crossword channel', required: true, channel_types: [0, 5] },
          { type: 8, name: 'role', description: 'Role to ping for the daily crossword (leave out: nobody)' },
          { type: 7, name: 'wordle_channel', description: 'Another channel for the Kana Wordle results (leave out: the same one)', channel_types: [0, 5] },
        ],
      },
      { type: 1, name: 'preview', description: 'See a post without sending it. Only you see it', options: [{ type: 3, name: 'post', description: 'Which one', required: true, choices: [{ name: 'Today’s crossword', value: 'crossword' }, { name: 'Yesterday’s results', value: 'results' }] }] },
      { type: 1, name: 'live', description: 'Start or stop the daily posts', options: [{ type: 5, name: 'on', description: 'True: the bot posts. False: test mode', required: true }] },
    ],
  },
].map((c) => ({ ...c, contexts: [0, 1], integration_types: [0, 1] }));         // in servers and in DMs with the bot; added to a server or to one person

const note = (s) => console.error(s);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function call(token, method, path, body) {
  const res = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bot ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Discord answered ${res.status} to ${method} ${path.replace(/\d{5,}/g, '…')}`);
  return data;
}

// The bot's app and its server. wanted: DISCORD_BOT_GUILD_ID, for a bot that's in more than one
export async function lookup(token, wanted) {
  const app = await call(token, 'GET', '/applications/@me');
  if (!ID.test(String(app.id)) || !/^[0-9a-f]{64}$/i.test(String(app.verify_key))) throw new Error('Discord’s answer about the bot looks wrong');
  const ids = (await call(token, 'GET', '/users/@me/guilds')).map((g) => String(g.id)).filter((id) => ID.test(id));
  const owner = String((app.team && app.team.owner_user_id) || (app.owner && app.owner.id) || '');
  const guild = wanted ? ids.find((id) => id === wanted) : ids.length === 1 ? ids[0] : null;
  return { id: String(app.id), key: app.verify_key, owner: ID.test(owner) ? owner : null, guild: guild || null, servers: ids.length, open: app.bot_public === true };
}

export async function connect(token, bot, { tries = 5, gap = 6000 } = {}) {
  // Discord checks the address as it's saved, so the Worker has to have the public key by then
  for (let i = 1; ; i++) {
    try { await call(token, 'PATCH', '/applications/@me', { interactions_endpoint_url: ENDPOINT }); break; } catch (err) {
      if (i >= tries) throw err;
      await wait(gap);
    }
  }
  await call(token, 'PUT', `/applications/${bot.id}/commands`, COMMANDS);
}

async function main(what) {
  if (what === 'commands') { console.log(JSON.stringify(COMMANDS, null, 2)); return; }
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) { note('Discord bot: not set up (no DISCORD_BOT_TOKEN), skipped'); return; }
  try {
    const bot = await lookup(token, process.env.DISCORD_BOT_GUILD_ID || '');
    if (what === 'lookup') {
      const add = `https://discord.com/oauth2/authorize?client_id=${bot.id}`;
      if (!bot.guild) {
        note(bot.servers
          ? `::warning::Discord bot: it’s in ${bot.servers} servers. Set the GitHub variable DISCORD_BOT_GUILD_ID to the right one.`
          : `::notice::Discord bot: not in a server, so only its owner can use it, in DMs. To try it, add it to yourself: ${add}&integration_type=1&scope=applications.commands  To add it to the server later, open this and then run the deploy again: ${add}&integration_type=0&scope=bot+applications.commands&permissions=${PERMISSIONS}`);
      }
      if (bot.open) note('::warning::Discord bot: turn off Public Bot (Developer Portal → Bot) so only you can invite it.');
      console.log([`DISCORD_BOT_PUBLIC_KEY=${bot.key}`, bot.owner && `DISCORD_BOT_OWNER_ID=${bot.owner}`, bot.guild && `DISCORD_BOT_GUILD_ID=${bot.guild}`].filter(Boolean).join('\n'));
    } else if (what === 'connect') {
      await connect(token, bot);
      note('Discord bot: connected, commands registered');
    } else note('Usage: discord-bot.mjs lookup | connect | commands');
  } catch (err) { note(`::warning::Discord bot: ${err.message}`); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
