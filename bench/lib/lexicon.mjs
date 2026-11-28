// Independent word solver for the harness, so scripted players can type real answers for any rack
// (v1 or v2) without asking the app under test.
import { readFileSync, existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const candidates = [
  process.env.LEXICON_DIR && join(process.env.LEXICON_DIR, 'enable1.txt'),
  resolve(here, '..', '..', 'data', 'dictionary', 'sources', 'enable1.txt'),
].filter(Boolean)

let index = null
function load() {
  if (index) return index
  const file = candidates.find((f) => existsSync(f))
  if (!file) throw new Error(`enable1.txt not found; set LEXICON_DIR (tried ${candidates.join(', ')})`)
  index = new Map()
  for (const w of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (w.length < 3 || w.length > 10 || !/^[a-z]+$/.test(w)) continue
    const k = [...w].sort().join('')
    const a = index.get(k)
    a ? a.push(w) : index.set(k, [w])
  }
  return index
}

export function solve(letters) {
  const idx = load()
  const counts = new Map()
  for (const c of letters.map((l) => l.toLowerCase())) counts.set(c, (counts.get(c) || 0) + 1)
  const keys = [...counts.keys()].sort()
  const out = []
  const rec = (i, acc) => {
    if (i === keys.length) {
      if (acc.length >= 3) out.push(...(idx.get(acc) || []))
      return
    }
    for (let n = 0; n <= counts.get(keys[i]); n++) rec(i + 1, acc + keys[i].repeat(n))
  }
  rec(0, '')
  return out.sort((a, b) => b.length - a.length || a.localeCompare(b))
}
