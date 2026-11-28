/**
 * Multiplayer room protocol for Anagrams v2 (CONTRACT — see docs/architecture/contracts.md).
 *
 * Model: the server owns all room state (server-authoritative). Clients send *intents* over HTTP POST and receive
 * *snapshots* over a Server-Sent Events stream. Every snapshot carries a monotonically increasing `version`;
 * clients ignore anything older than what they already have. Times are epoch milliseconds on the SERVER clock;
 * clients convert with an estimated clock offset (see `serverNow`).
 */
import type { Letter, PuzzleTotals, SubmitOutcome } from './types'

export type RoomPhase = 'lobby' | 'countdown' | 'playing' | 'results'

/** Room codes: 5 chars from this alphabet (no 0/O/1/I/L), e.g. "K7QMX". Case-insensitive on input. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const ROOM_CODE_LENGTH = 5

export const MIN_PLAYERS = 2
export const MAX_PLAYERS = 8
/** Pre-round countdown shown to everyone after the host presses start. */
export const COUNTDOWN_MS = 3000

export interface RoomSettings {
  /** Rack size, 5–10. */
  length: number
  /** Round length in seconds, 30–300. */
  durationSec: number
  /** 2–8. */
  maxPlayers: number
  /** Listed in the public lobby browser. */
  isPublic: boolean
}

export interface PlayerPublic {
  id: string
  name: string
  isHost: boolean
  /** Lobby readiness (the host is implicitly ready). */
  ready: boolean
  /** Has at least one open event stream. Disconnected players keep their seat for a grace period. */
  connected: boolean
  /** Score in the current/last round. */
  score: number
  /** Words found in the current/last round. Opponents' actual words are never revealed before results. */
  wordCount: number
  /** Cumulative score across all rounds played in this room. */
  totalScore: number
  /** Joined while a round was in progress: watches this round, plays from the next one, not ranked in its results. */
  spectating: boolean
}

/**
 * Lets clients judge words instantly without receiving the answer list in plain text:
 * hash = fnv1a32Hex(salt + word) (see lib/game/core/hash.ts). The server remains the only authority on scoring.
 */
export interface RoundCheck {
  salt: string
  /** Hashes of the counted answers (RoundPublic.totals describes these). */
  hashes: string[]
  /** Hashes of bonus words: accepted and scored, but not counted in totals or shown as missed. */
  bonusHashes: string[]
}

export interface RoundPublic {
  /** 1-based round number within the room. */
  number: number
  letters: Letter[]
  /** Server-clock epoch ms when play begins (end of countdown). */
  startsAt: number
  /** Server-clock epoch ms when play ends. */
  endsAt: number
  totals: PuzzleTotals
  check: RoundCheck
}

export interface RoundResults {
  number: number
  /** Sorted by score desc. */
  ranking: Array<{ playerId: string; name: string; score: number; words: string[] }>
  /** Every valid answer, revealed only after the round ends. */
  answers: string[]
  totals: PuzzleTotals
}

/** A room as seen by ONE player (snapshots are personalised: `myWords`). */
export interface RoomSnapshot {
  code: string
  version: number
  /** The requesting player's id, or null when the requester is not a member of the room. */
  meId: string | null
  phase: RoomPhase
  settings: RoomSettings
  hostId: string
  players: PlayerPublic[]
  /** Present in countdown / playing / results. */
  round: RoundPublic | null
  /** Present in results. */
  results: RoundResults | null
  /** Words the requesting player has had accepted this round (lets a refreshed tab recover its state). */
  myWords: string[]
  /** Server clock at the moment this snapshot was serialised (epoch ms) — used for clock-offset estimation. */
  serverNow: number
}

/** Client → server. POST /api/rooms/[code]/actions with one of these as the JSON body. */
export type RoomIntent =
  | { type: 'ready'; ready: boolean }
  | { type: 'start' } // host, lobby → countdown
  | { type: 'submit'; word: string } // playing
  | { type: 'settings'; settings: Partial<RoomSettings> } // host, lobby
  | { type: 'kick'; playerId: string } // host, lobby
  | { type: 'leave' }
  | { type: 'rematch' } // host, results → lobby (next round)

export type RoomError =
  | 'not-found'
  | 'not-in-room'
  | 'not-host'
  | 'bad-phase'
  | 'room-full'
  | 'invalid'
  | 'rate-limited'

export type IntentResponse =
  | { ok: true; version: number; serverNow: number; outcome?: SubmitOutcome }
  | { ok: false; error: RoomError; message: string }

/**
 * Server → client over SSE (GET /api/rooms/[code]/events). Each SSE message uses `event: <type>` and
 * `data: <JSON of the event>`. A `snapshot` is always sent first on connect.
 */
export type RoomEvent =
  | { type: 'snapshot'; room: RoomSnapshot }
  | { type: 'ping'; serverNow: number }
  | { type: 'closed'; reason: 'kicked' | 'room-closed' }

/** GET /api/rooms — public lobbies for the browser. */
export interface PublicRoomSummary {
  code: string
  hostName: string
  players: number
  maxPlayers: number
  length: number
  durationSec: number
  phase: RoomPhase
}
