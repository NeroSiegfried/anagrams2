import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('cookie gate', () => {
  it('holds back concurrent cookie-issuing requests until the first one returns', async () => {
    const first = deferred<Response>()
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        calls.push(url)
        return calls.length === 1 ? first.promise : Promise.resolve(json({ code: 'K7QMX' }))
      }),
    )
    const { api } = await import('./api')

    const a = api.joinRoom('K7QMX')
    const b = api.joinRoom('K7QMX') // e.g. StrictMode's second effect run
    const c = api.me()
    await new Promise((r) => setTimeout(r, 10))
    expect(calls).toHaveLength(1) // b and c wait: no second guest gets minted

    first.resolve(json({ code: 'K7QMX' }))
    await Promise.all([a, b, c])
    expect(calls).toHaveLength(3)

    // Once the cookie exists, requests go out in parallel.
    const d = api.joinRoom('K7QMX')
    const e = api.createRoom({})
    expect(calls).toHaveLength(5)
    await Promise.all([d, e])
  })

  it('lets the next request take over when the first fails on the network', async () => {
    let n = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(() => (++n === 1 ? Promise.reject(new TypeError('offline')) : Promise.resolve(json({})))),
    )
    const { api, ApiError } = await import('./api')
    const a = api.me()
    const b = api.me()
    await expect(a).rejects.toBeInstanceOf(ApiError)
    await expect(b).resolves.toEqual({})
    expect(n).toBe(2)
  })

  it('does not gate read-only requests', async () => {
    const pending = deferred<Response>()
    let n = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        n++
        return n === 1 ? pending.promise : Promise.resolve(json({ rooms: [] }))
      }),
    )
    const { api } = await import('./api')
    const me = api.me()
    await api.publicRooms()
    await api.puzzle(6, 'abc').catch(() => undefined)
    expect(n).toBe(3)
    pending.resolve(json({}))
    await me
  })
})

describe('normalizeRoomCode', () => {
  it('accepts codes in any case, with spaces, or a pasted link', async () => {
    const { normalizeRoomCode } = await import('./api')
    expect(normalizeRoomCode(' k7q mx ')).toBe('K7QMX')
    expect(normalizeRoomCode('https://anagrams.app/play/multiplayer/k7qmx')).toBe('K7QMX')
  })
})
