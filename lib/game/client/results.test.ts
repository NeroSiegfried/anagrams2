import { describe, expect, it } from 'vitest'
import { groupByLength, missedWords } from './results'

describe('groupByLength', () => {
  it('groups longest first, alphabetical within a group, and marks found words', () => {
    const groups = groupByLength(['stone', 'one', 'nest', 'ten', 'note'], new Set(['ten', 'stone']), 5)
    expect(groups.map((g) => g.length)).toEqual([5, 4, 3])
    expect(groups[0].words).toEqual([{ word: 'stone', points: 1200, found: true, pangram: true }])
    expect(groups[1].words.map((w) => w.word)).toEqual(['nest', 'note'])
    expect(groups[2].words.map((w) => [w.word, w.found])).toEqual([
      ['one', false],
      ['ten', true],
    ])
  })

  it('keeps found words even if the answer list lacks them', () => {
    const groups = groupByLength(['one'], new Set(['toe']), 5)
    expect(groups[0].words.map((w) => w.word)).toEqual(['one', 'toe'])
  })
})

describe('missedWords', () => {
  it('keeps answer order', () => {
    expect(missedWords(['stone', 'nest', 'one'], new Set(['nest']))).toEqual(['stone', 'one'])
  })
})
