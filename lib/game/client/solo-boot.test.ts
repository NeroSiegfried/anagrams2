import { afterEach, describe, expect, it, vi } from 'vitest'
import { parsePreferences } from './preferences'
import { PREFS_KEY, soloBootScript, type SoloBoot } from './solo-boot'
import { resolveSoloInit } from './use-solo-game'

interface Env {
  search?: string
  stored?: string | null
  storageThrows?: boolean
  fetch?: ((url: string, init?: RequestInit) => Promise<unknown>) | null
}

/** Runs the inline script with fake browser globals; returns what it left on window and what it fetched. */
function runBoot(env: Env = {}) {
  const win: { __anagramsSoloBoot?: SoloBoot } = {}
  const calls: Array<{ url: string; init?: RequestInit }> = []
  const fetchImpl =
    env.fetch === null
      ? undefined
      : (url: string, init?: RequestInit) => {
          calls.push({ url, init })
          return (env.fetch ?? (() => Promise.resolve({ ok: true, json: () => Promise.resolve({ id: 'x' }) })))(url, init)
        }
  const localStorage = {
    getItem: (key: string) => {
      if (env.storageThrows) throw new Error('SecurityError')
      return key === PREFS_KEY ? (env.stored ?? null) : null
    },
  }
  let counter = 0
  const crypto = {
    getRandomValues: (b: Uint8Array) => {
      for (let i = 0; i < b.length; i++) b[i] = (counter++ * 37) % 256
      return b
    },
  }
  const run = new Function('window', 'location', 'localStorage', 'fetch', 'crypto', 'URLSearchParams', soloBootScript())
  run(win, { search: env.search ?? '' }, localStorage, fetchImpl, crypto, URLSearchParams)
  return { boot: win.__anagramsSoloBoot, calls }
}

afterEach(() => vi.restoreAllMocks())

describe('solo boot script', () => {
  it('starts the request and leaves {length, seed, daily, promise} on window', async () => {
    const { boot, calls } = runBoot()
    expect(calls).toHaveLength(1)
    expect(boot?.length).toBe(6)
    expect(boot?.daily).toBe(false)
    expect(boot?.seed).toMatch(/^[0-9a-z]{8}$/)
    expect(calls[0].url).toBe(`/api/puzzle?length=6&seed=${boot?.seed}`)
    expect(calls[0].init).toMatchObject({ credentials: 'same-origin' })
    expect(boot?.puzzle).toBeUndefined()
    await expect(boot?.promise).resolves.toEqual({ id: 'x' })
    // Once resolved, the puzzle is readable synchronously (hydration starts the round without waiting a tick).
    expect(boot?.puzzle).toEqual({ id: 'x' })
  })

  it.each([
    ['', null],
    ['?length=8', null],
    ['?length=11', null],
    ['?length=', null],
    ['?length=7.0', null],
    ['?length=abc', JSON.stringify({ length: 9 })],
    ['', JSON.stringify({ length: 9, durationSec: 60, sound: false })],
    ['', JSON.stringify({ length: '7' })],
    ['', JSON.stringify({ length: true })],
    ['', JSON.stringify({ length: 4 })],
    ['', '{not json'],
    ['', JSON.stringify([1, 2, 3, 4, 5, 6, 7])],
    ['?length=5', JSON.stringify({ length: 9 })],
    ['?seed=k3j9x2', null],
    ['?seed=bad%20seed!', null],
    ['?seed=', null],
    ['?daily=1&length=7', null],
    ['?daily=1&seed=abc', null],
    ['?daily=true', null],
  ])('agrees with resolveSoloInit for %s with prefs %s', (search, stored) => {
    const { boot } = runBoot({ search, stored })
    const init = resolveSoloInit(search, parsePreferences(stored))
    expect(boot?.length).toBe(init.settings.length)
    expect(boot?.daily).toBe(!!init.daily)
    if (init.daily) expect(boot?.seed).toBeNull()
    else if (init.seed) expect(boot?.seed).toBe(init.seed)
    else expect(boot?.seed).toMatch(/^[0-9a-z]{8}$/)
  })

  it('asks for the daily puzzle without a seed', () => {
    const { calls } = runBoot({ search: '?daily=1&length=7' })
    expect(calls[0].url).toBe('/api/puzzle?length=7&daily=1')
  })

  it('falls back to the defaults when storage is blocked', () => {
    const { boot } = runBoot({ storageThrows: true })
    expect(boot?.length).toBe(6)
  })

  it('does nothing when fetch is unavailable', () => {
    const { boot, calls } = runBoot({ fetch: null })
    expect(boot).toBeUndefined()
    expect(calls).toHaveLength(0)
  })

  it('never surfaces an unhandled rejection, but the claimant still sees the failure', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const { boot } = runBoot({ fetch: () => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) }) })
    await expect(boot?.promise).rejects.toThrow('HTTP 500')
    expect(boot?.puzzle).toBeUndefined()
    await new Promise((r) => setTimeout(r, 10))
    process.off('unhandledRejection', unhandled)
    expect(unhandled).not.toHaveBeenCalled()
  })
})

describe('claimSoloBoot', () => {
  async function freshModule(boot: Partial<SoloBoot> | undefined) {
    vi.resetModules()
    const w = globalThis as unknown as { window?: Record<string, unknown> }
    w.window = boot ? { __anagramsSoloBoot: { promise: Promise.resolve({}), ...boot } } : {}
    const mod = await import('./solo-boot')
    return { mod, win: w.window }
  }
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window
  })

  it('hands out the boot request when the parameters match, and removes it from window', async () => {
    const { mod, win } = await freshModule({ length: 6, seed: 'abc12345', daily: false })
    expect(mod.claimSoloBoot({ length: 6 })).not.toBeNull()
    expect(win.__anagramsSoloBoot).toBeUndefined()
    // StrictMode's second mount gets the same request until it's released.
    expect(mod.claimSoloBoot({ length: 6 })).not.toBeNull()
    mod.releaseSoloBoot()
    expect(mod.claimSoloBoot({ length: 6 })).toBeNull()
  })

  it('refuses a request for different parameters', async () => {
    const { mod } = await freshModule({ length: 6, seed: 'abc12345', daily: false })
    expect(mod.claimSoloBoot({ length: 7 })).toBeNull()
    expect(mod.claimSoloBoot({ length: 6, seed: 'other' })).toBeNull()
    expect(mod.claimSoloBoot({ length: 6, daily: true })).toBeNull()
    expect(mod.claimSoloBoot({ length: 6, seed: 'abc12345' })).not.toBeNull()
  })

  it('matches the daily puzzle regardless of a seed in the URL', async () => {
    const { mod } = await freshModule({ length: 7, seed: null, daily: true })
    expect(mod.claimSoloBoot({ length: 7, daily: true, seed: 'abc' })).not.toBeNull()
  })

  it('returns null when there was no boot script (client-side navigation)', async () => {
    const { mod } = await freshModule(undefined)
    expect(mod.claimSoloBoot({ length: 6 })).toBeNull()
  })
})
