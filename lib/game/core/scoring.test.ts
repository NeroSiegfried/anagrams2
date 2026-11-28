import { describe, expect, it } from 'vitest'
import { scoreWord, scoreWords } from './scoring'

describe('scoreWord (v1 client table, unchanged)', () => {
  it('scores by length', () => {
    expect([0, 1, 2].map(scoreWord)).toEqual([0, 0, 0])
    expect(scoreWord(3)).toBe(100)
    expect(scoreWord(4)).toBe(300)
    expect(scoreWord(5)).toBe(1200)
    expect(scoreWord(6)).toBe(2000)
    expect(scoreWord(7)).toBe(2400)
    expect(scoreWord(10)).toBe(3600)
  })
})

describe('scoreWords', () => {
  it('sums any iterable', () => {
    expect(scoreWords(['one', 'tone', 'stone'])).toBe(1600)
    expect(scoreWords(new Set(['planet']))).toBe(2000)
    expect(scoreWords([])).toBe(0)
  })
})
