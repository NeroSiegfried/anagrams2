/**
 * Word judging — the single rule implementation used by the client reducer (optimistic feedback), the room service
 * (authoritative multiplayer judging) and POST /api/solo/results (re-validation). See contracts.md §1.
 */
import { MIN_WORD_LENGTH, type SubmitOutcome } from '../types'
import { canSpell } from './rack'
import { scoreWord } from './scoring'

export interface JudgeContext {
  /** The puzzle letters (lowercase). */
  rack: readonly string[]
  /** Set lookup (solo/server) or hash lookup (multiplayer client). Receives the normalised word. */
  isAnswer: (word: string) => boolean
  /** Words already accepted for this player (normalised). */
  found: ReadonlySet<string>
  /** Optional round-window check (epoch ms on the same clock). */
  now?: number
  /** When set together with `now`, submissions before this instant are `round-over` (not started yet). */
  startsAt?: number
  endsAt?: number
  /** Extra time after `endsAt` that still counts (network grace). Default 0. */
  graceMs?: number
}

/** Trim and lowercase — the canonical form of a submitted word. */
export function normalizeWord(raw: string): string {
  return raw.trim().toLowerCase()
}

/**
 * Judge one submission. Checks, in order: round-over → too-short → not-in-rack → duplicate → not-a-word.
 * `pangram` is true when the word uses every rack letter.
 */
export function judge(rawWord: string, ctx: JudgeContext): SubmitOutcome {
  const word = normalizeWord(rawWord)

  if (ctx.now !== undefined) {
    if (ctx.endsAt !== undefined && ctx.now > ctx.endsAt + (ctx.graceMs ?? 0)) {
      return { ok: false, word, reason: 'round-over' }
    }
    if (ctx.startsAt !== undefined && ctx.now < ctx.startsAt) {
      return { ok: false, word, reason: 'round-over' }
    }
  }
  if (word.length < MIN_WORD_LENGTH) return { ok: false, word, reason: 'too-short' }
  if (!canSpell(word, ctx.rack)) return { ok: false, word, reason: 'not-in-rack' }
  if (ctx.found.has(word)) return { ok: false, word, reason: 'duplicate' }
  if (!ctx.isAnswer(word)) return { ok: false, word, reason: 'not-a-word' }

  return { ok: true, word, points: scoreWord(word.length), pangram: word.length === ctx.rack.length }
}
