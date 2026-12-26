-- Profiles of their own (profile-site.js, /tools/profile/): no longer part of the leaderboards.
-- profile_games: the tools whose numbers it shows; NULL means no profile was made. profile_on:
-- the page can be opened. Turning it off keeps everything for turning it back on.
-- avatar, banner, backdrop: a profile_media id, or 'p:' and one of the drawn patterns.
-- pics_held: its uploaded pictures don't show until looked at in the Sponsor desk.
ALTER TABLE board_profiles ADD COLUMN profile_games TEXT;
ALTER TABLE board_profiles ADD COLUMN bio TEXT;
ALTER TABLE board_profiles ADD COLUMN now_text TEXT;
ALTER TABLE board_profiles ADD COLUMN kanji TEXT;
ALTER TABLE board_profiles ADD COLUMN jlpt TEXT;
ALTER TABLE board_profiles ADD COLUMN look TEXT;
ALTER TABLE board_profiles ADD COLUMN avatar TEXT;
ALTER TABLE board_profiles ADD COLUMN banner TEXT;
ALTER TABLE board_profiles ADD COLUMN backdrop TEXT;
ALTER TABLE board_profiles ADD COLUMN pics_held INTEGER NOT NULL DEFAULT 0;
UPDATE board_profiles SET profile_games = site_games WHERE profile_on = 1;

-- Uploaded pictures, base64 in parts (a row can hold 2 MB). still: a small frame that doesn't move.
CREATE TABLE IF NOT EXISTS profile_media (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  type TEXT NOT NULL,
  size INTEGER NOT NULL,
  still_type TEXT,
  still TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profile_media_user ON profile_media (user_id);
CREATE TABLE IF NOT EXISTS profile_media_parts (id TEXT NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (id, n));

-- One open report per person per profile, until it's been looked at
CREATE TABLE IF NOT EXISTS profile_reports (
  user_id TEXT NOT NULL,
  reporter TEXT NOT NULL,
  reason TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (user_id, reporter)
);
