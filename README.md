# Fantasy Match

A knockout league for friends using the 2026–27 NBA regular season. Daily picks begin December 29, 2026. Times are shown in Chicago time. The app also keeps separate practice leagues.

## Run on Windows

1. In GitHub Desktop, open Fantasy-Match-, click **Fetch origin**, then **Pull origin** if offered.
2. If the server is running, press **Ctrl+C** in its Command Prompt.
3. In the project folder with Node.js 22.13+ installed, run `node server.js`.
4. Open http://127.0.0.1:4182 and refresh. Keep the terminal open. No npm install or API key is needed.

Run `node --test` for the automated tests. All scores in tests are fixtures and never reach the app.

## Play a real league

Choose **Create league** to name your league and invite up to 23 friends. Players need access to the same server. A localhost link is only usable on your computer. For a local trial, use a second browser profile. Your guest key is saved in this browser. Clearing browser data loses the seat.

- Join before the first tipoff of round one. You may choose any one team whose game has not started. Confirmed picks lock immediately. Each game closes at its listed tipoff or earlier if the feed reports that play began.
- All picks remain hidden until the full round is settled. After final scores, a loss or missed pick eliminates a player if someone picked correctly. If everyone misses, everyone advances. A game explicitly marked postponed or canceled is void and protects the player.
- A solo league keeps recording picks. In multiplayer the last remaining player wins. Confirmed results are stored in **Pick history**. Check **Schedule** to browse by date and team.
- The demo and older practice leagues keep simulated results. Open the league selector and create a new league to use NBA results.

## Schedule and scoring

The bundled schedule is a December 28 snapshot of 1,230 games for 30 teams from the sports schedule data, excluding the NBA Cup championship. It contains no scores. Opening-day NBA game IDs were matched to NBA.com. The official [NBA schedule](https://www.nba.com/schedule) can change. The server tries to refresh the full [NBA calendar](https://cdn.nba.com/static/json/staticData/scheduleLeagueV2_1.json) every five minutes during use. It uses the local snapshot when the full feed is unavailable.

The server checks [NBA.com's scoreboard](https://cdn.nba.com/static/json/liveData/scoreboard/todaysScoreboard_00.json) on demand, caching for 30 seconds. It uses NBA.com box scores by game ID after the daily feed rolls over. Score and clock changes can lag. League reads drive updates while the page is visible, and reopening catches up on outstanding picks. Final results require NBA data with completed status, final label and two valid unequal scores. An unconfirmed or missing result holds the round. No mock scores are used in NBA leagues. Postseason games are outside this schedule.

## Development

The Node server stores leagues in SQLite at `game.sqlite`. Override `DATABASE`, `PORT` or `HOST` as needed. GitHub Pages alone cannot run this API. A separate Worker build uses D1 and requires a project manifest, migrations in `drizzle/` and `node build.js`.

Before public launch, review data usage rights and add authentication, account recovery and rate limits. NBA public data endpoints can change or become unavailable.
