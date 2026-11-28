/**
 * Shared domain contract for Anagrams v2.
 *
 * This file is a CONTRACT between the three redesign workstreams (perf / ux / ui) and is described in
 * docs/architecture/README.md. Adding optional fields is fine; renaming or removing anything requires
 * telling the other workstreams first (see "Changing a contract" in docs/architecture/contracts.md).
 */

/** A single lowercase letter a–z. */
export type Letter = string

/** Shortest word that counts. */
export const MIN_WORD_LENGTH = 3

/** Rack sizes the game supports (letters per puzzle). */
export const RACK_LENGTHS = [5, 6, 7, 8, 9, 10] as const
export type RackLength = (typeof RACK_LENGTHS)[number]

/** Round duration bounds, in seconds. */
export const MIN_DURATION_SEC = 30
export const MAX_DURATION_SEC = 300

export interface PuzzleTotals {
  /** Number of valid answers. */
  words: number
  /** Sum of points of every valid answer. */
  maxScore: number
  /** Answers per word length, e.g. { 3: 12, 4: 9, 5: 4, 6: 1 }. */
  byLength: Record<number, number>
}

/**
 * A puzzle is fully determined by (length, seed): same inputs ⇒ same letters and answers, on any server.
 * `id` is `${length}:${seed}`.
 */
export interface Puzzle {
  id: string
  seed: string
  length: number
  /** The scrambled rack, lowercase. */
  letters: Letter[]
  totals: PuzzleTotals
}

/** Solo puzzles ship their answers so validation is instant (no request per word) and works offline. */
export interface SoloPuzzle extends Puzzle {
  /**
   * The answers that count: common English and local (e.g. Nigerian English) words. `totals` and the "missed" list
   * are computed from these only. Sorted by length (desc) then alphabetically.
   */
  answers: string[]
  /** Every other accepted word (rare, archaic, technical…): scores normally but never counts as missed. Same order. */
  bonus: string[]
}

/** Why a submitted word was not accepted. */
export type RejectReason = 'too-short' | 'not-in-rack' | 'not-a-word' | 'duplicate' | 'round-over'

/** Result of judging one submitted word. Produced by the same pure function on client and server. */
export type SubmitOutcome =
  | { ok: true; word: string; points: number; /** uses every letter in the rack */ pangram: boolean }
  | { ok: false; word: string; reason: RejectReason }

/** A tile in the player's rack. `id` is the tile's index in the original puzzle rack and never changes (stable React key / animation id). */
export interface RackTile {
  id: number
  letter: Letter
}

export interface FoundWord {
  word: string
  points: number
  pangram: boolean
  /** A bonus word (accepted and scored, but not part of the puzzle's counted total). */
  bonus?: boolean
}

/** What the UI should react to after a submission (or a local rejection). `nonce` changes on every event so identical consecutive outcomes still animate. */
export type FeedbackKind = 'valid' | 'pangram' | RejectReason
export interface Feedback {
  kind: FeedbackKind
  word: string
  points?: number
  nonce: number
}

/** Who the current browser is. Guests get an identity automatically (signed cookie); accounts are optional. */
export interface Identity {
  id: string
  name: string
  kind: 'guest' | 'user'
}

/** Server capabilities the UI can adapt to (e.g. hide "Sign in" when no database is configured). */
export interface ServerFeatures {
  accounts: boolean
  leaderboard: boolean
}

export interface MeResponse {
  identity: Identity
  features: ServerFeatures
}
