import { describe, expect, it } from 'vitest'
import { mulberry32, randomSeed, seedFrom, shuffle } from './rng'

describe('seedFrom', () => {
  it('is deterministic across runs (golden values)', () => {
    // These values are part of the puzzle contract: changing them changes every puzzle for a given seed.
    expect(seedFrom('k3j9x2')).toBe(1274483706)
    expect(seedFrom('daily-2026-10-09')).toBe(51126014)
    expect(seedFrom('')).toBe(2872998923)
  })
  it('returns unsigned 32-bit integers', () => {
    for (const s of ['a', 'b', 'zzzzzzzz', '6:abc']) {
      const v = seedFrom(s)
      expect(Number.isInteger(v)).toBe(true)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(2 ** 32)
    }
  })
  it('separates nearby seeds', () => {
    expect(seedFrom('6:abc')).not.toBe(seedFrom('7:abc'))
    expect(seedFrom('aaaaaaaa')).not.toBe(seedFrom('aaaaaaab'))
  })
})

describe('mulberry32', () => {
  it('produces the reference sequence (golden values)', () => {
    const r = mulberry32(42)
    expect([r(), r(), r()]).toEqual([0.6011037519201636, 0.44829055899754167, 0.8524657934904099])
  })
  it('stays in [0, 1)', () => {
    const r = mulberry32(seedFrom('range'))
    for (let i = 0; i < 10_000; i++) {
      const v = r()
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
  })
  it('two generators with the same seed agree', () => {
    const a = mulberry32(7)
    const b = mulberry32(7)
    for (let i = 0; i < 100; i++) expect(a()).toBe(b())
  })
  it('is roughly uniform', () => {
    const r = mulberry32(123)
    const buckets = new Array(10).fill(0)
    const n = 50_000
    for (let i = 0; i < n; i++) buckets[Math.floor(r() * 10)]++
    for (const b of buckets) expect(Math.abs(b - n / 10)).toBeLessThan(n / 10 * 0.05)
  })
})

describe('shuffle', () => {
  const items = 'abcdefgh'.split('')
  it('is deterministic for a seed (golden value)', () => {
    expect(shuffle(items, mulberry32(seedFrom('6:k3j9x2'))).join('')).toBe('ehacbgfd')
  })
  it('returns a permutation and leaves the input untouched', () => {
    const copy = items.slice()
    const out = shuffle(items, mulberry32(1))
    expect(out).not.toBe(items)
    expect(items).toEqual(copy)
    expect(out.slice().sort()).toEqual(copy)
  })
  it('differs across seeds', () => {
    const outs = new Set<string>()
    for (let s = 0; s < 20; s++) outs.add(shuffle(items, mulberry32(s)).join(''))
    expect(outs.size).toBeGreaterThan(15)
  })
  it('handles empty and single-item arrays', () => {
    expect(shuffle([], mulberry32(1))).toEqual([])
    expect(shuffle(['x'], mulberry32(1))).toEqual(['x'])
  })
})

describe('randomSeed', () => {
  it('is 8 base36 chars', () => {
    for (let i = 0; i < 200; i++) expect(randomSeed()).toMatch(/^[0-9a-z]{8}$/)
  })
  it('does not repeat', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 2_000; i++) seen.add(randomSeed())
    expect(seen.size).toBe(2_000)
  })
})
