-- The public leaderboards on the site (board-site.js, /tools/leaderboard/). A choice of its
-- own, apart from the Discord leaderboard's opt_in: that one was only ever for the Discord.
-- site_games: the tools an account shares, comma separated (null: not on the site's boards).
-- site_name: the name shown there, never the Discord one. site_hidden: taken off by Jared.
ALTER TABLE board_profiles ADD COLUMN site_name TEXT;
ALTER TABLE board_profiles ADD COLUMN site_games TEXT;
ALTER TABLE board_profiles ADD COLUMN site_hidden INTEGER NOT NULL DEFAULT 0;

-- What an account shares for each trainer: totals only, sent by the page (the crossword and
-- Wordle boards read game_results). week: the Monday that reps counts from. streak_day: the
-- last day studied, so a streak that ended drops off by itself.
CREATE TABLE IF NOT EXISTS board_stats (
  user_id TEXT NOT NULL,
  game TEXT NOT NULL,
  mastered INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  streak_day TEXT,
  reps INTEGER NOT NULL DEFAULT 0,
  week TEXT,
  minutes INTEGER NOT NULL DEFAULT 0,
  best INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (game, user_id)
);
