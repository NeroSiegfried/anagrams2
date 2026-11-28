#!/usr/bin/env node
/**
 * Builds the runtime dictionary artifacts (AD-1) from the sources in data/dictionary/sources/.
 *
 *   npm run build:dict            # writes data/dictionary/{index.txt,base-words.json,manifest.json,defs/*}
 *   npm run build:dict -- --check # rebuilds in memory and fails if the committed artifacts are stale
 *
 * Word pool (everything the game accepts), 3–10 letters a–z:
 *   ENABLE ∪ Wiktionary (via scripts/fetch-wiktionary.mjs) ∪ extra-words.txt,
 *   minus slurs (Wiktionary labels, ldnoobw-en.txt, blocklist-extra.txt, with inflections),
 *   minus Wiktionary entries that are only misspellings, only abbreviations or only obsolete.
 *
 * Two tiers:
 *   core   words that count toward a puzzle's total and show up as "missed": common English (popular.txt), Nigerian
 *          English (Wiktionary label "Nigeria") and extra-words.txt.
 *   bonus  every other accepted word: scores normally, never counted as missed. Marked "+" in index.txt.
 *
 * Outputs
 *   index.txt        One line per signature: "<sorted letters> <word> +<bonus word> …", sorted by signature.
 *   base-words.json  Base words per rack length 5–10: core words from popular.txt whose rack yields a core-answer
 *                    count inside the quality gate (p10–p99 of the candidates). Order is part of puzzle determinism.
 *   defs/<ab>.json.gz Definitions from Wiktionary (CC BY-SA 4.0), sharded by the first two letters, gzipped:
 *                    { word: [[pos, text]…] }. Read on demand by lib/server/definitions.ts.
 *   manifest.json    Version hash, counts, gate thresholds, distributions and source checksums.
 *
 * Uses the same solver as the game (lib/game/core/solver.ts), imported through scripts/lib/register-ts.mjs.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { signature, solve } from '../lib/game/core/solver.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DICT_DIR = path.join(ROOT, 'data', 'dictionary')
const SRC_DIR = path.join(DICT_DIR, 'sources')
const DEFS_DIR = path.join(DICT_DIR, 'defs')
const CHECK = process.argv.includes('--check')

const WORD = /^[a-z]{3,10}$/
const RACK_LENGTHS = [5, 6, 7, 8, 9, 10]
const MAX_DEFS = 3
/** Wiktionary labels that make a word part of the counted (core) tier. */
const CORE_LABELS = ['Nigeria']

/**
 * Inflections (word + suffix) of blocklisted words are excluded too ("fuck" → "fucked"), except for stems whose
 * inflections are mostly innocent words (butt → butter, cum → cumin, spic → spicy, tit → titer, cock → cocky, …).
 */
const INFLECTION_SUFFIXES = ['s', 'es', 'ed', 'er', 'ers', 'ing', 'in', 'y', 'ies', 'ier', 'iest', 'ings']
const KEEP_INFLECTIONS_OF = new Set([
  'beaner', 'boob', 'butt', 'cock', 'coon', 'cum', 'dick', 'escort', 'fag', 'mong', 'scat', 'skeet', 'snatch', 'spic',
  'suck', 'tit', 'vibrator',
])

const t0 = performance.now()
const readText = (file) => readFileSync(path.join(SRC_DIR, file), 'utf8').replace(/\r\n/g, '\n')
const readLines = (file) =>
  readText(file)
    .split('\n')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s && !s.startsWith('#'))
const sha256 = (data) => createHash('sha256').update(data).digest('hex')

// ── Blocklists ───────────────────────────────────────────────────────────────────────────────────────────────────
const blockWords = new Set([...readLines('ldnoobw-en.txt'), ...readLines('blocklist-extra.txt')].filter((w) => /^[a-z]+$/.test(w)))
function isBlocked(word) {
  if (blockWords.has(word)) return true
  for (const suffix of INFLECTION_SUFFIXES) {
    if (word.length > suffix.length && word.endsWith(suffix)) {
      const stem = word.slice(0, -suffix.length)
      if (blockWords.has(stem) && !KEEP_INFLECTIONS_OF.has(stem)) return true
    }
  }
  return false
}

// ── Sources ──────────────────────────────────────────────────────────────────────────────────────────────────────
const wiktRaw = gunzipSync(readFileSync(path.join(SRC_DIR, 'wiktionary.jsonl.gz')))
const wikt = new Map()
for (const line of wiktRaw.toString('utf8').split('\n')) if (line) {
  const r = JSON.parse(line)
  wikt.set(r.w, r)
}
const enable = readLines('enable1.txt').filter((w) => WORD.test(w))
const extra = new Set(readLines('extra-words.txt').filter((w) => WORD.test(w)))
const popular = new Set(readLines('popular.txt'))

const REJECT_FLAGS = ['slur', 'misspelling-only', 'abbreviation-only', 'obsolete-only']
const excluded = { blocklist: 0, slur: 0, misspelling: 0, abbreviation: 0, obsolete: 0, noDefinition: 0 }
function accepts(w) {
  if (extra.has(w)) return true
  if (isBlocked(w)) return excluded.blocklist++, false
  const r = wikt.get(w)
  if (!r) return true // ENABLE-only word
  const bad = REJECT_FLAGS.find((f) => r.flags.includes(f))
  if (bad) return excluded[bad.replace('-only', '')]++, false
  return true
}

const pool = new Set()
for (const w of enable) if (accepts(w)) pool.add(w)
for (const [w, r] of wikt) {
  if (pool.has(w) || !WORD.test(w)) continue
  if (!r.defs.length && !r.formOf.length) {
    excluded.noDefinition++
    continue
  }
  if (accepts(w)) pool.add(w)
}
for (const w of extra) pool.add(w)

const isCore = (w) => extra.has(w) || popular.has(w) || (wikt.get(w)?.tags ?? []).some((t) => CORE_LABELS.includes(t))
const core = new Set([...pool].filter(isCore))

// ── Anagram index (all accepted words; bonus words marked "+") ───────────────────────────────────────────────────
const index = new Map()
for (const w of pool) {
  const sig = signature(w)
  const list = index.get(sig)
  if (list) list.push(w)
  else index.set(sig, [w])
}
const sigs = [...index.keys()].sort()
for (const sig of sigs) index.get(sig).sort()
const indexText = sigs.map((sig) => `${sig} ${index.get(sig).map((w) => (core.has(w) ? w : `+${w}`)).join(' ')}`).join('\n') + '\n'
const coreLookup = (sig) => index.get(sig)?.filter((w) => core.has(w))
const allLookup = (sig) => index.get(sig)

// ── Base words (gate on the counted answers players will see) ────────────────────────────────────────────────────
const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))]
const baseWords = {}
const distribution = {}
const gate = {}
for (const n of RACK_LENGTHS) {
  const candidates = [...popular].filter((w) => w.length === n && core.has(w) && new Set(w).size >= 2).sort()
  const scored = candidates.map((w) => ({ w, core: solve(w.split(''), coreLookup).length }))
  const counts = scored.map((s) => s.core).sort((a, b) => a - b)
  gate[n] = { min: pct(counts, 0.1), max: pct(counts, 0.99) }
  const kept = scored.filter((s) => s.core >= gate[n].min && s.core <= gate[n].max)
  baseWords[n] = kept.map((s) => s.w)
  const sample = kept.filter((_, i) => i % Math.max(1, Math.floor(kept.length / 300)) === 0)
  const bonusCounts = sample.map((s) => solve(s.w.split(''), allLookup).length - s.core).sort((a, b) => a - b)
  distribution[n] = {
    candidates: candidates.length,
    kept: kept.length,
    coreAnswersMedian: pct(counts, 0.5),
    coreAnswersP90: pct(counts, 0.9),
    bonusAnswersMedian: pct(bonusCounts, 0.5),
    bonusAnswersP90: pct(bonusCounts, 0.9),
  }
}
const baseWordsText = JSON.stringify(baseWords) + '\n'

// ── Definitions (sharded) ────────────────────────────────────────────────────────────────────────────────────────
const shards = new Map()
let defined = 0
for (const w of [...pool].sort()) {
  const r = wikt.get(w)
  if (!r?.defs.length) continue
  defined++
  const key = w.slice(0, 2)
  if (!shards.has(key)) shards.set(key, {})
  shards.get(key)[w] = r.defs.slice(0, MAX_DEFS)
}
const shardTexts = Object.fromEntries([...shards].map(([k, v]) => [`${k}.json.gz`, JSON.stringify(v) + '\n']))
// gzip output is deterministic here (no file name, mtime 0), so rebuilding unchanged sources rewrites identical bytes.
const gz = (text) => gzipSync(Buffer.from(text), { level: 9 })

// ── Manifest ─────────────────────────────────────────────────────────────────────────────────────────────────────
const byLength = (set) => {
  const out = {}
  for (const w of set) out[w.length] = (out[w.length] ?? 0) + 1
  return out
}
const version = sha256(indexText + baseWordsText).slice(0, 12)
const sourceInfo = (file, licence, origin) => ({
  file: `sources/${file}`,
  sha256: sha256(file.endsWith('.gz') ? wiktRaw : readText(file)),
  licence,
  origin,
})
const manifest = {
  version,
  generatedBy: 'scripts/build-dictionary.mjs',
  pool: { words: pool.size, byLength: byLength(pool), signatures: sigs.length },
  core: { words: core.size, byLength: byLength(core) },
  bonus: { words: pool.size - core.size },
  definitions: { words: defined, coverage: +(defined / pool.size).toFixed(3) },
  excluded,
  baseWords: Object.fromEntries(RACK_LENGTHS.map((n) => [n, baseWords[n].length])),
  gate,
  distribution,
  sources: [
    sourceInfo('wiktionary.jsonl.gz', 'CC BY-SA 4.0 (Wiktionary, via kaikki.org)', 'scripts/fetch-wiktionary.mjs'),
    sourceInfo('enable1.txt', 'Public domain', 'ENABLE word list (via github.com/dolph/dictionary)'),
    sourceInfo('popular.txt', 'CC BY-SA (derived from Wiktionary frequency lists)', 'github.com/dolph/dictionary'),
    sourceInfo('ldnoobw-en.txt', 'CC BY 4.0', 'github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words'),
    sourceInfo('blocklist-extra.txt', 'project', 'hand-maintained'),
    sourceInfo('extra-words.txt', 'project', 'hand-maintained'),
  ],
}
const manifestText = JSON.stringify(manifest, null, 2) + '\n'
const buildMs = performance.now() - t0

const outputs = { 'index.txt': indexText, 'base-words.json': baseWordsText, 'manifest.json': manifestText }
if (CHECK) {
  const read = (p) => {
    try {
      return readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
    } catch {
      return null
    }
  }
  const stale = Object.entries(outputs).filter(([f, t]) => read(path.join(DICT_DIR, f)) !== t).map(([f]) => f)
  const shardFiles = (() => {
    try {
      return readdirSync(DEFS_DIR)
    } catch {
      return []
    }
  })()
  const readGz = (p) => {
    try {
      return gunzipSync(readFileSync(p)).toString('utf8')
    } catch {
      return null
    }
  }
  if (shardFiles.length !== Object.keys(shardTexts).length || Object.entries(shardTexts).some(([f, t]) => readGz(path.join(DEFS_DIR, f)) !== t)) stale.push('defs/')
  if (stale.length) {
    console.error(`Dictionary artifacts are stale: ${stale.join(', ')}. Run npm run build:dict.`)
    process.exit(1)
  }
  console.log(`Dictionary artifacts are up to date (version ${version}).`)
} else {
  for (const [file, text] of Object.entries(outputs)) writeFileSync(path.join(DICT_DIR, file), text)
  rmSync(DEFS_DIR, { recursive: true, force: true })
  mkdirSync(DEFS_DIR, { recursive: true })
  let defsBytes = 0
  for (const [file, text] of Object.entries(shardTexts)) {
    const data = gz(text)
    defsBytes += data.length
    writeFileSync(path.join(DEFS_DIR, file), data)
  }
  const mb = (n) => (n / 1e6).toFixed(1) + ' MB'
  console.log(
    JSON.stringify(
      {
        version,
        buildMs: Math.round(buildMs),
        pool: pool.size,
        core: core.size,
        bonus: pool.size - core.size,
        definitions: defined,
        excluded,
        baseWords: manifest.baseWords,
        gate,
        distribution,
        sizes: {
          'index.txt': mb(Buffer.byteLength(indexText)),
          'defs/': `${Object.keys(shardTexts).length} files, ${mb(defsBytes)} gzipped`,
        },
      },
      null,
      2,
    ),
  )
}
