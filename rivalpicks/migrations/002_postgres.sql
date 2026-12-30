-- For Supabase run with a trusted database role. No direct client access.
ALTER TABLE nba_games ENABLE ROW LEVEL SECURITY;
ALTER TABLE nba_odds_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE nba_changes ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION rp_nba_notify() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP<>'INSERT' AND OLD.status='final' THEN
    IF TG_OP='DELETE' OR NEW.status<>'final' OR NEW.home_score IS DISTINCT FROM OLD.home_score
       OR NEW.away_score IS DISTINCT FROM OLD.away_score OR NEW.game_id<>OLD.game_id
       OR NEW.away_id<>OLD.away_id OR NEW.home_id<>OLD.home_id OR NEW.tipoff_utc<>OLD.tipoff_utc THEN
      RAISE EXCEPTION 'NBA final is immutable';
    END IF;
  END IF;
  IF TG_OP<>'DELETE' THEN
    INSERT INTO nba_changes VALUES(NEW.game_id) ON CONFLICT(game_id) DO UPDATE SET game_id=EXCLUDED.game_id;
    PERFORM pg_notify('rp_nba',NEW.game_id);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS nba_notify ON nba_games;
CREATE TRIGGER nba_notify AFTER INSERT OR UPDATE OR DELETE ON nba_games
  FOR EACH ROW EXECUTE FUNCTION rp_nba_notify();
