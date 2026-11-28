# Anagrams v2: measured results

| | |
|---|---|
| **Compared** | v1 = commit `f77e3be` (frozen copy) · v2 = branch `redesign/v2` |
| **Measured** | 2026-10-10, both versions back to back on one machine, production builds |
| **Harness** | [`bench/`](../../bench/README.md). Raw data in `bench/results/*.json`; the full table is `bench/results/comparison.md` |
| **Architecture** | [README.md](./README.md) (decisions AD-1 … AD-12), [contracts.md](./contracts.md) |
| **Workstream notes** | [perf.md](../redesign/perf.md) · [ux.md](../redesign/ux.md) · [ui.md](../redesign/ui.md) |

## Summary

| What a player or operator notices | v1 | v2 |
|---|---|---|
| Opponent's points appear on your screen (median / p95) | 1,842 ms / 3,000 ms | **8 ms / 14 ms** |
| Cheats that work (7 scripted API attacks) | 7 of 7 | **0 of 7** |
| Requests per player per minute, waiting in a lobby | 60 | **0** (one open stream) |
| Database statements per minute, 2-player lobby / while playing | 366 / 219 | **0 / 0** |
| Puzzle generation, median (DB on localhost / with a 20 ms DB round trip) | 46.5 ms / 108 ms | **1.8 ms** (no DB) |
| Time until the solo rack is playable on a mid-range phone (median / p95) | 1,207 / 1,227 ms | **931 / 1,087 ms** |
| Worst tap → next frame while playing (phone profile) | 132 ms | **90 ms** |
| First Load JS: landing / solo / room page | 176 / 196 / 183 kB | **97 / 125 / 129 kB** |
| Accessibility rule violations (axe, 4 pages) | 17 (55 elements) | **0** |
| Actions for a friend to join a room from an invite | 11 (sign-up + paste a 36-char code) | **0** (open the link) |
| Letter tiles reachable with the keyboard | 0 of 6 | **6 of 6** |
| Lighthouse accessibility, landing / solo | 94 / 93 | **100 / 100** |
| Tests | 0 | **199** (20 files) |

Three measures are worse in v2 on the emulated phone:
- **First contentful paint on `/play`:** 420 → 580 ms.
- **Median and p95 tap latency:** 21.7 / 46.9 → 25.9 / 70.4 ms. The worst case improved, 132 → 90 ms.
- **Idle main-thread work during a round:** 13.3 → 21.4 ms per second.

Each is explained in [Playing feel](#playing-feel-shared), together with what was done about it.

---

## Workstream 1: performance and platform

The **perf** agent owned `lib/game/core`, `lib/server`, `app/api`, `data`, `db` and the build. Details are in [perf.md](../redesign/perf.md).

| Measure | v1 | v2 | Decision |
|---|---|---|---|
| Puzzle generation, median / p95 (server on localhost) | 46.5 / 56.8 ms | **1.8 / 3.8 ms** (server time 0.2 ms) | AD-1, AD-2 |
| Same, if the DB is 20 ms away (typical serverless → Neon) | 108 ms | **1.8 ms** (no DB on this path) | AD-1 |
| HTTP requests / DB statements per puzzle | 2 / 2 | **1 / 0** | AD-1 |
| Puzzle cacheability | none | `public, max-age=31536000, immutable` | AD-2 |
| Opponent's score reaches your screen, median / p95 / max (10 words, 2 browsers) | 1,842 / 3,000 / 3,000 ms | **8 / 14 / 14 ms** | AD-4, AD-5 |
| Lobby: requests and data per player per minute | 60 req · 59.4 kB | **0 req · 1.2 kB** | AD-5 |
| In a round, idle: requests and data per player per minute | 30 req · 34.6 kB | **0 req · 0.2 kB** | AD-5 |
| DB statements per minute: lobby / idle round / playing | 366 / 180 / 219 | **0 / 0 / 0** | AD-6 |
| API round trips before the solo rack is playable | 2 (sequential) | **1** (started before hydration) | AD-2 |
| JavaScript transferred for `/play` | 207 kB | **128 kB** | AD-11, AD-12 |
| Direct dependencies | 63 | **16** | AD-12 |
| `npm install` with no flags | fails (peer conflict) | **works** | AD-12 |
| Type errors fail the build | no | **yes** | AD-12 |

**Integrity.** These are scripted attacks against the running servers (`bench/scenarios/api.mjs`). Decisions: AD-4, AD-7, AD-8.

| Attack | v1 | v2 | How v2 answered |
|---|---|---|---|
| Change room settings with no identity | works | **blocked** | HTTP 403 `not-host` |
| Start the game as the host (spoofed id in the body) | works | **blocked** | HTTP 403 `not-host` |
| Read the answers during the round | works (the full answer list, 50 words, in `GET /lobby`) | **blocked** | 0 answers in REST or SSE; salted hashes only |
| Score points with a non-word | works (+2,000, even though the API returned 500) | **blocked** | `not-in-rack`, score unchanged |
| Score the same word twice | works (+4,000 for one 2,000-point word) | **blocked** | `duplicate` |
| Add points to another player | works | **blocked** | identity comes from the cookie |
| Score after the round has ended | works | **blocked** | `round-over` |

Notes on bundles:
- First Load JS per route is in `bench/results/{v1,v2}-build-routes.txt`.
- 87 kB of every route is the React and Next.js runtime shared by both versions.
- The page-specific JavaScript fell from 89–109 kB to 10–42 kB.

## Workstream 2: experience and interaction

The **ux** agent owned `lib/game/client`, `components/screens`, routes and copy. Details are in [ux.md](../redesign/ux.md).

| Measure | v1 | v2 |
|---|---|---|
| Actions: landing → solo round | 1 | 1 |
| Actions: create a private room and copy the invite | 12 (includes a 4-field sign-up) | **3** |
| Actions: a friend joins from the invite (first visit) | 11 (sign-up, then paste a 36-character code); opening the URL logged out spins forever | **0**: in the lobby about 165 ms after opening the link |
| axe violations: landing / solo / hub / lobby | 4 / 3 / 3 / 7 rules | **0 / 0 / 0 / 0** |
| Keyboard-only word submission | works | works |
| Letter tiles reachable with Tab | 0 of 6 (divs) | **6 of 6** (buttons, visible focus on 16 of 16 stops) |
| React commits per tap or submit | 3.0 | **1.35** |
| Components re-rendered per timer tick while idle in a round (ux's DevTools-hook count) | 69 (whole tree) | **1** (the timer) |
| React commits per second while idle in a round (bench) | 2.07 | **1** |
| Feedback per submitted word | a toast (covers the timer on phones) | one inline message per outcome kind, `aria-live` |
| Play again | 2 sequential DB round trips | **about 20 ms, 0 requests** (prefetched) |
| Reconnect after an app switch | kicked after 10 s hidden | seat kept; reconnects with backoff |

Bugs that no longer exist:
- "Not ready" marked you ready.
- Opponents' words were broadcast mid-round.
- The board showed 6 slots for a 7-letter rack.
- A first visit could create two guests (found and fixed during the work).
- A friend opening an invite link while logged out got an infinite spinner.

## Workstream 3: visual design system

The **ui** agent owned the tokens, `components/game`, `components/ui`, layout and motion. Details, the contrast table and all screenshots are in [ui.md](../redesign/ui.md).

| Measure | v1 | v2 |
|---|---|---|
| Lighthouse performance, landing / solo (mobile) | 94 / 96 | **98 / 96** |
| Lighthouse accessibility, landing / solo | 94 / 93 | **100 / 100** |
| Lighthouse LCP, landing / solo | 3,017 / 2,708 ms | **2,322 / 2,652 ms** |
| Lighthouse total blocking time, landing / solo | 97 / 109 ms | **3 / 49 ms** |
| Layout shift on `/play` (CLS, phone profile) | 0.0007 | **0** |
| Hard-coded visual inline styles | 13 | **3** (the crash page, deliberately self-contained) |
| Hex colours inside components | 32 | **11** (8 are the player-avatar palette) |
| `!important` in CSS | 18 | **4** (reduced-motion overrides) |
| Files in `components/ui` | 50 (shadcn kit) | **10** (native elements, no Radix) |
| Animation library | framer-motion | CSS only, with reduced-motion fallbacks |
| CSS | 440 lines in 2 conflicting files | 3,576 lines in 27 component modules + 1 token file (≈20 kB gzipped across 3 files) |

Before and after (phone): `docs/redesign/shots/v1/bench-*.png` and `docs/redesign/shots/v2/bench-*.png`, taken by the same script, plus the v2-only screens (lobby, live round, results, countdown, 10-letter board) in `shots/v2/ui-*` and `ux-*`.

## Playing feel (shared)

How a tap feels is everyone's work. ux reduced renders per tap, ui reduced paint cost, and perf reduced JavaScript. This is where the final benchmark found real regressions in v2, and where integration work happened.

Measured with the bench phone profile (390×844, 4× CPU slowdown), input → next frame, pooled over 3 fresh page loads per version (~120 inputs each):

| Input → next frame | v1 (117 inputs) | v2 (122 inputs) |
|---|---|---|
| Median | **21.7 ms** | 25.9 ms |
| 95th percentile | **46.9 ms** | 70.4 ms |
| Worst | 132.1 ms | **89.7 ms** |
| React commits per tap or submit | 2.96 | **1.36** |
| Idle main-thread work in a round (3 loads each) | **13.3 ms/s** | 21.4 ms/s |

Where the difference comes from:
- **It isn't JavaScript.** v2 does half the React work per input. ux's Chrome traces (in [ux.md](../redesign/ux.md) §2.6) show 30–45 % less main-thread work per keystroke, and submits reaching the screen faster than v1 (p95 45–64 vs 111–122 ms).
- **It's painting a richer board.** With every CSS animation switched off, v2's tap median drops to v1's level. With the tiles' blurred shadows off it drops by about another 3 ms.
- **Idle cost is the gliding timer bar.** It is a transform animation, which phones run on the GPU compositor; headless Chrome on this machine composites in software, so it shows up as main-thread time here.
- **Choices made.** ui made every tap-path animation compositor-only and removed the blinking caret (below). The gliding bar and the tile shadows were kept, because stepping the bar or flattening the tiles would trade visible quality for a few milliseconds at 4× slowdown.

### Regressions found by the benchmark, and their fixes

| Finding | Evidence | Fix | Owner |
|---|---|---|---|
| Procedural SVG noise texture (`feTurbulence`) re-rasterised on repaints | Tap p50 30.6 → 21.5 ms with it removed (CSS A/B, 3×93 inputs) | Pre-rendered 3–8 kB WebP tiles, pixel-equivalent | ui |
| `backdrop-filter: blur()` on the sticky header | First paint 568 → 464 ms with it removed | Near-opaque solid header | ui |
| Progress row appeared after the puzzle loaded | The word list moved down 77 px, CLS 0.046 | Same-size placeholders from first paint | ui + ux |
| Puzzle requested only after hydration (~880 ms) | Load timeline | Inline boot script requests it at ~300–430 ms | ux |
| next/font metric-adjusted fallbacks (`local()` faces) | Biggest first layout 274 → 172 ms; landing CLS 0.044 → 0.0007 | `adjustFontFallback: false` | ui |
| Infinite caret blink and per-tap animations | Idle main-thread work 27–35 ms/s, vs 10–13 ms/s with animations off (v1: 13 ms/s); tap p50 30.1 vs 23.8 ms with animations off | Static caret; tiles, slots and buttons animate only transform and opacity, and shadow, filter and colour states swap instantly. Result: idle about 20 ms/s, and tap p50 within 0.4 ms of the animations-off variant | ui |

### What did not improve

- **First contentful paint on `/play`: 420 → 580 ms** (phone profile). v2 server-renders a complete board skeleton instead of v1's "Loading game..." spinner, and that first layout is heavier: 172 ms vs 91 ms at 4× CPU, mostly text layout with two web fonts. Lighthouse also counts three render-blocking stylesheets against v1's one, which costs extra round trips on its simulated HTTP/1.1. On an HTTP/2 deployment they share one connection.
  - Time-to-playable, the moment that matters for this game, is 23 % faster (1,207 → 931 ms).
  - Follow-up: lighter first-frame CSS, or one web font on `/play`.
- **Median and p95 tap latency, and idle cost** (see the table above). These are rendering costs of the new visuals in software rendering, not JavaScript. Worth re-checking on a real mid-range Android device before deciding to trade visuals for them.
- **CSS volume grew.** Styles moved out of inline objects and utility soup into component modules, which is easier to maintain. The total is larger, though still ≈20 kB gzipped.

## Architecture decisions: verification

| Decision | Verified by | Result |
|---|---|---|
| AD-1 Dictionary as an in-memory index | puzzle latency, DB statements per puzzle | 46.5 → 1.8 ms, 2 → 0 statements; loads in about 60 ms at boot, about 16 MB heap |
| AD-2 Deterministic, cacheable puzzles | cache headers, play-again latency | `immutable`; play again in about 20 ms with 0 requests |
| AD-3 One engine for client and server | one scoring table in product code; 199 tests | scores matched the rules in every benchmark run |
| AD-4 Server-authoritative rooms | integrity suite | 7 of 7 attacks blocked |
| AD-5 Push instead of polling | propagation latency, traffic | 1,842 → 8 ms median; 60 → 0 lobby requests/min |
| AD-6 Live state in memory, DB only for durable data | DB statements/min in rooms | 366 / 180 / 219 → 0 / 0 / 0 |
| AD-7 Signed cookie identity, guests first-class | impersonation tests, join-flow actions | spoofing blocked; friend joins in 0 actions |
| AD-8 Answers secret, feedback instant | answer-leak test | 0 plaintext answers before results; local hash check gives instant feedback |
| AD-9 Time as a server timestamp | idle renders | commits per second idle 2.07 → 1 (bench); components re-rendered per commit 69 → 1 (ux's DevTools-hook count) |
| AD-10 Per-screen reducer, no global context | commits per action | 3.0 → 1.35 |
| AD-11 Token-driven, CSS-first UI | axe, Lighthouse, CLS, code health | 17 → 0 violations; a11y 100; CLS 0; 13 → 3 visual inline styles |
| AD-12 One schema, strict types, lean deps | build, install, dependency count | type-checked build; flag-free install; 63 → 16 dependencies; one schema in `db/migrations` |

## Method and limits

- **Paired runs.** Every scenario ran on v1 and then v2 back to back (`bench/run-all.sh`) on Windows 11 with an i9-11900F and the system Chrome. Unrelated workloads used about a quarter of the CPU throughout; pairing gives both versions the same conditions.
- **v1's best case.** v1 talked to a local Postgres (PGlite behind a Neon-protocol shim, `bench/v1-db/`) holding the same 172,823-word ENABLE lexicon. Production v1 had 586,914 words in its table (merged from several public dictionaries), 3.4× more rows for its `ORDER BY random()` scans. It also paid no network latency to its database; production Neon adds a round trip to each of v1's queries, which is why the 20 ms row is shown. Both differences make the v1 numbers here optimistic.
- **The shim keeps Neon's HTTP semantics.** Each statement runs on its own, so v1's `BEGIN`/`COMMIT` statements are no-ops, exactly as on Neon.
- **Phone profile.** 390×844, 4× CPU slowdown, 80 ms RTT and 10/3 Mbps (CDP emulation). Lighthouse used its own mobile defaults. Headless Chrome rasterises in software, which exaggerates paint costs relative to a phone GPU.
- **API timing used keep-alive `node:http`.** Node's built-in `fetch` adds about 13 ms per localhost request on this machine.
- **Framework.** v2 runs Next.js 14.2.35 (security patches); v1 runs 14.2.16. Same major version, same React 18.
- **Not covered.** A live Neon database, account sign-up and login end to end (there is no database on this machine; the SQL is tested against PGlite in `npm test`), and multi-instance deployment.

## Follow-ups

1. **Upgrade to Next.js ≥ 15.5.** `npm audit` still lists advisories fixed only there, including RCE on Windows-hosted servers. Until then, don't host production on Windows.
2. **Choose the deployment target.** Single Node host: works as is. Serverless or multi-instance: implement the Redis `RoomStore` and the Pusher/Ably/Redis `RealtimeBus` (interfaces and a guide are in [perf.md](../redesign/perf.md) §4).
3. **First-frame cost on `/play`** (see "What did not improve").
4. **Linting** with `eslint-config-next`, and a leaderboard page once a database is configured.
