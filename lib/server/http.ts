/** Small helpers shared by the route handlers in app/api. Errors always use `{ error, message }` (contracts.md §2). */

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers)
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json; charset=utf-8')
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store')
  return new Response(JSON.stringify(data), { ...init, headers })
}

export function jsonError(status: number, error: string, message: string, init: ResponseInit = {}): Response {
  return json({ error, message }, { ...init, status })
}

export class BadRequest extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BadRequest'
  }
}

/** Read the body as text, giving up as soon as it exceeds `maxBytes` (chunked bodies have no Content-Length). */
async function readTextCapped(request: Request, maxBytes: number): Promise<string> {
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (declared > maxBytes) throw new BadRequest(`Body too large (max ${maxBytes} bytes)`)
  if (!request.body) return ''
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new BadRequest(`Body too large (max ${maxBytes} bytes)`)
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Read a JSON body with a size cap. Throws BadRequest on oversize or malformed input.
 * An empty body is treated as `{}` (e.g. POST /join with no body).
 */
export async function readJson<T = unknown>(request: Request, maxBytes = 16 * 1024): Promise<T> {
  const text = await readTextCapped(request, maxBytes)
  if (!text.trim()) return {} as T
  try {
    return JSON.parse(text) as T
  } catch {
    throw new BadRequest('Body is not valid JSON')
  }
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** `Server-Timing` header value from named durations (ms). */
export function serverTiming(entries: Record<string, number | undefined>): string {
  return Object.entries(entries)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k};dur=${(v as number).toFixed(2)}`)
    .join(', ')
}
