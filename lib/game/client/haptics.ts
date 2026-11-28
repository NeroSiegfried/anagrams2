'use client'
/** Short vibrations on phones that support them (Android Chrome; iOS ignores navigator.vibrate). Prefs-gated. */
import { getPreferences } from './preferences'

export type HapticName = 'valid' | 'pangram' | 'invalid'

const PATTERNS: Record<HapticName, number | number[]> = {
  valid: 12,
  pangram: [18, 40, 18, 40, 48],
  invalid: [28, 50, 28],
}

export function vibrate(name: HapticName): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  if (!getPreferences().haptics) return
  try {
    navigator.vibrate(PATTERNS[name])
  } catch {
    // Some browsers throw when called without a recent user gesture.
  }
}
