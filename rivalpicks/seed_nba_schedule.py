"""Idempotent NBA 2026–27 schedule import. No network calls while holding a DB lock."""
import argparse
import logging
import time
from datetime import date

from nba_db import Database, FIRST, database, now


def fetch_schedule():
    from nba_api.stats.endpoints.scheduleleaguev2 import ScheduleLeagueV2
    return ScheduleLeagueV2(league_id="00", season="2026-27", timeout=30).get_dict()


def seed(db, first=FIRST, fetch=fetch_schedule):
    payload = fetch()["leagueSchedule"]
    if payload["seasonYear"] != "2026-27" or str(payload["leagueId"]) != "00":
        raise ValueError("Wrong NBA season or league")
    games = [g for group in payload["gameDates"] for g in group["games"]]
    regular = {g["gameId"] for g in games if g["gameId"].startswith("00226")}
    if not regular:
        raise ValueError("Empty NBA calendar")
    if len(regular) != 1230:
        logging.warning("Partial schedule (%d of 1230 regular games). Existing rows retained.", len(regular))
    captured = now()
    with db.write():
        count = sum(db.save(game, first=first, captured=captured) for game in games)
    return count


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--from", dest="first", type=date.fromisoformat, default=date.fromisoformat(FIRST))
    p.add_argument("--database", default=database())
    args = p.parse_args()
    db = Database(args.database)
    for attempt in range(4):
        try:
            count = seed(db, args.first.isoformat())
            break
        except Exception as exc:
            if attempt == 3:
                raise
            delay = 5 * 2**attempt
            logging.warning("Schedule failed (%s), retry in %ds", type(exc).__name__, delay)
            time.sleep(delay)
    print(f"Upserted {count} rows. Stored schedule in Central Time:")
    for row in db.execute("""SELECT season_type, count(*) AS n, min(game_date_ct) AS first,
                            max(game_date_ct) AS last FROM nba_games WHERE game_date_ct>=?
                            GROUP BY season_type""", (args.first.isoformat(),)):
        print(row["season_type"], row["n"], row["first"], "through", row["last"])
    db.conn.close()


if __name__ == "__main__":
    main()
