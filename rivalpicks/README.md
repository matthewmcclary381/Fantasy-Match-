# RivalPicks

**Your Picks. Your Rivals. Your Pot.**

A multiplayer sports prediction app using Node.js 24, SQLite and a responsive browser client. All cash, coins, entries and prizes are simulated. There is no payment, withdrawal or coin purchase path. This development build lives alongside Fantasy Match and uses its NBA calendar and team names.

## Run on Windows

Use the **rivalpicks** branch. Keep the entire repository together, including the root season.js and public/teams.js. Install [Node.js 24](https://nodejs.org/) and [Python 3.11 or newer](https://www.python.org/downloads/windows/) with the Windows launcher. Stop the previous server before starting this version. For an existing installation, back up the SQLite database with both processes stopped. Keep your existing .env and database in place.

**First run** — open the rivalpicks subfolder and double-click **setup-nba.cmd**. It creates a local Python environment, installs requirements, imports the season and launches both processes. Allow time for the NBA API requests. Once the address appears, open [RivalPicks](http://127.0.0.1:4188/#sports). Use **Today** for the slate, **Rest of Season** to filter by month and team, and a ticker matchup to open Game Center.

**Subsequent starts** — double-click **start.cmd**. It runs Node and the worker if the environment exists. Otherwise it starts Node alone with the saved schedule and practice mode. Keep the terminal open. Press Ctrl+C to shut down. No npm packages or paid key are required for NBA.com data.

## Everyday launcher (recommended)

Use this instead of keeping several command windows open. The supervisor starts the Node server, the Python NBA worker, the in-process exhibition bots, optional Cloudflare sharing, hourly SQLite backups, and settlement checks. It runs in the background with no console window.

1. Finish **First run** above once so `.venv` and the season import exist.
2. Install [cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) if you want the iPhone share link. Quick tunnels are free and need no Cloudflare account.
3. Open Command Prompt or PowerShell in the `rivalpicks` folder.

**Start**

```bat
rivalpicks.cmd start
```

**Stop**

```bat
rivalpicks.cmd stop
```

**Restart**

```bat
rivalpicks.cmd restart
```

**Status**

```bat
rivalpicks.cmd status
```

PowerShell equivalents: `.\rivalpicks.ps1 start` and the same verbs. On macOS or Linux: `sh rivalpicks.sh start`.

**Open the apps**

- RivalPicks: [http://127.0.0.1:4188/](http://127.0.0.1:4188/)
- RivalOps Control Center (this PC only): [http://127.0.0.1:4288/](http://127.0.0.1:4288/)

The Control Center shows each service, start/stop/restart buttons, last NBA sync, stale-data warnings, active games, bot activity, the share link, recent errors, and the last verified backup.

**Share with an iPhone**

1. Start RivalPicks with `rivalpicks.cmd start`.
2. Wait until status shows a share link, or open the Control Center.
3. Run `rivalpicks.cmd url` and copy the entire `https://….trycloudflare.com/?pass=…` address.
4. On the iPhone, turn Wi-Fi off if the PC cannot open the link, then paste the full address into Safari. The `pass=` part is required.
5. Anyone with that full link can use the demo. Send it only to trusted friends. The Control Center is **not** on that public link.

The hostname changes whenever the tunnel restarts. Run `rivalpicks.cmd url` again after a restart.

**Auto-start at Windows login**

1. Double-click `install-autostart.cmd` and confirm. This adds a shortcut to **your** Startup folder only. It does not need Administrator.
2. To turn it off, double-click `uninstall-autostart.cmd`, or use the toggle in the Control Center.

**Backups**

The supervisor writes verified copies to `rivalpicks/backups/` and keeps the newest seven. It never invents scores. Settlement still uses the existing server logic and only pays verified finals. Do not commit `.env`, `rival.sqlite`, logs, or backups.

Architecture notes: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Equivalent commands from the repository root in PowerShell or Command Prompt:

```powershell
cd rivalpicks
py -3 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe seed_nba_schedule.py --from 2026-12-30
.venv\Scripts\python.exe run_live.py
```

On macOS or Linux, from the repository root:

```sh
cd rivalpicks
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python seed_nba_schedule.py --from 2026-12-30
.venv/bin/python run_live.py
```

To run the processes independently instead of using run_live.py, open two terminals in this same subfolder. In one, run `node --env-file-if-exists=.env server.js`. In the other, run `.venv\Scripts\python.exe live_nba_worker.py` on Windows or `.venv/bin/python live_nba_worker.py` on Unix. Use **one worker per database**. For a single sync append `--once`. Both read DATABASE from the environment or .env, defaulting to rival.sqlite in the working directory. Never commit that file, credentials or .env.

Try **Sports → Practice mode** for a no-wait test with fictional results. For a daily competition, sign up with different accounts, join a public or private Game with at least four players before midnight CT, then open My Games → Make picks the next day. Localhost links work on one computer only. Friends on other computers need a hosted server.

## NBA data and events

- Python uses [swar/nba_api](https://github.com/swar/nba_api) 1.12.0. ScheduleLeagueV2 imports the 2026–27 league calendar, keeping NBA IDs as text. The initial Dec 30 import contained 740 games over 96 CT dates through April 11. Counts can change. Explicit UTC timestamps are converted with America/Chicago, including daylight saving. Regular games use 00226 IDs, Play-In 00526 and playoffs 00426. No inferred opponents or fabricated postseason slots. The [league calendar](https://www.nba.com/news/key-dates) places the Play-In on April 13–16 and the playoffs from April 17. The worker refreshes the calendar on startup and daily, then every four hours starting April 11 through June 30. Rerunning the seeder is safe.
- ScoreBoard, BoxScore and Odds poll on a 30-second target cycle. Live boxes continue past CT midnight and incomplete older boxes are retried. The worker spaces requests by at least 650 ms, backs off failed endpoints up to 15 minutes, and honors numeric Retry-After on throttling. Network timeouts, provider delays and throttling can lengthen updates. Unconfirmed results do not pay out. Scores, quarter, clock, records, venue and available player stats appear as supplied. The old cached calendar is a read-only fallback before ingestion. The browser never contacts NBA.com.
- A complete pair of decimal prices is required per market from one book. No guessed totals. Each snapshot records capture time, game ID, book, odds and lines. The worker clears withdrawn offers. The server checks the schedule, status, freshest snapshot and price in the same transaction as the debit. Incoming NBA bets require a scheduled game without a hold, the same CT slate, a tipoff strictly in the future and a sync less than 90 seconds old. NBA.com quotes also expire after 90 seconds. Accepted legs persist the exact price, line, side, time and game ID, including snapshot ID for NBA.com prices.
- A final needs a final status, final label and valid positive unequal scores. The database freezes those scores while allowing a later matching final box for props. Python commits the score and a durable nba_changes notification together. Node checks the queue every 350 ms and processes it on normal Game advancement as well. A single SQLite transaction updates the matching event, grades pending legs, credits resolved tickets, records audit entries, updates eligible prizes and acknowledges the queue. If Node stops after ingestion, unacknowledged changes replay after restart. Pending legs on other events keep a parlay open. No external webhook or exposed settlement URL is needed.
- The public event stream carries NBA data and a revision counter. Clients refresh authenticated balances and rankings through their existing session. The stream contains no account names, chat or private tickets. The five-second fallback remains for other app activity.

| Local endpoint | Response |
| --- | --- |
| [GET /api/nba/today](http://127.0.0.1:4188/api/nba/today) | CT date and games, including current scores and clock |
| [GET /api/nba/upcoming?from=2026-12-30](http://127.0.0.1:4188/api/nba/upcoming?from=2026-12-30) | Inclusive CT date through season end, grouped in dates. Defaults to today. |
| [GET /api/nba/games/0022600471](http://127.0.0.1:4188/api/nba/games/0022600471) | Game by ten-digit ID and latest box_score, null before available |
| [GET /api/nba/stream](http://127.0.0.1:4188/api/nba/stream) | Server-sent update events and heartbeats |

### Database and tests

Both processes initialize migrations/001_nba.sql and migrations/002_sqlite.sql on SQLite. The NBA tables are portable. For a standalone PostgreSQL or Supabase ingestion database, use a PostgreSQL connection URL as DATABASE in the Python environment only. Python applies 001_nba.sql and 002_postgres.sql using psycopg. Use a trusted role with schema permissions and SSL for hosted databases. The PostgreSQL migration enables RLS and emits rp_nba notifications. The existing Node account, competition and settlement store **requires SQLite**. Use the same SQLite file for both processes to play locally. PostgreSQL ingestion alone does not update a separate SQLite app.

Run `node --test` at the repository root for both apps. In this subfolder run `.venv\Scripts\python.exe -m unittest -v test_nba` on Windows or `.venv/bin/python -m unittest -v test_nba` on Unix. Tests use isolated events, no live network or existing account data.

## Additional data sources

- Other leagues use the [ESPN public scoreboard](https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard) where available. The worker requests recent events and a rolling week, then loads other dates selected in Sports. Other leagues do not have a guaranteed complete season import. A date not yet cached can take a polling cycle to populate. Public endpoints have no guaranteed uptime, licensing grant or stable schema. Verify display rights and use contracted feeds for public launch.
- Configured team leagues are NBA, NFL, MLB, NHL, NCAAF, NCAAB, College baseball, Soccer • EPL and WNBA. UFC, men's tennis and PGA golf use calendar listings only. There is no automated grading for individual fights, matches or tournament winners. Add leagues in `feeds.js` only after defining score semantics, time zones, provider mapping and tests.
- [The Odds API](https://the-odds-api.com/liveapi/guides/v4/) can supplement missing markets with additional decimal quotes. Prices are matched to the same league, normalized home and away names and start times less than 20 minutes apart. Ambiguous or missing matches are skipped. One bookmaker per response is used. The first quote to expire, earlier reported start or scheduled start closes betting. No in-play betting. Quotes last up to six minutes after receipt and ten minutes after the provider timestamp.

### Optional additional odds

Copy `settings.example` to `.env` beside server.js. Add your own ODDS_API_KEY from [The Odds API](https://the-odds-api.com/). Restart using start.cmd or the command above. Never paste a key into chat or commit it. API keys are used by the server only. The app does not create subscriptions.

ODDS_LEAGUES is a comma-separated list of the exact team league names above. Default NBA. ODDS_SECONDS defaults to 300. NBA_PROPS=1 enables extra event-specific NBA player points and team totals requests. Only enable this with sufficient quota. Check usage before leaving the server running. At three markets in one region every five minutes for 30 days, the base estimate is **25,920 credits per league** if all three markets are returned each time. Prop requests add cost. A free key is for short tests. Slower polling leaves periods without eligible prices. These quotas apply only to the optional The Odds API integration.

### Provider comparison

Reviewed December 30, 2026. Confirm current prices, rights, competition coverage and commercial terms directly with each provider. No paid subscription was started.

| Provider | Coverage and cost | Licensing and choice |
| --- | --- | --- |
| [The Odds API](https://the-odds-api.com/) | Multi-sport odds, selected live and recent scores, event-specific props. 500 monthly credits free, USD 30 for 20,000, USD 59 for 100,000. | [Terms](https://the-odds-api.com/terms-and-conditions.html) allow app display subject to restrictions on standalone raw redistribution. Selected for prices. The [scores endpoint](https://the-odds-api.com/liveapi/guides/v4/#get-scores) has limited history and sport coverage, so it is not the season calendar. |
| [SportsDataIO](https://sportsdata.io/pricing) | Scores, stats, betting odds and settlement verification. Commercial quote by sport, feed and use. [Trial](https://sportsdata.io/help/scrambled-data) alters some scores, stats and odds. | [Commercial rights](https://sportsdata.io/help/data-rights-and-licensing-questions) depend on contract. Strong candidate for contracted US results and props. Never settle from scrambled data. |
| [Sportradar](https://developer.sportradar.com/getting-started/docs/your-account) | Broad league feeds, schedules and statistics. 30-day self-service trials with lower quotas. Production priced through sales. | [Live odds and push feeds](https://developer.sportradar.com/getting-started/docs/make-your-first-call) require sales assistance. Evaluate for a licensed production deployment. |
| [API-Sports](https://api-sports.io/sports/football) | Sport-specific schedules, odds, scores and statistics. Soccer free tier 100 requests/day, Pro 7,500/day. Paid pricing and coverage vary by product. | Check [terms](https://api-sports.io/terms) and rights-holder permissions. Viable for deeper soccer coverage. |

## Competition and settlement

- Registration grants $100 in simulated funds. Each daily Game uses $10 from a separate ledger and opens with exactly 100 coins. Quick Join prioritizes fuller available Games of the requested size. New public Games for tomorrow are created automatically. Private access requires the code. Notifications tell friends about Games. Only explicit invitations include a private code. Rematches invite prior players.
- At Chicago midnight, fewer than four entrants cancels a Game and refunds its ledger entries. Other Games run through 11:59:59 PM CT. DST days are handled by calendar boundaries. No new entries once active. Only same-day events qualify. Open tickets can settle later. No deadline is used to invent a result.
- The server locks prices and lines on acceptance, debits the stake from that Game and settles once within a SQLite transaction. Amounts are held in hundredths. A win returns stake multiplied by the accepted decimal price. A 20-coin win at +150 credits 50, leaving 130 from 100. The winner takes the accumulated pool. Ties split it equally with residual cents assigned in stable account ID order.
- Final scores include overtime, extra innings or shootout as reported. Two-sided moneyline ties push. EPL uses three-way results for league play. No half-period, quarter-line, adjusted inning or tournament markets. Integer spread and total ties push. Explicit postponements, cancellations and moves to another CT date void the leg. Delayed or incomplete results stay pending. NBA points require a final box, a unique matched player and a played flag. A confirmed DNP voids the leg. Missing players remain pending.
- Parlays combine 2–8 distinct events. Every leg must resolve. Losing legs lose the ticket. Pushes and voids drop from the multiplier. If none remain, the stake returns. Rankings use available coins. P/L includes committed stakes back in equity. ROI divides settled net by settled stake. Pick records count won/lost tickets, excluding pushes and voids. Global periods cover yesterday, the prior 7 or 30 calendar days, or all history.
- SSE updates are backed by five-second polling. A worker advances Games independent of the browser. SQLite records accepted bets, outcomes, settlement evidence and wallet entries. Incomplete feeds may leave Games awaiting results indefinitely. Corrections after settlement require review. Back up the database before maintenance.

## Deployment boundaries

This development app uses one Node process and one Python worker. Keep SQLite on persistent storage. Set HOST=0.0.0.0 only in an appropriate hosted environment, use HTTPS with COOKIE_SECURE=1 and preserve the Host header. GitHub Pages cannot run this backend. Passwords use salted scrypt. Session cookies are HTTP-only. The demo has no email recovery, identity verification, content moderation, dispute console or automated correction process. Before broad release add those workflows, applicable data licenses, operational alerts, database backups, load testing and a privacy review. Global rankings include completed private Game statistics. Keep sensitive information out of names and chat.

Tests cover HTTP sessions, practice, matching, refunds, invitation privacy, timed closure, late settlement, odds import with test fixtures, parlay and prop grading and split payouts. Production provider access and visual browser testing must be verified in a network-enabled environment.
