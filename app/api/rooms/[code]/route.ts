/** GET /api/rooms/:code → RoomSnapshot (readable without joining: meId null, myWords []). 404 not-found. */
import { jsonError } from '@/lib/server/http'
import { getIdentity } from '@/lib/server/identity'
import { snapshotResponse } from '@/lib/server/route-helpers'
import { getRoomService } from '@/lib/server/rooms/registry'
import { normalizeRoomCode } from '@/lib/server/rooms/settings'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { code: string } }): Promise<Response> {
  const code = normalizeRoomCode(params.code)
  if (!code) return jsonError(404, 'not-found', 'Room not found')
  const viewer = getIdentity(request)
  const snapshot = await getRoomService().snapshot(code, viewer?.id ?? null)
  if (!snapshot) return jsonError(404, 'not-found', 'Room not found')
  return snapshotResponse(snapshot)
}
