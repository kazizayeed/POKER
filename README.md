# Digital Poker Table

![Demo screenshot](img/demo.png)

A browser-based poker table for Texas Hold'em. Play against bots or pass the same device
between human players. Game state and profiles stay in the browser on that device.

---

## License and usage

This project is source-available, not open source.

You may view and modify the code for personal, educational, and non-commercial purposes.

If you publicly redistribute this project or a modified version of it, you must:

- link to the original project: [https://github.com/Tehes/poker](https://github.com/Tehes/poker)
- include a visible in-app attribution such as “Based on Poker by Tehes” with a link to the original project
- clearly mark your version as modified and unofficial

Commercial use, paid hosting, resale, and misleading rebranding are not allowed without prior written permission.

---

## 🎯 Key Features

- **No Setup Required**: No app install, no sign-ups, no lobby and no configuration. Just enter
  names and start playing.
- **Local Solo Saves**: Unfinished Solo vs Bots games are saved locally in the browser and can be
  continued later on the same device.
- **My profile**: Track completed Solo vs Bots tournaments, recorded when you are eliminated or win.
  Compare Latest, L10 (available after ten finishes), and Overall with preflop and postflop stats,
  sample sizes, hands per game, and recent placements.
- **Single-Player Controls**: Bet, call, fold, check, and raise against bots, with a slider for wager size.
- **Turn Sound Alerts**: An optional cue signals when a human should act on this device. The sound
  setting is saved locally.
- **Automatic Game Logic**: Handles blinds, bets, pots, side pots, and showdown evaluations.
- **Progressive Blinds**: Blinds increase every 6 hands using a hand-based formula with safe
  nice-step rounding, so the pace stays stable even short-handed or heads-up.
- **Side Pot Support**: Accurately resolves complex all-in scenarios.
- **Dynamic Positioning**: Turn order and bot strategy adapt as players fold.
- **Supports All Table Sizes**: From heads-up to full-ring games.
- **Responsive Design**: Optimized for tablets, phones, and desktops.
- **Smart Bet Slider**: The bet slider highlights invalid amounts in red while dragging and snaps to
  the minimum legal raise when released.
- **Fast & Offline-Ready**: Loads fast and works offline once cached.
- **Built‑in Bots**: Empty player slots are automatically filled with bots.
- **Fast Forward for Bot-Only Hands**: When no human can act in the current hand, a Fast Forward
  button lets you speed through the remaining bot action. If no humans have chips left after that,
  the game keeps fast-forwarding until a winner remains.
- **Smart Bot Play**: Bots use tournament-style heuristics with M-ratio pressure, pot odds,
  position, opponent tendencies, and context-aware postflop aggression instead of fixed charts or
  simulations.
- **Postflop Hand Labels**: When hole cards are visible on the table, the shared screen shows short
  postflop hand categories.
- **Bot Reveals**: After some uncontested postflop wins, bots may occasionally reveal one or both
  hole cards to create small TV-poker moments.
- **Session Stats Overlay**: After each completed hand, open a compact stats view with stack, hands
  won, showdown results, folds, and all-ins for all active players.
- **Winner Reactions**: After a pot win, the shared table may briefly show a face emoji above each
  main-pot winner. Reactions are based only on public information such as pot size, split pots,
  all-ins, visible hand strength, reveals, and stack swings.

---

## 🎮 Main Play Modes

The table supports local games on one device. The mode depends on how many human players are seated.

- **Solo vs Bots**: One human plays directly on this device; all remaining seats are bots.

---

## 🚀 Getting Started

1. From the project folder, start a local static server:
  `python3 -m http.server 8000`
2. Open `http://127.0.0.1:8000/` in your browser.

3. Enter one player name; leave the other seats empty for bots.

4. Start the game.

The server runs only on your device. The table handles dealing, blinds, betting, and showdown locally.

### Sharing a link

The game is static files, so any static host works (for example GitHub Pages: Settings -> Pages -> deploy from the
main branch). Every visitor plays a private game against bots in their own browser; nothing is shared between
players. Keep the in-app credit to the original project (see License and usage) when you host a copy.

---

## 📶 Offline Use

The app runs without internet access after its first load from the same address.

- Open the app once while online (or while your local server is running) so the service worker can cache the app files.
- Keep using the same address and port; the browser can then serve the cached app offline.
- Updates are picked up when the local app is loaded again; there is no remote update or sync service.

---

## 🛠️ Tech Stack

- **Vanilla HTML, CSS, and JavaScript** – no frameworks
- **Client-side game engine** – handles table state, betting flow, bots, showdown logic, and
  browserless engine test runs
- **Deno batch runners** – browserless engine batches for fast bot/engine validation, plus browser
  speedmode batches for end-to-end integration checks
- **Service Worker caching** – supports offline play after the first load
- **pokersolver** – hand evaluation at showdown

---

## 🤖 How It Works

- One device runs the table and stores its local game data.
- Local human players take turns on that device; bots fill empty seats.
- Empty seats are filled with bots automatically.
- The table manages:
  - **Dealer rotation** and automatic blind posting
  - **Progressive blinds** that increase every 6 hands with a formula-based, nice-step schedule
    (e.g., 10/20 -> 20/40 -> 30/60 -> 40/80 -> 50/100 -> 60/120)
  - Side pots and all-ins
  - Automatic showdown resolution

---

## Bot Behavior (Tournament Logic)

Bots play **plausible, tournament-style poker** based on heuristics, not simulations or hidden information.  
The goal is not solver-perfect play, but **realistic, hard-to-exploit decisions** that resemble human tournament strategy.

Core principles:

- **Tournament pressure (M-ratio)**  
  Short-stack zones drive shove, call, and raise behavior based on Harrington-style logic.

- **Private strength vs board strength**  
  Postflop decisions are based on how much the hole cards improve the board.  
  Bots distinguish between:
  - board-driven strength (shared by everyone)
  - true private edge (unique to the player)

- **Private-aware strength model**  
  Raw hand strength is adjusted by private edge, so bots don’t overvalue strong-looking boards  
  (e.g. trips on a paired board) and don’t undervalue real made hands.

- **Risk-aware decision making**  
  Calls and folds are influenced by:
  - pot odds
  - stack commitment
  - elimination risk  
  Expensive decisions require stronger justification, but strong private hands can override pure survival logic.

- **Position and table dynamics**  
  Bots adapt aggression based on position, number of opponents, and remaining players.

- **Opponent tendencies (lightweight reads)**  
  VPIP, PFR, aggression, fold rate, and showdown results inform bot decisions. Each opponent's read
  is weighted by observations about that player. Group reads include only opponents still in the hand.

- **Opponent memory in Solo vs Bots**
  Bots combine observations from up to your ten most recent completed tournaments with the current
  game. The starting history is preserved when saving and resuming. Historical hands are never
  added to the current tournament's statistics or counted again in the career profile.

- **Board texture and draw equity**  
  Wet boards increase protection and reduce bluffing; dry boards enable more aggression.

- **Balanced bluffing and bluff-catching**  
  Bots do not only wait for value. They mix in bluffs and defend thin bluff-catch spots often enough to avoid becoming trivially exploitable.

- **Uncapped checked ranges**  
  A bot check after the flop does not automatically mean weakness. Strong value hands can sometimes
  check, either to continue normally against pressure or to raise when an opponent bets into them on
  the same street.

- **Bet-size-aware defense**  
  Bots react to bet size, pot odds, and minimum-defense pressure, so small and medium bets into
  checked ranges are less automatically profitable.

- **Marginal hands stay playable**  
  Thin showdown hands, small made hands, and weaker draws are handled more carefully instead of
  collapsing into automatic folds or automatic aggression.

- **Controlled initiative (checked-to play)**  
  When no one bets, bots selectively take the lead depending on position, board context, and opponent behavior.  
  Weak or risky spots are filtered out to avoid over-aggression.

- **Line consistency**  
  Simple betting plans (c-bet, barrel) are carried across streets but can be aborted on bad runouts.

- **Tournament-style preflop ranges and sizing**  
  Preflop choices use position, hand family, blind context, and fixed tournament-style sizing for
  opens, 3-bets, squeezes, and short-stack pressure.

- **Strict guardrails**  
  The system prevents unrealistic behavior:
  - no folding premium preflop hands  
  - no bluffing with made hands  
  - no absurd folds of strong private hands  
  - no broken multi-raise sequences  

---

## 🧠 Design Philosophy

- **Local-only**: Game state, saved games, and profiles stay on this device; no network service is used.
- **Zero footprint**: No accounts, no sign-ups, no persistent cloud state.
- **Focus on flow**: The app enforces rules and turn order so you can focus on the game.
- **Tournament-style**: Progressive blinds keep games from stalling.

---

## 🐞 Debugging and Batch Testing

Set `DEBUG_FLOW` to `true` in `js/app.js` to print detailed, timestamped messages about the betting
flow. Enable this flag when investigating hangs or unexpected behavior.

### Automated Tests

Run `deno test` from the repository root. The suite covers game rules, player profiles, bot
decisions, and the matchup tools. It includes fixed Preflop and Postflop scenarios for the
opponent profiles.

### Automated Batch Runs

For repeatable bot-vs-bot runs with detailed decision logs and aggregate bot-behavior metrics, use
the browserless engine batch runner first:

```sh
deno task engine:batch
deno task engine:batch:equity
deno task engine:batch:500
deno task engine:batch:1000
```

`engineBatch` runs full bot tournaments directly through the pure engine without launching a
browser. It is the primary runner for bot tuning, poker-rule changes, tournament flow, outcome
joining, and large samples. Each run writes `run-NN.json` with metrics and `run-NN.details.json`
with engine events and bot decisions. Join the two decision records by `handId` and `decisionId`
within a run. Output defaults to `tmp/poker-engine-batch-YYYYMMDD-HHMMSS/` and includes a combined
`summary.json`.
`deno task engine:batch` runs 100 tournaments by default; use the 500 or 1000 task when a bot-tuning
change is noisy and needs a larger sample.

`deno task engine:batch:equity` enables a slower diagnostic pass after each run. It enriches
postflop decisions with approximate current equity against the still-active players' actual hole
cards; Turn and River are exact, Flop is exact under the normal board cap, and Preflop stays off by
default because hand family, position, domination, and playability are usually more useful there.
Use `--equity-preflop` only when you explicitly want selective Preflop leak candidates included.

Use the browser speedmode runner only when you need an end-to-end browser smoke test:

```sh
deno task speedmode
deno task speedmode:10
```

`speedmodeBatch` starts a local static server, opens the table in headless Chrome with
`?speedmode=1&botdebug=detail`, and writes one log plus one JSON summary per run. By default the
output goes to `tmp/poker-speedmode-batch-YYYYMMDD-HHMMSS/`. Use it for app integration, DOM,
timer, notification, animation, bootstrap, and browser-context behavior.

Both runners share the same analysis layer. The detailed bot log includes tags such as `PMH`
(private made hand via positive edge), `Edge` (private score minus public board score), and `PRE`
(private raise edge at `>= 0.05`) to make postflop validation easier. `LT` distinguishes `none`,
`kicker`, `meaningful`, and `structural` lifts.

Recommended workflow: after bot logic, engine rules, or tournament-flow changes, run
`deno task engine:batch` first. If the direction still looks plausible but noisy, run
`engine:batch:500` or `engine:batch:1000`. After browser orchestration or UI-side-effect changes,
run `deno task speedmode` or `deno task speedmode:10`.

Useful overrides:

```sh
deno task engine:batch -- --runs=25 --max-hands=500
deno task engine:batch -- --out=tmp/poker-engine-latest
deno task engine:batch -- --equity --equity-limit=1000
deno task engine:batch -- --equity-preflop --runs=10
CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" deno task speedmode -- --runs=3
deno task speedmode -- --out=tmp/poker-speedmode-latest
```

### Opponent Matchups and Replays

The browserless matchup tools use fixed seeds and rotate seat assignments. The opponent pool
includes a self-play reference, a mixed table with TAG, LAG, Calling Station, and Nit profiles,
and a table with an extra LAG. Choose a fresh output path for each run.

| Task | When to use it |
| --- | --- |
| `engine:matchup` | Run full tournaments across lineups and compare action counts, chip results, and wins by seat role. |
| `engine:diagnose` | Find spots where the test bot behaves differently in self-play and in the mixed field. This writes `summary.json` and a compressed decision log. |
| `engine:experiment` | Compare baseline and candidate strategies in the same opponent field using paired tournaments. |
| `engine:replay` | Branch from the same cards and table state to compare an alternative decision through the end of the hand. |

```sh
deno task engine:matchup scripts/matchupPool.js tmp/matchup-pool.json
deno task engine:diagnose -- --runs=100 --out=tmp/matchup-diagnosis
deno task engine:experiment scripts/matchupAudit.js tmp/matchup-audit.json
deno task engine:replay scripts/matchupReplayAudit.js tmp/matchup-replay-audit.json
```

The experiment and replay examples run the same strategy on both sides to check reproducibility.
For your own comparisons, see the [Bot Tuning Playbook](scripts/docs/bot-tuning-playbook.md)
and [Matchup Experiment Guide](scripts/docs/matchup-experiments.md).

---

## 📋 Known Limitations

- Saved games and player profiles are local to the same browser/device and apply only to Solo vs
  Bots games. Profiles retain ten recent results plus career totals. Clearing browser data removes
  the saved games and profile.
- The blind progression (formula-based increase every 6 hands) is not customizable.

---

## 🙌 Credits

- [pokersolver](https://github.com/goldfire/pokersolver) for hand ranking logic
