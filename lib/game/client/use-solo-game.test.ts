import { describe, expect, it } from 'vitest'
import { DEFAULT_PREFERENCES } from './preferences'
import { resolveSoloInit } from './use-solo-game'

const prefs = { ...DEFAULT_PREFERENCES, length: 7 as const, durationSec: 120 }

describe('resolveSoloInit', () => {
  it('uses remembered preferences when the URL says nothing', () => {
    expect(resolveSoloInit('', prefs)).toEqual({ settings: { length: 7, durationSec: 120 }, seed: undefined, daily: undefined })
  })

  it('lets URL parameters win', () => {
    expect(resolveSoloInit('?length=9&duration=60&seed=k3j9x2', prefs)).toEqual({
      settings: { length: 9, durationSec: 60 },
      seed: 'k3j9x2',
      daily: undefined,
    })
    expect(resolveSoloInit('?daily=1', prefs).daily).toBe(true)
  })

  it('falls back on invalid values and clamps durations', () => {
    const r = resolveSoloInit('?length=11&duration=5&seed=bad%20seed!', prefs)
    expect(r.settings).toEqual({ length: 7, durationSec: 30 })
    expect(r.seed).toBeUndefined()
    expect(resolveSoloInit('?length=abc&duration=9999', prefs).settings).toEqual({ length: 7, durationSec: 300 })
  })
})
