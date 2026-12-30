CREATE TRIGGER IF NOT EXISTS nba_lock_final BEFORE UPDATE ON nba_games
WHEN OLD.status='final' AND (NEW.status<>'final' OR NEW.home_score IS NOT OLD.home_score
  OR NEW.away_score IS NOT OLD.away_score OR NEW.game_id<>OLD.game_id
  OR NEW.away_id<>OLD.away_id OR NEW.home_id<>OLD.home_id OR NEW.tipoff_utc<>OLD.tipoff_utc)
BEGIN SELECT RAISE(ABORT,'NBA final is immutable'); END;
CREATE TRIGGER IF NOT EXISTS nba_no_replace BEFORE INSERT ON nba_games
WHEN EXISTS(SELECT 1 FROM nba_games WHERE game_id=NEW.game_id AND status='final')
BEGIN SELECT RAISE(ABORT,'NBA final is immutable'); END;
CREATE TRIGGER IF NOT EXISTS nba_no_delete BEFORE DELETE ON nba_games WHEN OLD.status='final'
BEGIN SELECT RAISE(ABORT,'NBA final is immutable'); END;
CREATE TRIGGER IF NOT EXISTS nba_insert AFTER INSERT ON nba_games
BEGIN INSERT INTO nba_changes VALUES(NEW.game_id) ON CONFLICT DO NOTHING; END;
CREATE TRIGGER IF NOT EXISTS nba_update AFTER UPDATE ON nba_games
BEGIN INSERT INTO nba_changes VALUES(NEW.game_id) ON CONFLICT DO NOTHING; END;
