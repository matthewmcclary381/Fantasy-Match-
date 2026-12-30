# RivalPicks

**Your Picks. Your Rivals. Your Pot.**

A multiplayer sports prediction app using Node.js 24, SQLite and a responsive browser client. All cash, coins, entries and prizes are simulated. There is no payment, withdrawal or coin purchase path. This development build lives alongside Fantasy Match and uses its NBA calendar and team names.

## Run on Windows

1. Download or check out the **rivalpicks** branch of this repository. Keep the whole repository together because the app imports `../season.js` and `../public/teams.js`.
2. Install [Node.js 24](https://nodejs.org/) if necessary. Double-click **start.cmd** inside the **rivalpicks** folder. Keep the terminal open.
3. Open [RivalPicks on this computer](http://127.0.0.1:4188). Sign up, then open **Sports → Practice mode**. Select odds, enter a stake, confirm and choose **Simulate results**. Check My Bets, My Games and the standings. A practice Game has three bots, generated scores and zero wallet impact. Practice is excluded from global rankings.
4. For daily play, open Games, enter a public Game, use Quick Join or create a private Game. Use separate accounts in different browser profiles for a multiplayer test. Join before midnight in Chicago. The next day, open My Games and select Make picks. A hosted server with a shared URL is needed for invitations across computers. A localhost link works only on the same computer.

From a terminal at the repo root, no package installation is needed.

```sh
cd rivalpicks
node --test
node --env-file-if-exists=.env server.js
```

## Real data

The schedule works independently from odds. An empty market means there is no eligible current quote. A saved schedule never supplies scores, simulated prices or settlement. Check the source and update time on each event. Practice is a separate, explicitly labeled mode.

- NBA uses the repository's 1,230-game December 28, 2026 schedule snapshot plus [NBA.com calendar](https://cdn.nba.com/static/json/staticData/scheduleLeagueV2_1.json), [scoreboard](https://cdn.nba.com/static/json/liveData/scoreboard/todaysScoreboard_00.json) and per-game box scores. The worker requests a calendar refresh every five minutes, scoreboard every 30 seconds and active boxes approximately every minute. NBA player points come from box scores. The snapshot contains no results.
- Other leagues use the [ESPN public scoreboard](https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard) where available. The worker requests recent events and a rolling week, then loads other dates selected in Sports. Other leagues do not have a guaranteed complete season import. A date not yet cached can take a polling cycle to populate. Public endpoints have no guaranteed uptime, licensing grant or stable schema. Verify display rights and use contracted feeds for public launch.
- Configured team leagues are NBA, NFL, MLB, NHL, NCAAF, NCAAB, College baseball, Soccer • EPL and WNBA. UFC, men's tennis and PGA golf use calendar listings only. There is no automated grading for individual fights, matches or tournament winners. Add leagues in `feeds.js` only after defining score semantics, time zones, provider mapping and tests.
- [The Odds API](https://the-odds-api.com/liveapi/guides/v4/) provides decimal quotes. Prices are matched to the same league, normalized home and away names and start times less than 20 minutes apart. Ambiguous or missing matches are skipped. One bookmaker per response is used. The first quote to expire, earlier reported start or scheduled start closes betting. No in-play betting. Quotes last up to six minutes after receipt and ten minutes after the provider timestamp.

### Enable odds

Copy `settings.example` to `.env` beside server.js. Add your own ODDS_API_KEY from [The Odds API](https://the-odds-api.com/). Restart using start.cmd or the command above. Never paste a key into chat or commit it. API keys are used by the server only. The app does not create subscriptions.

ODDS_LEAGUES is a comma-separated list of the exact team league names above. Default NBA. ODDS_SECONDS defaults to 300. NBA_PROPS=1 enables extra event-specific NBA player points and team totals requests. Only enable this with sufficient quota. Check usage before leaving the server running. At three markets in one region every five minutes for 30 days, the base estimate is **25,920 credits per league** if all three markets are returned each time. Prop requests add cost. A free key is for short tests. Slower polling leaves periods without eligible prices.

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
- Browser polling runs every five seconds. A worker advances Games independent of the browser. SQLite records accepted bets, outcomes, settlement evidence and wallet entries. Incomplete feeds may leave Games awaiting results indefinitely. Corrections after settlement require review. Back up the database before maintenance.

## Deployment boundaries

This is a single-process development app, not a production service. Keep SQLite on persistent storage. Set HOST=0.0.0.0 only in an appropriate hosted environment, use HTTPS with COOKIE_SECURE=1 and preserve the Host header. GitHub Pages cannot run this backend. Passwords use salted scrypt. Session cookies are HTTP-only. The demo has no email recovery, identity verification, content moderation, dispute console or automated correction process. Before broad release add those workflows, applicable data licenses, operational alerts, database backups, load testing and a privacy review. Global rankings include completed private Game statistics. Keep sensitive information out of names and chat.

Tests cover HTTP sessions, practice, matching, refunds, invitation privacy, timed closure, late settlement, odds import with test fixtures, parlay and prop grading and split payouts. Production provider access and visual browser testing must be verified in a network-enabled environment.
