/**
 * The room state machine (AD-4, contracts.md §4) as functions over plain RoomState.
 *
 *   lobby ──start──▶ countdown ──(startsAt)──▶ playing ──(endsAt + grace)──▶ results ──rematch──▶ lobby
 *
 * Every function mutates the given state in place and is deterministic given its inputs (time is passed in), so the
 * same code runs inside a RoomStore.update() for memory or Redis stores and is unit-testable without timers.
 * Phase transitions are derived from timestamps by `advance()`: timers only decide WHEN to call it.
 */
import { answerHash } from '@/lib/game/core/hash'
import { judge } from '@/lib/game/core/judge'
import { sortAnswers } from '@/lib/game/core/solver'
import type { SubmitOutcome } from '@/lib/game/types'
import {
  COUNTDOWN_MS,
  MIN_PLAYERS,
  type PlayerPublic,
  type RoomError,
  type RoomSettings,
  type RoomSnapshot,
  type RoundResults,
} from '@/lib/game/protocol'
import { applySettingsPatch } from './settings'
import {
  DISCONNECT_GRACE_MS,
  SUBMIT_GRACE_MS,
  type PlayerState,
  type RoomState,
  type RoundState,
} from './types'

export interface RoomFailure {
  ok: false
  error: RoomError
  message: string
}
export const fail = (error: RoomError, message: string): RoomFailure => ({ ok: false, error, message })

export interface NewPlayer {
  id: string
  name: string
  kind: 'guest' | 'user'
}

/** What a round needs from the puzzle generator. */
export interface RoundPuzzle {
  letters: string[]
  /** Counted answers. */
  answers: string[]
  /** Accepted words that don't count toward totals. */
  bonus?: string[]
  totals: RoundState['totals']
}

// ── Construction ─────────────────────────────────────────────────────────────────────────────────────────────────

export function createRoomState(code: string, host: NewPlayer, settings: RoomSettings, now: number): RoomState {
  const room: RoomState = {
    code,
    version: 1,
    phase: 'lobby',
    settings: { ...settings },
    hostId: host.id,
    players: [],
    round: null,
    results: null,
    roundsStarted: 0,
    nextJoinSeq: 0,
    createdAt: now,
    lastActivityAt: now,
    lastConnectedAt: now,
  }
  addPlayer(room, host, now)
  return room
}

/** Unique display name inside the room: "Clever Fox", "Clever Fox 2", … */
function uniqueName(room: RoomState, name: string, selfId: string): string {
  const taken = new Set(room.players.filter((p) => p.id !== selfId).map((p) => p.name.toLowerCase()))
  if (!taken.has(name.toLowerCase())) return name
  for (let i = 2; ; i++) {
    const suffix = ` ${i}`
    const candidate = name.slice(0, 20 - suffix.length) + suffix
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
}

function addPlayer(room: RoomState, who: NewPlayer, now: number): PlayerState {
  const player: PlayerState = {
    id: who.id,
    name: uniqueName(room, who.name, who.id),
    kind: who.kind,
    joinSeq: room.nextJoinSeq++,
    joinedAt: now,
    ready: false,
    spectating: room.phase === 'countdown' || room.phase === 'playing',
    score: 0,
    words: [],
    totalScore: 0,
    connections: 0,
    // The grace period starts at join: someone who joins but never opens a stream is eventually removed.
    disconnectedAt: now,
  }
  room.players.push(player)
  return player
}

export function findPlayer(room: RoomState, id: string): PlayerState | undefined {
  return room.players.find((p) => p.id === id)
}

function bump(room: RoomState, now: number): void {
  room.version++
  room.lastActivityAt = now
}

// ── Host & membership ────────────────────────────────────────────────────────────────────────────────────────────

/** Earliest-joined connected player (excluding `exceptId`), else earliest-joined at all. */
function nextHost(room: RoomState, exceptId?: string): PlayerState | undefined {
  const candidates = room.players.filter((p) => p.id !== exceptId).sort((a, b) => a.joinSeq - b.joinSeq)
  return candidates.find((p) => p.connections > 0) ?? candidates[0]
}

/** Remove a player; passes host on if needed. Mid-round participants keep their result line. */
export function removePlayer(room: RoomState, id: string): PlayerState | undefined {
  const idx = room.players.findIndex((p) => p.id === id)
  if (idx === -1) return undefined
  const [player] = room.players.splice(idx, 1)
  if (room.round && (room.phase === 'countdown' || room.phase === 'playing') && !player.spectating) {
    room.round.departed.push({ playerId: player.id, name: player.name, score: player.score, words: player.words.slice() })
  }
  if (room.hostId === id) {
    const next = nextHost(room)
    if (next) room.hostId = next.id
  }
  return player
}

export function join(room: RoomState, who: NewPlayer, now: number): { ok: true; changed: boolean } | RoomFailure {
  const existing = findPlayer(room, who.id)
  if (existing) return { ok: true, changed: false } // idempotent
  if (room.players.length >= room.settings.maxPlayers) return fail('room-full', 'This room is full')
  addPlayer(room, who, now)
  bump(room, now)
  return { ok: true, changed: true }
}

export function rename(room: RoomState, id: string, name: string, now: number): boolean {
  const p = findPlayer(room, id)
  if (!p) return false
  const unique = uniqueName(room, name, id)
  if (p.name === unique) return false
  p.name = unique
  bump(room, now)
  return true
}

// ── Presence ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** A stream opened. Returns true if the player's `connected` flag flipped. */
export function connect(room: RoomState, id: string, now: number): boolean {
  const p = findPlayer(room, id)
  if (!p) return false
  p.connections++
  room.lastConnectedAt = now
  if (p.connections !== 1) return false
  p.disconnectedAt = null
  bump(room, now)
  return true
}

/** A stream closed. Returns true if the player's `connected` flag flipped. */
export function disconnect(room: RoomState, id: string, now: number): boolean {
  const p = findPlayer(room, id)
  if (!p || p.connections === 0) return false
  p.connections--
  if (room.players.some((x) => x.connections > 0)) room.lastConnectedAt = now
  if (p.connections !== 0) return false
  p.disconnectedAt = now
  room.lastConnectedAt = now
  bump(room, now)
  return true
}

export function connectedCount(room: RoomState): number {
  return room.players.filter((p) => p.connections > 0).length
}

// ── Intents ──────────────────────────────────────────────────────────────────────────────────────────────────────

export type IntentOk = { ok: true; changed: boolean; outcome?: SubmitOutcome; kickedId?: string; roundStarted?: boolean }
export type IntentResult = IntentOk | RoomFailure

function requireMember(room: RoomState, id: string): PlayerState | RoomFailure {
  return findPlayer(room, id) ?? fail('not-in-room', 'You are not in this room')
}
const isFailure = (x: PlayerState | RoomFailure): x is RoomFailure => 'ok' in x && x.ok === false

export function setReady(room: RoomState, id: string, ready: boolean, now: number): IntentResult {
  const p = requireMember(room, id)
  if (isFailure(p)) return p
  if (room.phase !== 'lobby') return fail('bad-phase', 'Readiness can only change in the lobby')
  if (p.ready === ready) return { ok: true, changed: false }
  p.ready = ready
  bump(room, now)
  return { ok: true, changed: true }
}

export function updateSettings(room: RoomState, id: string, patch: unknown, now: number): IntentResult {
  const p = requireMember(room, id)
  if (isFailure(p)) return p
  if (room.hostId !== id) return fail('not-host', 'Only the host can change settings')
  if (room.phase !== 'lobby') return fail('bad-phase', 'Settings can only change in the lobby')
  const merged = applySettingsPatch(room.settings, patch)
  if (!merged.ok) return fail('invalid', merged.message)
  const settings = merged.settings
  if (settings.maxPlayers < room.players.length) {
    return fail('invalid', `maxPlayers can't be below the current player count (${room.players.length})`)
  }
  const same = (Object.keys(settings) as Array<keyof RoomSettings>).every((k) => settings[k] === room.settings[k])
  if (same) return { ok: true, changed: false }
  room.settings = { ...settings }
  bump(room, now)
  return { ok: true, changed: true }
}

export function kick(room: RoomState, id: string, targetId: string, now: number): IntentResult {
  const p = requireMember(room, id)
  if (isFailure(p)) return p
  if (room.hostId !== id) return fail('not-host', 'Only the host can remove players')
  if (room.phase !== 'lobby') return fail('bad-phase', 'Players can only be removed in the lobby')
  if (targetId === id) return fail('invalid', "You can't remove yourself; use leave")
  if (!findPlayer(room, targetId)) return fail('invalid', 'No such player in this room')
  removePlayer(room, targetId)
  bump(room, now)
  return { ok: true, changed: true, kickedId: targetId }
}

export function leave(room: RoomState, id: string, now: number): IntentResult {
  const p = requireMember(room, id)
  if (isFailure(p)) return p
  removePlayer(room, id)
  bump(room, now)
  return { ok: true, changed: true }
}

/** Host starts a round: lobby → countdown. `puzzle` comes from the dictionary; `salt` is random per round. */
export function start(
  room: RoomState,
  id: string,
  now: number,
  makeRound: () => { seed: string; salt: string; puzzle: RoundPuzzle },
): IntentResult {
  const p = requireMember(room, id)
  if (isFailure(p)) return p
  if (room.hostId !== id) return fail('not-host', 'Only the host can start the round')
  if (room.phase !== 'lobby') return fail('bad-phase', 'A round is already in progress')
  if (room.players.length < MIN_PLAYERS) return fail('invalid', `At least ${MIN_PLAYERS} players are needed`)
  const notReady = room.players.filter((x) => x.id !== room.hostId && !x.ready)
  if (notReady.length) return fail('invalid', `Waiting for ${notReady.map((x) => x.name).join(', ')} to be ready`)

  const { seed, salt, puzzle } = makeRound()
  const startsAt = now + COUNTDOWN_MS
  const bonus = (puzzle.bonus ?? []).slice()
  room.roundsStarted++
  room.round = {
    number: room.roundsStarted,
    seed,
    letters: puzzle.letters.slice(),
    answers: puzzle.answers.slice(),
    bonus,
    totals: puzzle.totals,
    salt,
    hashes: puzzle.answers.map((w) => answerHash(salt, w)).sort(),
    bonusHashes: bonus.map((w) => answerHash(salt, w)).sort(),
    startsAt,
    endsAt: startsAt + room.settings.durationSec * 1000,
    departed: [],
  }
  room.results = null
  for (const x of room.players) {
    x.score = 0
    x.words = []
    x.spectating = false
  }
  room.phase = 'countdown'
  bump(room, now)
  return { ok: true, changed: true, roundStarted: true }
}

/**
 * Judge a word for a player (the authority; clients only predict). Window: startsAt ≤ now ≤ endsAt + 300 ms.
 * Callers run `advance()` first so phase reflects time.
 */
export function submit(room: RoomState, id: string, rawWord: unknown, now: number): IntentResult {
  const p = requireMember(room, id)
  if (isFailure(p)) return p
  if (typeof rawWord !== 'string' || rawWord.length > 64) return fail('invalid', 'word must be a string')
  if (room.phase === 'lobby' || !room.round) return fail('bad-phase', 'No round in progress')
  if (p.spectating) return fail('bad-phase', "You're watching this round; you'll play the next one")

  const round = room.round
  const found = new Set(p.words)
  const answers = new Set(round.bonus?.length ? [...round.answers, ...round.bonus] : round.answers)
  const outcome = judge(rawWord, {
    rack: round.letters,
    isAnswer: (w) => answers.has(w),
    found,
    now,
    startsAt: round.startsAt,
    endsAt: round.endsAt,
    graceMs: SUBMIT_GRACE_MS,
  })
  if (!outcome.ok) {
    room.lastActivityAt = now
    return { ok: true, changed: false, outcome }
  }
  p.words.push(outcome.word)
  p.score += outcome.points
  bump(room, now)
  return { ok: true, changed: true, outcome }
}

export function rematch(room: RoomState, id: string, now: number): IntentResult {
  const p = requireMember(room, id)
  if (isFailure(p)) return p
  if (room.hostId !== id) return fail('not-host', 'Only the host can start a rematch')
  if (room.phase !== 'results') return fail('bad-phase', 'Rematch is only possible after a round')
  for (const x of room.players) {
    x.score = 0
    x.words = []
    x.ready = false
    x.spectating = false
  }
  room.round = null
  room.results = null
  room.phase = 'lobby'
  bump(room, now)
  return { ok: true, changed: true }
}

// ── Time ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface AdvanceResult {
  changed: boolean
  /** The round finished during this call (results were computed). */
  roundCompleted: boolean
  /** Ids removed by the lobby disconnect grace. */
  removed: string[]
}

function finishRound(room: RoomState): void {
  const round = room.round as RoundState
  const participants = room.players.filter((p) => !p.spectating)
  const ranking: RoundResults['ranking'] = participants
    .map((p) => ({ playerId: p.id, name: p.name, score: p.score, words: sortAnswers(p.words) }))
    .concat(round.departed.map((d) => ({ ...d, words: sortAnswers(d.words) })))
  ranking.sort((a, b) => b.score - a.score) // stable: ties keep join order
  for (const p of participants) p.totalScore += p.score
  room.results = { number: round.number, ranking, answers: round.answers.slice(), totals: round.totals }
  room.phase = 'results'
}

/**
 * Apply everything that is due at `now`: countdown → playing, playing → results (at endsAt + grace), lobby
 * disconnect-grace removals, and host hand-over when the host has been gone longer than the grace.
 */
export function advance(room: RoomState, now: number): AdvanceResult {
  let changed = false
  let roundCompleted = false
  const removed: string[] = []

  if (room.phase === 'countdown' && room.round && now >= room.round.startsAt) {
    room.phase = 'playing'
    changed = true
  }
  if (room.phase === 'playing' && room.round && now >= room.round.endsAt + SUBMIT_GRACE_MS) {
    finishRound(room)
    changed = true
    roundCompleted = true
  }
  if (room.phase === 'lobby') {
    for (const p of room.players.slice()) {
      if (p.connections === 0 && p.disconnectedAt !== null && now - p.disconnectedAt >= DISCONNECT_GRACE_MS) {
        removePlayer(room, p.id)
        removed.push(p.id)
        changed = true
      }
    }
  }
  const host = findPlayer(room, room.hostId)
  if (host && host.connections === 0 && host.disconnectedAt !== null && now - host.disconnectedAt >= DISCONNECT_GRACE_MS) {
    const next = room.players
      .filter((p) => p.id !== host.id && p.connections > 0)
      .sort((a, b) => a.joinSeq - b.joinSeq)[0]
    if (next) {
      room.hostId = next.id
      changed = true
    }
  }
  if (changed) {
    room.version++
  }
  return { changed, roundCompleted, removed }
}

/** Next instant at which `advance()` would change something (for scheduling), or null. */
export function nextDueAt(room: RoomState): number | null {
  const due: number[] = []
  if (room.phase === 'countdown' && room.round) due.push(room.round.startsAt)
  if (room.phase === 'playing' && room.round) due.push(room.round.endsAt + SUBMIT_GRACE_MS)
  for (const p of room.players) {
    if (p.connections !== 0 || p.disconnectedAt === null) continue
    if (room.phase === 'lobby' || p.id === room.hostId) due.push(p.disconnectedAt + DISCONNECT_GRACE_MS)
  }
  return due.length ? Math.min(...due) : null
}

// ── Views ────────────────────────────────────────────────────────────────────────────────────────────────────────

export function toPlayerPublic(room: RoomState, p: PlayerState): PlayerPublic {
  const isHost = p.id === room.hostId
  return {
    id: p.id,
    name: p.name,
    isHost,
    ready: isHost || p.ready,
    connected: p.connections > 0,
    score: p.score,
    wordCount: p.words.length,
    totalScore: p.totalScore,
    spectating: p.spectating,
  }
}

/** The room as seen by one player (`viewerId` null/non-member → meId null, myWords []). */
export function toSnapshot(room: RoomState, viewerId: string | null, now: number): RoomSnapshot {
  const viewer = viewerId ? findPlayer(room, viewerId) : undefined
  const round = room.round
  return {
    code: room.code,
    version: room.version,
    meId: viewer ? viewer.id : null,
    phase: room.phase,
    settings: { ...room.settings },
    hostId: room.hostId,
    players: room.players.map((p) => toPlayerPublic(room, p)),
    round: round
      ? {
          number: round.number,
          letters: round.letters.slice(),
          startsAt: round.startsAt,
          endsAt: round.endsAt,
          totals: round.totals,
          check: { salt: round.salt, hashes: round.hashes, bonusHashes: round.bonusHashes ?? [] },
        }
      : null,
    results: room.results,
    myWords: viewer ? viewer.words.slice() : [],
    serverNow: now,
  }
}
