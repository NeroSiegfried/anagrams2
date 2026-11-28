#!/usr/bin/env bash
# Final paired benchmark: every scenario runs on v1 and then v2 back-to-back, so both see the same machine load.
set -u
cd "$(dirname "$0")/.."
for s in coldLoad interaction puzzleApi multiplayer integrity axe flows lighthouse screens; do
  node bench/run.mjs --target v1 --base http://localhost:3200 --scenarios "$s" --out bench/results/v1.json
  node bench/run.mjs --target v2 --base http://localhost:3000 --scenarios "$s" --out bench/results/v2.json
done
node bench/static.mjs --dir . --json bench/results/v2-static.json > /dev/null
node bench/report.mjs --md bench/results/comparison.md --json bench/results/comparison.json > /dev/null
echo ALL DONE
