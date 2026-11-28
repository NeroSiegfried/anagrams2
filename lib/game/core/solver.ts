/**
 * Anagram solver over a signature index (AD-1). A signature is a word's letters sorted ("stone" → "enost").
 * Solving a rack = enumerate its unique sub-multisets (≤ 1,024 for 10 distinct letters) and look each one up.
 */
import { MIN_WORD_LENGTH, type PuzzleTotals } from '../types'
import { letterCounts } from './rack'
import { scoreWord } from './scoring'

/** Sorted letters of a word — the anagram-index key. */
export function signature(word: string): string {
  return word.split('').sort().join('')
}

/** Unique sorted sub-multisets of the rack with at least `minLength` letters (includes the full rack). */
export function subSignatures(letters: readonly string[], minLength: number = MIN_WORD_LENGTH): string[] {
  const counts = letterCounts(letters)
  const keys = Object.keys(counts).sort()
  // remaining[i] = letters available from keys[i..] — lets us prune branches that can't reach minLength.
  const remaining = new Array<number>(keys.length + 1).fill(0)
  for (let i = keys.length - 1; i >= 0; i--) remaining[i] = remaining[i + 1] + counts[keys[i]]

  const out: string[] = []
  const walk = (i: number, acc: string): void => {
    if (acc.length + remaining[i] < minLength) return
    if (i === keys.length) {
      out.push(acc)
      return
    }
    const k = keys[i]
    let s = acc
    for (let n = 0; n <= counts[k]; n++) {
      walk(i + 1, s)
      s += k
    }
  }
  walk(0, '')
  return out
}

/** Length desc, then alphabetical. Returns a new array. */
export function sortAnswers(answers: readonly string[]): string[] {
  return answers.slice().sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0))
}

/**
 * Every word spellable from the rack (≥ 3 letters), using `lookup(signature)` → words with that signature.
 * Result is sorted with `sortAnswers`.
 */
export function solve(
  letters: readonly string[],
  lookup: (signature: string) => readonly string[] | undefined,
): string[] {
  const out: string[] = []
  for (const sig of subSignatures(letters)) {
    const words = lookup(sig)
    if (words) for (const w of words) out.push(w)
  }
  return sortAnswers(out)
}

export function totalsFor(answers: readonly string[]): PuzzleTotals {
  const byLength: Record<number, number> = {}
  let maxScore = 0
  for (const w of answers) {
    byLength[w.length] = (byLength[w.length] ?? 0) + 1
    maxScore += scoreWord(w.length)
  }
  return { words: answers.length, maxScore, byLength }
}
