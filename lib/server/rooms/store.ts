/**
 * RoomStore (AD-6): where live room state is kept. Async so a Redis implementation can drop in:
 *   - `update` must be an atomic read-modify-write (Redis: WATCH/MULTI retry loop or a Lua CAS on `version`).
 *     Mutators are synchronous and deterministic given their inputs, so they can safely be re-run on conflict.
 *   - side effects (publishing, timers, persistence) happen in the RoomService AFTER update() resolves.
 * The memory implementation keeps live objects (no serialisation) and is the default.
 */
import type { RoomState } from './types'

export interface RoomStore {
  /** Insert a new room; false if the code is taken. */
  create(room: RoomState): Promise<boolean>
  /** Read-only view of a room (callers must not mutate it). */
  get(code: string): Promise<RoomState | null>
  /** Atomically apply `mutate` to the room; null if it doesn't exist. */
  update<T>(code: string, mutate: (room: RoomState) => T): Promise<{ room: RoomState; result: T } | null>
  delete(code: string): Promise<void>
  /** All rooms (for the public lobby list and idle sweeps). */
  list(): Promise<RoomState[]>
}

export class MemoryRoomStore implements RoomStore {
  private readonly rooms = new Map<string, RoomState>()

  async create(room: RoomState): Promise<boolean> {
    if (this.rooms.has(room.code)) return false
    this.rooms.set(room.code, room)
    return true
  }

  async get(code: string): Promise<RoomState | null> {
    return this.rooms.get(code) ?? null
  }

  async update<T>(code: string, mutate: (room: RoomState) => T): Promise<{ room: RoomState; result: T } | null> {
    const room = this.rooms.get(code)
    if (!room) return null
    // Single-threaded: the synchronous mutator is atomic with respect to every other request.
    const result = mutate(room)
    return { room, result }
  }

  async delete(code: string): Promise<void> {
    this.rooms.delete(code)
  }

  async list(): Promise<RoomState[]> {
    return Array.from(this.rooms.values())
  }

  get size(): number {
    return this.rooms.size
  }
}
