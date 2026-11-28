# ui workstream: visual design system

Owner: **ui**. Scope: tokens, typography, presentational components, layout, motion, responsiveness, icons (see [contracts.md §7](../architecture/contracts.md)).
Everything here implements **AD-11** ("token-driven, CSS-first, server-rendered where possible") and supports AD-9 (self-ticking timer) and AD-10 (input adapters, no focus juggling in components).

The brand stays: a casino felt table, wooden letter tiles, brass accents, cream type. What changed is how it's built: one token system, CSS Modules instead of inline styles and `!important`, CSS-only tile sizing, CSS motion with reduced-motion fallbacks, native elements instead of Radix, and no framer-motion.

---

## 1. What was delivered

| Area | Files |
|---|---|
| Tokens, base styles | `app/globals.css` (colour, type scale, spacing, radii, elevation, textures, motion, z-index), `tailwind.config.ts` (tokens mapped into Tailwind, opacity-modifier friendly), `postcss.config.mjs` (+autoprefixer) |
| Fonts | `app/fonts.ts`: Fraunces 700 (display, static, latin, about 18 kB) and Figtree (UI, variable, latin, about 20 kB), both with `adjustFontFallback: false` (see §6). Exports `fontVariables` for `<html className>` |
| Game components | `components/game/*`: `Rack`, `EntrySlots`, `GameControls`, `RoundTimer`, `ScoreBadge`, `WordProgress`, `FoundWords`, `FeedbackBanner`, `PlayerList` (+`PlayerChip`), `Countdown`, `ResultsHeader`, `WordGroups`, `Ranking`, `BoardLayout`, `TileWord`, `RoomCode`, `PointsTable`, shared tile geometry in `tiles.module.css`, barrel `index.ts` |
| Layout | `components/layout/*`: `AppShell` (skip link, sticky header, nav with `aria-current`, actions slot, `game` variant), `Hero` (landing table) |
| Primitives (pruned) | `components/ui/*`: `Button` (+`buttonProps`), `Card` (+parts), `Badge`, `Input`, `Label`, `Field`, `Switch`, `SegmentedControl`, `Modal` (native `<dialog>`), `Kbd` |
| Assets | `public/favicon.ico` (16/32/48), `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `manifest.webmanifest`, `og.jpg` (1200×630) |
| Gallery (dev only) | `app/dev/gallery` (every component in every state), `app/dev/gallery/board` (full-viewport playable mock board: `?len=5..10&mode=solo\|multi&overlay=countdown\|paused&urgent=1&typed=n&found=n&embed=1`), `app/dev/gallery/landing` (reference landing composition). All three call `notFound()` in production |

**Deleted (v1 visual layer):** `styles/globals.css` (the second, conflicting globals file), `components/tile.tsx`, `slot.tsx`, `timer.tsx`, `score-display.tsx`, `found-words-list.tsx`, `volume-controls.tsx`, `navbar.tsx`, `theme-provider.tsx`, 44 unused shadcn files in `components/ui` (accordion … use-toast, including the Radix `dialog`, `toast`/`toaster`, `sonner`, `scroll-area`, `slider`, `dropdown-menu`, `sidebar`), and the v0 placeholder images in `public/`. With ux's v1 screens gone, perf removed the now-unused dependencies: all 27 `@radix-ui/*`, framer-motion, next-themes, sonner, vaul, cmdk, embla, recharts, react-day-picker, date-fns, input-otp, react-resizable-panels, react-hook-form, class-variance-authority, tailwindcss-animate, tailwind-merge (with `lib/utils.ts`), and others.

---

## 2. Tokens (AD-11)

All tokens are CSS custom properties on `:root` in `app/globals.css`. Colours are stored as RGB channel triplets (`--felt-900: 8 48 31`), so plain CSS uses `rgb(var(--felt-900))` and Tailwind gets opacity modifiers (`bg-felt-950/40`).

- **Palette.** `felt-950…300` (table surfaces), `cream-50…400` (type on felt), `wood-50…800` (tiles), `ink-500…900` (type on wood and brass), `brass-200…700` (primary actions, highlights). Semantic tokens: `success`, `danger` (+`-strong`), `warning`, `info`, `bonus` (pangram gold), each with `-surface` and `-ink`, plus `focus`. Aliases: `surface-page/panel/raised/sunken`, `fg`, `fg-strong/muted/subtle/accent`, `line`.
- **One theme.** The felt table is the only theme. No `.dark` class and no `next-themes`; `color-scheme: dark` makes native controls and scrollbars match. The v1 shadcn light tokens (white background, slate text) that fought the felt are gone.
- **Type.** `--font-serif` (Fraunces 700) for tiles, headings and big numbers; `--font-ui` (Figtree) for everything else, with tabular figures for the timer and scores. The scale runs from `--text-2xs` to `--text-5xl`, with `clamp()` sizes from `2xl` up. Tailwind has `text-display-sm|md|lg|xl`. `h1`–`h4` have semantic default sizes.
- **Space and radii.** `--space-1…12`, `--gutter: clamp(12px, 3.5vw, 24px)`, safe-area tokens (`--safe-top/right/bottom/left`), and radii `--radius-xs…xl` plus `pill`.
- **Elevation.** `--shadow-wood` / `-pressed` (bevel plus a 3D edge, the tile "thickness"), `--shadow-brass`, `--shadow-felt-raised`, `--shadow-felt-inset` (sockets), `--shadow-panel`, `--shadow-overlay`.
- **Textures.** `--noise` (felt fibre) and `--grain` (wood grain) are raster tiles in `public/textures`: felt noise 2.7 kB (1x) / 7.5 kB (2x) through `image-set`, wood grain 4.9 kB. They were first built as inline SVG `feTurbulence` filters, but the final benchmark showed Chrome re-rasterising those on repaints, which cost tap latency. They are now pre-rendered once from the same SVGs. The noise is stored as an opaque grayscale tile painted with `background-blend-mode: multiply`, which is mathematically the same as the old black-with-alpha noise and compresses about 4× better (measured against the SVG at 2x: mean 60.21 vs 60.24, sd 7.31 vs 7.42). Textures are kept on phones (v1's mobile media query stripped them). The felt sits on one fixed `body::before` layer with its own compositor layer (`will-change`), so taps and animations never repaint it. The `html` background is a flat colour.
- **Motion.** `--dur-instant/fast/base/slow/feedback/celebrate`, `--ease-out/in-out/spring`, and `--motion`, which is `1`, or `0` under `prefers-reduced-motion` (or `<html data-motion="reduce">`). See §5.

### Contrast (WCAG AA)

Every text/background pair used by the components passes AA. They are computed from the tokens (and `axe` found no colour-contrast violations, see §6).

| Foreground | Background | Ratio | Use |
|---|---|---:|---|
| `cream-50` #fffaf0 | `felt-700` #105035 | 9.09:1 | Strong text / headings on raised felt |
| `cream-100` #fbf1dc | `felt-800` #0c3f29 | 10.64:1 | Body text on panels |
| `cream-200` #f1e2c0 | `felt-950` #052118 | 13.24:1 | Chips, legends on sunken felt |
| `cream-300` #dccaa0 | `felt-700` #105035 | 5.85:1 | Secondary text (lowest felt it is used on) |
| `cream-400` #bfae86 | `felt-800` #0c3f29 | 5.47:1 | Muted text / placeholders (felt-800 and darker only) |
| `brass-300` #f5d47a | `felt-700` #105035 | 6.57:1 | Score, points, active nav, labels |
| `danger` #ffa194 | `felt-700` #105035 | 4.85:1 | Urgent timer, field errors |
| `ink-900` #2b1a0b | `wood-200` #eed5a4 | 11.70:1 | Letters on tiles (darkest part of the face) |
| `ink-900` #2b1a0b | `brass-400` #ecbd4f | 9.53:1 | Primary button text (darkest part of the face) |
| `bonus-ink` #4a3200 | `brass-300` #f5d47a | 8.34:1 | Pangram chips/pills, complete progress chips |
| `success-ink` #0b5132 | `success-surface` #dff8ea | 8.38:1 | Valid feedback pill, Ready badge |
| `danger-ink` #8c1d12 | `danger-surface` #ffe4e0 | 7.58:1 | Not-a-word / not-in-rack pill |
| `warning-ink` #6b4200 | `warning-surface` #fdf0d2 | 7.72:1 | Duplicate pill |
| `info-ink` #3b2f1c | `info-surface` #f1e6ce | 10.53:1 | Too-short pill |
| `white` #ffffff | `danger-strong` #b3261e | 6.54:1 | Danger button |
| `ink-900` #2b1a0b | `brass-300` #f5d47a | 11.62:1 | "You" tag |
| `focus` #ffd666 | `felt-700` #105035 | 6.78:1 | Focus ring (non-text, needs 3:1) |
| `white` #ffffff | `#b45309` | 5.02:1 | Lightest player chip (orange) initials |

The focus ring is a 3px `--focus` outline with a 2px offset, so it is always drawn on felt. Used tiles show their letter as a decorative `::after` ghost (the button's `aria-label` carries the name), which is why it isn't held to text contrast.

---

## 3. Components (contracts.md §6)

The final props are in the source; each file starts with a JSDoc summary. ux composes them. Highlights and decisions:

- **Rack / EntrySlots.** Real `<button>`s with `aria-label` ("Letter A", "Remove A from position 2", "Position 3, empty"), `aria-pressed` on tiles, and test ids `rack`, `rack-tile` (`data-letter`, `data-used`), `entry`, `entry-slot` (`data-letter` only when filled). A used tile stays in place as an empty socket with a faint ghost letter, so the rack never reflows. The slot count always equals the rack length; v1 showed 6 slots for a 7-letter rack. `Rack placeholderCount` renders blank sockets while the puzzle loads.
- **EntrySlots feedback.** Each new `nonce` replays a row animation without remounting the buttons, so focus is never lost (two identical keyframe sets alternate). If the entry was cleared on submit, the submitted word is drawn as an `aria-hidden` ghost in the outcome colour and fades out. Rejections shake, valid words glow mint and float up, pangrams turn brass with a shimmer and spark burst.
- **RoundTimer (AD-9).** Self-ticking. It schedules ticks on second boundaries, so it commits about once per second and nothing above it re-renders. The bar is a single CSS `transform: scaleX` animation (compositor-only, no per-frame JS) whose timing is set when `endsAt`, the duration or the paused state changes. Urgent state in the last 10 s: red digits that pulse each second and a red bar. Paused state shows a striped bar. `data-testid="timer"` holds exactly `m:ss` plus `data-remaining-ms`. With `endsAt: null` (puzzle still loading) it renders a static, same-size "–:––" with no test id and no clock reads, so it is safe to server-render.
- **ScoreBadge.** The text is the formatted score ("12,400") and `data-score` holds the raw integer (agreed with main; the bench reads `data-score`). The number updates immediately, then bumps, and a "+N" chip floats away. The increment is derived during render, with no effect and no extra commit.
- **WordProgress.** "12 / 87" plus at most 8 per-length chips with fill bars. It summarises and never lists answers, so it fits a 1,000-answer 10-letter rack on one row of a 390 px phone. Chip text shrinks with container units before it would overflow. Chips have a fixed height and the count has a reserved width. With `totals: null` it renders a same-size skeleton (`placeholderLengths`), so the board has its final geometry from the first paint. Live mode keeps one chip for every length from 3 to the longest answer, plus any placeholder lengths. A length with no answers shows a muted "–" chip, so the chip count never changes. The skeleton's text nodes are keyed apart from the live ones: they are replaced, not edited in place, which Chrome would otherwise count as text moving (12 of 12 `/play` loads now measure CLS 0).
- **FeedbackBanner.** Persistent `aria-live` region (`role="status"`, configurable through `live`), `data-testid="feedback"` with `data-kind` and `data-nonce`, and a fixed height so it never shifts the layout. There is a distinct colour and icon per kind (valid, pangram, not-a-word, not-in-rack, duplicate, too-short, round-over). ux passes the copy through `message`.
- **PlayerList.** `list` (lobby/results) and `strip` (in-round HUD) variants. It shows host crown, "You", ready/not ready, disconnected ("Reconnecting…", dimmed chip only so text keeps its contrast), spectators ("Watching", unranked), open seats, and kick buttons (44 px). Each row is `data-testid="player-row"` with `data-player-id`, `data-ready`, `data-score` and `data-connected`. Avatars are casino chips coloured by a hash of the player id.
- **Countdown.** A brass casino chip with the 3-2-1 number popping in (it fades only under reduced motion). `data-testid="countdown"`.
- **Results.** `ResultsHeader` (big score, share of maximum, words, personal best / "New best!"), `WordGroups` (all answers by length: found as wooden chips, missed as outlined chips, pangrams in brass, `content-visibility: auto` per group for 1,000-word racks), and `Ranking` (gold/silver/bronze medal discs, each player's words in a native `<details>`).
- **BoardLayout.** The responsive board, described in §4. While `overlay` is set, the board is `inert`, `aria-hidden`, blurred and faded, and every tile glyph is hidden, so no letters are readable during the countdown or a pause.
- **AppShell.** Skip link, sticky near-opaque header with a brass hairline (no `backdrop-filter`: a blurred sticky header re-filters on every repaint beneath it), brand tile, nav (longest-match `aria-current`), and an actions slot. The `game` variant gives a 48 px header (nav hidden under 960 px) so a round has as little chrome as possible. On phones the wordmark yields to the nav rather than overflowing.
- **Primitives.** `Button` has `primary` (brass), `secondary` (raised felt), `wood`, `ghost` and `danger`, with sizes from 44 px to 56 px, `asChild` through `cloneElement` (server-safe, no Radix Slot), and spreads `data-testid`/`aria-*`. `Modal` is a native `<dialog>` with `showModal()`, which makes the rest of the page inert and traps focus; Escape and backdrop clicks go through state, focus returns to the opener, and a `sheet` variant gives a bottom sheet on phones. `Switch` is a native checkbox with `role="switch"`. `SegmentedControl` is a fieldset of native radios (arrow keys for free); it always stays on one row, so seven player-count options fit a 320 px card. With them, perf could drop Radix entirely.

Server-safe components (no `'use client'`): `Button`, `Card`, `Badge`, `Label`, `Field`, `Kbd`, `Input`, `TileWord`, `RoomCode`, `PointsTable`, `ResultsHeader`/`WordGroups`/`Ranking`, `AppShell` (the nav links are a tiny client island) and `Hero`. **Import per file outside the board screen.** The `@/components/game` barrel re-exports client modules with CSS side effects, so webpack can't tree-shake it. ux now imports per file on the landing, lobby and results screens.

---

## 4. Responsive board: CSS only (P0-c)

**No JavaScript measures anything.** v1 measured `offsetWidth` on every resize and re-rendered the board, which caused layout shift and resize thrash. Now:

1. `.track` is an inline-size container. `.grid` reads its width (`100cqi`) and the letter count (`--len`, set inline).
2. Cell size = `min(--tile-max, 100cqi / cols)`. A cell is the touch target; the wooden face is inset inside it, so neighbouring hit areas touch with no dead gaps while the tiles still look separated.
3. **Wrapping rule.** If a single row would make cells narrower than 44 px, the grid wraps to two balanced rows (`ceil(len/2)` columns). This is expressed as one container query per length (threshold = 44 px × len), and wrapped rows are capped at `--tile-max-wrapped` (58 px) to save height. On a 390 px phone, 5–7 letters fit one row, 8 fits one row from 352 px of content, and 9–10 use two rows.
4. Entry slots use the same geometry, so every slot sits exactly above its rack column.
5. Browsers without container units (Safari before 16) fall back to a viewport-based size through `@supports`.

**Layout.** Phones in portrait get one column of `100dvh` minus the game header and safe areas: status → opponents → progress → found words (takes the free space and scrolls) → feedback → entry → rack → controls (the thumb zone, with Submit at bottom right). Phones in landscape (height under 540 px) get two columns with the play area on the right. From 960 px wide, the board sits on a railed felt table (wood rail with a brass pinstripe) with the progress/words/opponents panel beside it. The whole board fits a 390×844 screen without scrolling, including a 10-letter multiplayer round with two-row entry and rack (`ui-board10-multi-mobile.png`).

---

## 5. Motion (P0-d)

Everything is CSS transitions and keyframes; framer-motion was removed from the bundle. On the tap and submit path only `transform` and `opacity` animate (compositor). Shadow, filter and colour states swap instantly: one repaint instead of one per frame. The found-word glow is an opacity-faded ring and the score bump is a scale. Measured on main's final benchmark: tap p50 30.1 → 26.4 ms, against 26.0 ms with all animations off. Idle main-thread time in a round went from 27–35 to about 20 ms/s. Movement durations are multiplied by `--motion`, which is 0 under `prefers-reduced-motion`. Colour and opacity feedback keeps its normal duration, so outcomes stay perceivable. Shakes and spark bursts are switched off or turned into fades explicitly.

| Moment | Motion | Reduced motion |
|---|---|---|
| Tile press | Face sinks onto its edge (transform); the shadow swaps instantly | Shadow only |
| Tile used / returned | Face lifts toward the entry and fades; drops back | Fade |
| Letter into slot | Pops up from below with a spring | Instant |
| Next slot | Brass outline with a static caret. A blink, even a steps() one, kept the main thread busy at idle | Same |
| Invalid (not-a-word, not-in-rack) | Row shake (420 ms) plus red ghost, or a red flash if the letters are kept | Red ghost / flash, no shake |
| Duplicate, too short | Gentle nudge plus amber/cream ghost | Ghost only |
| Valid | Mint ghost floats up; the word chip pops into the list; score bump and "+N" | Fades only |
| Pangram | Brass ghost with shimmer, a wave across the tiles, a spark burst; pill shimmer | Brass ghost, sparks fade |
| Timer | Bar drains continuously; last 10 s red with a per-second pulse | Drain kept (it carries information), no pulse |
| Countdown | Chip number pops in each second | Fade |
| Overlay | Board blurs and fades under the overlay | Same (no movement) |
| Hero | Tiles drop in with a stagger; text renders immediately (an entrance animation would delay LCP) | No drop |

---

## 6. Verification

- **Screenshots.** Taken with `bench/tools/screenshot.mjs` and a Playwright helper for landscape and animation frames. Phone 390×844 @2x, desktop 1440×900, landscape 844×390. See the table below.
- **axe** (`bench/tools/axe.mjs`, WCAG 2.0/2.1 A+AA + best practice): **0 violations** on `/dev/gallery` (desktop and mobile; every component in every state), the board demo (7 and 10 letters, multiplayer, countdown overlay), `/dev/gallery/landing`, and ux's `/`, `/play` and `/play/multiplayer`. Two issues it found along the way are fixed: the horizontally scrolling opponents strip and the overflowing found-words box were not keyboard-focusable (both are now named, focusable regions). ux reports 0 violations on the room page in lobby, countdown, playing and results.
- **No horizontal scroll.** `/`, `/play`, `/play/multiplayer`, `/settings`, the gallery and the multiplayer board all measure exactly 390 px wide on a 390 px phone (`document.documentElement.scrollWidth`). This caught a real bug. The opponents strip's visually hidden labels were absolutely positioned outside their scroller and widened the in-round page to 803 px. The fix makes each scroller the containing block for its hidden labels.
- **Keyboard.** Brass focus rings on tiles, slots, controls, nav and chips (checked by screenshot). `aria-keyshortcuts` on Submit (Enter), Shuffle (Space) and Clear (Escape), with visible key hints on fine-pointer devices.
- **Types.** `npx tsc --noEmit` is clean for the whole tree.
- **Paint cost and layout shift** (main's final benchmark found three regressions; all fixed). Measured on the ui production build, 390×844, 4× CPU, 80 ms RTT, interleaved runs on one build:
  - **Input → next frame.** As shipped (SVG textures, blurred header): p50 32.9 / p95 83.0 / max 132.6 ms. Now: p50 30.5 / p95 78.1 / max 117.6 ms. No textures at all: p50 29.8 / p95 75.5 / max 123.6 ms. A second run with 8 runs each compared now against no textures (p50 31.1 vs 28.8, p95 73.8 vs 90.3), and the two are indistinguishable.
  - **Load-time layout shift on `/play`: CLS 0.046 → 0.** The per-length progress row used to appear when the puzzle arrived and pushed the words area 77 px down. Now `WordProgress` (`totals: null`) and `RoundTimer` (`endsAt: null`) render same-size placeholders from the first paint. The chips have a fixed height and the count has a reserved width.
  - **Fonts.** next/font's metric-matched fallback faces (`local("Times New Roman")`, `local("Arial")`) made the first layout of `/play` cost 274–279 ms at 4× CPU. With `adjustFontFallback: false` it takes 172 ms, and the landing's CLS falls from 0.0441 to 0.0007 (the size-adjusted Times fallback was re-wrapping the hero heading on swap). `/play` stays at CLS 0.
- **Bundle** (perf's production build, which type-checks): First Load JS is 95 kB for `/`, 121 kB for `/play`, 110 kB for `/play/multiplayer` and 126 kB for the room route, with 87.2 kB shared. v1 was 176–196 kB on every route. Fonts total about 38 kB and are preloaded and self-hosted.
- **Render cost per action.** `Rack` and `EntrySlots` render memoised per-tile and per-slot children, so a tap re-renders only the tile that changed and the two or three slots that changed. `FoundWords` renders memoised chips, so a submit re-renders the new chip and the previously-newest one. `WordProgress`, `ScoreBadge`, `FeedbackBanner`, `RoundTimer`, `Countdown` and `PlayerList` are `React.memo`. All of this needs stable props from the screens; ux uses `useCallback`/`useMemo`. Layout is contained too. Every tile/slot cell is `contain: size layout style` (its size never depends on its content). The board's words area is `contain: strict`, the feedback row is `contain: layout style`, and the score reserves its width, so a tap or a submit re-lays out a few small boxes instead of the board. ux traced a production build at 4× CPU (keydown → next frame): letters p50 16–20 ms (v1 18), submit p50 27–32 ms / p95 48–75 ms (v1 35–45 / 129–133), with about half v1's main-thread work per keystroke.
- **Renders.** `RoundTimer` commits about once per second and nothing else re-renders while idle. Tile sizing never touches JS, so there is no resize work and no layout shift from measurement. The feedback row has a reserved height.

### Before / after

| Screen | v1 (before) | v2 (after) |
|---|---|---|
| Landing, phone | [home-mobile](shots/v1/home-mobile.png) | [ui-home-mobile](shots/v2/ui-home-mobile.png) |
| Landing, desktop | [ui-home-desktop](shots/v1/ui-home-desktop.png) | [ui-home-desktop](shots/v2/ui-home-desktop.png) |
| Solo board, phone | [play-mobile](shots/v1/play-mobile.png) · [ui-play-typed-mobile](shots/v1/ui-play-typed-mobile.png) | [ui-play-mobile](shots/v2/ui-play-mobile.png) · [ui-board-typed-mobile](shots/v2/ui-board-typed-mobile.png) |
| Solo board, desktop | [play-desktop](shots/v1/play-desktop.png) | [ui-play-desktop](shots/v2/ui-play-desktop.png) · [ui-board-desktop](shots/v2/ui-board-desktop.png) |
| 10 letters, multiplayer, phone | (v1 can't fit it) | [ui-board10-multi-mobile](shots/v2/ui-board10-multi-mobile.png) |
| Phone landscape | — | [ui-board-landscape](shots/v2/ui-board-landscape.png) |
| Feedback | — | [valid](shots/v2/ui-feedback-valid-mobile.png) · [pangram](shots/v2/ui-feedback-pangram-mobile.png) · [reject](shots/v2/ui-feedback-reject-mobile.png) |
| Overlays | — | [countdown](shots/v2/ui-countdown-mobile.png) · [paused](shots/v2/ui-paused-desktop.png) |
| Multiplayer hub | [ui-hub-mobile](shots/v1/ui-hub-mobile.png) | [ui-hub-mobile](shots/v2/ui-hub-mobile.png) · [ui-hub-desktop](shots/v2/ui-hub-desktop.png) |
| Lobby | — | [ui-lobby-mobile](shots/v2/ui-lobby-mobile.png) |
| Solo results | — | [ui-results-mobile](shots/v2/ui-results-mobile.png) |
| Gallery | — | [tokens](shots/v2/ui-gallery-tokens.png) · [primitives](shots/v2/ui-gallery-controls.png) · [tiles](shots/v2/ui-gallery-tiles.png) · [board parts](shots/v2/ui-gallery-board-parts.png) · [status](shots/v2/ui-gallery-status.png) · [feedback](shots/v2/ui-gallery-feedback.png) · [players](shots/v2/ui-gallery-players.png) · [results](shots/v2/ui-gallery-results.png) |

What the comparison shows: v1's Score and Progress cards pushed the rack halfway down the phone and left the bottom third empty. v2 puts the rack and controls in the thumb zone and the summary in one compact status row. The 6-slots-for-7-letters bug is gone. The felt and wood textures survive on phones. Typography is consistent (Fraunces display and Figtree UI instead of Inter everywhere), and so are radii, borders and shadows, all from tokens.

---

## 7. Known gaps and follow-ups

- **Full-page captures.** The felt is a fixed layer, so full-page screenshots show the flat `html` felt colour below the first viewport. Real scrolling never shows it.
- **Tailwind default palette.** It is still available through `extend`, as a migration convenience. Once nobody uses `amber-*`/`green-*` utilities, the colours can move from `extend` to `theme` to enforce tokens only.
- **Barrel import.** `@/components/game` is convenient on the board screen only (see §3). A lint rule could enforce per-file imports elsewhere.
- **Icons are PNG.** There is no SVG favicon, because an SVG can't embed Fraunces without outlining the glyph. They are rendered from the same CSS as the tiles.
- **Lobby invite row** (ux's composition). On phones the link field is squeezed next to two buttons; stacking the field above the buttons would read better.
