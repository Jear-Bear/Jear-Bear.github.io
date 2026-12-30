-- The results card for the daily Discord post, drawn overnight by a GitHub workflow
-- (src/board-results.js). hash: the data it was drawn from; it's only used while that still matches.
CREATE TABLE bot_pictures (
  kind TEXT NOT NULL,                 -- the games on it: 'crossword', 'wordle' or 'crossword+wordle'
  day TEXT NOT NULL,                  -- the day the results are for
  hash TEXT NOT NULL,
  png TEXT NOT NULL,                  -- base64
  made_at TEXT NOT NULL,
  PRIMARY KEY (kind, day)
);
