/**
 * Server-side room state. Plain JSON-serialisable data (no Maps, Sets, timers or functions) so a RoomStore can keep
 * it in memory or serialise it to Redis. Timers live in the RoomService, not in the state.
 */
import type { PuzzleTotals } from '@/lib/game/types'
import type { RoomPhase, RoomSettings, RoundResults } from '@/lib/game/protocol'

/** Late submissions within this window after endsAt still count (network grace). */
export const SUBMIT_GRACE_MS = 300
/** A disconnected lobby player is removed after this; a disconnected host loses host rights after it. */
export const DISCONNECT_GRACE_MS = 30_000
/** Rooms with nobody connected for this long are deleted. */
export const IDLE_NO_CONNECTION_MS = 30 * 60_000
/** Rooms with no activity (joins, intents, connections) for this long are deleted even if tabs are still open. */
export const IDLE_MAX_MS = 2 * 60 * 60_000
/** Submissions per player per second. */
export const SUBMIT_RATE_LIMIT = 10

export interface PlayerState {
  id: string
  name: string
  kind: 'guest' | 'user'
  /** Join order — "earliest-joined" for host transfer. */
  joinSeq: number
  joinedAt: number
  ready: boolean
  /** Joined during countdown/playing: watches this round, plays from the next one. */
  spectating: boolean
  /** Current/last round. */
  score: number
  /** Accepted words this round, in submission order. */
  words: string[]
  /** Sum of completed rounds. */
  totalScore: number
  /** Open event streams (presence). */
  connections: number
  /** When connections last dropped to 0 (or join time if never connected); null while connected. */
  disconnectedAt: number | null
}

export interface DepartedPlayer {
  playerId: string
  name: string
  score: number
  words: string[]
}

export interface RoundState {
  number: number
  seed: string
  letters: string[]
  /** Counted answers. Server-only until results. */
  answers: string[]
  /** Accepted bonus words (scored, not counted). Never revealed in plaintext. */
  bonus: string[]
  totals: PuzzleTotals
  salt: string
  /** fnv1a32Hex(salt + answer), sorted. */
  hashes: string[]
  /** fnv1a32Hex(salt + bonus word), sorted. */
  bonusHashes: string[]
  startsAt: number
  endsAt: number
  /** Participants who explicitly left mid-round keep their line in the results. */
  departed: DepartedPlayer[]
}

export interface RoomState {
  code: string
  version: number
  phase: RoomPhase
  settings: RoomSettings
  hostId: string
  /** In join order. */
  players: PlayerState[]
  round: RoundState | null
  results: RoundResults | null
  /** Completed + current rounds; the next round's number is roundsStarted + 1. */
  roundsStarted: number
  nextJoinSeq: number
  createdAt: number
  /** Last join/intent/connection — drives idle cleanup. */
  lastActivityAt: number
  /** Last moment anyone had an open stream (or creation). */
  lastConnectedAt: number
}
