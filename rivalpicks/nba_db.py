"""Shared ingestion and validation. All times are offset-aware."""
import json
import os
import re
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent
CT = ZoneInfo("America/Chicago")
UTC = timezone.utc
TYPES = {"00226": "regular", "00526": "playin", "00426": "playoff"}
FIRST = "2026-12-30"
LAST = "2027-06-30"


def now():
    return datetime.now(UTC).isoformat(timespec="microseconds")


def database():
    from dotenv import load_dotenv
    load_dotenv(ROOT / ".env")
    return os.getenv("DATABASE", "rival.sqlite")


class Database:
    def __init__(self, path):
        self.pg = str(path).startswith(("postgres://", "postgresql://"))
        migrations = ROOT / "migrations"
        ddl = (migrations / "001_nba.sql").read_text(encoding="utf8")
        if self.pg:
            import psycopg
            from psycopg.rows import dict_row
            self.conn = psycopg.connect(path, autocommit=True, row_factory=dict_row)
            with self.conn.transaction():
                self.conn.execute(ddl)
                self.conn.execute((migrations / "002_postgres.sql").read_text(encoding="utf8"))
        else:
            self.conn = sqlite3.connect(path, timeout=10, isolation_level=None)
            self.conn.row_factory = sqlite3.Row
            self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.execute("PRAGMA foreign_keys=ON")
            self.conn.executescript(ddl + (migrations / "002_sqlite.sql").read_text(encoding="utf8"))

    def execute(self, sql, args=()):
        return self.conn.execute(sql.replace("?", "%s") if self.pg else sql, args)

    @contextmanager
    def write(self):
        if self.pg:
            with self.conn.transaction():
                yield
        else:
            self.conn.execute("BEGIN IMMEDIATE")
            with self.conn:
                yield

    def save(self, raw, source="schedule", first=FIRST, captured=None):
        """Call inside write(). Keep the first confirmed final and allow later matching boxes."""
        gid = str(raw["gameId"])
        kind = TYPES.get(gid[:5])
        if not kind or not re.fullmatch(r"[0-9]{10}", gid):
            return False
        select = "SELECT * FROM nba_games WHERE game_id=?" + (" FOR UPDATE" if self.pg else "")
        old = self.execute(select, (gid,)).fetchone()
        if old and old["status"] == "final" and (source != "box" or old["box_final"]):
            return False
        stamp = raw.get("gameDateTimeUTC") or raw.get("gameTimeUTC") or (old and old["tipoff_utc"])
        if not stamp:
            return False
        tip = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        if not tip.tzinfo:
            raise ValueError("Missing UTC offset")
        tip = tip.astimezone(UTC)
        local = tip.astimezone(CT)
        date = local.date().isoformat()
        if not old and not first <= date <= LAST:
            return False
        label = str(raw.get("gameStatusText") or "").strip()
        code = int(raw["gameStatus"])
        state = {1: "scheduled", 2: "live", 3: "final"}.get(code)
        hold = None
        if re.search("cancel|abandon", label, re.I):
            hold = "cancelled"
        elif re.search("postpon|ppd", label, re.I) or raw.get("postponedStatus") == "Y":
            hold = "postponed"
        elif re.search("delay|suspend", label, re.I):
            hold = "delayed"
        elif not state or re.search("tbd|tba", label, re.I):
            hold = "unconfirmed"
        if not state or (state == "final" and hold):
            state = "scheduled"
        if old and old["status"] == "live" and state == "scheduled" and hold not in ("postponed", "cancelled"):
            return False
        if old and source == "schedule" and old["status"] == "live" and state == "live":
            return False
        row = dict(game_id=gid, game_date_ct=date, tipoff_utc=tip.isoformat(),
                   tipoff_ct=local.isoformat(), season_type=kind, status=state,
                   arena=raw.get("arenaName") or (raw.get("arena") or {}).get("arenaName")
                   or (old and old["arena"]), detail=label, hold=hold,
                   last_synced_at=captured or now(),
                   period=int(raw.get("period") or 0), game_clock=raw.get("gameClock") or "")
        for side in ("home", "away"):
            team = raw[side + "Team"]
            tri = team.get("teamTricode", "")
            tid = str(team.get("teamId") or "")
            if not re.fullmatch("[A-Z]{3}", tri or "") or tri in ("TBD", "TBA") or not tid.isdigit() or int(tid) <= 0:
                return False
            if old and (tid != old[side+"_id"] or tri != old[side+"_tricode"]):
                raise ValueError("Team mismatch for " + gid)
            row[side+"_id"] = tid
            row[side+"_tricode"] = tri
            row[side+"_team"] = " ".join(filter(None, (team.get("teamCity"), team.get("teamName")))) or tri
            for key in ("wins", "losses"):
                value = team.get(key)
                row[side+"_"+key] = int(value) if str(value).isdigit() else (old and old[side+"_"+key])
            score = team.get("score")
            row[side+"_score"] = int(score) if state != "scheduled" and re.fullmatch(r"[0-9]{1,3}", str(score)) else None
        if row["home_id"] == row["away_id"] or row["home_tricode"] == row["away_tricode"]:
            return False
        scores = row["home_score"], row["away_score"]
        if state == "final" and (not re.match(r"^Final\b", label, re.I) or
                                 not all(scores) or scores[0] == scores[1]):
            raise ValueError("Unconfirmed final " + gid)
        if state == "live" and None in scores:
            raise ValueError("Missing live score " + gid)
        if source == "box" and state != "scheduled":
            complete = all(raw[k+"Team"].get("players") for k in ("home", "away"))
            row.update(box_score=json.dumps(raw, separators=(",", ":")),
                       box_final=int(bool(complete) and state == "final"),
                       box_synced_at=row["last_synced_at"])
        if old and old["status"] == "final":
            if state != "final" or scores != (old["home_score"], old["away_score"]):
                return False
            row = {k: v for k, v in row.items() if k.startswith("box_") or k in
                   ("last_synced_at", "period", "game_clock")}
        if old:
            if old["tipoff_utc"] != row.get("tipoff_utc", old["tipoff_utc"]) or hold or state != "scheduled":
                row["odds_at"] = None
            self.execute("UPDATE nba_games SET "+",".join(k+"=?" for k in row)+" WHERE game_id=?",
                         (*row.values(), gid))
        else:
            self.execute("INSERT INTO nba_games ("+",".join(row)+") VALUES ("+
                         ",".join("?" for _ in row)+")", tuple(row.values()))
        return True
