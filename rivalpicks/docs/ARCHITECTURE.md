# RivalPicks architecture

RivalPicks is a local multiplayer NBA prediction competition. All cash, coins, entry fees, and prizes are simulated. There is no payment, withdrawal, or coin-purchase path.

This note describes how the app is put together today, how each piece is started, and the operational risks the supervisor is meant to cover.

## Processes and entry points

| Piece | Entry point | Role |
| --- | --- | --- |
| Node HTTP server | `server.js` | Serves the browser app on port **4188**, sessions, games, chat, wallets, NBA REST/SSE, settlement, and the 10 exhibition bots |
| Python NBA worker | `live_nba_worker.py` | Polls NBA.com via `nba_api`, writes scores/odds into SQLite, enqueues `nba_changes` |
| Combined launcher | `run_live.py` | Starts Node and the worker together; Ctrl+C stops both. Used by `start.cmd` |
| First-run setup | `setup-nba.cmd` | Creates `.venv`, installs `requirements.txt`, seeds the season, then calls `start.cmd` |
| Temporary sharing | `share-iphone.cmd` → `share.mjs` | Starts a localhost access-key gateway and a Cloudflare **quick tunnel** (`cloudflared tunnel --url`) |
| Fantasy Match (sibling app) | repo-root `server.js` | Separate knockout-league app on port **4182**. Not part of RivalPicks runtime |

The 10 bots (`Nova`, `Ace`, `Rio`, `Scout`, `Blitz`, `Echo`, `Atlas`, `Jet`, `Luna`, `Dash`) are **not** separate OS processes. `bots.js` `runExhibitions()` runs inside the Node server on every `store.advance()` tick. Two daily exhibition rooms seat five bots each.

There is no process supervisor today. The owner opens several command windows: `start.cmd` (or `run_live.py`), optionally `share-iphone.cmd`, and keeps those windows open.

## Ports and bind addresses

| Port | Bind | What |
| --- | --- | --- |
| 4188 | `HOST` default `127.0.0.1` | RivalPicks app (`PORT` / `HOST` in `.env`) |
| ephemeral | `127.0.0.1` | Share gateway in `share.mjs` (random port). Cloudflare tunnels to this gateway, not directly to 4188 |
| 4182 | default all interfaces in Fantasy Match `server.js` | Sibling app only |

The browser never talks to NBA.com. The Node server never needs a paid API key for NBA.com data. Optional The Odds API key lives only in `.env`.

## How each piece is started today

**Windows, first run**

1. Double-click `setup-nba.cmd` in `rivalpicks/`.
2. It creates `.venv`, `pip install -r requirements.txt`, runs `seed_nba_schedule.py --from 2026-12-30`, then `start.cmd`.

**Windows, later starts**

1. Double-click `start.cmd`.
2. If `.venv\Scripts\python.exe` exists, it runs `run_live.py` (Node + worker). Otherwise it starts Node alone with the saved schedule.
3. Keep the terminal open. Ctrl+C stops the processes.

**Independent processes** (from `rivalpicks/`):

```text
node --env-file-if-exists=.env server.js
.venv\Scripts\python.exe live_nba_worker.py     # Windows
.venv/bin/python live_nba_worker.py             # Unix
```

Use **one worker per database**. `--once` runs a single sync cycle.

**Sharing**

1. Leave the app running.
2. Double-click `share-iphone.cmd`, confirm, install `cloudflared` via winget if needed.
3. `node --use-system-ca share.mjs` starts the gateway, spawns `cloudflared.exe`, waits for `https://<name>.trycloudflare.com`, verifies `/check/<probe>`, and prints `https://<host>/?pass=<key>`.
4. Close that window to revoke the link.

Cloudflare quick tunnels are free and need no Cloudflare account. The hostname changes every time the tunnel restarts.

## Database

- Default file: `rivalpicks/rival.sqlite` (override with `DATABASE` in the environment or `.env`).
- Node **requires SQLite**. PostgreSQL is only for a standalone Python NBA importer and does not drive accounts, games, or settlement.
- Both Node and Python apply `migrations/001_nba.sql` and `migrations/002_sqlite.sql` on open. Node also creates the competition tables in `store.js`.
- WAL mode, foreign keys, 5s busy timeout (Node) / 10s (Python).
- Sidecar files `rival.sqlite-wal` and `rival.sqlite-shm` appear while the DB is open. `.gitignore` already excludes `*.sqlite*`.

### Schema (competition)

| Table | Purpose |
| --- | --- |
| `users` | Accounts. Bots have `hash IS NULL` and ids `bot0`…`bot9` |
| `sessions` | SHA-256 of the cookie token, user id, expiry |
| `games` | Daily public/private games, practice, exhibitions |
| `entries` | Per-game coin stacks (hundredths) |
| `wallet` | Simulated cash ledger. `UNIQUE(u,g,reason)` |
| `bets` | Tickets with locked legs JSON |
| `audit` | Join, lock, grade, settle, complete |
| `events` | JSON event documents used for grading |
| `friends`, `chat`, `notes`, `bot_activity` | Social / exhibition bookkeeping |

### Schema (NBA ingest)

| Table | Purpose |
| --- | --- |
| `nba_games` | One row per NBA game id. Finals are immutable (triggers) |
| `nba_odds_snapshots` | Decimal prices captured by the worker |
| `nba_changes` | Coalescing outbox. Node consumes and deletes rows |
| `nba_revision` | Monotonic counter for SSE |

## Settlement and bots

Settlement already lives in the Node server. A separate settlement daemon is not required.

1. Python commits a score (and a matching box when available) and inserts `nba_changes` in the same transaction.
2. Node `nba.js` polls the outbox every 350 ms. If rows exist, it runs `store.advance()` inside a transaction.
3. `server.js` also calls `advance()` every 5 seconds, on `/api/state`, and around every authenticated action.
4. `advance()` projects NBA rows into `events`, grades pending legs with `rules.grade()`, and pays with `rules.settle()`.
5. A ticket stays `pending` until every leg has a non-pending result. Finals require status `final`, a `Final` label, and two valid unequal scores. Unconfirmed or missing results do **not** pay out. Practice mode is the only path that invents scores, and only for fictional practice events.
6. Duplicate settlement is guarded by `bets.status='pending'`, audit rows, and `wallet` uniqueness. Re-running `advance()` after a ticket is settled is a no-op for that ticket.
7. After Chicago midnight, games with fewer than four entrants cancel and refund. Games with no pending tickets complete and split the simulated pool.

Bots act only inside `advance()` under the same SQLite write lock. They place real exhibition tickets against verified, unexpired markets. They never touch the cash wallet. If the Node server is down, bots and settlement both pause until it returns; unacknowledged `nba_changes` replay after restart.

## Tunnel

`share.mjs` does **not** expose port 4188 directly.

1. Confirms `http://127.0.0.1:4188/` is RivalPicks.
2. Listens on a random localhost port with an access-key gateway.
3. Spawns `cloudflared.exe tunnel --url http://127.0.0.1:<gatewayPort>` (retries with HTTP/2 and IPv4 fallbacks).
4. Parses `https://*.trycloudflare.com` from cloudflared output.
5. Requires `Host` and `X-Forwarded-Proto: https`, a probe path, and either `?pass=` or the `__Host-rpAccess` cookie.
6. Allowlists a small set of GET paths and `POST /api`. Unknown routes 404.

Anyone with the full link can use the demo. Closing the share window kills cloudflared and the gateway.

## How the pieces fit

```text
Browser ──► Node :4188 ──► SQLite rival.sqlite ◄── Python worker ──► NBA.com
                │                  ▲
                │                  │ nba_changes
                └── advance(): project, grade, settle, bots, exhibitions

iPhone ──► trycloudflare.com ──► share gateway :random ──► Node :4188
```

## Bugs and security risks

Priorities: **P0** fix soon / high impact, **P1** important, **P2** hygiene. Items marked **fixed in this PR** are small and safe. The rest are listed only.

### P0

1. **No process supervision.** If Node or the worker exits, the site or the live feed stays down until the owner notices. Settlement and bots stop with Node. *(Supervisor in this PR.)*
2. **No SQLite backups.** A disk error or a bad copy can lose accounts, tickets, and wallets. *(Supervisor backups in this PR.)*
3. **Share window is a second console the owner must keep open.** Closing it drops the public link; there is no capture of the current URL except that window. *(Supervisor + control center.)*

### P1

4. **`share.mjs` always spawned `cloudflared.exe`.** Fine on Windows, broken on macOS/Linux. **Fixed in this PR:** pick `cloudflared.exe` on Windows and `cloudflared` elsewhere.
5. **No single-instance lock.** Two `start.cmd` windows can fight over port 4188 or open two workers on one database. The README warns about one worker; nothing enforces it. *(Supervisor lock + port check.)*
6. **Stale NBA data is only partly visible.** Betting already requires `last_synced_at` within 90 seconds. The owner has no dedicated stale-feed alarm if the worker dies while Node stays up. *(Supervisor stale-data check.)*
7. **Origin check is skipped when the `Origin` header is absent** (`server.js`). Cookie `SameSite=Lax` reduces CSRF on POST, but a non-browser client can omit Origin. Worth tightening later; not changed here to avoid breaking existing clients.
8. **Rate-limit map is unbounded** (`attempts` in `server.js`). Fine for a home demo; a long-running public tunnel could grow memory. Add eviction later.
9. **Share access key travels in the query string** (`/?pass=`). It can leak via screenshots, logs, or Referer. The gateway sets `Referrer-Policy: no-referrer` on the probe; the printed warning already says to keep the link private. A fragment or one-time code would be stronger.
10. **`HOST=0.0.0.0` would publish the raw app** without the share gateway’s access key. Default is localhost. Do not set `HOST` for the home demo.
11. **Session cookie is not `Secure` unless `COOKIE_SECURE=1`.** Correct for local HTTP; required if the app were ever served without the HTTPS gateway.
12. **Exhibition join does not debit the simulated wallet** (by design: free exhibitions). Documented in tests. Easy to confuse with paid daily games.

### P2

13. **`run_live.py` does not restart a crashed child.** It exits when either process exits.
14. **`start.cmd` / `share-iphone.cmd` keep console windows open.** The owner asked for a quiet background launcher.
15. **Relative `DATABASE=rival.sqlite` depends on the working directory.** Starting Node from the repo root would create a different file. Launch scripts `cd` into `rivalpicks/`; the supervisor does the same.
16. **WAL files must be copied with the database** if someone backups by file copy while the app is running. Online backup (`VACUUM`/`backup()`) is the safe method.
17. **Python worker logs to stderr only.** No rotating files today.
18. **Global rankings include completed private-game stats** (already noted in the README).
19. **No email recovery, moderation, or post-settlement correction UI** (already noted in the README).
20. **Fantasy Match `server.js` defaults to port 4182** and is easy to start by mistake from the repo root. RivalPicks is only `rivalpicks/server.js` on 4188.
21. **`settings.example` is the env template**, while `.gitignore` un-ignores `.env.example`. Copying `settings.example` to `.env` is the documented path; a committed `.env` must never happen.
22. **Optional Odds API key is sent as a query parameter** to the provider (their API design). Keep `.env` off disk shares and out of git.

## Supervisor scope (this change)

The Node supervisor starts and watches the existing server, worker, in-process bots, optional tunnel, backups, and settlement watchdog. It does not replace game rules, invent scores, or add real-money flows. Control Center and the JSON health endpoint bind to `127.0.0.1:4288` only and are not on the tunnel allowlist. Port 4288 is used because browsers and Node `fetch` refuse port 4190.
