# perf workstream notes: performance & platform

Owner: **perf** (engine, dictionary, server, API, realtime, persistence, build config, deps). This page lists what changed, why (mapped to the architecture decisions in [`docs/architecture/README.md`](../architecture/README.md)), the evidence, the known gaps, and what the final v1-vs-v2 benchmark should exercise.

All numbers come from this machine (Windows 11, Node 22.23, `next build` + `next start` on `localhost:3101`, client and server on the same host) unless marked *dev*.

---

## 1. What was delivered

| Area | Files | Decisions |
|---|---|---|
| Pure engine | `lib/game/core/{rack,rng,hash,judge,solver,puzzle}.ts` (+ the existing `scoring.ts`) | AD-2, AD-3, AD-8 |
| Dictionary | `data/dictionary/{index.txt,base-words.json,manifest.json,README.md,sources/}`, `scripts/build-dictionary.mjs`, `lib/server/dictionary.ts`, `instrumentation.ts` | AD-1 |
| Puzzles & solo | `lib/server/puzzles.ts`, `app/api/puzzle`, `app/api/solo/results` | AD-2, AD-3, AD-8 |
| Definitions | `lib/server/definitions.ts`, `app/api/words/[word]` | v1 bug 6 |
| Identity | `lib/server/{identity,names,features}.ts`, `app/api/me` | AD-7 |
| Rooms + realtime | `lib/server/rooms/{types,settings,machine,store,service,registry}.ts`, `lib/server/realtime.ts`, `app/api/rooms/**` | AD-4, AD-5, AD-6, AD-8, AD-9 |
| Persistence & accounts | `db/migrations/001_init.sql`, `lib/server/{db,migrations,results,accounts,auth-routes}.ts`, `scripts/db-migrate.mjs`, `app/api/auth/{signup,login,logout}`, `app/api/leaderboard` | AD-6, AD-7, AD-12 |
| Platform | `lib/server/{log,http,lru,route-helpers}.ts`, `app/api/health`, `next.config.mjs`, `tsconfig.json`, `package.json` + lockfile, `vitest.config.mts` | AD-12 |
| Tooling & measurement | `scripts/{e2e-rooms,load-rooms,bench-api}.mjs`, `scripts/lib/{register-ts,ts-resolve-hooks,http-client}.mjs`, `lib/server/testing/pglite-sql.ts` | n/a |

**Removed (v1, P1-b):** all 34 v1 files under `app/api/` (games/*, polling lobby, update-score, random-word, possible-words, populate/seed dictionary, debug, socket, test, health, the 6 auth routes). Also removed:

- `lib/{db.ts,db.js,word-service.ts,game-service.ts,seed-words.ts,auth-service.ts,user-service.ts,database.types.ts,audio-generator.ts,utils.ts}`
- all 37 files in `scripts/` (debug and fix scripts, 3 conflicting schema files)
- `prisma/`, the root `test-*.js/ts`, `check-public-status.js`, `pnpm-lock.yaml` and `components.json`

### Engine (AD-3)
- **One rule implementation.** `judge()` checks round-over → too-short → not-in-rack → duplicate → not-a-word. The client reducer (optimistic feedback), the room service (authority) and `POST /api/solo/results` (re-validation) all call it, and `scoreWord` is the only points table in application code. Copies remain only in mock data: ui's dev gallery (`app/dev/gallery`, asked to switch to `scoreWord`) and main's bench scenarios (`bench/`).
- **Rack arithmetic is multiset-correct** (`canSpell`), so "letter" on a rack with one `l` rejects "teller".
- **Deterministic randomness.** `seedFrom` (FNV-1a + murmur finaliser) and `mulberry32` are pinned by golden-value tests, so a seed means the same puzzle on every machine.
- **Solver.** It enumerates unique sub-multisets of the rack (≤1,024 for 10 distinct letters, pruned below 3 letters) and looks each one up in the signature index. It's tested against a brute-force scan.
- **Puzzle generation is pure:** `generatePuzzle(length, seed, source)`. The rack never reads as the base word *or any other full-length answer*, so it can't give away the pangram.

### Dictionary (AD-1)
- **Build-time artifact, no database.** `npm run build:dict` turns ENABLE + `popular.txt` + the LDNOOBW blocklist into the files below. Rules, licences and attribution are in [`data/dictionary/README.md`](../../data/dictionary/README.md).
  - `index.txt`: 2.0 MB, one line per anagram signature.
  - `base-words.json`: 183 kB.
  - `manifest.json`: version hash `63dcc6c664e7`, counts, gate thresholds and the measured distribution.
- **Answers:** 125,222 words of 3–10 letters across 109,442 signatures. 225 blocklisted words and their explicit inflections are excluded. A naive suffix match would also have removed butter, cumin, spicy and titer, so those stems are allow-listed.
- **Base words** are common words that pass the quality gate (min ≈ p10, max ≈ p99 answers per rack):

  | Rack length | 5 | 6 | 7 | 8 | 9 | 10 |
  |---|---|---|---|---|---|---|
  | Base words | 2,789 | 3,668 | 3,859 | 3,461 | 2,598 | 1,838 |
  | Minimum answers | 6 | 14 | 25 | 40 | 70 | 100 |
- **Runtime:** a lazy singleton on `globalThis`, so Next dev's per-route bundles share one copy. Paths are `process.cwd()`-relative. `instrumentation.ts` preloads it when the server boots.
- **Deploy tracing:** `outputFileTracingIncludes` ships exactly the three runtime artifacts with every API route; the `.nft.json` trace lists only `index.txt`, `base-words.json` and `manifest.json`.
  - The runtime path is built so Next's tracer can't resolve it statically. When it could, the tracer shipped the whole folder, including the 2 MB of sources.
  - `outputFileTracingExcludes` is a second safety net. Next 14.2.16 matches exclude globs against backslash paths on Windows, so they only take effect when building on POSIX.

### Puzzle & solo API (AD-2, AD-8)
- **`GET /api/puzzle`** returns `Cache-Control: public, max-age=31536000, immutable` and `Server-Timing: dict;dur=…, gen;dur=…, total;dur=…`. An LRU of 500 puzzles keeps each serialised body, so a repeat request costs about 10 µs.
  - `?daily=1` returns `daily-YYYY-MM-DD`, cached until UTC midnight.
  - Bad input gets 400 `invalid`.
- **`POST /api/solo/results`** rebuilds the puzzle from its id and re-judges every word: the client's score is never read. It persists, and returns `personalBest` plus `newPersonalBest`, only for accounts when a DB is configured.
- **`GET /api/words/:word`** tries the DB cache, then dictionaryapi.dev (1.5 s timeout, LRU, concurrent lookups for the same word shared), then an honest `{entries: [], source: 'none'}`. It looks up only words that are in the game dictionary, so it isn't an open proxy. Results are cached 1 day; transient failures 5 min.

### Identity (AD-7)
- **The cookie.** It's called `anagrams_id`: base64url(JSON) + HMAC-SHA256(`SESSION_SECRET`), `HttpOnly; SameSite=Lax; Path=/`, plus `Secure` behind https. Verifying it needs no DB, so gameplay routes never touch Postgres.
- **Missing secret.** Without `SESSION_SECRET`, a per-process random secret is used and one warning is logged.
- **Guests are automatic.** They get an id `g_…` and a friendly name ("Clever Fox"). `POST /api/rooms` and `/join` issue the cookie too, so an invite link works on a first visit.
- **No user id is ever read from a request body.** The e2e test checks this with a forged body `playerId` and with a tampered cookie.

### Rooms and realtime (AD-4, AD-5, AD-6, AD-8, AD-9)
- **The state machine is pure** (`machine.ts`) over JSON-serialisable state. Phase changes are derived from timestamps by `advance(room, now)`, and timers only decide *when* to call it. That makes it testable without timers and safe to rerun.
- **Implemented as specified in contracts.md §4:**
  - countdown of 3 s, then playing, then results at `endsAt + 300 ms`, so late-but-valid words are in before results are computed;
  - host-only intents, readiness, and a rate limit of 10 submits/s per player;
  - host hand-over, a 30 s disconnect grace in the lobby (seats are kept in countdown, playing and results), spectators for mid-round joins, and rematch;
  - idle cleanup: 30 min with nobody connected, or 2 h without activity;
  - salted answer hashes (sorted, so their order leaks nothing); plaintext answers appear only in `results`.
- **Snapshots are personalised** (`meId`, `myWords`) and versioned. Each stream sends one only when the version grew, coalesced per microtask with a synchronous check-and-set, so the same version can never go out twice. There's a 15 s `ping` and `retry: 1500`. Presence comes from open streams.
- **The SSE stream is gzip-encoded** when the client accepts it (browsers' EventSource does), with a sync flush per event. Consecutive snapshots are about 95 % identical, so the wire cost drops 43×. Chrome was verified to consume it incrementally; `SSE_GZIP=0` turns it off.
- **`RoomStore` and `RealtimeBus`** are interfaces with in-memory implementations, held as `globalThis` singletons (see §4 for scaling). In dev the service is rebuilt around the same store and bus when its code changes, so a stale instance never survives HMR.

### Persistence & accounts (AD-6, AD-12)
- **One schema: `db/migrations/001_init.sql`.**
  - `users`, `sessions` and `user_preferences` are created if missing, with **v1-compatible columns**, so an existing v1 database upgrades in place and v1 accounts keep logging in (tested).
  - The new tables are `solo_results`, `round_results` and `word_definitions`, plus a `leaderboard` view.
  - v1-only tables are left untouched.
- **`npm run db:migrate`** applies each migration and its bookkeeping row in **one real transaction** (`sql.transaction([...])`).
- **Multi-statement writes use real transactions.** Signup (user + preferences + session), login (session + last login + expired-session cleanup), solo result (best-so-far read + insert) and round results all go through `sql.transaction([...])`. v1's `` sql`BEGIN` `` over HTTP was a no-op.
- **Accounts are an optional upgrade.**
  - bcryptjs at cost 12, with a dummy hash compare so unknown and known emails take the same time.
  - The session id is carried inside the signed cookie. `GET /api/me` re-validates it at most once per minute; logout deletes it.
  - Without a DB, the auth routes answer 503 `accounts-disabled` and the leaderboard 503 `leaderboard-disabled`.
- **Nothing on a gameplay path touches the DB.** Rounds are persisted once, at round end, fire-and-forget, and only when an account took part.

### Build hygiene (AD-12)
- **`npm install` works with no flags.** Direct dependencies went from 57 + 6 dev to 7 + 9 dev, and installed packages from ~300 to 226. The 226 include the dev-only vitest and PGlite.
- **What was removed:** 27 `@radix-ui/*`, framer-motion, next-themes, sonner, vaul, cmdk, embla, recharts, react-day-picker/date-fns (the peer conflict), input-otp, react-hook-form, zod, tailwind-merge, cva, uuid, node-fetch, dotenv and others. Each had zero imports, verified by grep and confirmed with ux and ui.
- **Strict build.** `typescript.ignoreBuildErrors: false`, `tsc --noEmit` is clean for the whole tree, and `NEXT_DIST_DIR=.next-perf next build` passes with type checking.
- **Logging.** `lib/server/log.ts` is leveled (`LOG_LEVEL`, default `warn` in production) and never dumps SQL or payloads. The only info line is the one-time dictionary load.

---

## 2. Evidence

### Dictionary

| Metric | Value |
|---|---|
| `npm run build:dict` (sources → artifacts, including solving every base-word candidate) | **1.7 s** |
| Runtime load (`index.txt` → `Map`, 109k keys) | **64–95 ms** (preloaded at boot, off the first request) |
| Extra heap for the index | **~16 MB** |
| Format choice | "signature + words" lines load in ~90 ms, against 170–245 ms for a plain word list that has to sort every word |

### HTTP API (production build, localhost, `node:http` keep-alive client, `npm run bench:api`, N = 200)

| Endpoint | Server time (Server-Timing) | Round trip |
|---|---|---|
| `GET /api/puzzle`, fresh seed (miss, lengths 5–10) | gen p50 **0.09 ms**, p95 **0.33 ms**; total p50 0.10 / p95 0.34 ms | p50 **1.09 ms**, p95 1.60 ms |
| `GET /api/puzzle`, repeat (LRU hit) | p50 **0.01 ms** | p50 0.92 ms |
| `POST /api/solo/results` (22 words re-judged) | | p50 **1.0 ms**, p95 1.6 ms |
| DB queries per puzzle | **0** (v1: 2 sequential round trips + a 968-parameter SQL query for 10 letters) | |

Puzzle payloads average 281 / 420 / 706 / 956 / 1,814 / 2,717 bytes for lengths 5–10. The table above was measured on next 14.2.16. A re-run on 14.2.35 gave gen p50 0.13 / p95 0.49 ms and a round trip of p50 1.6 ms, with other workstreams' servers running on the same box.

> **Measurement pitfall:** on Windows, Node's built-in `fetch` (undici) adds about 15 ms to most localhost round trips (min 1.9 ms, p50 15.3 ms, against 2 ms for `node:http`). The perf scripts use `scripts/lib/http-client.mjs`; the bench should use `node:http`, curl or a browser.

### Multiplayer, two clients (`npm run e2e:rooms`, 35 checks, production build)

| Metric | Value |
|---|---|
| Submit → opponent's SSE snapshot shows the new word count | p50 **2.75 ms**, p95 **3.7 ms** (plain); p50 3.5 ms, p95 5.3 ms (gzip) |
| Submit round trip (`POST /actions`) | p50 **2.4 ms**, p95 3.3 ms |
| Snapshot size while playing (7 letters, 45–94 answers, decoded) | **1.3–1.9 kB** |
| Integrity checks passing | impersonation (body `playerId`, tampered cookie), replay → `duplicate`, non-word, rate limit → 429, **no plaintext answers in any pre-results snapshot**, late submit → `round-over`, kick → `closed: kicked`, last leave → `closed: room-closed` |

### Multiplayer under load (`npm run load:rooms`: 25 rooms × 8 players = 200 open streams, ~200 submits/s for 20 s, production build)

| | gzip SSE (default) | plain SSE |
|---|---|---|
| Submit round trip | p50 2.7 / p95 6.6 / p99 9.4 ms | p50 2.9 / p95 7.6 / p99 12.1 ms |
| Submit → opponent snapshot | p50 **4.7** / p95 **9.9** / p99 14.2 ms | p50 3.3 / p95 8.0 / p99 12.0 ms |
| SSE bytes per client per minute | **18 kB on the wire** (779 kB decoded, **43×** smaller) | 744 kB |
| Server memory | RSS 116 → 200 MB during load, back to ~115 MB idle (no leak) | similar |

The load is far heavier than real play: each of 8 players lands about 0.7 words/s. Even so, opponents see a score within 15 ms at p99, against the ~100 ms budget in R4. Gzip costs about 1.4 ms at p50, which is worth a 43× bandwidth cut on phones (R6).

### Lobby idle traffic (by construction)
- **One long-lived request per client.** It carries a `ping` every 15 s (about 70 bytes before gzip) and a snapshot only when something changes.
- **No polling.** v1 polled every 1 s in the lobby, and every 3 s plus every 5 s in a game, with 3 queries per poll.

### Bundles (`next build` on next 14.2.35, latest perf build, other workstreams' pages included)

| Route | First Load JS | v1 |
|---|---|---|
| `/` | **97.4 kB** | 176–196 kB on every page |
| `/play` | 124 kB | |
| `/play/multiplayer` | 113 kB | |
| `/play/multiplayer/[code]` | 128 kB | |
| `/settings` | 105 kB | |
| Shared by all | 87.3 kB | |

Every API route is a dynamic Node handler with 0 kB client JS. The dictionary ships only with the API routes' server traces (three files, 2.25 MB).

### Tests
- `npm test`: **192 tests in 19 files, all passing**. perf owns 137 of them in 13 files:
  - engine: 70;
  - rooms state machine with fake timers: 31;
  - identity, names and cookies: 9;
  - dictionary artifacts: 5;
  - definitions: 6;
  - HTTP body cap: 4;
  - **DB integration on real Postgres (PGlite via `lib/server/testing/pglite-sql.ts`): 12**. These cover migrations (fresh, and on top of a v1 database), signup/login/logout over httpOnly cookies, session expiry, solo persistence and personal best, the leaderboard view, round persistence and the no-DB 503s.
- `npm run e2e:rooms`: 35 end-to-end checks with two cookie jars over real HTTP and SSE.
- `npx tsc --noEmit`: clean for the whole tree.

---

## 3. Known gaps and follow-ups

1. **Next.js upgrade is the top follow-up.** Next was bumped from 14.2.16 to **14.2.35**, the last 14.x release, as perf's final step with ux and ui's go-ahead; main records the patch difference in RESULTS.md.
   - **What's still open:** npm audit still lists Next advisories that are fixed only in **15.5.24+**. They are two criticals, "RCE on Windows-hosted servers" and "RCE in the Image Optimization API with AVIF", plus several RSC/Server-Action DoS and cache-poisoning items.
   - **Why most don't reach this app:**
     - `images.unoptimized: true` makes `/_next/image` return 404 before any decoding (verified).
     - There are no Server Actions, middleware, rewrites, i18n, CSP nonces or `beforeInteractive` scripts.
     - **Don't host production on Windows.**
   - **The fix:** migrate to Next ≥ 15.5.24. That needs React 19, and route-handler `params` become a Promise, so it's a cross-workstream change.
   - The remaining non-Next audit items are build-time tooling (tailwind 3 → chokidar/braces/glob), fixable only with major bumps.
2. **ESLint is not set up** (the repo never had a config), so `eslint.ignoreDuringBuilds` stays `true`. Follow-up: add `eslint` + `eslint-config-next` and fix findings in one pass.
3. **Single instance by default.** The in-memory store and bus reach only one Node process. Multi-instance or serverless needs the adapters in §4. A restart drops live rooms (accepted in AD-6). Rate limits are per instance.
4. **Puzzle determinism is tied to the dictionary version.** Rebuilding the artifacts changes the puzzle a given `(length, seed)` produces, while `/api/puzzle` responses are cached `immutable`. Regenerate only deliberately; the version hash is in `manifest.json` and `/api/health`.
5. **Definitions need outbound network.** This machine can't reach `api.dictionaryapi.dev`, so locally `/api/words/:word` always answers `source: 'none'` after the 1.5 s timeout (cached 5 min). The upstream path is covered by unit tests with an injected fetch.
6. **The Neon driver is untested against a live Neon database** (none is configured, by design). The SQL runs against real Postgres via PGlite through an adapter that mirrors Neon's tagged-template and `transaction([...])` API, and the code uses only those two driver features.
7. **Account sessions are stateless on gameplay paths.** A revoked session stops working at the next `GET /api/me` (cached up to 60 s), not on the next room intent. That's intentional: gameplay never queries the DB.
8. **Signing in mid-room changes your player id**, so the guest's seat stays behind. UI guidance is to offer auth outside rooms.
9. **Node version.** The app needs Node ≥ 20.12 (`engines`). The maintenance scripts (`build:dict`, `db:migrate`, `e2e:rooms`, `load:rooms`) import the TypeScript engine via type stripping and need Node ≥ 22.6.
10. **Abuse limits are per identity.** Room creation (6/min), submits (10/s) and a global cap (2,000 rooms) are enforced per identity, but a client that drops its cookie gets a fresh guest. Rooms whose host never opens a stream disappear after the 30 s lobby grace. Public deployments should add per-IP rate limits at the proxy or edge.
11. **Snapshot size grows with rack size.** The salted hash list adds ~11 bytes per answer (~2.9 kB at the 10-letter median). With gzip the repeated part costs almost nothing on the wire, but a delta protocol could cut CPU further if rooms ever get much busier.

---

## 4. Scaling out: plugging in Redis or Pusher/Ably

The seams are `RoomStore` (`lib/server/rooms/store.ts`) and `RealtimeBus` (`lib/server/realtime.ts`). Both are wired in one place, `lib/server/rooms/registry.ts`.

**`RoomStore` → Redis**
- Store each `RoomState` (plain JSON, no Maps or timers) under `room:{code}` with a TTL, and keep a `rooms:public` sorted set for `list()`.
- `update(code, mutate)` must be an atomic read-modify-write: a `WATCH room:{code}` / `GET` / `MULTI SET EXEC` retry loop, or a Lua compare-and-set on `version`.
- Mutators are synchronous and deterministic given `now`, so retrying on conflict is safe. Side effects (publish, timers, persistence) already run in `RoomService` *after* `update` resolves.
- Presence counts (`connections`) should become per-instance keys with a TTL refreshed by the 15 s ping, so a crashed instance's streams expire.

**`RealtimeBus` → Redis pub/sub**
- `publish` becomes `PUBLISH room:{code} <json>`.
- `subscribe` uses one subscriber connection per instance, fanning out to that instance's local listeners (keep the `MemoryBus` as the local fan-out).
- Every instance's SSE streams then see every room change and render their own personalised snapshot from the shared store.

**`RealtimeBus` → Pusher/Ably (serverless, e.g. Vercel)**
- Clients subscribe to a private channel `room-{code}` instead of `/events`. The server publishes the snapshot **without** `myWords` (identical for everyone).
- `myWords` and `meId` reach each client in its `IntentResponse` and through `GET /api/rooms/:code`.
- Kicks go to a per-player channel, and presence uses the provider's presence API.

**Timers.** Phase changes are derived from `startsAt`/`endsAt` by `advance()` on every access, so no distributed scheduler is needed. Any instance that touches the room, or a periodic sweep, applies due transitions. With a hosted bus and no long-lived process, a tiny cron, or the next client intent, triggers the results transition.

---

## 5. What the final benchmark should exercise

- **Puzzle latency and DB queries per puzzle.** Read the `Server-Timing` `gen`/`total` header on `GET /api/puzzle?length=N&seed=random`, cold and warm, for all lengths. v2 should show 0 DB queries.
- **Time to playable on `/play`.** The dictionary preloads at boot; the puzzle request is a cacheable GET (check it in the network panel).
- **Opponent score propagation.** Two browsers in a room: A submits, B's DOM updates. The server side is ~3 ms p50 here.
- **Requests and bytes per client-minute in lobby and in game.** Measure SSE bytes **on the wire** (gzip) and decoded. Lobby idle should be 1 request plus pings only.
- **DB queries per minute during a round.** Expect 0 (round results are written once at round end, and only with accounts).
- **Integrity.** `npm run e2e:rooms` against the v2 server covers answer leak, replay, non-word, impersonation (body id, forged cookie) and the rate limit. The same scripted attacks against v1 should fail as documented.
- **Install and build.** A clean `npm install` (no flags), `npm run typecheck`, `next build` with type checking, the dependency count, and First Load JS per route.
- **Optional heavy load.** `ROOMS=25 PLAYERS=8 SECONDS=20 npm run load:rooms` for latency and memory under 200 streams.

### Commands: production v2 server for benchmarking

```bash
npm install                                                   # no flags needed
NEXT_DIST_DIR=.next-bench npx next build                      # type-checked production build
NEXT_DIST_DIR=.next-bench npx next start -p 3000              # dictionary preloads at boot (~80 ms)
curl -s http://localhost:3000/api/health                      # readiness: dictionary version + memory
BASE=http://localhost:3000 npm run e2e:rooms                  # 35 protocol + integrity checks, ~40 s
BASE=http://localhost:3000 N=200 npm run bench:api            # puzzle / solo latency
BASE=http://localhost:3000 ROOMS=25 PLAYERS=8 npm run load:rooms   # optional load test
```

Optional environment:

| Variable | Effect |
|---|---|
| `SESSION_SECRET` | ≥16 chars; identities survive restarts |
| `DATABASE_URL` | Enables accounts and the leaderboard; run `npm run db:migrate` first |
| `LOG_LEVEL` | `debug` / `info` / `warn` / `error` / `silent` |
| `SSE_GZIP=0` | Plain SSE stream |
| `PRELOAD_DICTIONARY=0` | Skip the dictionary preload at boot |
