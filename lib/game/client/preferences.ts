'use client'
/**
 * Player preferences, remembered in localStorage (every access wrapped: private mode, blocked storage and quota
 * errors must never break the game). Shared across components with useSyncExternalStore; the server snapshot is the
 * defaults, so hydration never mismatches.
 */
import { useCallback, useSyncExternalStore } from 'react'
import { MAX_DURATION_SEC, MIN_DURATION_SEC, RACK_LENGTHS, type RackLength } from '../types'
import { DEFAULT_SOLO_DURATION_SEC, DEFAULT_SOLO_LENGTH, PREFS_KEY } from './solo-boot'

export interface Preferences {
  sound: boolean
  haptics: boolean
  /** Solo rack length. */
  length: RackLength
  /** Solo round length in seconds. */
  durationSec: number
}

export const DEFAULT_PREFERENCES: Preferences = Object.freeze({
  sound: true,
  haptics: true,
  length: DEFAULT_SOLO_LENGTH as RackLength,
  durationSec: DEFAULT_SOLO_DURATION_SEC,
})

/** Duration choices offered in pickers (seconds). */
export const DURATION_CHOICES = [30, 60, 90, 120, 180, 300] as const

// Shared with the /play boot script (solo-boot.ts), which reads the remembered length before React loads.
const KEY = PREFS_KEY

export function clampLength(n: unknown, fallback: RackLength = DEFAULT_PREFERENCES.length): RackLength {
  const v = typeof n === 'string' ? Number(n) : n
  return (RACK_LENGTHS as readonly unknown[]).includes(v) ? (v as RackLength) : fallback
}

export function clampDuration(n: unknown, fallback: number = DEFAULT_PREFERENCES.durationSec): number {
  const v = typeof n === 'string' ? Number(n) : n
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback
  return Math.min(MAX_DURATION_SEC, Math.max(MIN_DURATION_SEC, Math.round(v)))
}

function sanitize(raw: unknown): Preferences {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    sound: typeof r.sound === 'boolean' ? r.sound : DEFAULT_PREFERENCES.sound,
    haptics: typeof r.haptics === 'boolean' ? r.haptics : DEFAULT_PREFERENCES.haptics,
    length: clampLength(r.length),
    durationSec: clampDuration(r.durationSec),
  }
}

let current: Preferences | null = null
const listeners = new Set<() => void>()

/** Parse a stored preferences string (null, malformed or partial values fall back to the defaults). */
export function parsePreferences(raw: string | null): Preferences {
  if (!raw) return DEFAULT_PREFERENCES
  try {
    return sanitize(JSON.parse(raw))
  } catch {
    return DEFAULT_PREFERENCES
  }
}

function read(): Preferences {
  try {
    return parsePreferences(window.localStorage.getItem(KEY))
  } catch {
    return DEFAULT_PREFERENCES
  }
}

export function getPreferences(): Preferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES
  if (!current) current = read()
  return current
}

export function setPreferences(patch: Partial<Preferences>): Preferences {
  const next = sanitize({ ...getPreferences(), ...patch })
  current = next
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Storage unavailable: keep the in-memory value for this page.
  }
  listeners.forEach((l) => l())
  return next
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return
    current = read()
    listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

const serverSnapshot = () => DEFAULT_PREFERENCES

export function usePreferences(): [Preferences, (patch: Partial<Preferences>) => void] {
  const prefs = useSyncExternalStore(subscribe, getPreferences, serverSnapshot)
  const update = useCallback((patch: Partial<Preferences>) => {
    setPreferences(patch)
  }, [])
  return [prefs, update]
}

// -------------------------------------------------------------------------------------------------------------
// Personal bests (solo, per length × duration), kept locally so results can celebrate a best even without a DB.

const BEST_KEY = 'anagrams:best:v2'

export function readBest(length: number, durationSec: number): number {
  try {
    const all = JSON.parse(window.localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, unknown>
    const v = all[`${length}:${durationSec}`]
    return typeof v === 'number' && Number.isFinite(v) ? v : 0
  } catch {
    return 0
  }
}

/** Records `score` if it beats the stored best. Returns the previous best. */
export function recordBest(length: number, durationSec: number, score: number): number {
  const previous = readBest(length, durationSec)
  if (score > previous) {
    try {
      const all = JSON.parse(window.localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, unknown>
      all[`${length}:${durationSec}`] = score
      window.localStorage.setItem(BEST_KEY, JSON.stringify(all))
    } catch {
      // ignore
    }
  }
  return previous
}
