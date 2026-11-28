/**
 * Word definitions: DB cache (if configured) → dictionaryapi.dev (1.5 s timeout) → honest "none".
 * Never fabricates a definition (v1 bug 6). Results are memoised in an in-memory LRU; concurrent lookups for the
 * same word share one upstream request.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { getSql } from './db'
import { dictionaryDir } from './dictionary'
import { createLogger } from './log'
import { LruCache } from './lru'

const log = createLogger('definitions')

export interface DefinitionEntry {
  partOfSpeech?: string
  definition: string
  example?: string
}
export type DefinitionSource = 'wiktionary' | 'db' | 'dictionaryapi' | 'none'
export interface DefinitionResult {
  word: string
  entries: DefinitionEntry[]
  source: DefinitionSource
}
/** `definitive` = safe to cache for a long time (found, or upstream said "no definitions"). */
export interface LookupResult {
  result: DefinitionResult
  definitive: boolean
}

const UPSTREAM = 'https://api.dictionaryapi.dev/api/v2/entries/en/'
export const UPSTREAM_TIMEOUT_MS = 1500
const MAX_ENTRIES = 6
const DAY_MS = 24 * 3600_000

const KEY = '__anagramsDefinitions'
type DefGlobal = typeof globalThis & {
  [KEY]?: { cache: LruCache<string, LookupResult>; inflight: Map<string, Promise<LookupResult>> }
}
function state() {
  const g = globalThis as DefGlobal
  return (g[KEY] ??= { cache: new LruCache<string, LookupResult>(5000, DAY_MS), inflight: new Map() })
}

interface UpstreamEntry {
  meanings?: Array<{
    partOfSpeech?: string
    definitions?: Array<{ definition?: string; example?: string }>
  }>
}

/** Flatten dictionaryapi.dev's response into at most 6 entries, round-robin across parts of speech. */
export function mapUpstream(data: unknown): DefinitionEntry[] {
  if (!Array.isArray(data)) return []
  const byPos: DefinitionEntry[][] = []
  for (const entry of data as UpstreamEntry[]) {
    for (const meaning of entry.meanings ?? []) {
      const list: DefinitionEntry[] = []
      for (const d of meaning.definitions ?? []) {
        if (typeof d.definition !== 'string' || !d.definition.trim()) continue
        const e: DefinitionEntry = { definition: d.definition.trim() }
        if (meaning.partOfSpeech) e.partOfSpeech = meaning.partOfSpeech
        if (typeof d.example === 'string' && d.example.trim()) e.example = d.example.trim()
        list.push(e)
      }
      if (list.length) byPos.push(list)
    }
  }
  const out: DefinitionEntry[] = []
  for (let i = 0; out.length < MAX_ENTRIES && byPos.some((l) => i < l.length); i++) {
    for (const list of byPos) if (i < list.length && out.length < MAX_ENTRIES) out.push(list[i])
  }
  return out
}

async function fromDb(word: string): Promise<DefinitionResult | null> {
  const sql = getSql()
  if (!sql) return null
  try {
    const rows = (await sql`SELECT entries FROM word_definitions WHERE word = ${word}`) as Array<{ entries: DefinitionEntry[] }>
    if (!rows.length) return null
    return { word, entries: rows[0].entries, source: 'db' }
  } catch (err) {
    log.warn('db lookup failed', { err })
    return null
  }
}

function saveToDb(word: string, entries: DefinitionEntry[]): void {
  const sql = getSql()
  if (!sql || !entries.length) return
  sql`
    INSERT INTO word_definitions (word, entries, source) VALUES (${word}, ${JSON.stringify(entries)}::jsonb, 'dictionaryapi')
    ON CONFLICT (word) DO UPDATE SET entries = EXCLUDED.entries, fetched_at = now()`.catch((err: unknown) =>
    log.warn('db save failed', { err }),
  )
}

async function fromUpstream(word: string, fetchImpl: typeof fetch): Promise<LookupResult> {
  try {
    const res = await fetchImpl(UPSTREAM + encodeURIComponent(word), {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: { accept: 'application/json' },
      cache: 'no-store',
    })
    if (res.status === 404) return { result: { word, entries: [], source: 'none' }, definitive: true }
    if (!res.ok) return { result: { word, entries: [], source: 'none' }, definitive: false }
    const entries = mapUpstream(await res.json())
    if (!entries.length) return { result: { word, entries: [], source: 'none' }, definitive: true }
    saveToDb(word, entries)
    return { result: { word, entries, source: 'dictionaryapi' }, definitive: true }
  } catch (err) {
    log.debug('upstream unavailable', { word, err })
    return { result: { word, entries: [], source: 'none' }, definitive: false }
  }
}

/**
 * Definitions bundled with the dictionary (Wiktionary, CC BY-SA 4.0): data/dictionary/defs/<first two letters>.json.gz,
 * built by scripts/build-dictionary.mjs. Shards are small (≈17 kB gzipped on average) and the most recent are kept.
 */
const SHARD_KEY = '__anagramsDefinitionShards'
type ShardGlobal = typeof globalThis & { [SHARD_KEY]?: LruCache<string, Record<string, Array<[string, string]>> | null> }
function shards() {
  const g = globalThis as ShardGlobal
  return (g[SHARD_KEY] ??= new LruCache(64, DAY_MS))
}
export function fromBundle(word: string, dir: string = dictionaryDir()): DefinitionResult | null {
  if (!/^[a-z]{3,10}$/.test(word)) return null
  const key = word.slice(0, 2)
  let shard = shards().get(key)
  if (shard === undefined) {
    try {
      shard = JSON.parse(gunzipSync(readFileSync(path.join(dir, 'defs', `${key}.json.gz`))).toString('utf8')) as Record<
        string,
        Array<[string, string]>
      >
    } catch {
      shard = null
    }
    shards().set(key, shard)
  }
  const defs = shard?.[word]
  if (!defs?.length) return null
  return {
    word,
    entries: defs.map(([pos, definition]) => (pos ? { partOfSpeech: pos, definition } : { definition })),
    source: 'wiktionary',
  }
}

/** Look up a (lowercase, valid) word: bundled Wiktionary → database cache → dictionaryapi.dev → honest "none". */
export async function lookupDefinition(
  word: string,
  fetchImpl: typeof fetch = fetch,
  options: { bundle?: boolean } = {},
): Promise<LookupResult> {
  const { cache, inflight } = state()
  const hit = cache.get(word)
  if (hit) return hit
  const pending = inflight.get(word)
  if (pending) return pending
  const p = (async (): Promise<LookupResult> => {
    if (options.bundle !== false) {
      const bundled = fromBundle(word)
      if (bundled) return { result: bundled, definitive: true }
    }
    const db = await fromDb(word)
    if (db) return { result: db, definitive: true }
    return fromUpstream(word, fetchImpl)
  })()
    .then((r) => {
      // Transient failures are remembered briefly so a flaky upstream isn't hammered.
      cache.set(word, r, r.definitive ? DAY_MS : 5 * 60_000)
      return r
    })
    .finally(() => inflight.delete(word))
  inflight.set(word, p)
  return p
}

export function clearDefinitionCache(): void {
  state().cache.clear()
}
