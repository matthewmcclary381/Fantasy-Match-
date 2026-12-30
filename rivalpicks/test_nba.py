import sqlite3
import unittest
from unittest.mock import patch

from live_nba_worker import Worker, save_odds
from nba_db import Database
from seed_nba_schedule import seed


def fixture(gid="0022600998", stamp="2026-12-31T01:00:00Z"):
    return dict(gameId=gid, gameDateTimeUTC=stamp, gameStatus=1, gameStatusText="Scheduled",
                awayTeam=dict(teamId=1, teamTricode="CHI", teamName="Bulls", wins=10, losses=4, score=0),
                homeTeam=dict(teamId=2, teamTricode="DET", teamName="Pistons", wins=12, losses=2, score=0))


def odds_payload(game):
    def market(name, pair):
        return dict(name=name, books=[dict(name="Test book", id="b", outcomes=[
            dict(type=key, odds="1.91", spread=line) for key, line in pair])])
    return {"games": [dict(gameId=game["gameId"], homeTeamId="2", awayTeamId="1", markets=[
        market("2way", [("away", None), ("home", None)]),
        market("spread", [("home", "-4.5"), ("away", "4.5")]),
        market("total", [("over", "201.5"), ("under", "201.5")])])]}


class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.db = Database(":memory:")
        self.addCleanup(self.db.conn.close)
        self.game = fixture()
        with self.db.write():
            self.db.save(self.game)

    def row(self):
        return self.db.execute("select * from nba_games where game_id=?", (self.game["gameId"],)).fetchone()

    def test_schedule_and_postseason_boundaries(self):
        games = [self.game, fixture("0022600997", "2026-12-30T04:00:00Z"),
                 fixture("0022600999", "2027-04-12T00:30:00Z"),
                 fixture("0052600001", "2027-04-14T00:00:00Z"),
                 fixture("0042600001", "2027-04-17T21:00:00Z"),
                 fixture("0032600001"), fixture("0022500001")]
        payload = {"leagueSchedule": {"seasonYear": "2026-27", "leagueId": "00",
                                      "gameDates": [{"games": games}]}}
        for _ in range(2):
            with self.assertLogs(level="WARNING"):
                self.assertEqual(seed(self.db, fetch=lambda: payload), 4)
        rows = self.db.execute("select * from nba_games order by tipoff_utc").fetchall()
        self.assertEqual([r["season_type"] for r in rows], ["regular", "regular", "playin", "playoff"])
        self.assertEqual(rows[0]["tipoff_ct"], "2026-12-30T19:00:00-06:00")
        self.assertEqual(rows[1]["tipoff_ct"], "2027-04-11T19:30:00-05:00")

    def test_live_and_lock_final_with_late_box(self):
        g = self.game
        g.update(gameStatus=2, gameStatusText="Q4", period=4, gameClock="PT04M08.00S")
        g["awayTeam"]["score"] = 94
        g["homeTeam"]["score"] = 102
        with self.db.write():
            self.db.save(g, "board")
            self.assertFalse(self.db.save(fixture()))
        self.assertEqual(self.row()["status"], "live")
        self.assertEqual(self.row()["game_clock"], "PT04M08.00S")
        g.update(gameStatus=3, gameStatusText="Final/OT", period=5)
        with self.db.write():
            self.db.save(g, "board")
            for side in ["homeTeam", "awayTeam"]:
                g[side]["players"] = [{"name": "Test player"}]
            self.db.save(g, "box")
        self.assertEqual(self.row()["box_final"], 1)
        g["homeTeam"]["score"] = 99
        self.assertFalse(self.db.save(g, "board"))
        for cmd in ["UPDATE nba_games SET home_score=1", "UPDATE nba_games SET status='live'",
                    "DELETE FROM nba_games", "INSERT OR REPLACE INTO nba_games SELECT * FROM nba_games"]:
            with self.assertRaises(sqlite3.IntegrityError):
                self.db.execute(cmd)
        self.assertEqual(self.row()["home_score"], 102)

    def test_unconfirmed_scores_and_mismatched_teams(self):
        self.game.update(gameStatus=3, gameStatusText="Final")
        with self.assertRaises(ValueError):
            self.db.save(self.game)
        self.game["homeTeam"]["teamId"] = 5
        with self.assertRaises(ValueError):
            self.db.save(self.game)
        self.assertEqual(self.row()["status"], "scheduled")
        self.assertIsNone(self.row()["home_score"])

    def test_price_capture_and_withdrawal(self):
        payload = odds_payload(self.game)
        for _ in range(2):
            save_odds(self.db, payload, "2026-12-30", "2026-12-30T20:00:00+00:00")
        rows = self.db.execute("select * from nba_odds_snapshots").fetchall()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["spread_home"], -4.5)
        self.assertEqual(rows[0]["total"], 201.5)
        self.assertEqual(rows[0]["moneyline_away"], 1.91)
        payload["games"][0]["awayTeamId"] = 4
        save_odds(self.db, payload, "2026-12-30", "2026-12-30T20:00:30+00:00")
        self.assertIsNone(self.row()["odds_at"])

    @patch("live_nba_worker.time.monotonic", return_value=1000)
    def test_backoff(self, clock):
        worker = Worker(self.db, pause=0)
        with self.assertLogs(level="WARNING"):
            worker.call("odds", lambda: 1/0)
            worker.call("odds", lambda: self.fail("Backoff ignored"))
            self.assertEqual(worker.retry["odds"], (1, 1030))
            clock.return_value = 1030
            worker.call("odds", lambda: 1/0)
            self.assertEqual(worker.retry["odds"], (2, 1090))
        clock.return_value = 1091
        worker.call("odds", lambda: None)
        self.assertNotIn("odds", worker.retry)


if __name__ == "__main__":
    unittest.main()
