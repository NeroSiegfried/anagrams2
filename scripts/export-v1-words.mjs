// Read-only export of the v1 `words` table, to compare it with v2's dictionary.
//   node --env-file=.env.neon scripts/export-v1-words.mjs [--out bench/.tmp/v1-words.txt]
// Prints counts by length and writes every playable word (3–10 letters, a–z only) one per line.
import { neon } from '@neondatabase/serverless'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const args = process.argv.slice(2)
const out = resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : 'bench/.tmp/v1-words.txt')
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Run with: node --env-file=.env.neon scripts/export-v1-words.mjs')
  process.exit(1)
}
const sql = neon(process.env.DATABASE_URL)

const total = await sql`SELECT count(*)::int AS n FROM words`
const byLength = await sql`
  SELECT length(word) AS len, count(*)::int AS n, count(*) FILTER (WHERE word ~ '^[a-z]+$')::int AS letters_only
  FROM words GROUP BY 1 ORDER BY 1`
console.log(`rows in words: ${total[0].n}`)
console.table(byLength)

// One query per starting letter keeps each HTTP response small.
const words = []
for (const first of 'abcdefghijklmnopqrstuvwxyz') {
  const rows = await sql`
    SELECT DISTINCT lower(word) AS w FROM words
    WHERE lower(word) ~ '^[a-z]{3,10}$' AND lower(word) LIKE ${first + '%'}`
  for (const r of rows) words.push(r.w)
}
words.sort()
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, words.join('\n') + '\n')
console.log(`playable words (3–10 letters, a–z): ${words.length} → ${out}`)
