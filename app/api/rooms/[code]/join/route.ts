/**
 * POST /api/rooms/:code/join {} → RoomSnapshot. Idempotent; allowed in every phase (mid-round joiners spectate).
 * Issues the guest cookie if missing, so an invite link works for someone who has never visited.
 * Errors: 404 not-found, 409 room-full.
 */
import { jsonError } from '@/lib/server/http'
import { getOrCreateIdentity, withCookie } from '@/lib/server/identity'
import { roomFailure, snapshotResponse, toNewPlayer } from '@/lib/server/route-helpers'
import { getRoomService } from '@/lib/server/rooms/registry'
import { normalizeRoomCode } from '@/lib/server/rooms/settings'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { code: string } }): Promise<Response> {
  const code = normalizeRoomCode(params.code)
  if (!code) return jsonError(404, 'not-found', 'Room not found')
  const { identity, setCookie } = getOrCreateIdentity(request)
  const res = await getRoomService().join(code, toNewPlayer(identity))
  if (!res.ok) return withCookie(roomFailure(res), setCookie)
  return withCookie(snapshotResponse(res.snapshot), setCookie)
}
