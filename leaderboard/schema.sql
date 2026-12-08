-- Precision Ascent leaderboard (Cloudflare D1)
CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run TEXT NOT NULL UNIQUE,          -- run ticket id (one score per run)
  initials TEXT NOT NULL,
  floor INTEGER NOT NULL,
  falls INTEGER NOT NULL,
  ms INTEGER NOT NULL,               -- time to reach that floor
  week TEXT NOT NULL,                -- Monday (ET) of the week the run was played, YYYY-MM-DD
  who TEXT NOT NULL,                 -- daily-salted hash of the connection, for rate limits only (no IP stored)
  created INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS scores_week ON scores (week, hidden, floor DESC, falls, ms);
CREATE INDEX IF NOT EXISTS scores_all ON scores (hidden, floor DESC, falls, ms);
CREATE INDEX IF NOT EXISTS scores_who ON scores (who, created);

-- Dial Safe leaderboard: fastest time to crack all five vaults (time includes the +5 s for each wrong set)
CREATE TABLE IF NOT EXISTS safe_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run TEXT NOT NULL UNIQUE,
  initials TEXT NOT NULL,
  ms INTEGER NOT NULL,
  wrong INTEGER NOT NULL,
  week TEXT NOT NULL,
  who TEXT NOT NULL,
  created INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS safe_week ON safe_scores (week, hidden, ms, wrong);
CREATE INDEX IF NOT EXISTS safe_all ON safe_scores (hidden, ms, wrong);
CREATE INDEX IF NOT EXISTS safe_who ON safe_scores (who, created);

-- Arcade leaderboards for the iframe games in the Play library (Press Run, Stack Shop, Night Drive, Kite Flyer): highest score wins
CREATE TABLE IF NOT EXISTS arcade_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game TEXT NOT NULL,                -- press | stack | drive | kite
  run TEXT NOT NULL UNIQUE,
  initials TEXT NOT NULL,
  score INTEGER NOT NULL,
  stat INTEGER NOT NULL,             -- press: shirts filled, stack: boxes stacked, drive: tenths of a mile
  ms INTEGER NOT NULL,               -- length of the run
  week TEXT NOT NULL,
  who TEXT NOT NULL,
  created INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS arcade_week ON arcade_scores (game, week, hidden, score DESC, ms);
CREATE INDEX IF NOT EXISTS arcade_all ON arcade_scores (game, hidden, score DESC, ms);
CREATE INDEX IF NOT EXISTS arcade_who ON arcade_scores (who, created);
