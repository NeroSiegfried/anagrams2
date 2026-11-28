import { MAX_DURATION_SEC, MIN_DURATION_SEC, RACK_LENGTHS } from '@/lib/game/types'
import { MAX_PLAYERS, MIN_PLAYERS, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, type RoomSettings } from '@/lib/game/protocol'

export const DEFAULT_ROOM_SETTINGS: RoomSettings = { length: 6, durationSec: 120, maxPlayers: 4, isPublic: false }

const KEYS = new Set(['length', 'durationSec', 'maxPlayers', 'isPublic'])

export type SettingsResult = { ok: true; settings: RoomSettings } | { ok: false; message: string }

/** Apply a partial settings patch on top of `base`, validating every field against the contract bounds. */
export function applySettingsPatch(base: RoomSettings, patch: unknown): SettingsResult {
  if (patch === undefined || patch === null) return { ok: true, settings: { ...base } }
  if (typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, message: 'settings must be an object' }
  const p = patch as Record<string, unknown>
  for (const key of Object.keys(p)) {
    if (!KEYS.has(key)) return { ok: false, message: `Unknown setting "${key}"` }
  }
  const next: RoomSettings = { ...base }
  if (p.length !== undefined) {
    if (typeof p.length !== 'number' || !(RACK_LENGTHS as readonly number[]).includes(p.length)) {
      return { ok: false, message: `length must be one of ${RACK_LENGTHS.join(', ')}` }
    }
    next.length = p.length
  }
  if (p.durationSec !== undefined) {
    const d = p.durationSec
    if (typeof d !== 'number' || !Number.isInteger(d) || d < MIN_DURATION_SEC || d > MAX_DURATION_SEC) {
      return { ok: false, message: `durationSec must be an integer from ${MIN_DURATION_SEC} to ${MAX_DURATION_SEC}` }
    }
    next.durationSec = d
  }
  if (p.maxPlayers !== undefined) {
    const m = p.maxPlayers
    if (typeof m !== 'number' || !Number.isInteger(m) || m < MIN_PLAYERS || m > MAX_PLAYERS) {
      return { ok: false, message: `maxPlayers must be an integer from ${MIN_PLAYERS} to ${MAX_PLAYERS}` }
    }
    next.maxPlayers = m
  }
  if (p.isPublic !== undefined) {
    if (typeof p.isPublic !== 'boolean') return { ok: false, message: 'isPublic must be a boolean' }
    next.isPublic = p.isPublic
  }
  return { ok: true, settings: next }
}

const CODE_RE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`)

/** Room codes are case-insensitive on input; returns the canonical upper-case code or null. */
export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const code = raw.trim().toUpperCase()
  return CODE_RE.test(code) ? code : null
}
