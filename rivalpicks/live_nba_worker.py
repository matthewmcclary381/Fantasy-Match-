"""Shared-database NBA poller. Run once per database, separately from Node."""
import argparse
import logging
import math
import re
import time
import uuid
from datetime import datetime, timedelta

from nba_db import CT, UTC, Database, FIRST, LAST, database, now
from seed_nba_schedule import seed


def number(value):
    if not re.fullmatch(r"[+-]?\d+(?:\.\d+)?", str(value)):
        return None
    n = float(value)
    return n if math.isfinite(n) else None


def quote(game):
    """Keep both sides from one book and one poll. Never infer a missing line or price."""
    books = {}
    for market in game.get("markets", []):
        if market.get("group_name", "regular") != "regular":
            continue
        name = market["name"].lower()
        if name not in ("2way", "spread", "total", "totals", "over/under"):
            continue
        for book in market.get("books", []):
            sides = {o["type"].lower(): o for o in book.get("outcomes", []) if not o.get("suspended")}
            a, b = ("home", "away") if name in ("2way", "spread") else ("over", "under")
            if a not in sides or b not in sides:
                continue
            prices = [number(sides[k].get("odds")) for k in (a, b)]
            if not all(p and 1 < p < 10000 for p in prices):
                continue
            entry = books.setdefault(book["id"], {"book": book["name"]})
            if name == "2way":
                entry.update(moneyline_home=prices[0], moneyline_away=prices[1])
                continue
            lines = [number(sides[k].get("spread") if sides[k].get("spread") is not None else sides[k].get("total")) for k in (a, b)]
            if any(v is None or not (2*v).is_integer() for v in lines):
                continue
            if name == "spread" and lines[0] == -lines[1]:
                entry.update(spread_home=lines[0], spread_away=lines[1],
                             spread_home_price=prices[0], spread_away_price=prices[1])
            elif a == "over" and lines[0] == lines[1] and lines[0] > 0:
                entry.update(total=lines[0], over_price=prices[0], under_price=prices[1])
    best = max(books.values(), key=len, default={})
    return best if len(best) > 1 else None


def save_odds(db, payload, today, captured):
    by_id = {g["gameId"]: g for g in payload["games"]}
    with db.write():
        games = db.execute("""SELECT * FROM nba_games WHERE game_date_ct=? AND status='scheduled'
                            AND hold IS NULL AND tipoff_utc>?""", (today, captured)).fetchall()
        for game in games:
            gid = game["game_id"]
            raw = by_id.get(gid)
            q = None
            if raw and all(str(raw.get(k+"TeamId")) == game[k+"_id"] for k in ("home", "away")):
                q = quote(raw)
            if q:
                q.update(id=uuid.uuid4().hex, game_id=gid, captured_at=captured)
                db.execute("INSERT INTO nba_odds_snapshots ("+",".join(q)+") VALUES ("+
                           ",".join("?" for _ in q)+") ON CONFLICT(game_id,captured_at) DO NOTHING",
                           tuple(q.values()))
            if q or game["odds_at"]:
                db.execute("UPDATE nba_games SET odds_at=? WHERE game_id=? AND status='scheduled'",
                           (captured if q else None, gid))


def fetch(kind, gid=None):
    from nba_api.live.nba.endpoints import scoreboard, boxscore, odds
    if kind == "board":
        return scoreboard.ScoreBoard(timeout=10).get_dict()["scoreboard"]["games"]
    if kind == "odds":
        return odds.Odds(timeout=10).get_dict()
    return boxscore.BoxScore(game_id=gid, timeout=10).get_dict()["game"]


class Worker:
    def __init__(self, db, pause=0.65):
        self.db = db
        self.pause = pause
        self.retry = {}
        self.daily = None
        self.last = 0
        self.global_wait = 0

    def call(self, key, job):
        tries, resume = self.retry.get(key, (0, 0))
        if time.monotonic() < max(resume, self.global_wait):
            return
        time.sleep(max(0, self.pause - (time.monotonic() - self.last)))
        try:
            job()
            self.retry.pop(key, None)
        except Exception as exc:
            delay = min(900, 30 * 2**min(tries, 5))
            response = getattr(exc, "response", None)
            if getattr(response, "status_code", None) in (403, 429) or "429" in str(exc):
                wait = response.headers.get("Retry-After", "") if response is not None else ""
                delay = max(delay, 120, int(wait) if wait.isdigit() else 0)
                self.global_wait = time.monotonic() + delay
            self.retry[key] = (tries+1, time.monotonic()+delay)
            logging.warning("%s failed (%s), retry in %ds", key, type(exc).__name__, delay)
        finally:
            self.last = time.monotonic()

    def board(self):
        records = fetch("board")
        with self.db.write():
            for raw in records:
                try:
                    self.db.save(raw, "board")
                except (KeyError, TypeError, ValueError) as exc:
                    logging.warning("Ignored malformed scoreboard row %s (%s)", raw.get("gameId"), exc)

    def box(self, gid):
        raw = fetch("box", gid)
        if raw["gameId"] != gid:
            raise ValueError("Unexpected box ID")
        with self.db.write():
            self.db.save(raw, "box")

    def cycle(self):
        t = datetime.now(UTC)
        today = t.astimezone(CT).date().isoformat()
        # Re-read the schedule daily and more frequently during the postseason.
        slot = (today, t.hour // 4 if today >= "2027-04-11" else 0)
        if self.daily != slot and today <= LAST:
            def reseed():
                logging.info("Calendar refreshed (%d games)", seed(self.db))
                self.daily = slot
            self.call("schedule", reseed)
        if today < FIRST:
            return
        tracked = self.db.execute("""SELECT 1 FROM nba_games WHERE game_date_ct=? OR status='live'
                                 OR (status='scheduled' AND game_date_ct<? AND hold IS NULL) LIMIT 1""",
                                  (today, today)).fetchone()
        if tracked or "2027-04-13" <= today <= LAST or self.daily is None:
            self.call("scoreboard", self.board)
        if self.db.execute("""SELECT 1 FROM nba_games WHERE game_date_ct=? AND status='scheduled'
                           AND tipoff_utc>? AND hold IS NULL LIMIT 1""", (today, now())).fetchone():
            self.call("odds", lambda: save_odds(self.db, fetch("odds"), today, now()))
        # Keep yesterday's unfinished games after the scoreboard rolls over. Backfill
        # older missing boxes gradually, without starving the current slate.
        boxes = self.db.execute("""SELECT game_id, status, tipoff_utc FROM nba_games
            WHERE status='live' OR (status='scheduled' AND tipoff_utc<=? AND
              (hold IS NULL OR hold IN ('delayed','unconfirmed'))) OR (status='final' AND box_final=0)
            ORDER BY CASE status WHEN 'live' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END, tipoff_utc DESC""",
                                (now(),)).fetchall()
        older = 0
        for row in boxes:
            gid = row["game_id"]
            if row["status"] != "live" and row["tipoff_utc"] < (t-timedelta(days=1)).isoformat():
                if older >= 2 or time.monotonic() < self.retry.get(gid, (0, 0))[1]:
                    continue
                older += 1
            self.call(gid, lambda: self.box(gid))
        logging.info("%s CT • %d boxes pending • %d endpoints backing off", today, len(boxes), len(self.retry))

    def run(self, once):
        failures = 0
        while True:
            start = time.monotonic()
            try:
                self.cycle()
                failures = 0
            except Exception:
                if once:
                    raise
                logging.exception("Cycle failed")
                failures = min(5, failures+1)
            if once:
                return int(bool(self.retry))
            time.sleep(max(1, 30 * 2**failures - (time.monotonic() - start)))


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", default=database())
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    db = Database(args.database)
    try:
        raise SystemExit(Worker(db).run(args.once))
    except KeyboardInterrupt:
        pass
    finally:
        db.conn.close()
