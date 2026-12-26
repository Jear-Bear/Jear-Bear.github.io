-- Finding people by name (GET /public/board/find). findable: their choice, on the profile page.
-- Profiles made before this said "anyone with the link", so they stay out of it, except ones
-- the leaderboards already link to by name.
ALTER TABLE board_profiles ADD COLUMN findable INTEGER NOT NULL DEFAULT 0;
UPDATE board_profiles SET findable = 1 WHERE profile_on = 1 AND site_games IS NOT NULL;
