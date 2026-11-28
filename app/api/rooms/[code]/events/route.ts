/**
 * GET /api/rooms/:code/events → text/event-stream of RoomEvent (contracts.md §3).
 * First message is always a snapshot; then a snapshot whenever the room's version grows, `ping` every 15 s, and
 * `closed` (kicked / room-closed). Open streams are the player's presence. Members only (403 not-in-room).
 *
 * Compression: consecutive snapshots are ~95 % identical, so when the client accepts gzip (browsers' EventSource
 * does) the stream is gzip-encoded with a sync flush after every event — each event is delivered immediately, and
 * later snapshots compress against earlier ones in the window (≈10× fewer bytes). SSE_GZIP=0 disables it.
 */
import { constants, createGzip, type Gzip } from 'node:zlib'
import type { RoomEvent } from '@/lib/game/protocol'
import { jsonError } from '@/lib/server/http'
import { getIdentity } from '@/lib/server/identity'
import { getRoomService } from '@/lib/server/rooms/registry'
import type { StreamHandle } from '@/lib/server/rooms/service'
import { normalizeRoomCode } from '@/lib/server/rooms/settings'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const encoder = new TextEncoder()

function frame(event: RoomEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
}

function acceptsGzip(request: Request): boolean {
  if (process.env.SSE_GZIP === '0') return false
  return /\bgzip\b/i.test(request.headers.get('accept-encoding') ?? '')
}

export async function GET(request: Request, { params }: { params: { code: string } }): Promise<Response> {
  const code = normalizeRoomCode(params.code)
  if (!code) return jsonError(404, 'not-found', 'Room not found')
  const identity = getIdentity(request)
  const service = getRoomService()
  const membership = identity ? await service.isMember(code, identity.id) : 'no'
  if (membership === 'no-room') return jsonError(404, 'not-found', 'Room not found')
  if (!identity || membership === 'no') return jsonError(403, 'not-in-room', 'You are not in this room')

  const gzip = acceptsGzip(request)
  let handle: StreamHandle | null = null
  /** No more writes accepted (stop() started). */
  let closing = false
  /** The ReadableStream is closed/cancelled. */
  let done = false
  let gz: Gzip | null = null

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const enqueue = (bytes: Uint8Array) => {
        if (done) return
        try {
          controller.enqueue(bytes)
        } catch {
          stop() // the consumer is gone
        }
      }
      if (gzip) {
        // Small window (8 kB) + memLevel 6 ≈ 64 kB per stream; plenty to reference the previous snapshot.
        // `flush: Z_SYNC_FLUSH` makes every write() emit its bytes in ONE zlib job (no separate flush() call).
        gz = createGzip({ windowBits: 13, memLevel: 6, level: 6, flush: constants.Z_SYNC_FLUSH, chunkSize: 4096 })
        gz.on('data', (chunk: Buffer) => enqueue(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)))
        gz.on('error', () => stop())
      }
      const write = (text: string) => {
        if (closing || done) return
        if (gz) gz.write(text)
        else enqueue(encoder.encode(text))
      }
      const stop = () => {
        if (closing || done) return
        closing = true
        handle?.close()
        const finish = () => {
          done = true
          try {
            controller.close()
          } catch {
            // already closed
          }
        }
        if (gz) {
          // Let the final frames (e.g. `closed`) flush through zlib before closing.
          gz.once('end', finish)
          gz.end()
        } else finish()
      }
      // Reconnect quickly after a blip (EventSource default is ~3 s).
      write('retry: 1500\n\n')
      const res = await service.openStream(code, identity.id, {
        snapshot: (room) => write(frame({ type: 'snapshot', room })),
        ping: (serverNow) => write(frame({ type: 'ping', serverNow })),
        closed: (reason) => {
          write(frame({ type: 'closed', reason }))
          stop()
        },
      })
      if (!res.ok) {
        write(frame({ type: 'closed', reason: 'room-closed' }))
        stop()
        return
      }
      handle = res.handle
      if (done || request.signal.aborted) {
        res.handle.close()
        return
      }
      request.signal.addEventListener('abort', stop, { once: true })
    },
    cancel() {
      closing = true
      done = true
      handle?.close()
      gz?.destroy()
    },
  })

  const headers: Record<string, string> = {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    Vary: 'Accept-Encoding',
  }
  if (gzip) headers['Content-Encoding'] = 'gzip'
  return new Response(stream, { headers })
}
