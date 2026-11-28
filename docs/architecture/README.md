# Anagrams v2: architecture proposal

| | |
|---|---|
| **Status** | Implemented on branch `redesign/v2` (2026-10-10). Measured results: [RESULTS.md](./RESULTS.md) |
| **Date** | 2026-10-09 |
| **Scope** | Gameplay engine, dictionary, multiplayer, client state, UI architecture, persistence, tooling |
| **Companion docs** | [contracts.md](./contracts.md) (interfaces the workstreams build against), [RESULTS.md](./RESULTS.md) (before/after measurements, written after implementation) |

v1 was assembled step by step. The parts mostly work in isolation, but there's no model of what the game is. Game rules live in four places, the network is polled, the database sits on every keystroke's critical path, and the client is trusted with things only a server should decide. This document starts from what kind of game Anagrams is and derives the architecture from that.

---

## 1. What kind of game this is, and what it requires

Anagrams is a **timed word-finding game**. Each player gets a rack of 5–10 letters (a scrambled base word) and races the clock to spell as many words of 3+ letters as possible. Longer words score more. It's played **solo** and as a **real-time multiplayer race** where everyone gets the same rack and the same window of time.

That shape produces a short list of hard requirements:

| # | Requirement | Why |
|---|---|---|
| R1 | **Input → feedback within one frame** (tap, type, submit) | Players act 1–2 times per second. Any lag reads as "the game is broken". |
| R2 | **Validation is a pure function** of (rack, dictionary) | The full answer set for a rack can be computed once per puzzle, with no per-word I/O. |
| R3 | **One authoritative clock** in multiplayer | A race isn't fair if each client decides when time is up. |
| R4 | **Small, short-lived shared state that must propagate in ~100 ms** | Rooms are ≤8 players and ≤5 minutes. This is a pub/sub problem, not a database problem. |
| R5 | **Integrity**: the server judges and scores; nobody sees answers before the round ends | Otherwise multiplayer is a contest of who opens DevTools first. |
| R6 | **Mobile-first and resilient**: one-handed play, small screens, flaky networks | A dropped connection or app switch must not cost you the round. |
| R7 | **Zero-friction start**: solo play and invite links work without an account | Every signup wall before the first round loses players. |

---

## 2. Where v1 stands today

Every item was verified by reading the code at commit `f77e3be`. Measured numbers (bundle sizes, latencies, request rates) are in [RESULTS.md](./RESULTS.md).

### 2.1 Structural problems

| Area | v1 behaviour | Evidence | Consequence |
|---|---|---|---|
| Dictionary | Words live in Postgres. Every solo puzzle makes **two sequential client→server→DB round trips**: `random-word` (`ORDER BY random()` over the whole table), then `possible-words`, which builds every letter combination client-side and sends up to **968 SQL parameters** for a 10-letter rack. | `app/api/random-word/route.ts:15`, `lib/word-service.ts:1203-1251`, `lib/game-context.tsx:115-188` | Slow start, cost scales with the DB, and the game is unplayable when the DB is down (the fallback is the single word "anagram"). Breaks R1/R2. |
| Real-time | **HTTP polling.** The lobby polls every 1 s. In-game, the board polls the same endpoint every 5 s **and** `useMultiplayer` polls it again every 3 s. Each poll runs 3 queries plus a possible write, on a fresh `neon()` client per request. | `app/play/multiplayer/[gameId]/lobby/page.tsx:214-217`, `components/game-board.tsx:441-446`, `lib/use-multiplayer.tsx:98`, `app/api/games/[id]/lobby/route.ts` | Opponent scores arrive 0–3 s late, and request volume grows with players × time. Breaks R4. |
| Authority | The server trusts the client. `/lobby` sends the **full `valid_words` list** to every player. `/update-score` adds points for **any string, with no dictionary or duplicate check**, so replaying one request adds points forever. `userId` is read from the request body everywhere. `PATCH /settings` has no authorization check at all. | `app/api/games/[id]/lobby/route.ts:77-83`, `app/api/games/[id]/update-score/route.ts`, `app/api/games/[id]/settings/route.ts:168-178` | Anyone can see every answer, inflate any score, or act as any user (start games, kick players). Breaks R5. |
| Rules | **Three scoring rules**: the client table (100/300/1200/2000/+400), a copy in `update-score`, and `length * 10` in `submit-word`. | `lib/game-context.tsx:203`, `app/api/games/[id]/submit-word/route.ts:97` | The score depends on which endpoint ran. |
| Transactions | `` sql`BEGIN` `` … `` sql`COMMIT` `` over Neon's **HTTP** driver. Each statement is its own HTTP request and its own transaction, so these are no-ops. | `app/api/games/create/route.ts:25`, `app/api/games/[id]/leave/route.ts:25` | Join/leave/host-transfer races aren't protected. |
| Time | A `setInterval` is torn down and recreated **every second** (the effect depends on `timeLeft`). The 1,425-line `GameBoard` re-renders each tick, and `GameProvider` wraps the **entire app**, so every page re-renders on every tick. Multiplayer time is computed from each client's own clock against `started_at`. | `components/game-board.tsx:936-945`, `app/layout.tsx`, `components/game-board.tsx:352-359` | Wasted renders, timer drift, and unfair rounds under clock skew. Breaks R1/R3. |
| Client state | About 20 `useState`s and 15 effects in one component. Stale closures: `addToScore` reads `gameState.score` from its closure, so two words in one tick lose points. `window[...]` globals deduplicate effects, and `localStorage` is used as a state channel between renders. | `lib/game-context.tsx:211-223`, `components/game-board.tsx:294-299` | Hard to reason about. Bugs below come from here. |
| Schema | Four schemas disagree: `prisma/schema.prisma` (Prisma isn't even a dependency), `scripts/create-tables.sql`, `scripts/setup-multiplayer-tables.js`, `scripts/supabase-setup.sql`. Columns the code needs (`valid_words`, `canonical_form`, `game_submissions`) exist only via one-off scripts. | `prisma/`, `scripts/` | Nobody can rebuild the database from the repo. |
| Auth | The session token is stored in `localStorage` (readable by any XSS) and validated via a POST body. Multiplayer requires an account. | `lib/auth-context.tsx:189` | Security risk, plus a signup wall before playing with a friend (breaks R7). |
| Tooling | `ignoreBuildErrors` and `ignoreDuringBuilds` are on. A fresh `npm install` **fails** (peer conflict between unused `react-day-picker` and `date-fns@4`; it needs `--legacy-peer-deps`). About 30 unused UI components and dependencies, 40 one-off debug scripts, and every SQL query plus its raw result logged in production. | `next.config.mjs`, `package.json`, `lib/db.ts:47-49` | Slow builds, noisy logs, and type errors that ship. |
| Bundle | 176–196 kB First Load JS on every page. The landing page is a client component that shows a spinner until an auth request finishes. | `bench/results/v1-build-routes.txt`, `components/landing-page.tsx:84-95` | Slow first paint on phones. |

### 2.2 Bugs found during the review

1. **"Not ready" marks you ready.** The lobby POSTs `{ready:false}`, and the route sets `ready = true` unconditionally (`app/api/games/[id]/ready/route.ts:24`, `lobby/page.tsx:314`).
2. **Opponents' words are broadcast mid-round.** `useMultiplayer` toasts "X found a word! *word*" to everyone, which leaks answers (`lib/use-multiplayer.tsx:137-147`).
3. **Slot count comes from settings, not the puzzle.** A 7-letter rack shows 6 slots (`components/game-board.tsx:1227`). It's visible in `docs/redesign/shots/v1/play-mobile.png`.
4. **`update-score` inserts into `game_submissions` without `username`.** That column is `NOT NULL` in the repo's own schema script, so the call returns 500 *after* the score was already incremented (`update-score/route.ts`, `scripts/create-game-submissions-table.js`).
5. **Switching apps for 10 s on a phone kicks you out of the game.** A `visibilitychange` timer sends a leave beacon (`components/game-board.tsx:154-168`).
6. **The dictionary endpoint fabricates definitions**, such as "A cat is a common English word.", with a random part of speech (`app/api/dictionary/route.ts:22`).
7. **`/anagrams` passes a `mode` prop that `GameBoard` doesn't accept.** This is a dead route that type-checking would have caught (`app/anagrams/page.tsx`).

---

## 3. Target architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["UI components<br/>components/game · components/ui"] --> Screens["Screens<br/>components/screens"]
    Screens --> Hooks["Client game layer<br/>lib/game/client"]
    Hooks --> EngineC["Pure engine<br/>lib/game/core"]
  end

  Hooks -- "GET /api/puzzle (immutable, cacheable)" --> API
  Hooks -- "POST /api/rooms/:code/actions (intents)" --> API
  API -. "SSE /api/rooms/:code/events (snapshots)" .-> Hooks

  subgraph Server["Next.js server (Node runtime)"]
    API["Route handlers<br/>app/api"] --> Puzzles["Puzzle service"]
    API --> Rooms["Room service<br/>state machine + timers"]
    Rooms --> EngineS["Pure engine<br/>lib/game/core"]
    Puzzles --> Dict["Dictionary index<br/>in memory"]
    Rooms --> Bus["Realtime bus<br/>memory | Pusher/Ably/Redis"]
    Rooms --> Store["Room store<br/>memory | Redis"]
    API --> Identity["Identity<br/>signed httpOnly cookie"]
    API -. "off the hot path" .-> DB[("Postgres (optional)<br/>accounts · results · leaderboard")]
  end
```

Six layers, each depending only on the ones beneath it:

1. **Engine (`lib/game/core`)**: pure TypeScript with no React, Next or I/O. Scoring, rack arithmetic, seeded RNG, puzzle generation, word judging, answer hashing and the anagram solver. The client and server run the **same code**.
2. **Dictionary (`data/dictionary` → `lib/server/dictionary`)**: a build-time artifact loaded once per process into an anagram index.
3. **Server services (`lib/server`)**: puzzles, rooms (an authoritative state machine with server timers), identity, and optional persistence.
4. **Transport (`app/api`)**: HTTP for commands, Server-Sent Events for room state, and cacheable GETs for static data.
5. **Client game layer (`lib/game/client`)**: a reducer over the engine for the local round, plus hooks for solo and room modes and server-clock sync. There's no app-wide game context.
6. **UI (`components/ui`, `components/game`, `components/screens`)**: design tokens, presentational components and screens. Server Components are used wherever nothing is interactive.

---

## 4. Architecture decisions

Each decision lists what verifies it. The numbers are reported in [RESULTS.md](./RESULTS.md).

### AD-1: The dictionary is a build artifact with an in-memory anagram index, not database rows
- **Decision.** A vetted word list is compiled at build time into `data/dictionary/` and loaded once per server process into `Map<sortedLetters, words[]>`. Solving a rack enumerates the rack's unique sub-multisets (≤1,024 for 10 letters) and looks each one up.
- **Why.** A prototype against ENABLE (125,447 words of 3–10 letters) builds the index in **~250 ms** at **~35 MB** heap, and solves racks with a median of **0.005 ms** (5 letters) to **0.18 ms** (10 letters), p99 ≤ 0.62 ms. v1 needs two network round trips plus a 968-parameter SQL query for the same answer.
- **Lexicon.** The game accepts **438,355 words**: ENABLE (public domain) ∪ English Wiktionary (via kaikki.org) ∪ Nigerian Pidgin lemmas from Wiktionary.
  - Removed: slurs (Wiktionary labels plus two blocklists), and Wiktionary words that are only misspellings, only abbreviations or only obsolete.
  - Accepted words come in two tiers. **Counted** words (22,732) set the puzzle's total and its "missed" list: common English, words Wiktionary labels "Nigeria", and `extra-words.txt`. **Bonus** words score but never count as missed, so a 10-letter rack doesn't list 400 words nobody knows.
  - **Base words** are drawn only from the common-word subset, so players recognise the target word. v1 picked from the entire table, obscure words included.
  - Definitions for 99.3% of accepted words are bundled from Wiktionary (CC BY-SA 4.0), so the definition sheet works offline and never shows a placeholder.
  - Details are in `data/dictionary/README.md`.
- **Consequences.** The game runs with **no database at all**. Cold start costs about 250 ms for ENABLE alone, and **~630 ms** for the full 438k-word pool (`/api/health` → `dictionary.loadMs`, production build). It's paid once per process; a precomputed index can remove it on serverless.
- **Verified by:** puzzle latency (server timing, p50/p95), DB queries per puzzle, and time-to-playable on `/play`.

### AD-2: Puzzles are deterministic, seeded and quality-gated
- **Decision.** `createPuzzle(length, seed)` is a pure function, and `id = "length:seed"`. The client picks a random seed and requests `GET /api/puzzle?length=7&seed=k3j9x2`, which is **immutable and cacheable forever**. Base words must clear a minimum answer count per length, so there are no 4-answer racks.
- **Consequences.** "Play again" is instant because the next puzzle is **prefetched** during the current round. Multiplayer rounds, a daily challenge (`seed = daily-YYYY-MM-DD`) and shareable puzzles all come for free. Replays are reproducible for debugging.
- **Verified by:** "Play again" latency, cache headers, and the answer-count distribution per length.

### AD-3: One pure engine is shared by client and server
- **Decision.** `judge(word, ctx) → SubmitOutcome`, `scoreWord(len)`, rack arithmetic and the answer hash live in `lib/game/core`. Both sides import them.
- **Consequences.** One scoring table instead of three. The client predicts exactly what the server will decide, which enables optimistic UI. The engine is unit-tested without a browser.
- **Verified by:** unit-test coverage of the engine; zero duplicated rule code (grep).

### AD-4: Rooms are server-authoritative with an explicit state machine
- **Decision.** `lobby → countdown (3 s) → playing (until endsAt) → results → lobby (rematch)`. Only the server changes phase, and it does so on **its own timers**. Clients send *intents* (`ready`, `start`, `submit`, `settings`, `kick`, `leave`, `rematch`) that the server validates for identity, host rights, phase, rate limits and the word itself.
- **Consequences.** Fair rounds and no cheating through the API. Late submissions are judged against server time, with a 300 ms network grace. Host transfer and disconnects follow defined rules (see [contracts.md](./contracts.md#room-state-machine)).
- **Verified by:** integrity tests (replay, non-word, impersonation, answer-leak) passing on v2 and failing on v1.

### AD-5: Push instead of polling (SSE snapshots plus HTTP intents)
- **Decision.** Each client opens one `EventSource` to `GET /api/rooms/:code/events`. The server pushes a **versioned, personalised snapshot** (≈1 KB) whenever the room changes, plus a 15 s heartbeat. Commands go over plain `POST`, which is easy to retry, rate-limit and authorise. Fan-out goes through a `RealtimeBus` interface: the in-memory implementation by default, with Pusher, Ably or Redis pub/sub for multi-instance or serverless deployments.
- **Why SSE instead of WebSockets.** Traffic is mostly server→client, SSE works through Next.js route handlers with no custom server, it reconnects automatically and passes through HTTP proxies.
- **Verified by:** opponent-score propagation latency (A submits, B's screen updates), and requests and bytes per client per minute in lobby and in game.

### AD-6: Live room state stays in memory; Postgres is for durable data
- **Decision.** Rooms live in a `RoomStore`: in memory by default, with a Redis adapter for multi-instance. Postgres stores only durable entities (accounts, sessions, round results, leaderboards), written **once per round end**, asynchronously and off the hot path.
- **Consequences.** No DB queries while playing. A server restart drops in-flight rooms. That's acceptable for rounds of 5 minutes or less, and avoidable with the Redis adapter.
- **Verified by:** DB queries per minute during a multiplayer round (v1 vs v2).

### AD-7: Identity comes from a signed httpOnly cookie, and guests are first-class
- **Decision.** The first request receives a signed guest cookie (`HMAC(SESSION_SECRET)`) and a friendly editable name. Accounts are optional upgrades, and their session token moves from `localStorage` to an httpOnly cookie. **The server never reads a user id from a request body.**
- **Consequences.** An invite link works for someone who has never visited, satisfying R7, and impersonation is impossible.
- **Verified by:** clicks and fields needed to join a friend's game; the impersonation test.

### AD-8: Answers stay secret, and feedback stays instant
- **Decision.** Multiplayer clients receive `check = { salt, hashes[], bonusHashes[] }` per round (`fnv1a32(salt + word)`), so they can show "valid / not a word" **instantly**. The server still judges every submission and owns the score. Plaintext answers are sent only in `results`. Solo puzzles ship plaintext answers (there are no stakes), but `POST /api/solo/results` re-validates words before anything is persisted.
- **Trade-off.** A determined cheater with a dictionary can solve any rack whether or not hashes exist, so hashes leak nothing beyond what an external solver already gives them. They remove the trivial "read the answers in the Network tab" attack and keep feedback within one frame.
- **Verified by:** grep of multiplayer network payloads for plaintext answers (v1: yes, v2: no); input→feedback latency in multiplayer.

### AD-9: Time is a server timestamp, not a counter
- **Decision.** Rounds carry `startsAt` and `endsAt` in server time. The client estimates `clockOffset` from `serverNow` in snapshots and responses (keeping the minimum-RTT sample), and renders `remaining = endsAt − (Date.now() + offset)`. A self-contained `<RoundTimer>` ticks on its own, so **only the timer re-renders**. Solo uses the same model locally and auto-pauses when the tab is hidden.
- **Verified by:** React commits per second while idle in a round (v1: the whole tree every second).

### AD-10: Client state lives in a per-screen reducer
- **Decision.** The local round is `useReducer(roundReducer)` over engine functions. Actions are `select`, `unselect`, `backspace`, `clear`, `shuffle`, `submit` and `serverOutcome`. Keyboard and pointer are **input adapters** dispatching the same actions. `GameProvider` is removed from the root layout, and providers are scoped to the routes that need them.
- **Consequences.** No stale closures, no `window` globals, no `localStorage` as a state channel. Behaviour is deterministic and testable as reducer unit tests.
- **Verified by:** reducer tests; commits per action; input latency (Event Timing API, an INP proxy).

### AD-11: The UI is token-driven, CSS-first and server-rendered where possible
- **Decision.** Design tokens are CSS variables (colour, type scale, spacing, radii, elevation, motion). **Tile sizing is pure CSS** (`clamp()`, container queries), with no JavaScript measuring widths on resize. Motion is CSS transitions and keyframes with `prefers-reduced-motion` fallbacks, and framer-motion is kept only where it clearly pays for itself. Static pages (landing, rules) are Server Components. Tiles and slots are real `<button>`s, and feedback is announced through `aria-live`.
- **Identity.** The casino felt and wooden tile identity from the README stays, rebuilt as a consistent token system rather than inline styles and `!important` overrides.
- **Verified by:** First Load JS per route, CLS, Lighthouse performance and accessibility, axe violations, and before/after screenshots.

### AD-12: One schema, real transactions, strict types
- **Decision.** `db/migrations/*.sql` is the single source of truth (replacing Prisma, the SQL files and the setup scripts). Multi-statement writes use Neon's `transaction()` or a pooled client. TypeScript errors fail the build. Logging goes through a leveled logger, with no query or result dumps.
- **Verified by:** a clean `npm install` with no flags, `next build` with type checking on, and the dependency count.

---

## 5. Module layout (target)

```
app/
  page.tsx                         landing (Server Component)                    [ux composes, ui styles]
  play/page.tsx                    solo                                          [ux]
  play/multiplayer/page.tsx        multiplayer hub: create / join / browse        [ux]
  play/multiplayer/[code]/page.tsx room (lobby → countdown → playing → results)   [ux]
  api/puzzle/route.ts              GET seeded solo puzzle (immutable)            [perf]
  api/solo/results/route.ts        POST re-validated solo result                 [perf]
  api/me/route.ts                  GET/PATCH identity (guest cookie)             [perf]
  api/rooms/...                    create, list, join, snapshot, actions, events [perf]
  api/words/[word]/route.ts        definition (honest "none" when unknown)       [perf]
  api/auth/...                     accounts via httpOnly cookie                  [perf]
components/
  ui/                              primitives (button, dialog, ...) — pruned     [ui]
  game/                            presentational: Tile, Rack, EntrySlots, RoundTimer,
                                   ScoreBadge, WordProgress, FoundWords, FeedbackBanner,
                                   PlayerList, Countdown, ResultsSummary          [ui]
  layout/                          AppShell, Navbar                               [ui]
  screens/                         SoloGameScreen, RoomScreen, HubScreen, ...     [ux]
lib/
  game/types.ts, protocol.ts, testids.ts      shared contracts                    [architect]
  game/core/                       pure engine                                   [perf]
  game/client/                     reducer, hooks, clock sync, sound, prefs      [ux]
  server/                          dictionary, puzzles, rooms, realtime, identity, db, log [perf]
data/dictionary/                   generated word lists + sources + licences      [perf]
db/migrations/                     the only schema                               [perf]
bench/                             benchmark + e2e harness (Playwright)          [architect]
docs/architecture/                 this document, contracts, results             [architect]
```

---

## 6. Key flows

### Solo
1. Landing (static HTML) → **Play**. No auth request blocks rendering.
2. The client picks a seed, then `GET /api/puzzle?length=6&seed=…` (≈2–5 kB, cacheable) returns `{letters, answers, totals}`.
3. The whole round runs locally: the reducer judges every word in microseconds and the timer re-renders only itself.
4. Meanwhile the next puzzle is prefetched.
5. Results show score, found words, and **missed words** grouped by length, with definitions on demand. `POST /api/solo/results` re-scores on the server and persists if a database is configured.
6. **Play again** is instant because the prefetched puzzle is used.

### Multiplayer
```mermaid
sequenceDiagram
  participant A as Player A (host)
  participant S as Server (room service)
  participant B as Player B
  A->>S: POST /api/rooms {settings}
  S-->>A: snapshot (phase=lobby, code=K7QMX)
  A-->>B: shares /play/multiplayer/K7QMX
  B->>S: POST /api/rooms/K7QMX/join (guest cookie issued automatically)
  A->>S: GET /events (SSE)
  B->>S: GET /events (SSE)
  S-->>A: snapshot v3 (B joined)
  S-->>B: snapshot v3
  B->>S: POST actions {ready:true}
  A->>S: POST actions {start}
  S-->>A: snapshot (countdown, startsAt, endsAt, letters, check)
  S-->>B: snapshot (countdown, ...)
  Note over S: server timer → playing at startsAt
  B->>S: POST actions {submit:"stone"}
  Note over B: hash check → instant "valid +1200" (optimistic)
  S-->>B: {ok, outcome: valid, points: 1200}
  S-->>A: snapshot (B: score 1200, 1 word)
  Note over S: server timer → results at endsAt
  S-->>A: snapshot (results: ranking + all answers)
  S-->>B: snapshot (results)
```

---

## 7. Failure modes and edge cases

| Situation | Behaviour |
|---|---|
| Network blip / app switch | `EventSource` reconnects. The first message is always a full snapshot, and `myWords` restores the board. The player stays in the room (marked `connected:false`) with **no 10-second kick**. |
| Lobby player gone for good | Removed after a 30 s disconnect grace. If they were host, the earliest-joined connected player becomes host. |
| Submission arrives late | Judged against server time with a 300 ms grace. After that it's rejected with `round-over`. |
| Server restart | In-memory rooms are lost and clients see "room closed" with a way back to the hub. Use the Redis store if that matters. |
| Serverless or multi-instance deploy | The in-memory bus can't fan out across instances. Configure the Pusher/Ably/Redis `RealtimeBus` and the Redis `RoomStore`. |
| No `DATABASE_URL` | All gameplay works. Accounts and leaderboard are reported as disabled through `/api/me` features, and the UI hides them. |
| Duplicate tab | Two event streams count as one connected player. Intents are idempotent where possible (`ready`, `submit` of an already-found word → `duplicate`). |

---

## 8. Implementation plan

| Phase | Content | Status |
|---|---|---|
| 0 | Analysis, baseline measurements, contracts, harness | done |
| 1 | Engine, dictionary and puzzle API; new solo board (in parallel: design tokens and components) | done |
| 2 | Room service, SSE, lobby/round/results screens; delete polling endpoints | done |
| 3 | Identity cookies, accounts migration, persistence and schema; cleanup of dependencies, scripts and config strictness | done |
| 4 | Measure v1 vs v2 on the same machine and publish [RESULTS.md](./RESULTS.md) | done |

**Compatibility.** Old room URLs (`/play/multiplayer/[id]/lobby`) redirect to the new room route. Live v1 games are ephemeral, so nothing needs migrating. The v1 `scores` table can be kept read-only for historical leaderboards.

### Workstreams

Three agents work in parallel against the contracts. File ownership is exclusive, and anything shared goes through [contracts.md](./contracts.md).

| Workstream | Owns | Priority goals |
|---|---|---|
| **perf** (performance and platform) | `lib/game/core`, `lib/server`, `app/api`, `data`, `db`, `scripts`, `next.config.mjs`, `package.json`, `tsconfig.json`, tests config | P0: engine, dictionary, puzzle API, room service plus SSE. P1: identity, accounts on cookies, persistence, schema. P2: dependency and config cleanup, strict build |
| **ux** (experience and interaction) | `lib/game/client`, `components/screens`, `components/auth`, `app/**/page.tsx` and layouts, routing, copy | P0: solo and multiplayer flows on the new hooks, keyboard and pointer model, feedback, reconnect states. P1: guest naming, results with missed words, definitions. P2: daily puzzle, haptics |
| **ui** (visual design system) | `app/globals.css`, `tailwind.config.ts`, fonts, `components/ui`, `components/game`, `components/layout`, `public` | P0: tokens, Tile/Rack/EntrySlots/Timer/Score/Feedback/PlayerList, responsive board with CSS-only sizing. P1: landing, hub, lobby and results visuals, motion system. P2: icons, OG image, empty states |

---

## 9. How each improvement is measured

The harness in [`bench/`](../../bench) drives the frozen v1 build and the v2 build on the same machine with the system Chrome. v1 runs against a local Postgres (PGlite behind a Neon-protocol shim, loaded with the same lexicon), so its numbers are a **best case**: no network latency to the database.

| Metric | Scenario | Decisions | Workstream |
|---|---|---|---|
| First Load JS per route | `next build` output | AD-11, AD-12 | perf, ui |
| Time to playable `/play` (cold, 4× CPU throttle) | Navigate until rack tiles are enabled | AD-1, AD-2, AD-11 | perf |
| Puzzle latency and DB queries per puzzle | API timing, 50 runs | AD-1, AD-2 | perf |
| React commits per second while idle in a round | DevTools hook counter | AD-9, AD-10 | perf, ux |
| Input → next paint (p50/p95) | Event Timing API over scripted taps and submits | AD-3, AD-10 | ux, perf |
| Opponent score propagation (p50/p95) | Two browsers; A submits, B's DOM updates | AD-4, AD-5 | perf |
| Requests, bytes and DB queries per client-minute | Lobby idle and in-round | AD-5, AD-6 | perf |
| Integrity checks (answer leak, replay, non-word, impersonation) | Scripted API attacks | AD-4, AD-7, AD-8 | perf |
| Lighthouse (performance, accessibility, best practices) | `/`, `/play` mobile | AD-11 | ui, ux |
| axe-core violations | `/`, `/play`, hub, room | AD-11 | ux, ui |
| Clicks/fields to start solo; to get a friend into a room | Scripted flows | AD-7, AD-2 | ux |
| Keyboard-only round completion | Scripted flow | AD-10, AD-11 | ux |
| Before/after screenshots, mobile and desktop | Every screen | AD-11 | ui |

---

## 10. Assumptions and open questions for the owner

1. **Deployment target.** The defaults (in-memory bus and store) suit a single long-running Node host (`next start`, Docker, Railway, Fly, Render). **On Vercel serverless, configure the Pusher/Ably bus and the Redis store.** The interfaces are in place for this.
2. **Scoring rules are unchanged** from v1's client table. No rule changes were made without asking.
3. **Visual identity** (casino felt plus wooden tiles) is kept and refined, not replaced.
4. **Accounts stay optional.** Guests can do everything except appear on the persistent leaderboard.
5. **Lexicon licences:** ENABLE (public domain); `popular.txt` (derived from Wiktionary frequency lists, CC BY-SA) is used only to choose base words; the LDNOOBW blocklist is CC BY 4.0. Attribution goes in `data/dictionary/README.md`.
