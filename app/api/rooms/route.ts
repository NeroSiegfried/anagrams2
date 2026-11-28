/**
 * GET  /api/rooms                      → { rooms: PublicRoomSummary[] } (public, joinable, newest first, max 20)
 * POST /api/rooms { settings? }        → 201 RoomSnapshot (creator joins as host; issues the guest cookie if missing)
 */
import { BadRequest, isPlainObject, json, jsonError, readJson } from '@/lib/server/http'
import { getOrCreateIdentity, withCookie } from '@/lib/server/identity'
import { roomFailure, snapshotResponse, toNewPlayer } from '@/lib/server/route-helpers'
import { getRoomService } from '@/lib/server/rooms/registry'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  const rooms = await getRoomService().listPublic(20)
  return json({ rooms })
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown
  try {
    body = await readJson(request, 4096)
  } catch (err) {
    return jsonError(400, 'invalid', err instanceof BadRequest ? err.message : 'Bad request')
  }
  if (!isPlainObject(body)) return jsonError(400, 'invalid', 'Body must be an object')
  const { identity, setCookie } = getOrCreateIdentity(request)
  const res = await getRoomService().create(toNewPlayer(identity), body.settings)
  if (!res.ok) return withCookie(roomFailure(res), setCookie)
  return withCookie(snapshotResponse(res.snapshot, 201), setCookie)
}
