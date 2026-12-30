-- The studio's inbox and Claude (src/mail.js, src/claude-api.js). No email is kept here: the text stays in
-- Gmail and is read when a page asks. These only remember what was pressed.
CREATE TABLE mail_sent (
  key TEXT PRIMARY KEY,               -- made by the page for one press of Send, so a retry never sends twice
  status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'unsure')),
  thread_id TEXT,
  answers TEXT,                       -- the message it answers, when the other side was waiting
  message_id TEXT,
  company_id TEXT,
  deal_id TEXT,
  at TEXT NOT NULL
);
CREATE TABLE mail_done (thread_id TEXT PRIMARY KEY, message_id TEXT NOT NULL, at TEXT NOT NULL);   -- "no answer needed", until they write again
CREATE TABLE claude_use (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  what TEXT NOT NULL,
  model TEXT NOT NULL,
  tokens_in INTEGER NOT NULL,
  tokens_out INTEGER NOT NULL,
  dollars REAL NOT NULL
);
CREATE INDEX claude_use_at ON claude_use (at);

-- A draft can be an answer to an email, and its words can come back to the desk (complete_draft_request).
-- Made again because SQLite can't change a CHECK
CREATE TABLE draft_requests_new (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('pitch', 'recap', 'follow_up', 'reply')),
  deal_id TEXT NOT NULL REFERENCES deals (id),
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'cancelled')),
  result TEXT,
  created_at TEXT NOT NULL,
  done_at TEXT,
  thread_id TEXT,                     -- the Gmail thread it answers
  body TEXT                           -- the draft itself, until it's used or a month old
);
INSERT INTO draft_requests_new (id, kind, deal_id, notes, status, result, created_at, done_at) SELECT id, kind, deal_id, notes, status, result, created_at, done_at FROM draft_requests;
DROP TABLE draft_requests;
ALTER TABLE draft_requests_new RENAME TO draft_requests;
CREATE INDEX draft_requests_status ON draft_requests (status);
