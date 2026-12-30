-- A command like /wordle opens the Discord Activity, and Discord has no way to tell the Activity
-- which command it was. So the Worker notes the tool here for the person who ran it, and their
-- Activity picks it up as it signs in (src/discord-tools.js). One row a person, used once, and
-- ignored after a few minutes.
CREATE TABLE activity_opens (
  discord_id TEXT PRIMARY KEY,
  tool TEXT NOT NULL,
  at INTEGER NOT NULL
);
