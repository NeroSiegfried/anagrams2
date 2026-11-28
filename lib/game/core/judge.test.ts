import { describe, expect, it } from 'vitest'
import { judge, normalizeWord, type JudgeContext } from './judge'
import { scoreWord } from './scoring'

const ANSWERS = new Set(['stone', 'notes', 'tones', 'onset', 'note', 'tone', 'nose', 'one', 'ton', 'not', 'set'])
const ctx = (over: Partial<JudgeContext> = {}): JudgeContext => ({
  rack: ['n', 'o', 't', 'e', 's'],
  isAnswer: (w) => ANSWERS.has(w),
  found: new Set<string>(),
  ...over,
})

describe('normalizeWord', () => {
  it('trims and lowercases', () => {
    expect(normalizeWord('  StOnE \n')).toBe('stone')
  })
})

describe('judge', () => {
  it('accepts a valid word with points from the shared table', () => {
    expect(judge('note', ctx())).toEqual({ ok: true, word: 'note', points: scoreWord(4), pangram: false })
  })

  it('normalises before judging and reports the normalised word', () => {
    expect(judge('  NoTeS ', ctx())).toEqual({ ok: true, word: 'notes', points: 1200, pangram: true })
  })

  it('passes the normalised word to isAnswer', () => {
    const seen: string[] = []
    judge(' ONE ', ctx({ isAnswer: (w) => (seen.push(w), true) }))
    expect(seen).toEqual(['one'])
  })

  it('flags a pangram only when every rack letter is used', () => {
    const out = judge('stone', ctx())
    expect(out.ok && out.pangram).toBe(true)
    const short = judge('tone', ctx())
    expect(short.ok && short.pangram).toBe(false)
  })

  it('rejects too-short words', () => {
    expect(judge('no', ctx())).toEqual({ ok: false, word: 'no', reason: 'too-short' })
    expect(judge('   ', ctx())).toEqual({ ok: false, word: '', reason: 'too-short' })
  })

  it('rejects letters not on the rack', () => {
    expect(judge('stones', ctx())).toEqual({ ok: false, word: 'stones', reason: 'not-in-rack' })
    expect(judge('toe!', ctx())).toEqual({ ok: false, word: 'toe!', reason: 'not-in-rack' })
  })

  it('rejects duplicates', () => {
    expect(judge('tone', ctx({ found: new Set(['tone']) }))).toEqual({ ok: false, word: 'tone', reason: 'duplicate' })
  })

  it('rejects non-words', () => {
    expect(judge('onts', ctx())).toEqual({ ok: false, word: 'onts', reason: 'not-a-word' })
  })

  describe('check order: round-over → too-short → not-in-rack → duplicate → not-a-word', () => {
    const over = { now: 10_000, endsAt: 5_000 }
    it('round-over wins over everything', () => {
      expect(judge('no', ctx(over))).toMatchObject({ reason: 'round-over' })
      expect(judge('zzzz', ctx(over))).toMatchObject({ reason: 'round-over' })
      expect(judge('stone', ctx(over))).toMatchObject({ reason: 'round-over' })
    })
    it('too-short wins over not-in-rack', () => {
      expect(judge('zz', ctx())).toMatchObject({ reason: 'too-short' })
    })
    it('not-in-rack wins over duplicate', () => {
      expect(judge('zzz', ctx({ found: new Set(['zzz']) }))).toMatchObject({ reason: 'not-in-rack' })
    })
    it('duplicate wins over not-a-word', () => {
      expect(judge('onts', ctx({ found: new Set(['onts']) }))).toMatchObject({ reason: 'duplicate' })
    })
  })

  describe('multiset handling ("letter": two t\'s, two e\'s)', () => {
    const rack = 'letter'.split('')
    const words = new Set(['letter', 'tet', 'tee', 'teller', 'tetter', 'rete'])
    const c = (found: string[] = []) => ctx({ rack, isAnswer: (w) => words.has(w), found: new Set(found) })
    it('allows each tile once', () => {
      expect(judge('letter', c())).toEqual({ ok: true, word: 'letter', points: 2000, pangram: true })
      expect(judge('tet', c())).toMatchObject({ ok: true })
      expect(judge('tee', c())).toMatchObject({ ok: true })
      expect(judge('rete', c())).toMatchObject({ ok: true })
    })
    it('rejects words needing a third t or a second l', () => {
      expect(judge('tetter', c())).toMatchObject({ reason: 'not-in-rack' })
      expect(judge('teller', c())).toMatchObject({ reason: 'not-in-rack' })
    })
  })

  describe('round window', () => {
    const win = { startsAt: 1_000, endsAt: 61_000, graceMs: 300 }
    it('accepts inside the window and within the grace', () => {
      expect(judge('tone', ctx({ ...win, now: 1_000 }))).toMatchObject({ ok: true })
      expect(judge('tone', ctx({ ...win, now: 61_000 }))).toMatchObject({ ok: true })
      expect(judge('tone', ctx({ ...win, now: 61_300 }))).toMatchObject({ ok: true })
    })
    it('rejects after the grace and before the start', () => {
      expect(judge('tone', ctx({ ...win, now: 61_301 }))).toMatchObject({ reason: 'round-over' })
      expect(judge('tone', ctx({ ...win, now: 999 }))).toMatchObject({ reason: 'round-over' })
    })
    it('ignores the window when now is not given', () => {
      expect(judge('tone', ctx({ endsAt: 0 }))).toMatchObject({ ok: true })
    })
    it('defaults the grace to 0', () => {
      expect(judge('tone', ctx({ now: 5_001, endsAt: 5_000 }))).toMatchObject({ reason: 'round-over' })
    })
  })
})
