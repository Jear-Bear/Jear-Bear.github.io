-- The studio (scripts/manage/game.js). Points are written once per real event and never taken back.
CREATE TABLE IF NOT EXISTS game_events (
  key TEXT PRIMARY KEY,               -- the event itself, e.g. paid:<payment id>
  kind TEXT NOT NULL,
  points INTEGER NOT NULL,
  label TEXT,
  on_day TEXT NOT NULL                -- the day it happened, Central
);
CREATE INDEX IF NOT EXISTS game_events_day ON game_events (on_day);

-- One file per brand: Jared's checks and verdict, and what Claude found when he asked for a closer look.
-- Claude's part never changes a check, a verdict or the company.
CREATE TABLE IF NOT EXISTS brand_files (
  brand TEXT PRIMARY KEY,             -- brandKey(name), so a proposal and the company it becomes share one
  name TEXT NOT NULL,
  website TEXT,
  checks TEXT NOT NULL DEFAULT '{}',  -- JSON { flat_fee: yes | no | unsure, … }
  notes TEXT,
  verdict TEXT CHECK (verdict IN ('keep', 'maybe', 'pass')),
  decided_at TEXT,
  ask TEXT,                           -- what to find out
  asked_at TEXT,
  research TEXT,                      -- JSON { summary, pays, sponsored[], good[], flags[], sources[], suggests{} }
  researched_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS brand_files_asked ON brand_files (asked_at);
