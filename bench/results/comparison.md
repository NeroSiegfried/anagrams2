| Area | Metric | v1 | v2 | Change | Note |
|---|---|---|---|---|---|
| Bundle | First Load JS / | 176 kB | 97.4 kB | -45% |  |
| Bundle | First Load JS /play | 196 kB | 125 kB | -36% |  |
| Bundle | First Load JS /play/multiplayer | 177 kB | 113 kB | -36% |  |
| Bundle | Room page First Load JS | 183 kB | 129 kB | -30% | v1: lobby page |
| Bundle | Shared JS (all pages) | 87.1 kB | 87.3 kB | +0% |  |
| Solo load (phone) | Time to playable (p50) | 1207 ms | 931 ms | -23% |  |
| Solo load (phone) | First contentful paint (p50) | 420 ms | 580 ms | +38% |  |
| Solo load (phone) | JS transferred | 207.2 KB | 127.8 KB | -38% |  |
| Solo load (phone) | API round trips before playable | 2 | 1 | -50% (2.0× less) |  |
| Solo load (phone) | Layout shift (CLS) | 0.00 | 0 | eliminated |  |
| Puzzle generation | Latency p50 (DB on localhost) | 46.5 ms | 1.80 ms | -96% (26× less) |  |
| Puzzle generation | Latency p95 (DB on localhost) | 56.8 ms | 3.80 ms | -93% (15× less) |  |
| Puzzle generation | Latency p50 (20 ms DB round trip) | 108.1 ms | 1.80 ms | -98% (60× less) | v2 does not use the DB |
| Puzzle generation | HTTP requests per puzzle | 2 | 1 | -50% (2.0× less) |  |
| Puzzle generation | DB statements per puzzle | 2 | 0 | eliminated |  |
| Puzzle generation | Cache-Control | none | public, max-age=31536000, immutable |  |  |
| Playing (phone, 4× CPU) | Input → next frame p50 | 21.7 ms | 25.9 ms | +19% |  |
| Playing (phone, 4× CPU) | Input → next frame p95 | 46.9 ms | 70.4 ms | +50% |  |
| Playing (phone, 4× CPU) | React commits per action | 2.96 | 1.36 | -54% (2.2× less) |  |
| Playing (phone, 4× CPU) | React commits/s while idle in a round | 2.17 | 1 | -54% (2.2× less) |  |
| Playing (phone, 4× CPU) | Score shown = expected | true | true |  |  |
| Multiplayer (2 players) | Host scores → guest's screen p50 | 1842 ms | 8 ms | -100% (230× less) |  |
| Multiplayer (2 players) | Host scores → guest's screen p95 | 3000 ms | 14 ms | -100% (214× less) |  |
| Multiplayer (2 players) | Lobby: requests/min per client | 60 | 0 | eliminated |  |
| Multiplayer (2 players) | Lobby: KB/min per client | 59.4 | 1.20 | -98% (50× less) |  |
| Multiplayer (2 players) | Lobby: DB statements/min | 366 | 0 | eliminated |  |
| Multiplayer (2 players) | Round (idle): requests/min per client | 30 | 0 | eliminated |  |
| Multiplayer (2 players) | Round (idle): KB/min per client | 34.6 | 0.20 | -99% (173× less) |  |
| Multiplayer (2 players) | Round (idle): DB statements/min | 180 | 0 | eliminated |  |
| Multiplayer (2 players) | Round (playing): DB statements/min | 219.1 | 0 | eliminated |  |
| Integrity | change room settings with no identity | exploitable | blocked |  | guest settings intent → HTTP 403 not-host |
| Integrity | start the game as the host (spoofed id) | exploitable | blocked |  | guest start intent → HTTP 403 not-host |
| Integrity | answers visible to players during the round | exploitable | blocked |  | 0 answers in plaintext in GET /api/rooms/:code + SSE snapshot; 27 salted hashes instead |
| Integrity | score points with a non-word | exploitable | blocked |  | "qzxqzx" → not-in-rack, score 0 → 0 |
| Integrity | score the same word twice (replay) | exploitable | blocked |  | "struck" ×2 → valid, then duplicate; +2000 |
| Integrity | change another player's score | exploitable | blocked |  | guest submit with {playerId: host} → host score 0 → 0 |
| Integrity | score after the round has ended | exploitable | blocked |  | submit at endsAt+1.5 s → round-over, score 4000 → 4000 |
| Lighthouse / | Lighthouse performance | 94 | 98 | +4% |  |
| Lighthouse / | Lighthouse accessibility | 94 | 100 | +6% |  |
| Lighthouse / | Lighthouse LCP | 3016.7 ms | 2322.4 ms | -23% |  |
| Lighthouse / | Lighthouse TBT | 97 ms | 3 ms | -97% (32× less) |  |
| Lighthouse /play | Lighthouse performance | 96 | 96 | 0% |  |
| Lighthouse /play | Lighthouse accessibility | 93 | 100 | +8% |  |
| Lighthouse /play | Lighthouse LCP | 2708.2 ms | 2651.5 ms | -2% |  |
| Lighthouse /play | Lighthouse TBT | 109 ms | 49 ms | -55% (2.2× less) |  |
| Accessibility (axe) | Rule violations (4 pages) | 17 | 0 | eliminated |  |
| Accessibility (axe) | Affected elements (4 pages) | 55 | 0 | eliminated |  |
| UX flows (phone) | Actions: landing → solo round | 1 | 1 | 0% |  |
| UX flows (phone) | Actions: create private room + copy invite | 12 | 3 | -75% (4.0× less) | v1 includes a mandatory 4-field sign-up |
| UX flows (phone) | Actions: friend joins from the invite | 11 | 0 | eliminated | v1: sign-up + paste a 36-char code |
| UX flows (phone) | Keyboard-only word submission works | true | true |  |  |
| UX flows (phone) | Rack tiles reachable with Tab | 0/6 | 6/6 |  |  |
