import { describe, expect, it } from 'vitest'
import { canSpell, letterCounts } from './rack'

describe('letterCounts', () => {
  it('counts a word as a multiset', () => {
    expect({ ...letterCounts('letter') }).toEqual({ l: 1, e: 2, t: 2, r: 1 })
  })
  it('accepts a rack array', () => {
    expect({ ...letterCounts(['s', 't', 'o', 'n', 'e', 's']) }).toEqual({ s: 2, t: 1, o: 1, n: 1, e: 1 })
  })
  it('is empty for empty input', () => {
    expect(Object.keys(letterCounts(''))).toHaveLength(0)
  })
  it('has no prototype keys that could collide with letters', () => {
    expect(letterCounts('abc').constructor).toBeUndefined()
  })
})

describe('canSpell (multiset containment)', () => {
  const rack = 'letter'.split('')
  it('accepts the rack itself and its sub-multisets', () => {
    expect(canSpell('letter', rack)).toBe(true)
    expect(canSpell('tee', rack)).toBe(true)
    expect(canSpell('rete', rack)).toBe(true)
    expect(canSpell('tet', rack)).toBe(true)
  })
  it('rejects using a letter more often than the rack has it', () => {
    expect(canSpell('tetter', rack)).toBe(false) // 3 t's, rack has 2
    expect(canSpell('teller', rack)).toBe(false) // 2 l's, rack has 1
    expect(canSpell('eee', rack)).toBe(false)
  })
  it('rejects letters not on the rack', () => {
    expect(canSpell('otter', rack)).toBe(false)
  })
  it('rejects empty and over-long words', () => {
    expect(canSpell('', rack)).toBe(false)
    expect(canSpell('letters', rack)).toBe(false)
  })
  it('does not mutate the rack', () => {
    const r = ['a', 'b', 'c']
    canSpell('cab', r)
    expect(r).toEqual(['a', 'b', 'c'])
  })
})
