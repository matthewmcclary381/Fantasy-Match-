# Fantasy Match

An NBA knockout league for friends. Pick one winner per day and survive to the end. All games, times, records, and scores are simulated. No payments or bets.

## Run locally

Use Node.js 22.13+ (24 recommended). This prototype has no third-party dependencies.

```sh
node server.js
```

Open http://127.0.0.1:4182 and pick a team in the demo. Confirm the pick and click **Simulate day**. Open **Pick history** for all scores and picks.

Run `node --test` for game and API tests. In a Codespace, set `HOST=0.0.0.0` and open forwarded port 4182.

## Play together

1. Click the league name and choose **Create league**. Enter a display name and league name.
2. Send the link or code to 1–23 friends with access to the same running site. For a local two-player test, open a separate browser profile on the same computer. A localhost link only works there.
3. Everyone locks one team. The host advances the day after all active players lock. Join before the first simulation. Each browser checks for updates every five seconds.
4. Wrong picks eliminate players. If everyone misses, all players who started that round advance. Teams can be reused. The last player wins. Eliminated hosts can still advance the league.

## Implementation

The UI uses plain JavaScript modules with original SVG artwork. The Node server stores leagues in SQLite at `game.sqlite`. Set `DATABASE`, `PORT` or `HOST` to override local defaults. Keep a persistent disk and run the server behind HTTPS for a shared deployment. GitHub Pages alone cannot run the league API.

The same game logic runs on a Worker with a D1 binding named DB. For that target, create `.openai/hosting.json` with your project ID and D1 binding, apply the SQL under `drizzle/`, and run `node build.js`. Local and hosted databases are independent.

## Prototype limits

Each browser holds a random guest key. Clearing site data loses access to that seat. There is no account recovery, host transfer, automated deadline, or missing-pick penalty. A player who stops participating can stall the league. Keep invite codes private. Add authentication, rate limits, host controls, and a licensed schedule/results feed before opening a production service.
