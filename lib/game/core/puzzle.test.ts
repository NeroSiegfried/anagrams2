import { describe, expect, it } from 'vitest'
import {
  dailySeed,
  generatePuzzle,
  isRackLength,
  isValidSeed,
  parsePuzzleId,
  puzzleId,
  scrambleLetters,
  type PuzzleSource,
} from './puzzle'
import { mulberry32 } from './rng'
import { signature, solve, totalsFor } from './solver'

const WORDS = [
  'stone', 'notes', 'tones', 'onset', 'seton', 'note', 'tone', 'nose', 'one', 'ones', 'ton', 'tons', 'not', 'net',
  'nets', 'nest', 'sent', 'set', 'toe', 'toes', 'eon', 'eons', 'planet', 'plane', 'plant', 'plate', 'panel', 'leant',
  'pleat', 'petal', 'lane', 'lean', 'late', 'tale', 'teal', 'neat', 'ant', 'ate', 'eat', 'tea', 'pan', 'pen', 'pet',
  'apt', 'tap', 'pat', 'nap', 'lap', 'pal', 'alp', 'ale', 'lea', 'pea', 'ape', 'tan', 'ten', 'net', 'eta',
]
const index = new Map<string, string[]>()
for (const w of new Set(WORDS)) {
  const k = signature(w)
  index.set(k, [...(index.get(k) ?? []), w])
}
const source: PuzzleSource = {
  baseWords: (n) => (n === 5 ? ['stone'] : n === 6 ? ['planet'] : []),
  lookup: (sig) => index.get(sig),
}

describe('puzzle ids and seeds', () => {
  it('formats and parses ids', () => {
    expect(puzzleId(7, 'k3j9x2')).toBe('7:k3j9x2')
    expect(parsePuzzleId('7:k3j9x2')).toEqual({ length: 7, seed: 'k3j9x2' })
    expect(parsePuzzleId('10:daily-2026-10-09')).toEqual({ length: 10, seed: 'daily-2026-10-09' })
  })
  it('rejects malformed ids', () => {
    for (const bad of ['', '7', ':abc', '4:abc', '11:abc', '7:', '7:has space', 'x:abc', '07.5:abc', 7, null]) {
      expect(parsePuzzleId(bad)).toBeNull()
    }
  })
  it('validates seeds and lengths', () => {
    expect(isValidSeed('k3j9x2ab')).toBe(true)
    expect(isValidSeed('daily-2026-10-09')).toBe(true)
    expect(isValidSeed('')).toBe(false)
    expect(isValidSeed('a'.repeat(65))).toBe(false)
    expect(isValidSeed('../etc')).toBe(false)
    expect(isRackLength(5)).toBe(true)
    expect(isRackLength(10)).toBe(true)
    expect(isRackLength(4)).toBe(false)
    expect(isRackLength(6.5)).toBe(false)
  })
  it('builds daily seeds from the UTC date', () => {
    expect(dailySeed(new Date('2026-10-09T23:59:59Z'))).toBe('daily-2026-10-09')
  })
})

describe('scrambleLetters', () => {
  it('never returns the base order', () => {
    for (let s = 0; s < 200; s++) {
      expect(scrambleLetters('stone', mulberry32(s), new Set(['stone'])).join('')).not.toBe('stone')
    }
  })
  it('avoids other full-length answers', () => {
    const avoid = new Set(['stone', 'notes', 'tones', 'onset', 'seton'])
    for (let s = 0; s < 200; s++) {
      expect(avoid.has(scrambleLetters('stone', mulberry32(s), avoid).join(''))).toBe(false)
    }
  })
  it('falls back to a rotation when shuffles keep failing', () => {
    // A generator that always returns 0.999… makes Fisher–Yates the identity permutation.
    const out = scrambleLetters('abcde', () => 0.9999999, new Set(['abcde']))
    expect(out.join('')).toBe('bcdea')
  })
})

describe('generatePuzzle', () => {
  it('is deterministic for (length, seed)', () => {
    expect(generatePuzzle(6, 'k3j9x2', source)).toEqual(generatePuzzle(6, 'k3j9x2', source))
  })

  it('returns a scrambled base word with every answer and matching totals', () => {
    const p = generatePuzzle(6, 'abc', source)
    expect(p.id).toBe('6:abc')
    expect(p.seed).toBe('abc')
    expect(p.length).toBe(6)
    expect(p.letters.slice().sort().join('')).toBe('aelnpt')
    expect(p.letters.join('')).not.toBe('planet')
    expect(p.answers).toEqual(solve('planet'.split(''), source.lookup))
    expect(p.totals).toEqual(totalsFor(p.answers))
    expect(p.answers).toContain('planet')
  })

  it('never shows a full-length answer on the rack', () => {
    for (let i = 0; i < 100; i++) {
      const p = generatePuzzle(5, `s${i}`, source)
      expect(['stone', 'notes', 'tones', 'onset', 'seton']).not.toContain(p.letters.join(''))
    }
  })

  it('throws when the source has no base words for the length', () => {
    expect(() => generatePuzzle(9, 'abc', source)).toThrow(/length 9/)
  })
})
