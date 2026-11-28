/**
 * POST /api/rooms/:code/actions <RoomIntent> → IntentResponse.
 * The acting player is the cookie identity — never anything in the body. `submit` returns `outcome`.
 * Rate limit: 10 submits/s per player → 429 rate-limited.
 */
import type { IntentResponse } from '@/lib/game/protocol'
import { BadRequest, json, jsonError, readJson } from '@/lib/server/http'
import { getIdentity } from '@/lib/server/identity'
import { getRoomService } from '@/lib/server/rooms/registry'
import { normalizeRoomCode } from '@/lib/server/rooms/settings'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { code: string } }): Promise<Response> {
  const code = normalizeRoomCode(params.code)
  if (!code) return jsonError(404, 'not-found', 'Room not found')
  const identity = getIdentity(request)
  if (!identity) return jsonError(403, 'not-in-room', 'You are not in this room')
  let intent: unknown
  try {
    intent = await readJson(request, 4096)
  } catch (err) {
    return jsonError(400, 'invalid', err instanceof BadRequest ? err.message : 'Bad request')
  }
  const { status, body } = await getRoomService().act(code, identity.id, intent)
  return json(body satisfies IntentResponse, { status })
}
