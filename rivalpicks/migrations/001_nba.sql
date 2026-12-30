-- Portable DDL. Timestamps use ISO 8601 with an explicit offset, odds are decimal.
CREATE TABLE IF NOT EXISTS nba_games (
  game_id TEXT PRIMARY KEY NOT NULL CHECK(length(game_id)=10),
  game_date_ct TEXT NOT NULL,
  tipoff_utc TEXT NOT NULL,
  tipoff_ct TEXT NOT NULL,
  home_team TEXT NOT NULL,
  away_team TEXT NOT NULL,
  home_tricode TEXT NOT NULL,
  away_tricode TEXT NOT NULL,
  home_id TEXT NOT NULL,
  away_id TEXT NOT NULL,
  home_score INTEGER CHECK(home_score>=0),
  away_score INTEGER CHECK(away_score>=0),
  home_wins INTEGER, home_losses INTEGER, away_wins INTEGER, away_losses INTEGER,
  period INTEGER NOT NULL DEFAULT 0,
  game_clock TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK(status IN ('scheduled','live','final')),
  season_type TEXT NOT NULL CHECK(season_type IN ('regular','playin','playoff')),
  arena TEXT,
  last_synced_at TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  hold TEXT CHECK(hold IN ('cancelled','postponed','delayed','unconfirmed')),
  box_score TEXT,
  box_final INTEGER NOT NULL DEFAULT 0 CHECK(box_final IN (0,1)),
  box_synced_at TEXT,
  odds_at TEXT,
  CHECK(home_tricode<>away_tricode),
  CHECK(status<>'final' OR (hold IS NULL AND home_score IS NOT NULL AND away_score IS NOT NULL
    AND home_score>0 AND away_score>0 AND home_score<>away_score))
);
CREATE INDEX IF NOT EXISTS nba_slate ON nba_games(game_date_ct,tipoff_utc);
CREATE TABLE IF NOT EXISTS nba_odds_snapshots (
  id TEXT PRIMARY KEY NOT NULL,
  game_id TEXT NOT NULL REFERENCES nba_games(game_id),
  moneyline_home NUMERIC, moneyline_away NUMERIC,
  spread_home NUMERIC, spread_away NUMERIC, total NUMERIC,
  spread_home_price NUMERIC, spread_away_price NUMERIC,
  over_price NUMERIC, under_price NUMERIC,
  book TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  UNIQUE(game_id,captured_at)
);
-- Coalescing transactional outbox. The consumer reads the latest committed row.
CREATE TABLE IF NOT EXISTS nba_changes (
  game_id TEXT PRIMARY KEY NOT NULL REFERENCES nba_games(game_id)
);
