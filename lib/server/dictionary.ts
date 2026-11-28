/**
 * In-memory dictionary (AD-1): loads data/dictionary/index.txt + base-words.json once per process into
 * Map<signature, words[]>. Built by `npm run build:dict` (scripts/build-dictionary.mjs).
 *
 * The singleton lives on globalThis: Next bundles each route handler separately in dev, so a plain module-level
 * singleton could be instantiated once per route.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { solve as solveRack, signature } from '@/lib/game/core/solver'
import { createLogger } from './log'

const log = createLogger('dictionary')

export interface DictionaryStats {
  version: string
  words: number
  signatures: number
  loadMs: number
  baseWords: Record<number, number>
}

export interface Dictionary {
  readonly stats: DictionaryStats
  /** Anagram index lookup: signature (sorted letters) → words. */
  lookup(signature: string): readonly string[] | undefined
  /** Is this (lowercase) word a valid answer anywhere in the dictionary? */
  isWord(word: string): boolean
  /** Does an accepted word count toward puzzle totals (common English / local words), rather than being a bonus word? */
  isCore(word: string): boolean
  /** Every valid answer spellable from the rack, sorted (length desc, then alpha). */
  solve(letters: readonly string[]): string[]
  /** Base-word candidates for a rack length, in the stable order puzzles depend on. */
  baseWords(length: number): readonly string[]
  pickBaseWord(length: number, rand: () => number): string
}

/**
 * Location of the artifacts. `process.cwd()`-relative so it works in dev, `next start` and traced serverless output.
 * The path is built with split() on purpose: when Next's file tracer can resolve it statically it ships the WHOLE
 * folder (including 2 MB of build-time sources). The runtime files are listed explicitly in next.config.mjs
 * (`outputFileTracingIncludes`) instead.
 */
export function dictionaryDir(): string {
  return process.env.DICTIONARY_DIR ?? path.join(process.cwd(), ...'data/dictionary'.split('/'))
}

export function loadDictionary(dir: string = dictionaryDir()): Dictionary {
  const t0 = performance.now()
  const text = readFileSync(path.join(dir, 'index.txt'), 'utf8')
  const index = new Map<string, string[]>()
  // Counted (core) words; every other word in the index is a bonus word, written with a leading "+".
  const core = new Set<string>()
  let words = 0
  let start = 0
  while (start < text.length) {
    let end = text.indexOf('\n', start)
    if (end === -1) end = text.length
    // tolerate CRLF checkouts
    const line = text.charCodeAt(end - 1) === 13 ? text.slice(start, end - 1) : text.slice(start, end)
    start = end + 1
    if (!line) continue
    const sp = line.indexOf(' ')
    const list = line.slice(sp + 1).split(' ')
    for (let i = 0; i < list.length; i++) {
      if (list[i].charCodeAt(0) === 43 /* + */) list[i] = list[i].slice(1)
      else core.add(list[i])
    }
    index.set(line.slice(0, sp), list)
    words += list.length
  }
  const base = JSON.parse(readFileSync(path.join(dir, 'base-words.json'), 'utf8')) as Record<string, string[]>
  let version = 'unknown'
  try {
    version = (JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as { version: string }).version
  } catch {
    // manifest is informational only
  }
  const loadMs = performance.now() - t0

  const lookup = (sig: string) => index.get(sig)
  const empty: readonly string[] = []
  const stats: DictionaryStats = {
    version,
    words,
    signatures: index.size,
    loadMs,
    baseWords: Object.fromEntries(Object.entries(base).map(([k, v]) => [Number(k), v.length])),
  }
  log.info('loaded', { version, words, signatures: index.size, ms: Math.round(loadMs) })

  return {
    stats,
    lookup,
    isWord(word) {
      if (!/^[a-z]{3,10}$/.test(word)) return false
      return index.get(signature(word))?.includes(word) ?? false
    },
    isCore: (word) => core.has(word),
    solve: (letters) => solveRack(letters, lookup),
    baseWords: (length) => base[String(length)] ?? empty,
    pickBaseWord(length, rand) {
      const list = base[String(length)]
      if (!list?.length) throw new Error(`No base words for length ${length}`)
      return list[Math.floor(rand() * list.length)]
    },
  }
}

const GLOBAL_KEY = '__anagramsDictionary'
type DictionaryGlobal = typeof globalThis & { [GLOBAL_KEY]?: Dictionary }

/** The process-wide dictionary, loaded on first use (~90 ms, ~16 MB heap). */
export function getDictionary(): Dictionary {
  const g = globalThis as DictionaryGlobal
  return (g[GLOBAL_KEY] ??= loadDictionary())
}

/** True once the dictionary has been loaded in this process (used for Server-Timing on cold requests). */
export function isDictionaryLoaded(): boolean {
  return Boolean((globalThis as DictionaryGlobal)[GLOBAL_KEY])
}
