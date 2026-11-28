/**
 * Process-wide RoomService + RealtimeBus (globalThis singletons: Next dev bundles each route handler separately,
 * and every route must see the same rooms and the same subscribers).
 *
 * To scale beyond one Node process, swap MemoryRoomStore/MemoryBus here for Redis/Pusher/Ably implementations of
 * RoomStore/RealtimeBus (see docs/redesign/perf.md).
 */
import { fnv1a32Hex } from '@/lib/game/core/hash'
import { randomSeed } from '@/lib/game/core/rng'
import type { RackLength } from '@/lib/game/types'
import { createPuzzle } from '../puzzles'
import { MemoryBus, type RealtimeBus } from '../realtime'
import { persistCompletedRound } from '../results'
import * as machine from './machine'
import { RoomService } from './service'
import { MemoryRoomStore, type RoomStore } from './store'

const KEY = '__anagramsRooms'
interface Rooms {
  service: RoomService
  store: RoomStore
  bus: RealtimeBus
  fingerprint: string
}
type RoomsGlobal = typeof globalThis & { [KEY]?: Rooms }

/**
 * Dev only: a fingerprint of the room code, so an edited service is rebuilt (keeping the live store and bus) instead
 * of the stale instance surviving on globalThis until a restart. Production never rebuilds.
 */
const FINGERPRINT =
  process.env.NODE_ENV === 'production'
    ? 'production'
    : fnv1a32Hex(RoomService.toString() + Object.values(machine).map(String).join(''))

function build(store: RoomStore, bus: RealtimeBus): RoomService {
  return new RoomService({
    store,
    bus,
    makeRound: (length) => {
      const seed = randomSeed()
      const puzzle = createPuzzle(length as RackLength, seed)
      return { seed, salt: randomSeed(), puzzle }
    },
    onRoundComplete: persistCompletedRound,
  })
}

function rooms(): Rooms {
  const g = globalThis as RoomsGlobal
  const current = g[KEY]
  if (current && current.fingerprint === FINGERPRINT) return current
  const store = current?.store ?? new MemoryRoomStore()
  const bus = current?.bus ?? new MemoryBus()
  if (current) current.service.dispose()
  const service = build(store, bus)
  if (current) void service.rescheduleAll()
  g[KEY] = { service, store, bus, fingerprint: FINGERPRINT }
  return g[KEY]
}

export function getRoomService(): RoomService {
  return rooms().service
}

export function getRealtimeBus(): RealtimeBus {
  return rooms().bus
}

/** Best-effort rename across live rooms; only touches the service if it already exists. */
export function renamePlayerEverywhere(playerId: string, name: string): void {
  const g = globalThis as RoomsGlobal
  if (!g[KEY]) return
  void rooms().service.renamePlayer(playerId, name)
}
