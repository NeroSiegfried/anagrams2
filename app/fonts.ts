/**
 * Typefaces (AD-11). Self-hosted at build time by next/font: no runtime request to Google, latin subset only,
 * font-display: swap.
 *
 * - Display: Fraunces, one static weight (700) ≈ 18 kB. Tiles, headings, big numbers.
 *   CSS must only ask for weight 700 in var(--font-serif), otherwise the browser synthesises bold.
 * - UI: Figtree, variable weight axis ≈ 20 kB (cheaper than three static weights). Body copy, controls;
 *   has tabular figures for the timer and scores.
 *
 * adjustFontFallback: false on both. next/font's metric-matched fallback faces are `local("Times New Roman")` /
 * `local("Arial")` @font-faces; resolving them made the first layout of /play cost ~275 ms at 4× CPU vs ~150 ms
 * without (measured, bench/.tmp/ux-layout-ab.mjs). They also did not help: the size-adjusted Times fallback
 * re-wrapped the landing hero on swap (CLS 0.044), while the plain stacks in globals.css (Georgia / system UI)
 * measured CLS 0.0009 on /, 0 on /play. Fixed-size boxes (tiles, chips, score, timer) absorb the swap.
 *
 * Wiring (app/layout.tsx, owned by ux):
 *   import { fontVariables } from './fonts'
 *   <html lang="en" className={fontVariables}>
 * globals.css reads the CSS variables (--font-display, --font-sans); no className is needed on <body>.
 */
import { Figtree, Fraunces } from 'next/font/google'

export const fontDisplay = Fraunces({
  subsets: ['latin'],
  weight: '700',
  display: 'swap',
  variable: '--font-display',
  adjustFontFallback: false,
})

export const fontSans = Figtree({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-sans',
  adjustFontFallback: false,
})

/** Put this on <html>. */
export const fontVariables = `${fontDisplay.variable} ${fontSans.variable}`
