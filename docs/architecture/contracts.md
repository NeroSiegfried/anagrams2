# Anagrams v2: contracts

These interfaces let the **perf**, **ux** and **ui** workstreams build in parallel. The TypeScript sources of truth are:

- [`lib/game/types.ts`](../../lib/game/types.ts): domain types (puzzle, outcomes, feedback, identity)
- [`lib/game/protocol.ts`](../../lib/game/protocol.ts): multiplayer room protocol (snapshot, intents, events)
- [`lib/game/core/scoring.ts`](../../lib/game/core/scoring.ts): points table (unchanged from v1)
- [`lib/game/testids.ts`](../../lib/game/testids.ts): `data-testid` contract used by `bench/`

## Changing a contract

Adding optional fields is always fine; just mention it to the other workstreams. Renaming, removing or changing a meaning requires a message to **both** other workstreams first. The workstream that changes it updates this file in the same edit.

---

## 1. Engine API (`lib/game/core`, owned by perf)

All functions are pure and synchronous, with no I/O. The client and server import the same modules.

```ts
// scoring.ts (exists)
scoreWord(length: number): number
scoreWords(words: Iterable<string>): number

// rack.ts
letterCounts(letters: string | string[]): Record<string, number>
canSpell(word: string, rack: string[]): boolean          // multiset containment

// rng.ts
seedFrom(seed: string): number                           // string → 32-bit seed
mulberry32(seed: number): () => number                   // [0,1)
shuffle<T>(items: readonly T[], rand: () => number): T[] // Fisher–Yates, returns a copy
randomSeed(): string                                     // 8 chars base36, crypto-random (client or server)

// hash.ts
fnv1a32Hex(input: string): string                        // 8 hex chars
answerHash(salt: string, word: string): string           // fnv1a32Hex(salt + word)

// judge.ts
interface JudgeContext {
  rack: string[]                                         // the puzzle letters
  isAnswer: (word: string) => boolean                    // Set lookup (solo/server) or hash lookup (multiplayer client)
  found: ReadonlySet<string>                             // words already accepted for this player
  now?: number; endsAt?: number; graceMs?: number        // optional round-over check
}
judge(rawWord: string, ctx: JudgeContext): SubmitOutcome // normalises (trim, lowercase); checks in order:
                                                         // round-over → too-short → not-in-rack → duplicate → not-a-word
// solver.ts
subSignatures(letters: string[], minLength?: number): string[]           // unique sorted sub-multisets
solve(letters: string[], lookup: (signature: string) => readonly string[] | undefined): string[]
totalsFor(answers: readonly string[]): PuzzleTotals
sortAnswers(answers: string[]): string[]                                 // length desc, then alpha
```

`pangram` in `SubmitOutcome` means the word uses **every** rack letter.

---

## 2. HTTP API (`app/api`, owned by perf)

Every handler runs on the Node runtime. Identity always comes from the cookie, **never from the body**. Errors use `{ error: string, message: string }` with a matching status.

| Method & path | Request | Response | Notes |
|---|---|---|---|
| `GET /api/me` | — | `MeResponse` | Issues the guest cookie if it's missing. `features` tells the UI whether accounts and leaderboard exist. |
| `PATCH /api/me` | `{ name: string }` (1–20 chars, trimmed) | `MeResponse` | Renames a guest or user display name. |
| `GET /api/puzzle?length=6&seed=abc123` | — | `SoloPuzzle` | `seed` is required. `Cache-Control: public, max-age=31536000, immutable`. 400 on a bad length or seed. |
| `GET /api/puzzle?length=6&daily=1` | — | `SoloPuzzle` (seed `daily-YYYY-MM-DD`) | Cached until UTC midnight. Optional (P2). |
| `POST /api/solo/results` | `{ puzzleId: string, words: string[], durationSec: number }` | `{ score, accepted: string[], rejected: string[], totals, personalBest?: number, newPersonalBest?: boolean }` | The server re-judges every word. Persisted only if a DB is configured. |
| `GET /api/words/:word` | — | `{ word, entries: Array<{ partOfSpeech?: string; definition: string; example?: string }>, source: 'wiktionary' \| 'db' \| 'dictionaryapi' \| 'none' }` | Never fabricates. Tries the bundled Wiktionary definitions first (shown with CC BY-SA attribution), then the DB, then dictionaryapi.dev. `entries: []` with `source: 'none'` when unknown. Cache 1 day. |
| `GET /api/rooms` | — | `{ rooms: PublicRoomSummary[] }` | Public rooms that aren't full and have ≥1 connected player, in any phase (joining mid-round means spectating). Newest first, max 20. |
| `POST /api/rooms` | `{ settings?: Partial<RoomSettings> }` | `RoomSnapshot` (201) | The creator joins as host. Defaults: length 6, 120 s, 4 players, public false. |
| `GET /api/rooms/:code` | — | `RoomSnapshot` | 404 `not-found`. Readable even when not joined (`myWords: []`). |
| `POST /api/rooms/:code/join` | `{}` | `RoomSnapshot` | Idempotent and allowed in **every** phase. Joining during countdown or playing makes you `spectating: true` until the next round. Errors: `not-found`, `room-full`. |
| `POST /api/rooms/:code/actions` | `RoomIntent` | `IntentResponse` | `submit` returns `outcome`. Rate limit: 10 submits/s per player → `rate-limited`. |
| `GET /api/rooms/:code/events` | — | `text/event-stream` of `RoomEvent` | See §3. Requires membership, otherwise 403 `not-in-room`. |
| `POST /api/auth/signup` · `login` · `logout` | as v1 (email, password, …) | `MeResponse` | Session moves to an httpOnly cookie. Returns 503 `accounts-disabled` without a DB. |
| `GET /api/leaderboard?length=N` | — | top solo results for that rack length | Returns 503 without a DB. |
| `GET /api/health` | — | `{ status, dictionary, db }` | Liveness and readiness. |

Room codes are case-insensitive on input; the server upper-cases them.

**Counted and bonus words.**
- `SoloPuzzle.answers` holds the counted words. `totals` and "missed" are computed from these only.
- `SoloPuzzle.bonus` holds every other accepted word: valid and scored, but not counted.
- In rooms, `round.check` is `{ salt, hashes, bonusHashes }`. `hashes` covers the counted answers and `bonusHashes` covers the bonus words.
- `FoundWord.bonus` is `true` for a bonus word. Results reveal only the counted answers.
- See `data/dictionary/README.md`.

---

## 3. Server-Sent Events format

```
event: snapshot
data: {"type":"snapshot","room":{...RoomSnapshot}}

event: ping
data: {"type":"ping","serverNow":1760050000000}

event: closed
data: {"type":"closed","reason":"kicked"}
```

- The first message after connecting is always a `snapshot`. The stream also sends `retry: 1500` (the reconnect delay for `EventSource`).
- A `ping` arrives every 15 s, which keeps proxies open and refreshes the clock offset.
- When you leave the room, your open streams receive `closed: room-closed` and end. When you're kicked, they receive `closed: kicked`.
- Clients **drop any snapshot whose `version` ≤ the one they hold**.
- Headers: `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`.
- Use `export const dynamic = 'force-dynamic'` and `export const runtime = 'nodejs'`.

---

## 4. Room state machine

```
          start (host, ≥2 players, all non-host ready)
 lobby ───────────────────────────────▶ countdown ──(startsAt)──▶ playing ──(endsAt)──▶ results
   ▲                                                                                     │
   └──────────────────────────────── rematch (host) ─────────────────────────────────────┘
```

| Rule | Value |
|---|---|
| Countdown | `COUNTDOWN_MS` = 3000. `startsAt = now + 3000`, `endsAt = startsAt + durationSec*1000`. |
| Submit window | `startsAt ≤ serverNow ≤ endsAt + 300 ms`. Otherwise the outcome is `round-over`. |
| Readiness | The host is implicitly ready. `start` requires ≥2 players with every non-host ready. |
| Rematch | Resets round scores and readiness, keeps `totalScore`, and increments the round number. A new seed means new letters. |
| Settings | Host only, lobby only. Validated against the bounds in `types.ts` and `protocol.ts`. |
| Kick | Host only, lobby only. The kicked player's streams receive `closed: kicked`. |
| Disconnect | A player with no open streams has `connected:false`. **In lobby**: removed after a 30 s grace. **In countdown/playing/results**: kept, so their score stays in results. |
| Host leaves | Host passes to the earliest-joined connected player. The room is deleted when nobody is left. |
| Idle room | Deleted after 30 min without connected players, or after 2 h without any activity. A long game night isn't cut off. |
| Mid-round join | Allowed. The joiner gets `spectating: true`, watches the current round, isn't ranked in its results, and plays from the next round (`rematch` clears `spectating`). |
| `meId` | Every snapshot carries the requesting player's id (`null` for non-members), so clients never need a separate `/api/me` call to find "you". |

---

## 5. Client game layer (`lib/game/client`, owned by ux)

The hooks are consumed only by `components/screens`. Their shapes are the ux workstream's to define. The **observable behaviour** below is the contract.

### Keyboard map (required, exercised by `bench/`)

| Key | Action |
|---|---|
| `a`–`z` | Select the first unused rack tile with that letter (case-insensitive). Ignored if none. |
| `Backspace` | Remove the last selected letter |
| `Enter` | Submit the current entry |
| `Escape` | Clear the entry |
| `Space` | Shuffle the rack |

Keys are ignored while focus is in a text input or a dialog is open.

### Pointer

Tap a rack tile to select it. Tap a filled entry slot to return that letter to the rack. Buttons: Clear, Shuffle, Submit.

---

## 6. Presentational components (`components/game`, owned by ui)

> **Final state:** the props below were the starting proposal. The shipped components and their final props live in `components/game/*.tsx` (Rack, EntrySlots, GameControls, RoundTimer, ScoreBadge, WordProgress, FoundWords, FeedbackBanner, PlayerList, Countdown, ResultsHeader, WordGroups, Ranking, BoardLayout, TileWord, RoomCode, PointsTable). [docs/redesign/ui.md](../redesign/ui.md) documents them, and `/dev/gallery` (dev only) renders every state.

This was a starting proposal: **ui owns the final props**, ux consumes them, and they agree changes by message. Components are pure and receive data plus callbacks, with no fetching and no game rules. Each renders the test ids from `lib/game/testids.ts`.

```ts
<Rack tiles={RackTile[]} usedIds={ReadonlySet<number>} onSelect={(id) => void} disabled?: boolean />
    // data-testid="rack"; each tile is a <button data-testid="rack-tile" data-letter data-used aria-pressed>
<EntrySlots length={number} letters={Letter[]} onSlotSelect={(index) => void} feedback={Feedback | null} />
    // data-testid="entry"; one data-testid="entry-slot" per position (data-letter when filled)
<GameControls canSubmit={boolean} canClear={boolean} disabled?: boolean
              onSubmit={() => void} onShuffle={() => void} onClear={() => void} />
<RoundTimer endsAt={number} durationMs={number} now={() => number} paused?: boolean onExpire?: () => void />
    // ticks itself (rAF or a 250 ms interval) so only this component re-renders; data-testid="timer"
<ScoreBadge score={number} />                                   // data-testid="score" data-score
<WordProgress found={FoundWord[]} totals={PuzzleTotals} />      // per-length "4/12"; data-testid="found-count" data-count
<FoundWords words={FoundWord[]} onWordSelect?={(word) => void} />
<FeedbackBanner feedback={Feedback | null} />                   // aria-live="polite"; data-testid="feedback" data-kind data-nonce
<PlayerList players={PlayerPublic[]} meId={string} phase={RoomPhase}
            onKick?={(playerId) => void} />                     // data-testid="player-row" per player
<Countdown startsAt={number} now={() => number} />              // data-testid="countdown"
<ResultsSummary ... />                                          // shape agreed between ui and ux
```

Required behaviour:

- Tiles and slots are `<button>`s with accessible names (for example "Letter A", "Remove A from position 2").
- Hit targets are at least 44×44 CSS px on touch.
- No JavaScript layout measurement: the board sizes itself with CSS.
- Every animation has a `prefers-reduced-motion` fallback.

---

## 7. Ownership, ports and working rules

| | perf | ux | ui | architect (main) |
|---|---|---|---|---|
| Dev server | `NEXT_DIST_DIR=.next-perf npx next dev --turbo -p 3101` | `NEXT_DIST_DIR=.next-ux npx next dev --turbo -p 3102` | `NEXT_DIST_DIR=.next-ui npx next dev --turbo -p 3103` | `.next-bench`, port 3000; v1 baseline on 3200 |
| Owns | `lib/game/core`, `lib/server`, `app/api`, `data`, `db`, `scripts`, `next.config.mjs`, `package.json` + lockfile, `tsconfig.json`, test config | `lib/game/client`, `components/screens`, `components/auth`, `app/**/page.tsx`, `app/**/layout.tsx`, `loading.tsx`, `error.tsx`, `not-found.tsx`, `hooks/` | `app/globals.css`, `tailwind.config.ts`, `postcss.config.mjs`, `app/fonts.ts`, `components/ui`, `components/game`, `components/layout`, `public/`, `app/dev/**` (component gallery) | `lib/game/types.ts`, `protocol.ts`, `testids.ts`, `docs/architecture`, `bench/`, `README.md` |
| Notes file | `docs/redesign/perf.md` | `docs/redesign/ux.md` | `docs/redesign/ui.md` | `docs/architecture/RESULTS.md` |

Working rules:

1. **Edit only files you own.** If you need a change elsewhere, message the owner. Deleting a legacy file is done by its owner. Legacy files are mapped below.
2. **Only perf runs `npm install` or edits `package.json`.** Other workstreams request dependencies by message.
3. **Never run `next build` into `.next`, and never stop someone else's server.** Use your own `NEXT_DIST_DIR`.
4. **No git commits or branch changes.** The architect integrates.
5. Keep `npx tsc --noEmit` clean for the files you own.
6. Record what you changed, why, and the evidence (screenshots, numbers) in your notes file.

### Legacy file ownership (for deletion or replacement)

| Owner | v1 files |
|---|---|
| perf | `lib/db.ts`, `lib/db.js`, `lib/word-service.ts`, `lib/game-service.ts`, `lib/seed-words.ts`, `lib/auth-service.ts`, `lib/user-service.ts`, `lib/database.types.ts`, `prisma/`, `scripts/*`, `app/api/**` (all v1 routes), root `test-*.js` / `test-*.ts`, `check-public-status.js`, `pnpm-lock.yaml` (keep one lockfile) |
| ux | `components/game-board.tsx`, `lib/game-context.tsx`, `lib/use-multiplayer.tsx`, `lib/auth-context.tsx`, `components/multiplayer-lobby.tsx`, `components/landing-page.tsx`, `components/login-modal.tsx`, `components/signup-modal.tsx`, `components/user-profile.tsx`, `components/game-settings*.tsx`, `components/settings-modal.tsx`, `components/definition-modal.tsx`, `components/game-over-modal.tsx`, `components/error-boundary.tsx`, `components/database-status.tsx`, `app/anagrams/`, `app/play/**`, `app/words/**`, `app/profile`, `app/settings`, `hooks/` |
| ui | `styles/globals.css`, `components/tile.tsx`, `components/slot.tsx`, `components/timer.tsx`, `components/score-display.tsx`, `components/found-words-list.tsx`, `components/volume-controls.tsx`, `components/navbar.tsx`, `components/theme-provider.tsx`, `components/ui/*` (prune unused) |
