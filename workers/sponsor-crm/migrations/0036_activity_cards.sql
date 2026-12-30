-- The live Kana Wordle card in the channel an Activity was opened from (src/discord-card.js).
-- Discord lets an app write there with the command's own token, for 15 minutes.
CREATE TABLE activity_launches (          -- who opened it, where, and that token
  discord_id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  app_id TEXT NOT NULL,
  token TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE activity_cards (             -- one a running Activity (Discord's instance ID)
  instance_id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  token TEXT NOT NULL,
  message_id TEXT,                        -- null while it's being posted
  at INTEGER NOT NULL
);
CREATE TABLE activity_progress (          -- each player's colors so far, never the letters
  instance_id TEXT NOT NULL,
  discord_id TEXT NOT NULL,
  puzzle_id TEXT NOT NULL,
  pattern TEXT NOT NULL,
  won INTEGER NOT NULL DEFAULT 0,
  hints INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL,
  PRIMARY KEY (instance_id, discord_id, puzzle_id)
);
