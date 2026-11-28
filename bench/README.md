# bench/: v1 vs v2 measurement harness

This harness drives the **frozen v1 build** (commit `f77e3be`) and the **v2 build** with the system Chrome (Playwright `chrome` channel). Results are written to `bench/results/*.json`, and `report.mjs` turns them into the tables in [docs/architecture/RESULTS.md](../docs/architecture/RESULTS.md).

## Setup (once)

```bash
cd bench && npm install && cd ..

# v1 needs a database. PGlite (Postgres in WASM) behind a Neon-protocol shim stands in for Neon,
# loaded with the same ENABLE lexicon v2 uses.
node bench/v1-db/seed.mjs --lexicon data/dictionary/sources

# A copy of v1 to run side by side
git worktree add ../anagrams2-v1 f77e3be   # or: git archive f77e3be | tar -x -C ../anagrams2-v1
(cd ../anagrams2-v1 && npm ci --legacy-peer-deps && npx next build)   # v1 needs --legacy-peer-deps
```

## Run

```bash
# terminal 1: database shim for v1 (GET /__stats counts statements; /__latency?ms=20 simulates a DB round trip)
node bench/v1-db/server.mjs --port 3299
# terminal 2: v1 on :3200, its Neon driver redirected to the shim
node bench/serve.mjs --app ../anagrams2-v1 --port 3200 --v1-shim
# terminal 3: v2 on :3000
NEXT_DIST_DIR=.next-bench npx next build > bench/results/v2-build.log && node bench/serve.mjs --app . --port 3000 --dist .next-bench

node bench/run.mjs --target v1 --base http://localhost:3200 --scenarios all --out bench/results/v1.json
node bench/run.mjs --target v2 --base http://localhost:3000 --scenarios all --out bench/results/v2.json
node bench/report.mjs --md bench/results/comparison.md --json bench/results/comparison.json
```

## Scenarios

| Scenario | What it measures |
|---|---|
| `coldLoad` | `/play` on an emulated phone (4× CPU, 80 ms RTT, 10/3 Mbps): time until the rack is playable, FCP/LCP/CLS, JS bytes, API calls before playable. 5 runs. |
| `interaction` | Taps real words (found by an independent solver) on an emulated phone. Records input → next-frame latency, React commits per action, commits/s while idle, and checks the displayed score. |
| `puzzleApi` | The client's real request sequence for one puzzle, 40 runs. v1 is also measured with a simulated 20 ms DB round trip. |
| `multiplayer` | Two browsers in one room: requests, KB and DB statements per minute in the lobby and in a round, plus host-scores → guest-sees-it latency. |
| `integrity` | Seven API attacks: settings without identity, spoofed host, answer leak, non-word points, replay, editing another player's score, late submission. |
| `axe` | axe-core (WCAG 2.1 AA + best practice) on landing, solo, hub and lobby. |
| `lighthouse` | Lighthouse 12 mobile defaults on `/` and `/play`. Median of 3 runs. |
| `flows` | Counted user actions for: start solo, create and share a room, join from an invite (new visitor), keyboard-only play, Tab reachability. Each flow actually executes. |
| `screens` | Screenshots into `docs/redesign/shots/<target>/bench-*.png`. |

React commits are counted through a stub React DevTools hook, which also works in production builds. Latency between the two browsers is measured on one clock, because both are driven from the same Node process.

## Tools

- `tools/screenshot.mjs`: screenshot any URL (mobile or desktop), optionally after clicks or typing. Room pages keep an SSE stream open, so pass `--wait-until load --wait-for <selector>` for them.
- `tools/axe.mjs`: one-off accessibility scan of a URL.
- `tools/shrink-shots.mjs` + `results-page.mjs`: build the shareable results page from `results/*.json`.
- `static.mjs`: code-health metrics for a checkout (inline styles, hard-coded colours, `any`, logging, tests, dependencies).

## Other folders

- `checks/`: ux's end-to-end flow checks against a running v2. Includes the friend-joins-from-a-link flow, a keyboard-only solo round, room states (full, offline, kicked, spectating), axe in every room phase, render counts per input and Chrome-trace latency.
- `diag/`: the diagnostics used during integration:
  - `diag-css.mjs`: rewrites CSS to A/B paint effects.
  - `diag-load.mjs`: load timeline and layout-shift sources.
  - `diag-tap.mjs`: tap latency with animations, shadows or the caret switched off.
  - `diag-idle.mjs` / `idle-final.mjs`: idle main-thread cost.
  - `fetch-vs-http.mjs`: why API timing avoids Node's `fetch` on Windows.
