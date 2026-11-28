/**
 * Deterministic puzzle generation (AD-2): (length, seed) + word source ⇒ the same puzzle on every server.
 * Pure — the word source (base-word lists + anagram index) is injected; on the server it is the in-memory dictionary.
 */
import { RACK_LENGTHS, type RackLength, type SoloPuzzle } from '../types'
import { mulberry32, seedFrom, shuffle } from './rng'
import { solve, totalsFor } from './solver'

export interface PuzzleSource {
  /** Base-word candidates for a rack length, in a stable order (the order is part of determinism). */
  baseWords(length: number): readonly string[]
  /** Anagram index: signature (sorted letters) → every accepted word. */
  lookup(signature: string): readonly string[] | undefined
  /**
   * Whether an accepted word counts toward the puzzle's total (and can be "missed"). Words for which it returns false
   * become bonus words. Omitted → every word counts.
   */
  isCore?(word: string): boolean
}

/** Seeds: 1–64 chars of [A-Za-z0-9_-] (random seeds are 8 base36 chars; daily seeds are `daily-YYYY-MM-DD`). */
const SEED_RE = /^[A-Za-z0-9_-]{1,64}$/

export function isValidSeed(seed: unknown): seed is string {
  return typeof seed === 'string' && SEED_RE.test(seed)
}

export function isRackLength(n: unknown): n is RackLength {
  return typeof n === 'number' && (RACK_LENGTHS as readonly number[]).includes(n)
}

export function puzzleId(length: number, seed: string): string {
  return `${length}:${seed}`
}

/** Parse `"7:k3j9x2"` → `{ length: 7, seed: "k3j9x2" }`, or null when malformed. */
export function parsePuzzleId(id: unknown): { length: RackLength; seed: string } | null {
  if (typeof id !== 'string') return null
  const i = id.indexOf(':')
  if (i <= 0) return null
  const lengthStr = id.slice(0, i)
  if (!/^\d{1,2}$/.test(lengthStr)) return null
  const length = Number(lengthStr)
  const seed = id.slice(i + 1)
  if (!isRackLength(length) || !isValidSeed(seed)) return null
  return { length, seed }
}

/** Seed of the daily puzzle for a UTC date. */
export function dailySeed(date: Date = new Date()): string {
  return `daily-${date.toISOString().slice(0, 10)}`
}

const SCRAMBLE_ATTEMPTS = 24

/**
 * Scramble `base` so the rack never reads as the base word — nor as any other full-length answer
 * (that would hand the player the pangram).
 */
export function scrambleLetters(base: string, rand: () => number, avoid: ReadonlySet<string>): string[] {
  const chars = base.split('')
  for (let attempt = 0; attempt < SCRAMBLE_ATTEMPTS; attempt++) {
    const s = shuffle(chars, rand)
    const joined = s.join('')
    if (joined !== base && !avoid.has(joined)) return s
  }
  // Practically unreachable; deterministic fallback: first rotation that isn't an answer, else any rotation ≠ base.
  let fallback: string[] | null = null
  for (let r = 1; r < chars.length; r++) {
    const rotated = chars.slice(r).concat(chars.slice(0, r))
    const joined = rotated.join('')
    if (joined === base) continue
    if (!avoid.has(joined)) return rotated
    fallback ??= rotated
  }
  return fallback ?? chars
}

/**
 * Generate the puzzle for (length, seed). Throws if the source has no base words for that length.
 * `id` = `${length}:${seed}`; the PRNG is seeded from the id so the same seed differs across lengths.
 */
export function generatePuzzle(length: number, seed: string, source: PuzzleSource): SoloPuzzle {
  const id = puzzleId(length, seed)
  const candidates = source.baseWords(length)
  if (candidates.length === 0) throw new Error(`No base words for length ${length}`)

  const rand = mulberry32(seedFrom(id))
  const base = candidates[Math.floor(rand() * candidates.length)]
  const accepted = solve(base.split(''), (sig) => source.lookup(sig))
  const isCore = source.isCore ? (w: string) => source.isCore!(w) : () => true
  const answers = accepted.filter(isCore)
  const bonus = accepted.filter((w) => !isCore(w))
  const fullLength = new Set(accepted.filter((w) => w.length === base.length))
  fullLength.add(base)
  const letters = scrambleLetters(base, rand, fullLength)

  return { id, seed, length, letters, totals: totalsFor(answers), answers, bonus }
}
