import { scoreWord } from '@/lib/game/core/scoring'
import type { FoundWord, PuzzleTotals, RackTile } from '@/lib/game/types'
import type { PlayerPublic } from '@/lib/game/protocol'

/** Gallery-only mock data. */
export const SCRAMBLES: Record<number, string> = {
  5: 'tcrea',
  6: 'drnega',
  7: 'nsetaro',
  8: 'gnrtaile',
  9: 'tiuncaode',
  10: 'yrbwaestrr',
}

export const rackFrom = (letters: string): RackTile[] => Array.from(letters).map((letter, id) => ({ id, letter }))

const points = (w: string) => scoreWord(w.length)

export const found = (words: string[], pangramLength?: number): FoundWord[] =>
  words.map((word) => ({ word, points: points(word), pangram: pangramLength ? word.length === pangramLength : false }))

export const TOTALS_6: PuzzleTotals = {
  words: 34,
  maxScore: 25_400,
  byLength: { 3: 12, 4: 11, 5: 7, 6: 4 },
}

export const TOTALS_7: PuzzleTotals = {
  words: 87,
  maxScore: 61_300,
  byLength: { 3: 24, 4: 31, 5: 19, 6: 9, 7: 4 },
}

export const TOTALS_10: PuzzleTotals = {
  words: 817,
  maxScore: 702_100,
  byLength: { 3: 120, 4: 245, 5: 210, 6: 140, 7: 70, 8: 25, 9: 6, 10: 1 },
}

export const FOUND_7 = found(['ant', 'tea', 'sea', 'rate', 'tone', 'stone', 'notes', 'senator', 'roast', 'tears', 'ore', 'eat', 'treason'], 7)

export const PLAYERS: PlayerPublic[] = [
  { id: 'p-ada', name: 'Ada Lovelace', isHost: true, ready: true, connected: true, score: 14_200, wordCount: 12, totalScore: 30_100, spectating: false },
  { id: 'p-me', name: 'Victor', isHost: false, ready: true, connected: true, score: 9_600, wordCount: 9, totalScore: 18_400, spectating: false },
  { id: 'p-bo', name: 'Bo', isHost: false, ready: false, connected: true, score: 16_800, wordCount: 15, totalScore: 22_000, spectating: false },
  { id: 'p-kim', name: 'Kim Seo-yeon', isHost: false, ready: false, connected: false, score: 2_300, wordCount: 3, totalScore: 2_300, spectating: false },
  { id: 'p-late', name: 'Latecomer', isHost: false, ready: false, connected: true, score: 0, wordCount: 0, totalScore: 0, spectating: true },
]

export const ANSWERS_7: Array<{ length: number; words: Array<{ word: string; points: number; found: boolean; pangram?: boolean }> }> = [
  { length: 7, words: ['senator', 'treason', 'atoners', 'santero'].map((w, i) => ({ word: w, points: points(w), found: i < 2, pangram: true })) },
  { length: 6, words: ['astern', 'stoner', 'tenors', 'tonsure', 'orates', 'oaters'].slice(0, 6).filter((w) => w.length === 6).map((w, i) => ({ word: w, points: points(w), found: i % 2 === 0 })) },
  { length: 5, words: ['stone', 'notes', 'roast', 'tears', 'snore', 'tones', 'onset', 'rates', 'stare', 'taser', 'earns', 'nears', 'aster'].map((w, i) => ({ word: w, points: points(w), found: i < 4 })) },
  { length: 4, words: ['rate', 'tone', 'sore', 'rose', 'near', 'earn', 'seat', 'east', 'neat', 'sent', 'nest', 'toes', 'tsar', 'star', 'rats', 'arts', 'oats', 'note'].map((w, i) => ({ word: w, points: points(w), found: i < 2 })) },
  { length: 3, words: ['ant', 'tea', 'sea', 'ore', 'eat', 'oar', 'one', 'net', 'ten', 'tan', 'son', 'not', 'ton', 'era', 'are', 'rat', 'art', 'tar', 'sat', 'set'].map((w, i) => ({ word: w, points: points(w), found: i < 5 })) },
]
