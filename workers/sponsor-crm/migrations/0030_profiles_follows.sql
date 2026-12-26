-- Public profiles and following (board-site.js, /tools/profile/).
-- site_id: the profile's address, random, so no account ID is ever in a link. New each time
-- someone joins. profile_on: a choice of its own, off until they turn it on. site_since: joined.
ALTER TABLE board_profiles ADD COLUMN site_id TEXT;
ALTER TABLE board_profiles ADD COLUMN profile_on INTEGER NOT NULL DEFAULT 0;
ALTER TABLE board_profiles ADD COLUMN site_since TEXT;
UPDATE board_profiles SET site_id = lower(hex(randomblob(6))), site_since = updated_at WHERE site_games IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_board_site_id ON board_profiles (site_id);

-- Who follows whom. blocked: removed by the person followed, so they can't follow again.
CREATE TABLE IF NOT EXISTS board_follows (
  follower TEXT NOT NULL,
  followed TEXT NOT NULL,
  blocked INTEGER NOT NULL DEFAULT 0,
  at TEXT NOT NULL,
  PRIMARY KEY (follower, followed)
);
CREATE INDEX IF NOT EXISTS idx_board_follows_followed ON board_follows (followed);
