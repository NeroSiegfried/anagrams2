import { describe, expect, it } from 'vitest'
import { BadRequest, readJson, serverTiming } from './http'

function chunked(parts: string[]): Request {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const p of parts) controller.enqueue(new TextEncoder().encode(p))
      controller.close()
    },
  })
  return new Request('http://x/', { method: 'POST', body, duplex: 'half' } as RequestInit & { duplex: 'half' })
}

describe('readJson', () => {
  it('parses JSON and treats an empty body as {}', async () => {
    expect(await readJson(new Request('http://x/', { method: 'POST', body: '{"a":1}' }))).toEqual({ a: 1 })
    expect(await readJson(new Request('http://x/', { method: 'POST' }))).toEqual({})
    expect(await readJson(new Request('http://x/', { method: 'POST', body: '  ' }))).toEqual({})
  })

  it('rejects malformed JSON', async () => {
    await expect(readJson(new Request('http://x/', { method: 'POST', body: '{nope' }))).rejects.toBeInstanceOf(BadRequest)
  })

  it('rejects oversized bodies by Content-Length and while streaming (no Content-Length)', async () => {
    const big = 'x'.repeat(2000)
    await expect(readJson(new Request('http://x/', { method: 'POST', body: big }), 1000)).rejects.toThrow(/too large/)
    await expect(readJson(chunked(['{"a":"', 'y'.repeat(600), 'y'.repeat(600), '"}']), 1000)).rejects.toThrow(/too large/)
    expect(await readJson(chunked(['{"a":', '2}']), 1000)).toEqual({ a: 2 })
  })
})

describe('serverTiming', () => {
  it('formats named durations and skips undefined ones', () => {
    expect(serverTiming({ dict: undefined, gen: 0.1234, total: 1 })).toBe('gen;dur=0.12, total;dur=1.00')
  })
})
