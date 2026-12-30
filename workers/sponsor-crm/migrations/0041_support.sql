-- Everything on the site is free, and supporting it is optional (support.js, stripe.js).
-- supporter_since: the first time they supported, once or monthly. Set means no ads, for good.
-- sub_kind: 'support' for a monthly supporter; NULL with a subscription is an old Crossword+ one.
-- sub_amount: cents a month. sub_ends: it stops at the end of the period.
ALTER TABLE plus_users ADD COLUMN supporter_since TEXT;
ALTER TABLE plus_users ADD COLUMN sub_kind TEXT;
ALTER TABLE plus_users ADD COLUMN sub_amount INTEGER;
ALTER TABLE plus_users ADD COLUMN sub_ends INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plus_users ADD COLUMN thanked_at TEXT;

-- One-time support: Stripe's payment ID, so the same payment never counts twice
CREATE TABLE IF NOT EXISTS support_payments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  mode TEXT NOT NULL,
  refunded INTEGER NOT NULL DEFAULT 0,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_payments_user ON support_payments (user_id);

-- frame: round a monthly supporter's profile picture. seal: they chose to show the supporter seal
ALTER TABLE board_profiles ADD COLUMN frame TEXT;
ALTER TABLE board_profiles ADD COLUMN seal INTEGER NOT NULL DEFAULT 0;
