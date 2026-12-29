-- The Discord bot (bot.js, bot-daily.js; docs/discord-bot.md).
--
-- Its settings, set in Discord with /bot: 'settings' (channel, role, live) and 'error' (the
-- last thing Discord refused). Nothing about players. Its posts are recorded in discord_posts
-- like the webhook's, so the two can't both send a day.
CREATE TABLE IF NOT EXISTS discord_bot (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- /leaderboard's "This server": is this linked Discord account in the bot's server (1 / 0,
-- null: not checked yet), and when that was last checked. Cleared with the rest of the
-- Discord data on unlinking, and gone with the account.
ALTER TABLE board_profiles ADD COLUMN discord_member INTEGER;
ALTER TABLE board_profiles ADD COLUMN discord_member_at TEXT;
