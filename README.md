# Anagrams

A fast word game. Spell as many words as you can from a rack of 5–10 letters before the clock runs out. Play solo, or race friends live on the same letters by sending a link. No sign-up is needed.

- **Solo:** one tap to start, instant feedback on every word, and a results screen with every word you missed. There's a daily puzzle at `/play?daily=1`.
- **Multiplayer:** create a room, share the link, and anyone who opens it lands in the lobby. Rounds are timed by the server, scores update live, and words stay secret until the round ends.
- **Accessible:** full keyboard play (type letters, Enter submits, Backspace, Escape clears, Space shuffles), screen-reader announcements, and reduced-motion support.

## Getting started

Requires Node ≥ 20.12. The maintenance scripts (`build:dict`, `db:migrate`, `e2e:rooms`) need Node ≥ 22.6.

```bash
git clone https://github.com/NeroSiegfried/anagrams2/
cd anagrams2
npm install
npm run dev          # http://localhost:3000
```

No database or environment variables are needed to play. To enable accounts and the leaderboard, copy `.env.example` to `.env.local`, set `DATABASE_URL` (Postgres, e.g. Neon) and `SESSION_SECRET`, then run:

```bash
npm run db:migrate
```

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js dev server, production build (type errors fail it), production server |
| `npm test` | Unit and integration tests (Vitest; database tests run on PGlite, no setup needed) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build:dict` | Rebuilds `data/dictionary/*` from the word-list sources (changes which puzzle each seed produces) |
| `npm run db:migrate` | Applies `db/migrations/*.sql` to `DATABASE_URL` |
| `npm run e2e:rooms` | Two-client protocol and integrity checks against a running server (`BASE=http://localhost:3000`) |
| `npm run load:rooms` | Room load test (`ROOMS=25 PLAYERS=8`) |

## How it works

- **The dictionary is data, not database rows.** 125,222 words are compiled into an anagram index that loads in about 60 ms at server start, and solves any rack in under a millisecond.
- **Puzzles are seeded.** The same length and seed always give the same puzzle, so puzzles cache forever and the next one is prefetched while you play.
- **One rules engine.** The browser, the room server and the solo re-check all share `lib/game/core`.
- **The server owns multiplayer.** Rooms run lobby → countdown → playing → results on server timers. Players send intents over HTTP and receive room snapshots over Server-Sent Events, with no polling. The server judges every word and keeps every score.
- **Identity is a signed cookie.** Guests are automatic, and accounts are optional.

The full design (why, trade-offs and decisions) is in [docs/architecture/README.md](docs/architecture/README.md), and the interfaces are in [docs/architecture/contracts.md](docs/architecture/contracts.md).

### Project layout

```
app/                 routes (pages + app/api route handlers)
components/game      board pieces: rack, slots, timer, score, players, results
components/screens   page-level screens (solo, hub, room, settings)
components/ui        primitives on native elements
lib/game/core        pure engine: scoring, judging, solver, seeded RNG
lib/game/client      round reducer and hooks (solo, room, keyboard, clock sync)
lib/server           dictionary, puzzles, rooms, realtime, identity, database
data/dictionary      generated word index + sources and licences
db/migrations        the database schema
bench/               v1-vs-v2 benchmark harness
```

## Deployment

The defaults keep live rooms in the memory of one Node process, which suits a single long-running server (`npm run build && npm start` on Railway, Fly, Render, a VPS, Docker). For serverless or several instances, implement the Redis room store and a Pusher/Ably/Redis realtime bus behind the existing interfaces: see [docs/redesign/perf.md](docs/redesign/perf.md) §4.

**Security note:** Next.js 14.2.35 is the last 14.x release. Some advisories are fixed only in Next ≥ 15.5, including one for Windows-hosted servers, so don't host production on Windows until the upgrade.

## Performance and quality

v2 was measured against the previous version on the same machine. Results are in [docs/architecture/RESULTS.md](docs/architecture/RESULTS.md), and the harness is in [bench/](bench/README.md).

## Credits

Word lists: ENABLE (public domain), a common-word list derived from Wiktionary frequency lists, and the LDNOOBW blocklist (CC BY 4.0). See [data/dictionary/README.md](data/dictionary/README.md).

## License

MIT
