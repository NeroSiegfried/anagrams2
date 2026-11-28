/**
 * RoomService: the authoritative multiplayer engine (AD-4/5/6). Wraps the pure state machine with:
 *   - a RoomStore (atomic updates), a RealtimeBus (fan-out), server timers (phase changes, disconnect grace),
 *   - presence from open event streams, per-player submit rate limiting, idle-room cleanup,
 *   - personalised snapshots for each stream (coalesced: at most one per microtask, only when `version` grew).
 * Clients never decide phase or score; they send intents and receive snapshots.
 */
import { randomInt } from 'node:crypto'
import type { IntentResponse, PublicRoomSummary, RoomIntent, RoomSettings, RoomSnapshot } from '@/lib/game/protocol'
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@/lib/game/protocol'
import { createLogger } from '../log'
import { roomChannel, type RealtimeBus, type RoomBusMessage } from '../realtime'
import {
  advance,
  connect,
  connectedCount,
  createRoomState,
  disconnect,
  fail,
  findPlayer,
  join,
  kick,
  leave,
  nextDueAt,
  rematch,
  rename,
  setReady,
  start,
  submit,
  toSnapshot,
  updateSettings,
  type AdvanceResult,
  type IntentResult,
  type NewPlayer,
  type RoomFailure,
  type RoundPuzzle,
} from './machine'
import { applySettingsPatch, DEFAULT_ROOM_SETTINGS } from './settings'
import type { RoomStore } from './store'
import { IDLE_MAX_MS, IDLE_NO_CONNECTION_MS, SUBMIT_RATE_LIMIT, type RoomState } from './types'

const log = createLogger('rooms')

export const MAX_ROOMS = 2000
export const ROOM_CREATES_PER_MINUTE = 6
export const PING_INTERVAL_MS = 15_000
export const SWEEP_INTERVAL_MS = 60_000

export interface RoundFactoryResult {
  seed: string
  salt: string
  puzzle: RoundPuzzle
}

/** Everything persistence needs about a finished round (fire-and-forget, off the hot path). */
export interface CompletedRound {
  code: string
  number: number
  seed: string
  length: number
  durationSec: number
  endedAt: number
  totals: RoundPuzzle['totals']
  players: Array<{ playerId: string; kind: 'guest' | 'user'; name: string; score: number; words: string[]; rank: number }>
}

export interface RoomServiceDeps {
  store: RoomStore
  bus: RealtimeBus
  makeRound: (length: number) => RoundFactoryResult
  now?: () => number
  randomCode?: () => string
  onRoundComplete?: (round: CompletedRound) => void | Promise<void>
  pingIntervalMs?: number
  sweepIntervalMs?: number
}

export interface StreamSink {
  snapshot(room: RoomSnapshot): void
  ping(serverNow: number): void
  closed(reason: 'kicked' | 'room-closed'): void
}

export interface StreamHandle {
  /** The client went away: unsubscribe and release presence. Idempotent. */
  close(): void
}

export type ServiceResult<T> = ({ ok: true } & T) | RoomFailure

export const ERROR_STATUS: Record<RoomFailure['error'], number> = {
  'not-found': 404,
  'not-in-room': 403,
  'not-host': 403,
  'bad-phase': 409,
  'room-full': 409,
  invalid: 400,
  'rate-limited': 429,
}

function defaultRandomCode(): string {
  let code = ''
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]
  return code
}

export class RoomService {
  private readonly store: RoomStore
  private readonly bus: RealtimeBus
  private readonly now: () => number
  private readonly makeRound: (length: number) => RoundFactoryResult
  private readonly randomCode: () => string
  private readonly onRoundComplete?: (round: CompletedRound) => void | Promise<void>
  private readonly pingIntervalMs: number
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly submitLog = new Map<string, number[]>()
  private readonly createLog = new Map<string, number[]>()
  private readonly sweeper: ReturnType<typeof setInterval>

  constructor(deps: RoomServiceDeps) {
    this.store = deps.store
    this.bus = deps.bus
    this.now = deps.now ?? Date.now
    this.makeRound = deps.makeRound
    this.randomCode = deps.randomCode ?? defaultRandomCode
    this.onRoundComplete = deps.onRoundComplete
    this.pingIntervalMs = deps.pingIntervalMs ?? PING_INTERVAL_MS
    this.sweeper = setInterval(() => void this.sweep(), deps.sweepIntervalMs ?? SWEEP_INTERVAL_MS)
    ;(this.sweeper as { unref?: () => void }).unref?.()
  }

  dispose(): void {
    clearInterval(this.sweeper)
    for (const t of Array.from(this.timers.values())) clearTimeout(t)
    this.timers.clear()
  }

  /** Re-arm timers for every stored room (after the service was rebuilt around an existing store). */
  async rescheduleAll(): Promise<void> {
    for (const room of await this.store.list()) this.schedule(room)
  }

  // ── Queries ────────────────────────────────────────────────────────────────────────────────────────────────────

  async snapshot(code: string, viewerId: string | null): Promise<RoomSnapshot | null> {
    const res = await this.mutate(code, () => ({ changed: false }))
    return res ? toSnapshot(res.room, viewerId, this.now()) : null
  }

  async isMember(code: string, playerId: string): Promise<'yes' | 'no' | 'no-room'> {
    const room = await this.store.get(code)
    if (!room) return 'no-room'
    return findPlayer(room, playerId) ? 'yes' : 'no'
  }

  async listPublic(limit = 20): Promise<PublicRoomSummary[]> {
    const rooms = await this.store.list()
    return rooms
      .filter((r) => r.settings.isPublic && r.players.length < r.settings.maxPlayers && connectedCount(r) > 0)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map((r) => ({
        code: r.code,
        hostName: findPlayer(r, r.hostId)?.name ?? '',
        players: r.players.length,
        maxPlayers: r.settings.maxPlayers,
        length: r.settings.length,
        durationSec: r.settings.durationSec,
        phase: r.phase,
      }))
  }

  // ── Commands ───────────────────────────────────────────────────────────────────────────────────────────────────

  async create(who: NewPlayer, settingsPatch: unknown): Promise<ServiceResult<{ snapshot: RoomSnapshot }>> {
    const settings = applySettingsPatch(DEFAULT_ROOM_SETTINGS, settingsPatch)
    if (!settings.ok) return fail('invalid', settings.message)
    const now = this.now()
    if (!this.allow(this.createLog, who.id, ROOM_CREATES_PER_MINUTE, 60_000, now)) {
      return fail('rate-limited', 'Too many rooms created; try again in a minute')
    }
    if ((await this.store.list()).length >= MAX_ROOMS) {
      return fail('rate-limited', 'The server is busy; try again shortly')
    }
    for (let attempt = 0; attempt < 32; attempt++) {
      const room = createRoomState(this.randomCode(), who, settings.settings, now)
      if (await this.store.create(room)) {
        this.schedule(room)
        log.debug('room created', { code: room.code })
        return { ok: true, snapshot: toSnapshot(room, who.id, now) }
      }
    }
    return fail('rate-limited', 'Could not allocate a room code')
  }

  async join(code: string, who: NewPlayer): Promise<ServiceResult<{ snapshot: RoomSnapshot }>> {
    const res = await this.mutate(code, (room, now) => join(room, who, now))
    if (!res) return fail('not-found', 'Room not found')
    if (!res.result.ok) return res.result
    return { ok: true, snapshot: toSnapshot(res.room, who.id, this.now()) }
  }

  /** Apply one intent from `playerId` (identity comes from the cookie, never the body). */
  async act(code: string, playerId: string, intent: unknown): Promise<{ status: number; body: IntentResponse }> {
    const parsed = parseIntent(intent)
    if (!parsed.ok) return this.failure(parsed)
    const i = parsed.intent
    const now = this.now()

    if (i.type === 'submit') {
      const room = await this.store.get(code)
      if (!room) return this.failure(fail('not-found', 'Room not found'))
      if (!findPlayer(room, playerId)) return this.failure(fail('not-in-room', 'You are not in this room'))
      if (!this.allow(this.submitLog, `${code}:${playerId}`, SUBMIT_RATE_LIMIT, 1000, now)) {
        return this.failure(fail('rate-limited', 'Slow down: at most 10 words per second'))
      }
    }

    const res = await this.mutate(code, (room, t): IntentResult => {
      switch (i.type) {
        case 'ready':
          return setReady(room, playerId, i.ready, t)
        case 'start':
          return start(room, playerId, t, () => this.makeRound(room.settings.length))
        case 'submit':
          return submit(room, playerId, i.word, t)
        case 'settings':
          return updateSettings(room, playerId, i.settings, t)
        case 'kick':
          return kick(room, playerId, i.playerId, t)
        case 'leave':
          return leave(room, playerId, t)
        case 'rematch':
          return rematch(room, playerId, t)
      }
    })
    if (!res) return this.failure(fail('not-found', 'Room not found'))
    const result = res.result
    if (!result.ok) return this.failure(result)
    const body: IntentResponse = { ok: true, version: res.room.version, serverNow: this.now() }
    if (result.outcome) body.outcome = result.outcome
    return { status: 200, body }
  }

  /** Rename a player in every room they're in (PATCH /api/me). */
  async renamePlayer(playerId: string, name: string): Promise<void> {
    for (const room of await this.store.list()) {
      if (findPlayer(room, playerId)) await this.mutate(room.code, (r, t) => ({ changed: rename(r, playerId, name, t) }))
    }
  }

  // ── Streams (SSE) ──────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Attach an event stream for a member: registers presence, sends the initial snapshot, then pushes a fresh
   * personalised snapshot whenever the room's version grows, a ping every 15 s, and `closed` on kick/room end.
   */
  async openStream(code: string, playerId: string, sink: StreamSink): Promise<ServiceResult<{ handle: StreamHandle }>> {
    const membership = await this.isMember(code, playerId)
    if (membership === 'no-room') return fail('not-found', 'Room not found')
    if (membership === 'no') return fail('not-in-room', 'You are not in this room')

    let closed = false
    let lastSent = 0
    let pending = false

    // The only place snapshots are sent from: check-and-set on `lastSent` is synchronous, so the initial send and a
    // coalesced flush can never both deliver the same version.
    const sendIfNewer = (room: RoomState) => {
      if (closed || room.version <= lastSent) return
      lastSent = room.version
      sink.snapshot(toSnapshot(room, playerId, this.now()))
    }
    const flush = async () => {
      pending = false
      if (closed) return
      const room = await this.store.get(code)
      if (closed) return
      if (!room || !findPlayer(room, playerId)) return finish('room-closed')
      sendIfNewer(room)
    }
    const onMessage = (msg: RoomBusMessage) => {
      if (closed) return
      if (msg.type === 'kicked') {
        if (msg.playerId === playerId) finish('kicked')
        return
      }
      if (msg.type === 'closed') return finish('room-closed')
      if (msg.version <= lastSent || pending) return
      pending = true
      queueMicrotask(() => void flush())
    }
    const unsubscribe = this.bus.subscribe(roomChannel(code), onMessage)
    const ping = setInterval(() => {
      if (!closed) sink.ping(this.now())
    }, this.pingIntervalMs)

    const release = () => {
      clearInterval(ping)
      unsubscribe()
      void this.mutate(code, (room, t) => ({ changed: disconnect(room, playerId, t) })).catch((err) =>
        log.error('disconnect failed', { code, err }),
      )
    }
    const finish = (reason: 'kicked' | 'room-closed') => {
      if (closed) return
      closed = true
      try {
        sink.closed(reason)
      } finally {
        release()
      }
    }

    const res = await this.mutate(code, (room, t) => ({ changed: connect(room, playerId, t) }))
    if (!res || !findPlayer(res.room, playerId)) {
      closed = true
      clearInterval(ping)
      unsubscribe()
      return fail(res ? 'not-in-room' : 'not-found', res ? 'You are not in this room' : 'Room not found')
    }
    sendIfNewer(res.room)

    return {
      ok: true,
      handle: {
        close: () => {
          if (closed) return
          closed = true
          release()
        },
      },
    }
  }

  // ── Internals ──────────────────────────────────────────────────────────────────────────────────────────────────

  private failure(f: RoomFailure): { status: number; body: IntentResponse } {
    return { status: ERROR_STATUS[f.error], body: { ok: false, error: f.error, message: f.message } }
  }

  /** Sliding-window limiter: at most `max` events per `windowMs` per key. */
  private allow(logs: Map<string, number[]>, key: string, max: number, windowMs: number, now: number): boolean {
    const recent = (logs.get(key) ?? []).filter((t) => t > now - windowMs)
    if (recent.length >= max) {
      logs.set(key, recent)
      return false
    }
    recent.push(now)
    logs.set(key, recent)
    return true
  }

  /**
   * Atomic update: first apply whatever is due (advance), then the operation. Afterwards: publish if anything
   * changed, persist completed rounds, delete empty rooms, reschedule the room's timer.
   */
  private async mutate<T extends { changed?: boolean } | IntentResult>(
    code: string,
    op: (room: RoomState, now: number) => T,
  ): Promise<{ room: RoomState; result: T } | null> {
    const now = this.now()
    const res = await this.store.update(code, (room) => {
      const adv = advance(room, now)
      let result: T
      try {
        result = op(room, now)
      } catch (err) {
        log.error('room operation failed', { code, err })
        result = fail('invalid', 'Something went wrong') as T
      }
      return { adv, result }
    })
    if (!res) return null
    const { adv, result } = res.result
    const opChanged = 'changed' in result ? Boolean(result.changed) : false
    await this.afterChange(res.room, adv, opChanged, (result as { kickedId?: string }).kickedId)
    return { room: res.room, result }
  }

  private async afterChange(room: RoomState, adv: AdvanceResult, opChanged: boolean, kickedId?: string): Promise<void> {
    if (kickedId) this.bus.publish(roomChannel(room.code), { type: 'kicked', playerId: kickedId })
    if (adv.roundCompleted) this.persistRound(room)
    if (room.players.length === 0) {
      await this.deleteRoom(room.code, 'empty')
      return
    }
    if (adv.changed || opChanged) this.bus.publish(roomChannel(room.code), { type: 'changed', version: room.version })
    this.schedule(room)
  }

  private schedule(room: RoomState): void {
    const existing = this.timers.get(room.code)
    if (existing) clearTimeout(existing)
    this.timers.delete(room.code)
    const due = nextDueAt(room)
    if (due === null) return
    // If a timer fires a hair early (libuv's cached loop clock), advance() changes nothing and afterChange()
    // re-arms it for the remainder — so no safety margin is needed here.
    const delay = Math.min(Math.max(0, due - this.now()), 2_147_483_647)
    const timer = setTimeout(() => {
      this.timers.delete(room.code)
      void this.mutate(room.code, () => ({ changed: false })).catch((err) => log.error('timer failed', { err }))
    }, delay)
    ;(timer as { unref?: () => void }).unref?.()
    this.timers.set(room.code, timer)
  }

  private async deleteRoom(code: string, why: string): Promise<void> {
    const t = this.timers.get(code)
    if (t) clearTimeout(t)
    this.timers.delete(code)
    await this.store.delete(code)
    for (const key of Array.from(this.submitLog.keys())) if (key.startsWith(`${code}:`)) this.submitLog.delete(key)
    this.bus.publish(roomChannel(code), { type: 'closed', reason: 'room-closed' })
    log.debug('room deleted', { code, why })
  }

  private persistRound(room: RoomState): void {
    if (!this.onRoundComplete || !room.round || !room.results) return
    const kinds = new Map(room.players.map((p) => [p.id, p.kind]))
    const completed: CompletedRound = {
      code: room.code,
      number: room.round.number,
      seed: room.round.seed,
      length: room.settings.length,
      durationSec: room.settings.durationSec,
      endedAt: room.round.endsAt,
      totals: room.round.totals,
      players: room.results.ranking.map((line, i) => ({
        playerId: line.playerId,
        kind: kinds.get(line.playerId) ?? (line.playerId.startsWith('u_') ? 'user' : 'guest'),
        name: line.name,
        score: line.score,
        words: line.words,
        rank: i + 1,
      })),
    }
    // Fire-and-forget: never block or fail the round on persistence.
    Promise.resolve()
      .then(() => this.onRoundComplete?.(completed))
      .catch((err) => log.warn('round persistence failed', { code: room.code, err }))
  }

  /** Periodic housekeeping: apply overdue transitions, delete idle rooms, trim limiter state. */
  async sweep(): Promise<void> {
    const now = this.now()
    for (const room of await this.store.list()) {
      const idleNoConnection = connectedCount(room) === 0 && now - room.lastConnectedAt >= IDLE_NO_CONNECTION_MS
      const idleTooLong = now - room.lastActivityAt >= IDLE_MAX_MS
      if (idleNoConnection || idleTooLong) {
        await this.deleteRoom(room.code, idleNoConnection ? 'idle' : 'expired')
        continue
      }
      await this.mutate(room.code, () => ({ changed: false }))
    }
    for (const logs of [this.submitLog, this.createLog]) {
      for (const [key, times] of Array.from(logs.entries())) {
        if (!times.length || times[times.length - 1] < now - 60_000) logs.delete(key)
      }
    }
  }
}

// ── Intent parsing ───────────────────────────────────────────────────────────────────────────────────────────────

function parseIntent(raw: unknown): { ok: true; intent: RoomIntent } | RoomFailure {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return fail('invalid', 'Intent must be an object')
  const r = raw as Record<string, unknown>
  switch (r.type) {
    case 'ready':
      if (typeof r.ready !== 'boolean') return fail('invalid', 'ready must be a boolean')
      return { ok: true, intent: { type: 'ready', ready: r.ready } }
    case 'start':
    case 'leave':
    case 'rematch':
      return { ok: true, intent: { type: r.type } }
    case 'submit':
      if (typeof r.word !== 'string' || r.word.length > 64) return fail('invalid', 'word must be a string')
      return { ok: true, intent: { type: 'submit', word: r.word } }
    case 'settings':
      if (typeof r.settings !== 'object' || r.settings === null) return fail('invalid', 'settings must be an object')
      return { ok: true, intent: { type: 'settings', settings: r.settings as Partial<RoomSettings> } }
    case 'kick':
      if (typeof r.playerId !== 'string') return fail('invalid', 'playerId must be a string')
      return { ok: true, intent: { type: 'kick', playerId: r.playerId } }
    default:
      return fail('invalid', 'Unknown intent type')
  }
}
