/** Shared plumbing for the room routes: identity → player, error mapping. */
import type { RoomSnapshot } from '@/lib/game/protocol'
import { json, jsonError } from './http'
import type { ResolvedIdentity } from './identity'
import type { NewPlayer, RoomFailure } from './rooms/machine'
import { ERROR_STATUS } from './rooms/service'

export function toNewPlayer(identity: ResolvedIdentity): NewPlayer {
  return { id: identity.id, name: identity.name, kind: identity.kind }
}

export function roomFailure(f: RoomFailure): Response {
  return jsonError(ERROR_STATUS[f.error], f.error, f.message)
}

export function snapshotResponse(snapshot: RoomSnapshot, status = 200): Response {
  return json(snapshot, { status })
}
