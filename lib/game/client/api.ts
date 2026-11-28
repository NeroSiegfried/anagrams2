/**
 * Typed client for the v2 HTTP API (contracts.md §2). Browser-only helpers; identity always travels in the
 * httpOnly cookie, so nothing here ever sends a user id.
 */
import type { MeResponse, PuzzleTotals, SoloPuzzle } from '../types'
import type {
  IntentResponse,
  PublicRoomSummary,
  RoomError,
  RoomIntent,
  RoomSettings,
  RoomSnapshot,
} from '../protocol'

export interface SoloResultsRequest {
  puzzleId: string
  words: string[]
  durationSec: number
}

export interface SoloResultsResponse {
  score: number
  accepted: string[]
  rejected: string[]
  totals: PuzzleTotals
  personalBest?: number
}

export interface WordEntry {
  partOfSpeech?: string
  definition: string
  example?: string
}

export interface WordInfo {
  word: string
  entries: WordEntry[]
  source: 'wiktionary' | 'db' | 'dictionaryapi' | 'none'
}

/** An HTTP error with the API's `{ error, message }` body. `status` 0 means the request never got a response. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }

  get isNetwork(): boolean {
    return this.status === 0
  }
}

/** True when the error came from an aborted request (unmount, superseded fetch). */
export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH'
  json?: unknown
  signal?: AbortSignal
  cache?: RequestCache
  keepalive?: boolean
}

async function readError(res: Response): Promise<ApiError> {
  let code = `http-${res.status}`
  let message = res.statusText || 'Request failed'
  try {
    const body = (await res.json()) as { error?: unknown; message?: unknown }
    if (typeof body.error === 'string') code = body.error
    if (typeof body.message === 'string') message = body.message
  } catch {
    // Non-JSON error body: keep the status-derived code.
  }
  return new ApiError(res.status, code, message)
}

async function send(path: string, opts: RequestOptions = {}): Promise<Response> {
  const init: RequestInit = {
    method: opts.method ?? 'GET',
    credentials: 'same-origin',
    signal: opts.signal,
    cache: opts.cache,
    keepalive: opts.keepalive,
  }
  if (opts.json !== undefined) {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(opts.json)
  }
  try {
    return await fetch(path, init)
  } catch (err) {
    if (isAbortError(err)) throw err
    throw new ApiError(0, 'network', err instanceof Error ? err.message : 'Network error')
  }
}

async function request<T>(path: string, opts?: RequestOptions): Promise<T> {
  const res = await send(path, opts)
  if (!res.ok) throw await readError(res)
  return (await res.json()) as T
}

/*
 * Cookie gate. GET /api/me, POST /api/rooms and POST …/join mint the guest cookie when it's missing, and two of
 * them in flight at once on a first visit would mint two different guests (one of them a phantom player stuck in
 * the room). Until one of them has come back — so the browser holds the cookie — the others wait for it.
 */
let haveCookie = false
let gate: Promise<unknown> | null = null

async function withIdentity<T>(run: () => Promise<T>): Promise<T> {
  while (!haveCookie && gate) {
    try {
      await gate
    } catch {
      // The first attempt failed (offline, aborted): the next request takes over as the gate.
    }
  }
  if (haveCookie) return run()
  const p = run()
  gate = p
  try {
    const value = await p
    haveCookie = true
    return value
  } catch (err) {
    // A 4xx/5xx answer still carried our cookie; only a network failure leaves us without one.
    if (err instanceof ApiError && !err.isNetwork) haveCookie = true
    throw err
  } finally {
    if (gate === p) gate = null
  }
}

const enc = encodeURIComponent

export const api = {
  me: (signal?: AbortSignal) => withIdentity(() => request<MeResponse>('/api/me', { cache: 'no-store', signal })),

  rename: (name: string) => withIdentity(() => request<MeResponse>('/api/me', { method: 'PATCH', json: { name } })),

  /** Immutable and cacheable: the browser's HTTP cache can serve repeats. */
  puzzle: (length: number, seed: string, signal?: AbortSignal) =>
    request<SoloPuzzle>(`/api/puzzle?length=${length}&seed=${enc(seed)}`, { signal }),

  dailyPuzzle: (length: number, signal?: AbortSignal) =>
    request<SoloPuzzle>(`/api/puzzle?length=${length}&daily=1`, { signal }),

  soloResults: (body: SoloResultsRequest) =>
    request<SoloResultsResponse>('/api/solo/results', { method: 'POST', json: body, keepalive: true }),

  word: (word: string, signal?: AbortSignal) => request<WordInfo>(`/api/words/${enc(word)}`, { signal }),

  publicRooms: (signal?: AbortSignal) =>
    request<{ rooms: PublicRoomSummary[] }>('/api/rooms', { cache: 'no-store', signal }),

  createRoom: (settings: Partial<RoomSettings>) =>
    withIdentity(() => request<RoomSnapshot>('/api/rooms', { method: 'POST', json: { settings } })),

  room: (code: string, signal?: AbortSignal) =>
    request<RoomSnapshot>(`/api/rooms/${enc(code)}`, { cache: 'no-store', signal }),

  joinRoom: (code: string, signal?: AbortSignal) =>
    withIdentity(() => request<RoomSnapshot>(`/api/rooms/${enc(code)}/join`, { method: 'POST', json: {}, signal })),

  /**
   * Sends an intent. Never throws for API-level failures: they come back as `{ ok: false, error, message }`
   * (network failures come back with error `network`).
   */
  async act(code: string, intent: RoomIntent): Promise<IntentResponse | NetworkFailure> {
    let res: Response
    try {
      res = await send(`/api/rooms/${enc(code)}/actions`, { method: 'POST', json: intent })
    } catch (err) {
      return { ok: false, error: 'network', message: err instanceof Error ? err.message : 'Network error' }
    }
    if (res.ok) return (await res.json()) as IntentResponse
    const e = await readError(res)
    return { ok: false, error: e.code as RoomError, message: e.message }
  },

  login: (email: string, password: string) =>
    request<MeResponse>('/api/auth/login', { method: 'POST', json: { email, password } }),

  signup: (body: { email: string; password: string; username: string; displayName?: string }) =>
    request<MeResponse>('/api/auth/signup', { method: 'POST', json: body }),

  logout: () => request<MeResponse>('/api/auth/logout', { method: 'POST', json: {} }),
}

export interface NetworkFailure {
  ok: false
  error: 'network'
  message: string
}

/** Room codes are case-insensitive on input; normalise what people type or paste (also accepts a full room URL). */
export function normalizeRoomCode(input: string): string {
  const trimmed = input.trim()
  const fromUrl = /\/play\/multiplayer\/([A-Za-z0-9]+)/.exec(trimmed)
  return (fromUrl ? fromUrl[1] : trimmed).replace(/[^A-Za-z0-9]/g, '').toUpperCase()
}
