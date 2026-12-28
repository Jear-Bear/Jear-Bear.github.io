-- The site's leaderboards, ready-made (board-site.js): opening one reads a single row instead of
-- everyone on it. at: when it was made, in ms. data: the board as JSON. Always safe to empty.
CREATE TABLE IF NOT EXISTS board_cache (
  key TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  data TEXT NOT NULL
);

-- Someone's own results (their profile, their place on a board) without reading everybody's
CREATE INDEX IF NOT EXISTS game_results_user ON game_results (user_id, game, day);
