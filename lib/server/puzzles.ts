/**
 * Puzzle service (AD-2): createPuzzle(length, seed) over the in-memory dictionary, memoised in an LRU.
 * Deterministic for a given dictionary version — the same (length, seed) yields the same puzzle on every server.
 */
import type { RackLength, SoloPuzzle } from '@/lib/game/types'
import { generatePuzzle, puzzleId } from '@/lib/game/core/puzzle'
import { getDictionary, isDictionaryLoaded } from './dictionary'
import { LruCache } from './lru'

interface CachedPuzzle {
  puzzle: SoloPuzzle
  /** Serialised once; /api/puzzle responses reuse it. */
  body: string
  answerSet: ReadonlySet<string>
}

const GLOBAL_KEY = '__anagramsPuzzleCache'
type PuzzleGlobal = typeof globalThis & { [GLOBAL_KEY]?: LruCache<string, CachedPuzzle> }

function cache(): LruCache<string, CachedPuzzle> {
  const g = globalThis as PuzzleGlobal
  return (g[GLOBAL_KEY] ??= new LruCache<string, CachedPuzzle>(500))
}

export interface PuzzleResult extends CachedPuzzle {
  /** Time spent generating (0 when served from cache), ms. */
  genMs: number
  /** Dictionary load time when this call triggered the load, ms. */
  dictMs?: number
  cached: boolean
}

export function getPuzzle(length: RackLength, seed: string): PuzzleResult {
  const id = puzzleId(length, seed)
  const hit = cache().get(id)
  if (hit) return { ...hit, genMs: 0, cached: true }

  const coldDictionary = !isDictionaryLoaded()
  const dict = getDictionary()
  const t0 = performance.now()
  const puzzle = generatePuzzle(length, seed, dict)
  // Everything accepted (counted + bonus) — used to re-judge solo results.
  const entry: CachedPuzzle = { puzzle, body: JSON.stringify(puzzle), answerSet: new Set([...puzzle.answers, ...puzzle.bonus]) }
  const genMs = performance.now() - t0
  cache().set(id, entry)
  return { ...entry, genMs, dictMs: coldDictionary ? dict.stats.loadMs : undefined, cached: false }
}

/** Convenience for callers that only need the puzzle. */
export function createPuzzle(length: RackLength, seed: string): SoloPuzzle {
  return getPuzzle(length, seed).puzzle
}
