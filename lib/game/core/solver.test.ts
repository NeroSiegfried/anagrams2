import { describe, expect, it } from 'vitest'
import { canSpell } from './rack'
import { scoreWord } from './scoring'
import { signature, solve, sortAnswers, subSignatures, totalsFor } from './solver'

const WORDS = [
  'ant', 'ants', 'are', 'arts', 'ate', 'aster', 'eat', 'eats', 'era', 'ear', 'ears', 'east', 'eta', 'net', 'nets',
  'nest', 'nose', 'not', 'note', 'notes', 'one', 'ones', 'onset', 'rat', 'rate', 'rates', 'rats', 'rest', 'sat',
  'sate', 'sea', 'seat', 'set', 'sent', 'star', 'stare', 'stone', 'store', 'tar', 'tare', 'tea', 'tear', 'tears',
  'ten', 'tens', 'toe', 'toes', 'ton', 'tone', 'tones', 'tons', 'tor', 'tore', 'torn', 'treason', 'senator',
  'atoners', 'letter', 'tee', 'tet', 'rete', 'rette', 'teller', 'eel', 'lee', 'tree', 'terse', 'reset', 'steer',
  'stereo', 'street', 'tester', 'setter', 'letters', 'settler', 'sterlet', 'trestle',
]

function buildIndex(words: string[]): Map<string, string[]> {
  const index = new Map<string, string[]>()
  for (const w of words) {
    const k = signature(w)
    const list = index.get(k)
    if (list) list.push(w)
    else index.set(k, [w])
  }
  return index
}

const index = buildIndex(WORDS)
const lookup = (sig: string) => index.get(sig)

function bruteForce(rack: string[]): string[] {
  return sortAnswers(WORDS.filter((w) => w.length >= 3 && canSpell(w, rack)))
}

describe('signature', () => {
  it('sorts letters', () => {
    expect(signature('stone')).toBe('enost')
    expect(signature('letter')).toBe('eelrtt')
  })
})

describe('subSignatures', () => {
  it('enumerates unique sorted sub-multisets ≥ 3 letters (distinct letters: C(5,3)+C(5,4)+C(5,5) = 16)', () => {
    const subs = subSignatures('abcde'.split(''))
    expect(subs).toHaveLength(16)
    expect(new Set(subs).size).toBe(16)
    for (const s of subs) {
      expect(s.length).toBeGreaterThanOrEqual(3)
      expect(s).toBe(signature(s))
    }
  })

  it('handles repeated letters as a multiset (no duplicate signatures)', () => {
    const rack = 'letter'.split('')
    const subs = subSignatures(rack)
    expect(new Set(subs).size).toBe(subs.length)
    // Brute force: every subset of positions → signature, deduplicated.
    const brute = new Set<string>()
    for (let mask = 0; mask < 1 << rack.length; mask++) {
      const picked = rack.filter((_, i) => mask & (1 << i))
      if (picked.length >= 3) brute.add(signature(picked.join('')))
    }
    expect(new Set(subs)).toEqual(brute)
    expect(subs).toContain('eelrtt')
    expect(subs).toContain('ett')
  })

  it('respects minLength', () => {
    expect(subSignatures(['a', 'b'], 3)).toEqual([])
    expect(subSignatures(['a', 'b'], 1).sort()).toEqual(['a', 'ab', 'b'])
    expect(subSignatures(['a', 'b', 'c'], 3)).toEqual(['abc'])
  })

  it('stays within 1,024 signatures for 10 distinct letters', () => {
    const subs = subSignatures('abcdefghij'.split(''), 0)
    expect(subs).toHaveLength(1024)
  })
})

describe('solve', () => {
  it('matches a brute-force scan of the word list for many racks', () => {
    const racks = ['stone', 'treason', 'letter', 'settler', 'stare', 'tones', 'aster', 'notes', 'xyz', 'eeltrst', 'abc']
    for (const r of racks) {
      const rack = r.split('')
      expect(solve(rack, lookup)).toEqual(bruteForce(rack))
    }
  })

  it('finds words in the multiset rack "letter"', () => {
    expect(solve('letter'.split(''), lookup)).toEqual(['letter', 'rette', 'rete', 'tree', 'eel', 'lee', 'tee', 'tet'])
  })

  it('returns an empty list when nothing matches', () => {
    expect(solve(['x', 'y', 'z'], lookup)).toEqual([])
  })
})

describe('sortAnswers', () => {
  it('orders by length desc, then alphabetically, without mutating', () => {
    const input = ['tea', 'stone', 'ant', 'notes', 'tone']
    expect(sortAnswers(input)).toEqual(['notes', 'stone', 'tone', 'ant', 'tea'])
    expect(input).toEqual(['tea', 'stone', 'ant', 'notes', 'tone'])
  })
})

describe('totalsFor', () => {
  it('counts words, max score and words per length', () => {
    const answers = ['stone', 'notes', 'tone', 'one', 'ton']
    expect(totalsFor(answers)).toEqual({
      words: 5,
      maxScore: 2 * scoreWord(5) + scoreWord(4) + 2 * scoreWord(3),
      byLength: { 5: 2, 4: 1, 3: 2 },
    })
  })
  it('handles an empty list', () => {
    expect(totalsFor([])).toEqual({ words: 0, maxScore: 0, byLength: {} })
  })
})
