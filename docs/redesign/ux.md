# ux workstream: experience and interaction

Owner: ux. Scope: the client game layer (`lib/game/client`), screens (`components/screens`, `components/auth`), routes and layouts (`app/**/page.tsx`, `layout.tsx`, `error.tsx`, `not-found.tsx`), the keyboard and pointer model, accessibility semantics and copy. Visuals are ui's ([ui.md](./ui.md)); APIs and the engine are perf's ([perf.md](./perf.md)).

**Bottom line**

- **Solo:** one tap from the landing page to a running round, the same as v1. Rounds now start from an instant puzzle request, results list every missed word, and "Play again" takes about 20 ms with no network request.
- **Multiplayer:** a friend opening an invite link lands in the lobby with **0 taps and 0 form fields**. In v1 the same link showed "Loading lobby..." forever unless you already had an account.
- **Accessibility:** axe reports **0 violations on every page and every room phase**. v1 had 3–4 rules failing on each page it could scan.
- **Keyboard:** a whole solo round can be played, finished and replayed with the keyboard only.
- **Rendering:** idle in a round, React renders **1 component per second** (the timer). v1 re-rendered 69.
- **Input:** under 4× CPU throttling, a submitted word reaches the screen in p50 25–36 ms / p95 45–64 ms, versus v1's 37–48 / 111–122 ms. Each keystroke costs about 30–45 % less main-thread work.

---

## 1. What changed, and why

### 1.1 Client game layer (`lib/game/client`): AD-3, AD-8, AD-9, AD-10

| File | What it does | Decision |
|---|---|---|
| `round-reducer.ts` | Pure reducer over the engine. Actions: `load`, `status`, `select` (tapping a used tile returns it), `selectLetter` (keyboard), `unselect`, `backspace`, `clear`, `shuffle(seed)`, `submit`, `serverOutcome`, `sync`. Unchanged state comes back as the same object, so React skips the render. One reducer serves both modes: `authority: 'local'` (solo, answer `Set`) and `authority: 'server'` (rooms, answer hashes plus an optimistic `pending` list). | AD-10, AD-3 |
| `use-round.ts` | `useReducer(roundReducer)`, stable action callbacks, the keyboard adapter and the feedback side effects (sound, haptics) in one place. | AD-10 |
| `solo-boot.ts` | A tiny inline script, rendered by the static `/play` page, that resolves the first round's length and seed exactly like `resolveSoloInit`. It then starts `GET /api/puzzle` as soon as the stylesheets are in, well before hydration. `useSoloGame` claims that request, and starts the round synchronously at hydration if the puzzle has already arrived. A unit test checks that the script and the hook agree on 19 URL/prefs cases. Robust: every step is guarded, it does nothing without `fetch`, and it doesn't run on client-side navigation (the hook fetches instead). | AD-2 |
| `use-solo-game.ts` | Picks a random seed, calls `GET /api/puzzle`, and prefetches the next puzzle 1.5 s into the round. Time is an `endsAt` timestamp. The round auto-pauses when the tab is hidden. When time runs out, whatever is in the entry is still judged. Results include missed words, a local personal best, and `POST /api/solo/results` (keepalive) with server verification. URL parameters: `?length=5..10&duration=30..300&seed=…&daily=1`. | AD-2, AD-9 |
| `use-room.ts` | Joins on open, then follows the room over one `EventSource`. Reconnects with jittered backoff (0.5 s up to 15 s), always re-joining first. A 45 s heartbeat watchdog catches dead streams, and the hook wakes up on `visibilitychange` and `online`. Any snapshot whose version isn't newer than the current one is dropped. The board flips to playing at `startsAt` on the estimated server clock, without waiting for the server's snapshot. An optimistic outbox sends locally accepted words, retries on `network` or `rate-limited`, and rolls back on rejection. A `closed` event is terminal and never auto-rejoins. | AD-4, AD-5, AD-8, AD-9 |
| `clock.ts` | Server-clock estimate. Round trips keep the minimum-RTT sample's midpoint. SSE pushes add a lower bound (`serverNow − receivedAt ≤ offset`), which corrects the midpoint when the network is asymmetric. | AD-9 |
| `api.ts` | Typed client for every v2 endpoint. Includes a **cookie gate** (see §4.1): requests that may mint the guest cookie are serialised until one of them returns. | AD-7 |
| `use-keyboard-controls.ts` | The keyboard map from contracts.md §5. Keys are ignored in text fields, while a dialog is open, with modifier keys held, and on auto-repeat (except Backspace). | AD-10 |
| `preferences.ts` | Sound, haptics, and the default solo length and duration. Stored in localStorage behind try/catch and read through `useSyncExternalStore`, so the server snapshot uses the defaults and hydration never mismatches. Also stores local personal bests. | AD-10 |
| `sound.ts`, `haptics.ts` | Synthesised Web Audio (no files to download), created inside the first pointer or key gesture. `navigator.vibrate` patterns. Both respect the user's preferences and never throw. | |
| `use-me.ts` | One shared `/api/me` request per page, plus rename. | AD-7 |
| `signal.ts` | A tiny observable. The solo header's Pause and Finish buttons follow the round without re-rendering the AppShell on every keystroke (§3, item 7). | AD-10 |
| `copy.ts`, `results.ts` | User-facing copy (one message per outcome kind) and pure helpers for the results screens. | |

There is no app-wide provider anymore. `app/layout.tsx` contains only `<html>` and `<body>`; v1 wrapped every page in Error, Theme, Auth and Game providers plus a Toaster.

### 1.2 Routes and screens

| Route | Component | Notes |
|---|---|---|
| `/` | `Landing` (Server Component) | The call to action is in the first HTML. There's no auth request or spinner (v1 showed a spinner until `/api/auth/session` answered). It has "How to play", a scoring table generated from `scoreWord`, keyboard help, and a link to today's puzzle. Test ids: `cta-solo` and `cta-multiplayer`. |
| `/play` | `SoloScreen` | The round starts on mount with the remembered length and duration. During a round the header holds Pause, Finish (`end-round`) and Sound. A paused round hides the letters and puts focus on Resume. Results show the score, words found out of the total, personal best, **every answer grouped by length with missed ones marked**, a tap-to-define sheet, a next-round picker, and "Play again". |
| `/play/multiplayer` | `HubScreen` | An inline "Playing as …" rename. **Create room** works in one tap with defaults; the settings are in a disclosure. **Join with a code** checks the code inline (malformed, or "There's no room K7QMX") before navigating, and accepts a pasted invite link. **Open rooms** load on mount, refresh on demand, and auto-refresh at most every 10 s while the page is visible. |
| `/play/multiplayer/[code]` | `RoomScreen` | Auto-joins, then shows the lobby, countdown, playing and results phases. Explicit states: joining, can't reach the room (with retry), not found, full, kicked, closed, and a reconnecting/offline banner. The lobby has the room code, an invite link with Copy (and the native Share sheet where available), the player list (ready, connected, host, you, watching), name editing, host settings (optimistic) and kick, a ready toggle or start button with a hint explaining why it's disabled, and Leave. In play, the board shows a live opponent score strip (scores only, never words). Results show the ranking with everyone's words, all answers with my missed ones marked, and Rematch for the host. Link previews read "Join my Anagrams room K7QMX". |
| `/play/multiplayer/[code]/lobby` | redirect | Permanent redirect to the room (old v1 links). |
| `/settings` | `SettingsScreen` | Name, sound, vibration, solo defaults, and the optional account section. |
| `/anagrams`, `/words/[w]`, `/profile` | redirects | To `/play`, `/play` and `/settings`. v1's `/anagrams` passed a prop that `GameBoard` didn't accept (bug 7). |
| `not-found.tsx`, `error.tsx`, `global-error.tsx` | | Actionable copy, a retry, and focus on the heading. |

Accounts are optional. `AccountSection` renders only when `/api/me` reports `features.accounts`, and it sits in Settings, never in a room: signing in changes your player id, so the old guest seat would stay behind. This machine has no database, so it's hidden here.

**Deleted v1 client files (mine):** `components/game-board.tsx` (1,425 lines), `lib/game-context.tsx`, `lib/use-multiplayer.tsx`, `lib/auth-context.tsx`, `components/multiplayer-lobby.tsx`, `landing-page.tsx`, `login-modal.tsx`, `signup-modal.tsx`, `user-profile.tsx`, `game-settings.tsx`, `game-settings-form.tsx`, `settings-modal.tsx`, `definition-modal.tsx`, `game-over-modal.tsx`, `error-boundary.tsx`, `database-status.tsx`, `hooks/`, and `app/play/multiplayer/[gameId]/**` (951 + 10 lines). No client code calls a v1 `/api` route anymore; perf deleted those routes.

### 1.3 Input model and accessibility (AD-10, AD-11)

- **One set of commands, two adapters.** Taps and keys dispatch the same reducer actions. Rack tiles and entry slots are real `<button>`s (ui).
- **Keyboard map** (contracts.md §5): letters, Backspace, Enter, Escape, Space. These work wherever focus is, except in text fields and open dialogs. The one deliberate exception, agreed with main: **Enter and Space keep their native meaning on a focused button or link**, so someone who Tabs to "Shuffle" and presses Enter gets that control's action. Typists never land there: the board `preventDefault`s `mousedown` on its buttons, so a click never moves focus onto a tile, and a round start or resume focuses the board region (`role=region`, `tabIndex=-1`). Without this, v1-style "click a tile, then press Enter" would re-press the tile instead of submitting.
- **Focus management.** A round starting or resuming focuses the board. Pausing focuses Resume. Solo results focus "Play again", whose `aria-describedby` carries the summary ("Time's up. You scored 4,200 points with 12 of 87 words."). Room results focus the results heading. A rematch focuses the lobby heading. The definition sheet is ui's `Modal`, which traps focus and returns it on close. Nothing is ever left focused on `<body>`.
- **Announcements.** Every outcome goes through one polite live region (`FeedbackBanner`) with its own message (§2.5). Start hints, connection state and "Copied" are `role=status`; errors are `role=alert`.
- **Headings and landmarks.** ui's AppShell provides `header`, `nav` and `main#main` plus a skip link. Every page has exactly one `h1` (visually hidden on the in-round screens, where the compact header has no room for a title).
- **Motion** is CSS-only in ui's components, with `prefers-reduced-motion` fallbacks. ux code runs no JS animation.

---

## 2. Evidence

Scripts are in `bench/checks/`. Unless marked otherwise, numbers come from a production build (`NEXT_DIST_DIR=.next-ux next build && next start -p 3102`) on this Windows 11 machine, using headless Chrome at 390×844. v1 is the frozen baseline on :3200.

### 2.1 Clicks and fields

| Flow | v1 | v2 |
|---|---|---|
| Landing → solo round running | 1 tap (then "Loading game..." while two sequential DB requests run; the board showed 6 slots for a 7-letter rack) | **1 tap**; the rack is playable as soon as `/api/puzzle` returns (≈1 ms server time) |
| Change rack length or duration | Settings page or modal: sliders, then Save | Results screen: "Next round: 6 letters · 90 s" opens two segmented pickers; the matching puzzle is prefetched on change |
| Play again | 1 tap, then the same two DB requests again | **1 tap, 18–25 ms to an enabled rack, 0 network requests** (prefetched) |
| Host: get an invite to a friend | Needs an account (sign-up: **4 required fields + 1 optional**, 3 taps). Find Match → Create Game → Copy copies the **bare game id**, not a link | **3 taps, 0 fields**: Play with friends → Create room → Copy link (or Share) |
| Friend: open the invite and get into the room | Logged out: **"Loading lobby..." forever, 0 requests made, no prompt** (`ux-v1-friend.mjs`; the lobby's join effect only runs when `user` exists). They'd have to find Sign Up in the menu and fill in 4 fields first | **0 taps, 0 fields**: joined and in the lobby **162–173 ms** after opening the link (production build), then 1 tap for "I'm ready" |
| Friend with only a code | Find Match → paste the code → Join, plus an account | Hub → type or paste the code (a pasted link also works) → Join. Wrong codes get an inline error before navigating |

Script: `bench/checks/ux-friend-flow.mjs` (two fresh browser contexts). Result: `host clicks 5` (Play with friends, Create, Copy, Start, Rematch) and `friend clicks 1, fields 0`, with countdown, play, results and rematch on both.

### 2.2 Keyboard-only solo round

`bench/checks/ux-solo-keyboard.mjs` (mobile and desktop viewports) passes with no page errors:

1. `/play` loads and the rack is enabled with **no clicks**.
2. It types 5 valid words plus Enter. Each shows `valid` feedback and the score matches the scoring table.
3. A duplicate gets `duplicate` ("You already found GOR"), a non-word gets `not-a-word`, and two letters get `too-short`.
4. Space shuffles (the order changes), Backspace removes one letter and Escape clears the entry.
5. Shift+Tab ×2 from the board reaches the header's **Finish**, and Enter opens the results with **focus on "Play again"**.
6. Enter on "Play again" starts the next round **in 18–25 ms with 0 fetches**, and focus is back on "Game board".

`bench/checks/ux-timer-check.mjs`: the timer counts down (`data-remaining-ms` drops about 2,000 per 2 s). Hiding the tab freezes it and conceals the letters, typing while paused is ignored, and Enter on the focused Resume continues the round with focus back on the board.

### 2.3 axe-core (wcag2a/aa, wcag21a/aa, best-practice)

| Page / state | v1 | v2 |
|---|---|---|
| `/` | 4 rules, 15 nodes (button-name critical, color-contrast, landmark-one-main, region) | **0** |
| `/play` (in round) | 3 rules, 10 nodes (button-name ×4 critical, landmark-one-main, region). Tiles were `<div onClick>`, which axe can't flag and the keyboard can't reach | **0** |
| `/play/multiplayer` | 3 rules, 10 nodes | **0** |
| `/settings` | not scanned | **0** |
| Solo with words found, paused, results, definition sheet open | not scanned | **0** in each (`ux-axe-solo.mjs`) |
| Room: lobby (host and friend), countdown, playing, results (host and friend) | unreachable without an account (infinite spinner) | **0** in every phase (`ux-axe-room.mjs`; the stock `axe.mjs` waits for `networkidle`, which never happens while an SSE stream is open) |
| Room not found | — | **0** |

### 2.4 Rendering while idle and per input (AD-9, AD-10)

DevTools-hook counter (`ux-commits.mjs`, `ux-renders-per-input.mjs`). It counts components that actually rendered in each commit, the same way React DevTools does.

| | v1 | v2 |
|---|---|---|
| Idle in a round: commits per second | 1 | 1 |
| Idle in a round: **components rendered per commit** | **69** (navbar, dialogs, every tile, icons…) | **1** (`RoundTimer`) |
| One tile tap | — | 19 small components: the touched tile, the slots that changed, and the controls. Before I memoised the board slots and moved round state below the AppShell (§3, item 7), it was 39, including the whole header. |
| One submit | — | 37 small components: the new word chip, banner, score, progress, entry and tiles. ui's per-tile and per-chip memos add wrapper components, but each one renders only what changed. |

### 2.5 Feedback clarity

v1 called `toast()` from 10 places in `game-board.tsx`, **one toast per submitted word**: "Word found! +N points", "Invalid word: Not in our dictionary", and so on. They stacked in a corner, away from where the player was looking, and every invalid word read the same.

v2 has one inline banner above the entry (a single polite live region). Each outcome kind gets its own sentence and animation (`lib/game/client/copy.ts`):

| Kind | Message |
|---|---|
| valid | `STONE +1,200` |
| pangram | `Pangram! STONES uses every letter +2,400` |
| too-short | `Too short. Words need 3 or more letters` |
| not-in-rack | `XYZ uses letters you don't have` |
| not-a-word | `STNOE isn't in the word list` |
| duplicate | `You already found STONE` |
| round-over | `Time's up. STONE didn't count` |

In rooms, the same messages appear instantly from the answer hashes, and the server's verdict confirms or rolls back the word.

### 2.6 Input → next paint

Chrome trace (`ux-trace-submit.mjs`): from the keydown `EventDispatch` to the end of the compositor `Commit` of the next frame. 390 px, **4× CPU throttling**, 8 words per run, typed and then submitted. v2 numbers are from 3 runs on the final production build; v1 numbers are from 2 runs on :3200.

| | v2 | v1 |
|---|---|---|
| Letter key → frame, p50 / p95 | 17–21 / 36–55 ms | 17 / 25–26 ms |
| **Enter (submit) → frame, p50 / p95** | **25–36 / 45–64 ms** | 37–48 / 111–122 ms |
| Main-thread work per keystroke until paint | **≈ 11–17 ms** (script 5–6, style 3–5.5, layout 2–4, paint 1.3–2.3) | ≈ 20–22 ms (script 16–17.5, style 2, layout 0.6, paint 1.6–2.1) |

- **Submitting a word, the moment that matters, is faster in v2.** The median is lower, and the tail is about half of v1's.
- **Letter keys are on par at the median.** The v2 tail is a little longer because the entry and slot CSS (the caret, ghost and shake animations) costs more style and layout time than v1's plain divs did.
- **v2 does about 30–45 % less main-thread work per keystroke**, with roughly a third of the scripting.
- ui added CSS containment and memoised tiles, slots and chips after the first traces. Sound and haptics aren't a factor: muting them made no difference.
- Without throttling, both versions paint the next frame (about 14–17 ms).
- My first probe (`rAF` + `setTimeout` in the page, `ux-latency.mjs`) overstated v2 under throttling, because it queued behind the page's own timers. Use the trace numbers, or the bench's Event Timing.

**Multiplayer:** judging is local, from the answer hashes. In the two-browser production run, the friend's feedback appeared within 61–75 ms of starting to type the word (including the typing). The host's screen showed the friend's new score **2–3 ms after the friend's own feedback** (SSE). In dev mode the same gap was 240–340 ms.

### 2.7 Room resilience (`ux-room-states.mjs`)

All checks passed:

- A third player sees **"This room is full"**.
- Going offline shows **"You're offline. Keep playing: your words will be sent when you're back."** Back online, the banner clears and the player is still seated.
- Readiness survives the reconnect.
- A kicked player sees **"You were removed from the room"**, and the host's list updates.
- A latecomer during play **spectates** (tiles disabled, "You joined mid-round…").
- Leave from results returns to the hub.

### 2.8 First Load JS (my production build)

`/` 97.4 kB · `/play` 124 kB · `/play/multiplayer` 113 kB · room 128 kB · `/settings` 105 kB (Next 14.2.35; shared 87.3 kB). v1 was 176–196 kB on every page. The landing and results import ui components per file rather than through the `components/game` barrel, which can't be tree-shaken because of its CSS side effects.

---

### 2.9 Cold load of `/play`: boot prefetch and layout stability (after the final benchmark)

main's benchmark showed `/play` only about 10 % faster to playable than v1 (1.13 s vs 1.26 s) despite one fewer round trip and 80 kB less JS. The trace explained it: the puzzle request started only after hydration (≈877 ms) and finished at ≈988 ms. There was also a 0.046 layout shift when the progress row appeared after the puzzle loaded.

Changes:

1. An inline boot script starts the puzzle request before hydration (`solo-boot.ts`, above).
2. The board renders its final geometry from the first paint. `WordProgress` gets `totals={null}` plus the expected lengths, and `RoundTimer` gets `endsAt={null}`. These are same-size skeletons from ui, added for this.
3. ui reserved text widths so nothing moves sideways when the real numbers arrive.

Measured on main's `:3000` production server, rebuilt from the current tree. Load profile: bench phone (4× CPU, 80 ms RTT, 10/3 Mbps).

| | Before | After |
|---|---|---|
| Puzzle request (`diag-load.mjs`, 3 runs) | 1,055 → 1,166 ms | **306–322 → 411–432 ms** |
| Layout shifts (`diag-load.mjs`) | `div.board-layout_words` 116 → 193 px, 0.0456 | **none** (3 of 3 runs) |
| coldLoad time to playable, p50 / p95 / min | 1,225 / 1,383 / 1,134 ms (5 runs) | boot fetch alone: 1,139–1,142 / 1,250 / 1,082 ms (10 runs). **Final, with ui's font fix: 1,041 / 1,076 / 1,012 ms** |
| coldLoad CLS (p50) | 0.0456 | **0** (an occasional 0.0013 when a puzzle has fewer word lengths than the skeleton chips; ui follow-up) |
| FCP (p50) | 656 ms | **540 ms** in the final build. The 708 ms seen after the boot fetch alone was within run-to-run noise. |
| Hub / settings / landing CLS (`diag-load`) | hub 0.004–0.006 (ui's measurement) | **0.0001 / 0.0001 / 0.0007**. My fixes: the "Change name" button is pinned, and "Refresh" no longer changes its label during automatic refreshes. What's left is ui's nav and hero text moving on web-font swap. |
| `/api/puzzle` calls before playable | 1 | 1 (the boot request is consumed, not repeated) |

Checks on the change itself:

- In dev under StrictMode there are no hydration warnings or console errors, and only one puzzle request; the double mount shares the claimed request.
- `?length=8&seed=…` and `?daily=1` are honoured.
- Client-side navigation from the landing page still works: the script doesn't run there, and the hook fetches.

**What now bounds time to playable** (in-page milestones, `ux-ttp-timeline.mjs`): the puzzle arrives by ~460 ms, the hydration commit lands at ~950–1,070 ms, and the rack is enabled 30–65 ms after that. The biggest single pre-hydration item is **one 243–294 ms Layout at ~350 ms** (4× CPU) on a 187-node DOM. v1's biggest first layout is 91 ms.

A/B tests that inject CSS into the page (`ux-layout-ab.mjs`) show it's the font setup:

| Variant | Biggest first layout |
|---|---|
| Baseline | 243–294 ms |
| Force a single system font | ~109 ms |
| Strip next/font's generated `local()` fallback faces only | ~163 ms |
| Turn off container queries, `contain`, `text-wrap` or backgrounds | no change |

That's ui's `app/fonts.ts`; I sent them the data. They set `adjustFontFallback: false` on both families, which brought the biggest first layout down to ~172 ms and gave the final time to playable above.

### 2.10 Screenshots (`docs/redesign/shots/v2/ux-*.png`, production build)

| Area | Files |
|---|---|
| Landing | `ux-landing-desktop.png` (the mobile shots are ui's) |
| Solo | `ux-play-mobile.png`, `ux-play-desktop.png`, `ux-play-keyboard-feedback-mobile.png` (inline "too short" feedback), `ux-play-paused-mobile.png`, `ux-solo-results-mobile.png`, `ux-definition-sheet-mobile.png` |
| Hub | `ux-hub-mobile.png`, `ux-hub-join-error-mobile.png` |
| Room | `ux-room-lobby-host-mobile.png`, `ux-room-lobby-friend-mobile.png`, `ux-room-countdown-mobile.png`, `ux-room-playing-host-mobile.png`, `ux-room-playing-friend-mobile.png`, `ux-room-results-friend-mobile.png` |
| Room states | `ux-room-full-mobile.png`, `ux-room-offline-mobile.png`, `ux-room-kicked-mobile.png`, `ux-room-spectating-mobile.png`, `ux-room-not-found-mobile.png` |
| Other | `ux-settings-mobile.png` |

## 3. Bugs found and fixed along the way

1. **Duplicate guests on a first visit (phantom player).** In dev, StrictMode ran the room's join effect twice. With no cookie yet, two concurrent `join`s minted two guests. The phantom player sat in the lobby as "Reconnecting…, not ready" and blocked Start for 30 s. Any concurrent first-visit requests (`/api/me` plus `join`) can hit the same race in production. Fix: a cookie gate in `api.ts` (unit-tested), plus `meId` in snapshots (requested from main and perf), so the room page never needs `/api/me`.
2. **Host settings lagged a round trip.** The lobby's pickers were controlled by the snapshot, so a tap didn't select until the server answered. Playwright caught it ("click did not change state"). Fix: an optimistic draft per key, cleared by sequence number when that change's reply arrives.
3. **"You're offline" banner stuck.** When the SSE connection survived a network blip (Chromium's offline emulation keeps it), nothing reset the connection state, because an idle lobby only sends pings. Fix: any message marks the connection open, and `online` with a live stream clears the banner.
4. **Focus lost after "Play again".** The round view remounts already playing, so the "status became playing" check never fired. Fix: treat mount as a transition.
5. **Solo results verification dropped** (caught in review). The effect that posts results re-ran when `phase` flipped and its cleanup discarded the reply. Fix: replies are matched by puzzle id instead of effect lifetime.
6. **Clock estimate wrong when the client was ahead of the server** and only pushes had arrived (caught by a unit test). Fix: push-only estimates use the lower bound directly.
7. **Every keystroke re-rendered the header and the whole board** (39 components per tap). SoloScreen owned the round state above the AppShell, and the board's slot elements were rebuilt on every render. Fix: the round state now lives below the shell, and the header's Pause and Finish follow it through a signal (`lib/game/client/signal.ts`). Each board slot element is memoised on exactly what it shows, so React skips unchanged slots; ui then memoised tiles, slots and chips. The header no longer renders while you type.
8. v1 bugs that no longer exist by construction: "Not ready" marked you ready (v2 sends `{ready:false}` to an intent the server honours); opponents' words were toasted mid-round (v2 shows scores only); the slot count came from settings instead of the puzzle (v2 uses `letters.length`); an app switch kicked you out (v2 never sends `leave` except from the Leave button); and `/anagrams` was dead (now a redirect).

## 4. Known gaps

- **Letter-key tail under 4× CPU** is 36–55 ms p95, versus v1's 25 ms (style and layout of the animated entry). Submit is faster than v1 (§2.6).
- **Time to playable on `/play` is bound by hydration** (~1 s at 4× CPU, §2.9). The puzzle request is no longer on the critical path.
- **No leaderboard page.** `GET /api/leaderboard` exists, but `features.leaderboard` is false without a database, so nothing would show here.
- **The account UI isn't verified end to end**, because this machine has no database and the forms only render when accounts are enabled. The forms follow perf's API.
- **Solo: no in-round settings change.** The length and duration pickers are on the results screen and in Settings. The first round always uses the remembered values or URL parameters.
- **Daily puzzle:** `/play?daily=1` works and is linked from the landing page. There's no daily-specific results badge or streak.
- **Keyboard path to Pause/Finish** is Shift+Tab from the board, because they live in the header before `main`. That's intentional, so the timer bar has the full row.
- **Dev-only extra commits:** idle in a round, `next dev` shows about 2.6 commits/s from Next's own dev overlay. The production numbers in §2.4 don't have them.

## 5. What the final benchmark should exercise

- **Solo cold load:** `/play` makes exactly one `/api/puzzle` request, started by the inline boot script about 300 ms in (the hook consumes it). A second request about 1.5 s into the round is the next-round prefetch.
- **Solo:** `/play?length=6&duration=30&seed=<fixed>` for a reproducible rack. Wait for `[data-testid=rack-tile]:not([disabled])`. Finish early with `[data-testid=end-round]`, then use `[data-testid=play-again]`, which should start a round with no `/api/puzzle` request.
- **Keyboard:** type with focus on `<body>` or the board. Don't Tab onto a button before pressing Enter or Space, because those keys keep their native meaning on buttons.
- **Rooms:** don't wait for `networkidle` on `/play/multiplayer/[code]`, because the SSE stream keeps it busy. Use `domcontentloaded` plus a selector. Open the invite link in a **fresh context with no cookies** to measure "friend into room" (it should take 0 actions). On a first visit, don't fire raw cookie-issuing requests in parallel with the page's own requests, or you'll mint two guests (§3, item 1).
- **Opponent propagation:** have player B type a hash-valid word and watch `[data-testid=player-row][data-player-id=B]` `data-score` on A's page. `ux-friend-flow.mjs` derives valid words from `round.check`.
- **Idle commits:** a production build should show 1 commit/s with 1 component (`RoundTimer`).
