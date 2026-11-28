/** Pure helpers for results screens. */
import { scoreWord } from '../core/scoring'
import { sortAnswers } from '../core/solver'

export interface WordGroup {
  length: number
  words: Array<{ word: string; points: number; found: boolean; pangram?: boolean }>
}

/**
 * Every answer grouped by length (longest first), each marked found/missed. Words the player found that are not
 * in `answers` (shouldn't happen) are included so nothing the player earned disappears.
 */
export function groupByLength(answers: readonly string[], found: ReadonlySet<string>, rackLength: number): WordGroup[] {
  const all = new Set(answers)
  for (const w of found) all.add(w)
  const groups = new Map<number, WordGroup>()
  for (const word of sortAnswers([...all])) {
    let g = groups.get(word.length)
    if (!g) {
      g = { length: word.length, words: [] }
      groups.set(word.length, g)
    }
    g.words.push({ word, points: scoreWord(word.length), found: found.has(word), pangram: word.length === rackLength })
  }
  return [...groups.values()]
}

/** Answers the player didn't find. */
export function missedWords(answers: readonly string[], found: ReadonlySet<string>): string[] {
  return answers.filter((w) => !found.has(w))
}
