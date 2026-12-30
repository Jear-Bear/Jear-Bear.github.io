-- The name someone goes by in Jared's Discord server (their nickname there, or else their Discord
-- display name), for the leaderboard and the picture cards. discord_username is the account's handle.
-- Filled when they use a command there and by the daily member check (bot-daily.js).
ALTER TABLE board_profiles ADD COLUMN discord_name TEXT;
