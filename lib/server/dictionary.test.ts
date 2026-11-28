import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { generatePuzzle } from '@/lib/game/core/puzzle'
import { canSpell } from '@/lib/game/core/rack'
import { RACK_LENGTHS } from '@/lib/game/types'
import { dictionaryDir, loadDictionary } from './dictionary'

// Loads the real generated artifacts in data/dictionary (built by `npm run build:dict`).
const dict = loadDictionary()
const manifest = JSON.parse(readFileSync(path.join(dictionaryDir(), 'manifest.json'), 'utf8')) as {
  gate: Record<number, { min: number; max: number }>
}

describe('dictionary artifacts', () => {
  it('accepts a word pool of at least 200,000 words', () => {
    expect(dict.stats.words).toBeGreaterThanOrEqual(200_000)
    expect(dict.stats.signatures).toBeGreaterThan(100_000)
  })

  it('knows common words and rejects non-words, blocklisted words and bad input', () => {
    for (const w of ['stone', 'notes', 'having', 'planet', 'letter']) expect(dict.isWord(w)).toBe(true)
    for (const w of ['onts', 'qzxqzx', 'ab', 'Stone', 'stone!', 'abcdefghijk']) expect(dict.isWord(w)).toBe(false)
    expect(dict.isWord('shit')).toBe(false)
    expect(dict.isWord('fucked')).toBe(false)
    // Innocent words that merely start with a blocklisted stem stay valid.
    for (const w of ['butter', 'cumin', 'spicy', 'cocky', 'scatter']) expect(dict.isWord(w)).toBe(true)
  })

  it('has base words for every rack length, all of which are answers', () => {
    for (const n of RACK_LENGTHS) {
      const list = dict.baseWords(n)
      expect(list.length).toBeGreaterThan(1000)
      for (const w of list.slice(0, 50)) {
        expect(w).toHaveLength(n)
        expect(dict.isWord(w)).toBe(true)
      }
    }
  })

  it('solves racks: every answer is spellable and in the dictionary', () => {
    const answers = dict.solve('planet'.split(''))
    expect(answers).toContain('planet')
    expect(answers).toContain('plate')
    for (const w of answers) {
      expect(canSpell(w, 'planet'.split(''))).toBe(true)
      expect(dict.isWord(w)).toBe(true)
    }
  })

  it('generates quality-gated puzzles for every length', () => {
    for (const n of RACK_LENGTHS) {
      for (let i = 0; i < 20; i++) {
        const p = generatePuzzle(n, `q${i}`, dict)
        expect(p.letters).toHaveLength(n)
        expect(p.totals.words).toBeGreaterThanOrEqual(manifest.gate[n].min)
        expect(p.totals.words).toBeLessThanOrEqual(manifest.gate[n].max)
        expect(p.answers).not.toContain(p.letters.join(''))
        expect(p.bonus).not.toContain(p.letters.join(''))
      }
    }
  })

  it('splits answers into counted words and bonus words', () => {
    for (const w of ['stone', 'notes', 'planet']) expect(dict.isCore(w)).toBe(true)
    expect(dict.isWord('xyzzy')).toBe(true) // a real Wiktionary entry, but not common: bonus
    expect(dict.isCore('xyzzy')).toBe(false)
    const p = generatePuzzle(7, 'tiers', dict)
    expect(p.answers.every((w) => dict.isCore(w))).toBe(true)
    expect(p.bonus.every((w) => dict.isWord(w) && !dict.isCore(w))).toBe(true)
    expect(p.totals.words).toBe(p.answers.length)
    expect(new Set([...p.answers, ...p.bonus]).size).toBe(p.answers.length + p.bonus.length)
  })

  it('counts Nigerian English words and keeps British spellings', () => {
    for (const w of ['nyash', 'wahala', 'jollof', 'japa', 'danfo', 'tokunbo', 'okada', 'suya', 'garri', 'alhaji'])
      expect(dict.isCore(w), w).toBe(true)
    for (const w of ['colour', 'realise', 'centre', 'programme', 'jewellery']) expect(dict.isWord(w), w).toBe(true)
  })

  it('rejects slurs, including inflections, alternative spellings and capitalised-only labels', () => {
    for (const w of ['wog', 'gook', 'dago', 'kraut', 'chink', 'yid', 'darky', 'spics', 'fags', 'coon', 'retard'])
      expect(dict.isWord(w), w).toBe(false)
  })

  it('keeps ordinary words that merely have one offensive sense among many', () => {
    for (const w of ['trap', 'trapped', 'shine', 'shone', 'spook', 'monster', 'jig', 'greenhorn'])
      expect(dict.isWord(w), w).toBe(true)
  })
})
