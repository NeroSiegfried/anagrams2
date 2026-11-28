import { describe, expect, it } from 'vitest'
import { answerHash, fnv1a32, fnv1a32Hex } from './hash'

describe('fnv1a32', () => {
  it('matches the published FNV-1a 32-bit test vectors', () => {
    expect(fnv1a32Hex('')).toBe('811c9dc5')
    expect(fnv1a32Hex('a')).toBe('e40c292c')
    expect(fnv1a32Hex('foobar')).toBe('bf9cf968')
  })
  it('always returns 8 lowercase hex chars', () => {
    for (const s of ['', 'x', 'stone', 'abcdefghijklmnopqrstuvwxyz', '0']) {
      expect(fnv1a32Hex(s)).toMatch(/^[0-9a-f]{8}$/)
    }
  })
  it('is an unsigned 32-bit integer', () => {
    const h = fnv1a32('anagrams')
    expect(Number.isInteger(h)).toBe(true)
    expect(h).toBeGreaterThanOrEqual(0)
    expect(h).toBeLessThan(2 ** 32)
  })
})

describe('answerHash', () => {
  it('is fnv1a32Hex(salt + word)', () => {
    expect(answerHash('k3j9x2ab', 'stone')).toBe(fnv1a32Hex('k3j9x2abstone'))
  })
  it('depends on the salt', () => {
    expect(answerHash('salt1', 'stone')).not.toBe(answerHash('salt2', 'stone'))
  })
})
