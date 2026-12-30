-- Messages Jared schedules for the Discord bot in Sponsor desk (bot-admin.js).
--
-- days: for 'weekly', the weekdays as digits, Sunday 0. date: for 'once', a Chicago date.
-- time: Chicago time. next_at: when it's sent next (UTC), null when it's finished.
-- text can hold inserts like {{week_top3}}; card is one block of live data (bot-data.js). Both
-- are filled in when it's sent. role: the one role it may ping, or null for nobody.
-- note: what happened last time, if it didn't go out.
CREATE TABLE IF NOT EXISTS bot_messages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  card TEXT,
  channel TEXT NOT NULL,
  role TEXT,
  repeat TEXT NOT NULL,
  days TEXT NOT NULL DEFAULT '',
  date TEXT,
  time TEXT NOT NULL,
  is_on INTEGER NOT NULL DEFAULT 1,
  next_at TEXT,
  last_at TEXT,
  note TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bot_messages_due ON bot_messages (is_on, next_at);
