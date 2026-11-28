import { describe, expect, it } from 'vitest'
import { answerHash } from '../core/hash'
import { scoreWord } from '../core/scoring'
import {
  entryLetters,
  entryWord,
  initialRoundState,
  roundReducer,
  type AnswerCheck,
  type RoundAction,
  type RoundState,
} from './round-reducer'

const LETTERS = ['s', 't', 'o', 'n', 'e']
const ANSWERS = ['stone', 'notes', 'onset', 'tones', 'nest', 'note', 'one', 'ten', 'toe', 'set', 'son', 'not']

const setCheck: AnswerCheck = { kind: 'set', answers: new Set(ANSWERS) }
const SALT = 'r4nd0m'
const hashCheck: AnswerCheck = { kind: 'hash', salt: SALT, hashes: new Set(ANSWERS.map((w) => answerHash(SALT, w))) }

function run(state: RoundState, ...actions: RoundAction[]): RoundState {
  return actions.reduce(roundReducer, state)
}

function solo(extra?: Partial<Extract<RoundAction, { type: 'load' }>>): RoundState {
  return roundReducer(initialRoundState, {
    type: 'load',
    key: '5:abc',
    letters: LETTERS,
    check: setCheck,
    authority: 'local',
    ...extra,
  })
}

function room(found?: string[]): RoundState {
  return roundReducer(initialRoundState, {
    type: 'load',
    key: 'K7QMX#1',
    letters: LETTERS,
    check: hashCheck,
    authority: 'server',
    found,
  })
}

/** Type a word with the keyboard adapter. */
function type(state: RoundState, word: string): RoundState {
  return run(state, ...word.split('').map((letter): RoundAction => ({ type: 'selectLetter', letter })))
}

describe('load', () => {
  it('deals tiles with stable ids in rack order and starts playing', () => {
    const s = solo()
    expect(s.rack).toEqual(LETTERS.map((letter, id) => ({ id, letter })))
    expect(s.status).toBe('playing')
    expect(s.found).toEqual([])
    expect(s.score).toBe(0)
    expect(s.key).toBe('5:abc')
  })

  it('lowercases letters and restores already-found words with their score', () => {
    const s = roundReducer(initialRoundState, {
      type: 'load',
      key: 'k',
      letters: ['S', 'T', 'O', 'N', 'E'],
      check: setCheck,
      authority: 'server',
      found: ['stone', 'one', 'one'],
      status: 'idle',
    })
    expect(s.letters).toEqual(LETTERS)
    expect(s.found.map((f) => f.word)).toEqual(['stone', 'one'])
    expect(s.found[0].pangram).toBe(true)
    expect(s.score).toBe(scoreWord(5) + scoreWord(3))
    expect(s.status).toBe('idle')
  })

  it('keeps the feedback nonce increasing across rounds', () => {
    const s1 = run(solo(), { type: 'selectLetter', letter: 'x' }, { type: 'selectLetter', letter: 's' }, { type: 'submit' })
    expect(s1.nonce).toBe(1)
    const s2 = roundReducer(s1, { type: 'load', key: 'next', letters: LETTERS, check: setCheck, authority: 'local' })
    expect(s2.feedback).toBeNull()
    expect(s2.nonce).toBe(1)
  })
})

describe('selection', () => {
  it('selects by tile and toggles a used tile back (pointer)', () => {
    let s = run(solo(), { type: 'select', tileId: 1 }, { type: 'select', tileId: 2 })
    expect(entryWord(s)).toBe('to')
    s = roundReducer(s, { type: 'select', tileId: 1 })
    expect(entryWord(s)).toBe('o')
    expect(s.selected).toEqual([2])
  })

  it('ignores out-of-range tile ids', () => {
    const s = solo()
    expect(roundReducer(s, { type: 'select', tileId: 99 })).toBe(s)
    expect(roundReducer(s, { type: 'select', tileId: -1 })).toBe(s)
  })

  it('selectLetter picks the first unused tile with that letter in display order', () => {
    const base = roundReducer(initialRoundState, {
      type: 'load',
      key: 'k',
      letters: ['a', 'b', 'a', 'c'],
      check: setCheck,
      authority: 'local',
    })
    let s = run(base, { type: 'selectLetter', letter: 'A' }, { type: 'selectLetter', letter: 'a' })
    expect(s.selected).toEqual([0, 2])
    // A third "a" doesn't exist: no change, same object.
    expect(roundReducer(s, { type: 'selectLetter', letter: 'a' })).toBe(s)
    // Display order matters after a shuffle.
    const reordered: RoundState = { ...base, rack: [base.rack[2], base.rack[1], base.rack[0], base.rack[3]] }
    s = roundReducer(reordered, { type: 'selectLetter', letter: 'a' })
    expect(s.selected).toEqual([2])
  })

  it('ignores letters that are not in the rack', () => {
    const s = solo()
    expect(roundReducer(s, { type: 'selectLetter', letter: 'z' })).toBe(s)
  })

  it('unselect removes the letter at a slot and closes the gap', () => {
    const s = roundReducer(type(solo(), 'ston'), { type: 'unselect', index: 1 })
    expect(entryWord(s)).toBe('son')
    expect(roundReducer(s, { type: 'unselect', index: 7 })).toBe(s)
  })

  it('backspace and clear', () => {
    let s = type(solo(), 'ton')
    s = roundReducer(s, { type: 'backspace' })
    expect(entryLetters(s)).toEqual(['t', 'o'])
    s = roundReducer(s, { type: 'clear' })
    expect(s.selected).toEqual([])
    expect(roundReducer(s, { type: 'clear' })).toBe(s)
    expect(roundReducer(s, { type: 'backspace' })).toBe(s)
  })

  it('ignores all input unless playing', () => {
    for (const status of ['idle', 'paused', 'over'] as const) {
      const s = { ...type(solo(), 'to'), status }
      for (const action of [
        { type: 'select', tileId: 0 },
        { type: 'selectLetter', letter: 's' },
        { type: 'unselect', index: 0 },
        { type: 'backspace' },
        { type: 'clear' },
        { type: 'shuffle', seed: 1 },
        { type: 'submit' },
      ] as RoundAction[]) {
        expect(roundReducer(s, action)).toBe(s)
      }
    }
  })
})

describe('status', () => {
  it('pausing keeps the entry, ending clears it', () => {
    const s = type(solo(), 'to')
    expect(roundReducer(s, { type: 'status', status: 'paused' }).selected).toEqual(s.selected)
    expect(roundReducer(s, { type: 'status', status: 'over' }).selected).toEqual([])
    expect(roundReducer(s, { type: 'status', status: 'playing' })).toBe(s)
  })
})

describe('shuffle', () => {
  it('is a deterministic permutation of the tiles that keeps the selection', () => {
    const s = type(solo(), 'to')
    const a = roundReducer(s, { type: 'shuffle', seed: 42 })
    const b = roundReducer(s, { type: 'shuffle', seed: 42 })
    expect(a.rack).toEqual(b.rack)
    expect([...a.rack].sort((x, y) => x.id - y.id)).toEqual(s.rack)
    expect(a.rack.map((t) => t.letter).join('')).not.toBe(s.rack.map((t) => t.letter).join(''))
    expect(entryWord(a)).toBe('to')
  })

  it('always changes the visible order when it can', () => {
    let s = solo()
    for (let seed = 0; seed < 200; seed++) {
      const next = roundReducer(s, { type: 'shuffle', seed })
      expect(next.rack.map((t) => t.letter).join('')).not.toBe(s.rack.map((t) => t.letter).join(''))
      s = next
    }
  })
})

describe('submit (solo)', () => {
  it('does nothing with an empty entry', () => {
    const s = solo()
    expect(roundReducer(s, { type: 'submit' })).toBe(s)
  })

  it('accepts a valid word, scores it and clears the entry', () => {
    const s = roundReducer(type(solo(), 'note'), { type: 'submit' })
    expect(s.found).toEqual([{ word: 'note', points: scoreWord(4), pangram: false }])
    expect(s.score).toBe(scoreWord(4))
    expect(s.selected).toEqual([])
    expect(s.feedback).toEqual({ kind: 'valid', word: 'note', points: scoreWord(4), nonce: 1 })
    expect(s.pending).toEqual([])
  })

  it('reports a pangram when every letter is used', () => {
    const s = roundReducer(type(solo(), 'stone'), { type: 'submit' })
    expect(s.feedback?.kind).toBe('pangram')
    expect(s.found[0].pangram).toBe(true)
    expect(s.score).toBe(scoreWord(5))
  })

  it.each([
    ['to', 'too-short'],
    ['ots', 'not-a-word'],
  ] as const)('rejects %s as %s without scoring', (word, kind) => {
    const s = roundReducer(type(solo(), word), { type: 'submit' })
    expect(s.feedback).toMatchObject({ kind, word })
    expect(s.found).toEqual([])
    expect(s.score).toBe(0)
    expect(s.selected).toEqual([])
  })

  it('rejects duplicates and bumps the nonce for identical outcomes', () => {
    let s = roundReducer(type(solo(), 'one'), { type: 'submit' })
    s = roundReducer(type(s, 'one'), { type: 'submit' })
    expect(s.feedback).toMatchObject({ kind: 'duplicate', word: 'one', nonce: 2 })
    s = roundReducer(type(s, 'one'), { type: 'submit' })
    expect(s.feedback).toMatchObject({ kind: 'duplicate', nonce: 3 })
    expect(s.found).toHaveLength(1)
    expect(s.score).toBe(scoreWord(3))
  })

  it('accumulates the score over many words (no stale closures)', () => {
    let s = solo()
    for (const w of ['one', 'ten', 'toe', 'nest', 'note', 'stone']) s = roundReducer(type(s, w), { type: 'submit' })
    expect(s.found).toHaveLength(6)
    expect(s.score).toBe(['one', 'ten', 'toe', 'nest', 'note', 'stone'].reduce((n, w) => n + scoreWord(w.length), 0))
  })
})

describe('room mode (optimistic, server-confirmed)', () => {
  it('judges with answer hashes and marks valid words pending', () => {
    const s = roundReducer(type(room(), 'nest'), { type: 'submit' })
    expect(s.feedback?.kind).toBe('valid')
    expect(s.found.map((f) => f.word)).toEqual(['nest'])
    expect(s.pending).toEqual(['nest'])
    expect(s.score).toBe(scoreWord(4))
  })

  it('does not mark rejected words pending (they are never sent)', () => {
    const s = roundReducer(type(room(), 'ots'), { type: 'submit' })
    expect(s.feedback?.kind).toBe('not-a-word')
    expect(s.pending).toEqual([])
  })

  it('confirms on an ok verdict', () => {
    const s0 = roundReducer(type(room(), 'nest'), { type: 'submit' })
    const s1 = roundReducer(s0, {
      type: 'serverOutcome',
      key: 'K7QMX#1',
      word: 'nest',
      outcome: { ok: true, word: 'nest', points: scoreWord(4), pangram: false },
    })
    expect(s1.pending).toEqual([])
    expect(s1.found.map((f) => f.word)).toEqual(['nest'])
    expect(s1.score).toBe(scoreWord(4))
    expect(s1.feedback).toBe(s0.feedback)
  })

  it('treats a duplicate verdict for a pending word as confirmed (retried request)', () => {
    const s0 = roundReducer(type(room(), 'nest'), { type: 'submit' })
    const s1 = roundReducer(s0, {
      type: 'serverOutcome',
      key: 'K7QMX#1',
      word: 'nest',
      outcome: { ok: false, word: 'nest', reason: 'duplicate' },
    })
    expect(s1.pending).toEqual([])
    expect(s1.found).toHaveLength(1)
  })

  it('rolls back a rejected word and explains why', () => {
    let s = roundReducer(type(room(), 'one'), { type: 'submit' })
    s = roundReducer(type(s, 'nest'), { type: 'submit' })
    s = roundReducer(s, {
      type: 'serverOutcome',
      key: 'K7QMX#1',
      word: 'nest',
      outcome: { ok: false, word: 'nest', reason: 'round-over' },
    })
    expect(s.found.map((f) => f.word)).toEqual(['one'])
    expect(s.pending).toEqual(['one'])
    expect(s.score).toBe(scoreWord(3))
    expect(s.feedback).toMatchObject({ kind: 'round-over', word: 'nest', nonce: 3 })
  })

  it('adopts the server points if they differ', () => {
    const s0 = roundReducer(type(room(), 'nest'), { type: 'submit' })
    const s1 = roundReducer(s0, {
      type: 'serverOutcome',
      key: 'K7QMX#1',
      word: 'nest',
      outcome: { ok: true, word: 'nest', points: 999, pangram: false },
    })
    expect(s1.score).toBe(999)
  })

  it('ignores verdicts for another round', () => {
    const s0 = roundReducer(type(room(), 'nest'), { type: 'submit' })
    const s1 = roundReducer(s0, {
      type: 'serverOutcome',
      key: 'K7QMX#0',
      word: 'nest',
      outcome: { ok: false, word: 'nest', reason: 'not-a-word' },
    })
    expect(s1).toBe(s0)
  })

  it('sync adopts server words and confirms pending ones', () => {
    let s = roundReducer(type(room(), 'one'), { type: 'submit' })
    s = roundReducer(type(s, 'nest'), { type: 'submit' })
    // Server has confirmed "one" and also knows "ten" (e.g. found in another tab); "nest" is still in flight.
    s = roundReducer(s, { type: 'sync', key: 'K7QMX#1', words: ['one', 'ten'] })
    expect(s.found.map((f) => f.word)).toEqual(['one', 'nest', 'ten'])
    expect(s.pending).toEqual(['nest'])
    expect(s.score).toBe(scoreWord(3) * 2 + scoreWord(4))
    // Same snapshot again: nothing changes.
    expect(roundReducer(s, { type: 'sync', key: 'K7QMX#1', words: ['one', 'ten'] })).toBe(s)
    s = roundReducer(s, { type: 'sync', key: 'K7QMX#1', words: ['one', 'ten', 'nest'] })
    expect(s.pending).toEqual([])
    expect(s.found).toHaveLength(3)
  })

  it('sync never drops a confirmed word (a snapshot serialised before the submit can arrive after its reply)', () => {
    let s = roundReducer(type(room(), 'nest'), { type: 'submit' })
    s = roundReducer(s, {
      type: 'serverOutcome',
      key: 'K7QMX#1',
      word: 'nest',
      outcome: { ok: true, word: 'nest', points: scoreWord(4), pangram: false },
    })
    const stale = roundReducer(s, { type: 'sync', key: 'K7QMX#1', words: [] })
    expect(stale).toBe(s)
    expect(stale.score).toBe(scoreWord(4))
  })

  it('sync ignores another round', () => {
    const s = room()
    expect(roundReducer(s, { type: 'sync', key: 'OTHER#1', words: ['one'] })).toBe(s)
  })

  it('restores words after a refresh and judges duplicates against them', () => {
    const s = roundReducer(type(room(['nest']), 'nest'), { type: 'submit' })
    expect(s.feedback?.kind).toBe('duplicate')
    expect(s.pending).toEqual([])
  })
})
