-- XP in each trainer, for the leaderboards' Level tab (board-site.js). The page works the
-- level out from it (rankOf in scripts/study-progress.js).
ALTER TABLE board_stats ADD COLUMN xp INTEGER NOT NULL DEFAULT 0;
