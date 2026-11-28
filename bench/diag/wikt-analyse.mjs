// Explores data/dictionary/sources/wiktionary.jsonl.gz: pool sizes under different filters, slur labels, samples.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
const rows = gunzipSync(readFileSync('data/dictionary/sources/wiktionary.jsonl.gz')).toString('utf8').trim().split('\n').map((l) => JSON.parse(l))
const enable = new Set(readFileSync('data/dictionary/sources/enable1.txt', 'utf8').split(/\r?\n/))
const by = (f) => rows.filter(f)
const flag = (r, f) => r.flags.includes(f)
const count = (label, list) => console.log(label.padEnd(58), String(list.length).padStart(7))
count('all candidates', rows)
const noJunk = by((r) => !flag(r, 'slur') && !flag(r, 'misspelling-only') && !flag(r, 'abbreviation-only'))
count('minus slurs, misspelling-only, abbreviation-only', noJunk)
const noObs = noJunk.filter((r) => !flag(r, 'obsolete-only'))
count('… and minus obsolete-only', noObs)
const tagged = (r, ...ts) => ts.some((t) => r.tags.includes(t))
const noArchaicOnly = noObs.filter((r) => r.defs.length || r.formOf.length)
count('… and must have a definition', noArchaicOnly)
const union = new Set([...noArchaicOnly.map((r) => r.w), ...[...enable].filter((w) => /^[a-z]{3,10}$/.test(w))])
count('… ∪ ENABLE', [...union])
console.log('ENABLE words not in Wiktionary pool:', [...enable].filter((w) => /^[a-z]{3,10}$/.test(w) && !noArchaicOnly.some(() => false)).length)
const wset = new Set(rows.map((r) => r.w))
console.log('ENABLE 3–10 not anywhere in Wiktionary candidates:', [...enable].filter((w) => /^[a-z]{3,10}$/.test(w) && !wset.has(w)).length)
const look = (w) => rows.find((r) => r.w === w)
for (const w of ['nyash', 'wahala', 'jollof', 'abeg', 'japa', 'oga', 'danfo', 'garri', 'eba', 'akara', 'buka', 'pikin', 'sabi', 'tokunbo', 'okada', 'suya', 'agbada', 'amala', 'egusi', 'moimoi', 'waka', 'ashawo', 'comot'])
  { const r = look(w); process.stdout.write(`${w}:${r ? (r.flags.join('/') || 'ok') + (r.defs[0] ? '' : '(nodef)') : 'MISSING'}  `) }
console.log()
console.log('--- slur check')
for (const w of ['wog', 'gook', 'dago', 'wop', 'kraut', 'redskin', 'squaw', 'yid', 'dyke', 'retard', 'spaz', 'chink', 'gyp', 'darky', 'honky', 'spics', 'fags', 'mick', 'goy', 'gringo', 'nigger', 'coon'])
  { const r = look(w); process.stdout.write(`${w}:${r ? (r.flags.includes('slur') ? 'SLUR' : r.tags.filter((t) => /offensive|derogatory|slur|ethnic|vulgar|pejorative/.test(t)).join('+') || 'clean') : '-'}  `) }
console.log()
const tagCount = {}
for (const r of noObs) for (const t of r.tags) tagCount[t] = (tagCount[t] || 0) + 1
console.log('top tags:', Object.entries(tagCount).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([t, n]) => `${t}:${n}`).join(' '))
const sample = (list, n) => Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)])
console.log('random sample of pool:', sample(noArchaicOnly.filter((r) => !enable.has(r.w)), 30).map((r) => r.w).join(', '))
