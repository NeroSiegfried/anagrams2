// Creates the PGlite database the frozen v1 build runs against during benchmarks.
//   node bench/v1-db/seed.mjs --lexicon <dir with enable1.txt + popular.txt> [--dir bench/.tmp/v1-pgdata]
// Loads the same ENABLE lexicon v2 uses, so both versions play with identical words.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, rmSync, mkdirSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const lexicon = opt('lexicon')
const dataDir = resolve(opt('dir', join(here, '..', '.tmp', 'v1-pgdata')))
if (!lexicon) throw new Error('--lexicon <dir> is required')

rmSync(dataDir, { recursive: true, force: true })
mkdirSync(dirname(dataDir), { recursive: true })
const db = new PGlite(dataDir)
await db.waitReady
await db.exec(readFileSync(join(here, 'schema.sql'), 'utf8'))

const read = (f) => readFileSync(join(lexicon, f), 'utf8').split(/\r?\n/).filter((w) => /^[a-z]+$/.test(w))
const popular = new Set(read('popular.txt'))
const words = read('enable1.txt')

const t0 = performance.now()
const BATCH = 2000
for (let i = 0; i < words.length; i += BATCH) {
  const chunk = words.slice(i, i + BATCH)
  const values = []
  const params = []
  chunk.forEach((w, j) => {
    const b = j * 4
    values.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4})`)
    params.push(w, w.length, popular.has(w), [...w].sort().join(''))
  })
  await db.query(`INSERT INTO words (word, length, is_common, canonical_form) VALUES ${values.join(',')}`, params)
}
await db.exec('ANALYZE')
const { rows } = await db.query('SELECT count(*)::int AS n FROM words')
console.log(`seeded ${rows[0].n} words into ${dataDir} in ${((performance.now() - t0) / 1000).toFixed(1)}s`)
await db.close()
