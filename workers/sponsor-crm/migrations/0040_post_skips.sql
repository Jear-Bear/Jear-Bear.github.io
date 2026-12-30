-- A day whose results post was left out keeps its row, with how many people played against the
-- minimum set in the Bot tab ('2/3'). NULL: it was posted.
ALTER TABLE discord_posts ADD COLUMN skipped TEXT;
