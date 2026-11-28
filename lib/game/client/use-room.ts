'use client'
/**
 * One multiplayer room (AD-4, AD-5, AD-8, AD-9):
 * - joins on open (idempotent; also mints the guest cookie, so an invite link needs no account and no extra step);
 * - then follows the room over one EventSource, with its own reconnect/backoff (re-joining first, which restores a
 *   seat lost to the lobby's disconnect grace), a heartbeat watchdog and wake-ups on visibility/online;
 * - drops any snapshot whose version is not newer than the one held;
 * - estimates the server clock (min-RTT round trips + push lower bounds) so timers and phase flips are fair;
 * - judges words instantly against the round's answer hashes and confirms them with the server (optimistic outbox).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PlayerPublic, RoomEvent, RoomIntent, RoomPhase, RoomSnapshot } from '../protocol'
import type { SubmitOutcome } from '../types'
import { api, ApiError, type NetworkFailure } from './api'
import { ServerClock } from './clock'
import { roomErrorText } from './copy'
import type { RoundStatus } from './round-reducer'
import { useRound, type UseRound } from './use-round'
import type { IntentResponse } from '../protocol'

export type RoomStatus =
  /** First join in flight. */
  | 'joining'
  /** We hold a snapshot and are a member. */
  | 'live'
  /** First join failed for a network/server reason; retrying with backoff. */
  | 'error'
  | 'not-found'
  | 'full'
  | 'kicked'
  /** The room went away while we were in it. */
  | 'closed'
  /** We left on purpose. */
  | 'left'

export type Connection = 'connecting' | 'open' | 'reconnecting' | 'offline'

export interface Notice {
  id: number
  text: string
  tone: 'error' | 'info'
}

export interface UseRoom extends UseRound {
  status: RoomStatus
  connection: Connection
  room: RoomSnapshot | null
  me: PlayerPublic | null
  isHost: boolean
  /**
   * Phase as the player should experience it: flips countdown → playing at `startsAt` on the estimated server
   * clock, without waiting for the server's snapshot.
   */
  phase: RoomPhase | null
  /** In `playing`, true once `endsAt` has passed locally (input locked; waiting for results). */
  timeUp: boolean
  /** Estimated server clock (stable function identity). */
  now: () => number
  /** Intent currently in flight, for button busy states. */
  busy: RoomIntent['type'] | null
  notice: Notice | null
  dismissNotice(): void
  send(intent: RoomIntent): Promise<IntentResponse | NetworkFailure>
  leave(): Promise<void>
  /** Reconnect now (resets backoff). */
  retry(): void
}

type SnapshotEvent = Extract<RoomEvent, { type: 'snapshot' }>
type PingEvent = Extract<RoomEvent, { type: 'ping' }>
type ClosedEvent = Extract<RoomEvent, { type: 'closed' }>

const WATCHDOG_MS = 45_000 // pings arrive every 15 s
const STALE_ON_WAKE_MS = 20_000
const MAX_BACKOFF_MS = 15_000

function parse<T>(ev: Event): T | null {
  try {
    return JSON.parse((ev as MessageEvent<string>).data) as T
  } catch {
    return null
  }
}

/**
 * Snapshots handed over by the page that created/joined the room, so the room page renders at once instead of
 * waiting for its own (idempotent) join.
 */
const primed = new Map<string, RoomSnapshot>()

export function primeRoom(snapshot: RoomSnapshot): void {
  primed.set(snapshot.code, snapshot)
}

function peekPrimed(code: string): RoomSnapshot | null {
  return primed.get(code) ?? null
}

export function roundKey(room: Pick<RoomSnapshot, 'code'>, number: number): string {
  return `${room.code}#${number}`
}

/** The round status the local board should be in for this snapshot at server time `now`. */
export function boardStatus(room: RoomSnapshot, me: PlayerPublic | null, now: number): RoundStatus {
  if (!room.round || me?.spectating) return 'idle'
  if (room.phase === 'results' || room.phase === 'lobby') return 'over'
  if (now < room.round.startsAt) return 'idle'
  if (now >= room.round.endsAt) return 'over'
  return 'playing'
}

export function useRoom(code: string): UseRoom {
  const round = useRound()
  const { dispatch, state: roundState } = round

  const clock = useMemo(() => new ServerClock(), [])
  // Peek (not take) during render: StrictMode may run initialisers twice. Consumed after mount.
  const [initial] = useState(() => (typeof window === 'undefined' ? null : peekPrimed(code)))
  useEffect(() => {
    primed.delete(code)
  }, [code])
  const [room, setRoom] = useState<RoomSnapshot | null>(initial)
  const roomRef = useRef<RoomSnapshot | null>(initial)
  const [status, setStatus] = useState<RoomStatus>(initial ? 'live' : 'joining')
  const [connection, setConnection] = useState<Connection>('connecting')
  const [busy, setBusy] = useState<RoomIntent['type'] | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [tick, setTick] = useState(0)

  const controls = useRef<{ stop(): void; retry(): void }>({ stop() {}, retry() {} })

  const apply = useCallback((s: RoomSnapshot): boolean => {
    const cur = roomRef.current
    if (cur && cur.code === s.code && s.version <= cur.version) return false
    roomRef.current = s
    setRoom(s)
    return true
  }, [])

  const showNotice = useCallback((text: string, tone: Notice['tone'] = 'error') => {
    setNotice((n) => ({ id: (n?.id ?? 0) + 1, text, tone }))
  }, [])

  // -------------------------------------------------------------------------------------------------------------
  // Connection lifecycle: join → EventSource, reconnect with backoff.

  useEffect(() => {
    let disposed = false
    let terminal = false
    let es: EventSource | null = null
    let attempt = 0
    let retryTimer: number | undefined
    let watchdog: number | undefined
    let lastMessageAt = 0
    let connecting = false

    const closeStream = () => {
      window.clearTimeout(watchdog)
      if (es) {
        es.close()
        es = null
      }
    }

    const finish = (s: RoomStatus) => {
      terminal = true
      closeStream()
      window.clearTimeout(retryTimer)
      setStatus(s)
    }

    const alive = () => {
      lastMessageAt = Date.now()
      setConnection('open') // any message proves the stream works (React bails out when unchanged)
      window.clearTimeout(watchdog)
      watchdog = window.setTimeout(() => {
        closeStream()
        scheduleReconnect()
      }, WATCHDOG_MS)
    }

    const scheduleReconnect = () => {
      if (disposed || terminal) return
      window.clearTimeout(retryTimer)
      setConnection(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'reconnecting')
      const delay = Math.min(MAX_BACKOFF_MS, 500 * 2 ** attempt) * (0.75 + Math.random() * 0.5)
      attempt++
      retryTimer = window.setTimeout(connect, delay)
    }

    const openStream = () => {
      closeStream()
      const source = new EventSource(`/api/rooms/${encodeURIComponent(code)}/events`)
      es = source
      source.addEventListener('open', () => {
        if (es !== source) return
        attempt = 0
        setConnection('open')
        alive()
      })
      source.addEventListener('snapshot', (ev) => {
        if (es !== source) return
        const data = parse<SnapshotEvent>(ev)
        if (!data?.room) return
        alive()
        clock.samplePush(data.room.serverNow)
        attempt = 0
        setConnection('open')
        if (data.room.meId === null) {
          // We lost our seat (e.g. lobby disconnect grace): re-join through the normal path.
          closeStream()
          scheduleReconnect()
          return
        }
        apply(data.room)
      })
      source.addEventListener('ping', (ev) => {
        if (es !== source) return
        const data = parse<PingEvent>(ev)
        alive()
        if (data) clock.samplePush(data.serverNow)
      })
      source.addEventListener('closed', (ev) => {
        if (es !== source) return
        const data = parse<ClosedEvent>(ev)
        finish(data?.reason === 'kicked' ? 'kicked' : 'closed')
      })
      source.onerror = () => {
        if (es !== source) return
        closeStream()
        scheduleReconnect()
      }
    }

    async function connect() {
      if (disposed || terminal || connecting) return
      connecting = true
      const t0 = Date.now()
      try {
        const snap = await api.joinRoom(code)
        if (disposed || terminal) return
        clock.sampleRoundTrip(snap.serverNow, t0, Date.now())
        apply(snap)
        setStatus('live')
        openStream()
      } catch (err) {
        if (disposed || terminal) return
        if (err instanceof ApiError && !err.isNetwork) {
          if (err.code === 'not-found') return finish(roomRef.current ? 'closed' : 'not-found')
          if (err.code === 'room-full') return finish('full')
        }
        if (!roomRef.current) setStatus('error')
        scheduleReconnect()
      } finally {
        connecting = false
      }
    }

    const wake = () => {
      if (disposed || terminal || document.visibilityState === 'hidden') return
      const dead = !es || es.readyState === EventSource.CLOSED || Date.now() - lastMessageAt > STALE_ON_WAKE_MS
      if (!dead) {
        // Back online and the stream never dropped: clear the offline banner.
        if (es?.readyState === EventSource.OPEN) setConnection('open')
        return
      }
      closeStream()
      window.clearTimeout(retryTimer)
      attempt = 0
      void connect()
    }
    const offline = () => {
      if (!terminal) setConnection('offline')
    }

    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    window.addEventListener('offline', offline)

    controls.current = {
      stop: () => {
        terminal = true
        closeStream()
        window.clearTimeout(retryTimer)
      },
      retry: () => {
        if (terminal) return
        closeStream()
        window.clearTimeout(retryTimer)
        attempt = 0
        void connect()
      },
    }

    void connect()

    return () => {
      disposed = true
      closeStream()
      window.clearTimeout(retryTimer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      window.removeEventListener('offline', offline)
    }
  }, [code, apply, clock])

  // -------------------------------------------------------------------------------------------------------------
  // Local phase timing: re-render exactly at startsAt and endsAt (estimated server clock).

  const startsAt = room?.round?.startsAt
  const endsAt = room?.round?.endsAt
  const serverPhase = room?.phase
  useEffect(() => {
    if (startsAt === undefined || endsAt === undefined) return
    if (serverPhase !== 'countdown' && serverPhase !== 'playing') return
    const ids: number[] = []
    const now = clock.now()
    for (const at of [startsAt, endsAt]) {
      if (at > now) ids.push(window.setTimeout(() => setTick((t) => t + 1), at - now + 1))
    }
    return () => ids.forEach((id) => window.clearTimeout(id))
  }, [startsAt, endsAt, serverPhase, clock])

  const me = useMemo(() => room?.players.find((p) => p.id === room.meId) ?? null, [room])

  // -------------------------------------------------------------------------------------------------------------
  // Keep the local board in step with the room.

  useEffect(() => {
    if (!room?.round) return
    const key = roundKey(room, room.round.number)
    const desired = boardStatus(room, me, clock.now())
    if (roundState.key !== key) {
      if (room.phase === 'lobby') return
      dispatch({
        type: 'load',
        key,
        letters: room.round.letters,
        check: {
          kind: 'hash',
          salt: room.round.check.salt,
          hashes: new Set(room.round.check.hashes),
          bonusHashes: new Set(room.round.check.bonusHashes ?? []),
        },
        authority: 'server',
        found: room.myWords,
        status: desired,
      })
      return
    }
    dispatch({ type: 'sync', key, words: room.myWords })
    if (roundState.status !== desired) dispatch({ type: 'status', status: desired })
    // `tick` re-runs this at startsAt / endsAt.
  }, [room, me, tick, roundState.key, roundState.status, dispatch, clock])

  // -------------------------------------------------------------------------------------------------------------
  // Optimistic outbox: every locally-accepted word goes to the server; its verdict confirms or rolls it back.

  const inflight = useRef(new Set<string>())
  const keyRef = useRef(roundState.key)
  if (keyRef.current !== roundState.key) {
    keyRef.current = roundState.key
    inflight.current = new Set()
  }

  const submitWord = useCallback(
    (key: string, word: string, attempt: number) => {
      inflight.current.add(word)
      const t0 = Date.now()
      void api.act(code, { type: 'submit', word }).then((res) => {
        if (keyRef.current !== key) return
        if (res.ok) {
          clock.sampleRoundTrip(res.serverNow, t0, Date.now())
          inflight.current.delete(word)
          const outcome: SubmitOutcome = res.outcome ?? { ok: false, word, reason: 'duplicate' }
          dispatch({ type: 'serverOutcome', key, word, outcome })
          return
        }
        if ((res.error === 'network' || res.error === 'rate-limited') && attempt < 4) {
          window.setTimeout(() => {
            if (keyRef.current === key) submitWord(key, word, attempt + 1)
          }, 300 * 2 ** attempt)
          return
        }
        inflight.current.delete(word)
        if (res.error === 'network') return // stays pending; re-sent when the connection comes back
        const reason = res.error === 'invalid' ? 'not-a-word' : 'round-over'
        dispatch({ type: 'serverOutcome', key, word, outcome: { ok: false, word, reason } })
      })
    },
    [code, clock, dispatch],
  )

  useEffect(() => {
    const key = roundState.key
    if (!key || roundState.authority !== 'server') return
    for (const word of roundState.pending) {
      if (!inflight.current.has(word)) submitWord(key, word, 0)
    }
  }, [roundState.pending, roundState.key, roundState.authority, connection, submitWord])

  // -------------------------------------------------------------------------------------------------------------
  // Intents

  const send = useCallback(
    async (intent: RoomIntent) => {
      setBusy(intent.type)
      const t0 = Date.now()
      const res = await api.act(code, intent)
      setBusy((b) => (b === intent.type ? null : b))
      if (res.ok) {
        clock.sampleRoundTrip(res.serverNow, t0, Date.now())
        // If the stream is down, fetch the new state instead of waiting for the reconnect.
        if (connection !== 'open' && intent.type !== 'leave') {
          api.room(code).then(apply, () => undefined)
        }
      } else {
        showNotice(res.error === 'network' ? "Couldn't reach the server. Try again." : roomErrorText(res.error, res.message))
      }
      return res
    },
    [code, clock, connection, apply, showNotice],
  )

  const leave = useCallback(async () => {
    controls.current.stop()
    setStatus('left')
    await api.act(code, { type: 'leave' })
  }, [code])

  const retry = useCallback(() => controls.current.retry(), [])
  const dismissNotice = useCallback(() => setNotice(null), [])

  // -------------------------------------------------------------------------------------------------------------

  const now = clock.now
  let phase: RoomPhase | null = room?.phase ?? null
  let timeUp = false
  if (room?.round && (room.phase === 'countdown' || room.phase === 'playing')) {
    const t = now()
    if (room.phase === 'countdown' && t >= room.round.startsAt) phase = 'playing'
    if (phase === 'playing' && t >= room.round.endsAt) timeUp = true
  }

  return {
    ...round,
    status,
    connection,
    room,
    me,
    isHost: !!room && !!room.meId && room.hostId === room.meId,
    phase,
    timeUp,
    now,
    busy,
    notice,
    dismissNotice,
    send,
    leave,
    retry,
  }
}
