#!/usr/bin/env node
/**
 * Extracts candidate game words and their definitions from Wiktionary into a compact source file.
 *
 *   node scripts/fetch-wiktionary.mjs [--input <kaikki English .jsonl.gz>] [--cache <dir>]
 *
 * Sources
 *   - English Wiktionary as structured data from kaikki.org (wiktextract): every English entry with its part of
 *     speech, senses (glosses + labels such as "obsolete", "Nigeria", "ethnic slur") and inflected forms.
 *     Downloaded once (~520 MB gzipped) into the cache dir unless --input points at a local copy.
 *   - Nigerian Pidgin lemmas, from the Wiktionary API (Category:Nigerian_Pidgin_lemmas), with definitions from the
 *     Wiktionary REST API. (Kaikki doesn't publish Nigerian Pidgin as a separate download.)
 *
 * Output: data/dictionary/sources/wiktionary.jsonl.gz, one JSON object per word:
 *   { "w": "nyash", "src": "en", "pos": ["noun"], "tags": ["Nigeria","vulgar",...], "defs": [["noun","Ass, booty, buttocks, backside."]],
 *     "formOf": "cat" (when every sense is an inflection), "flags": ["slur"|"obsolete-only"|"misspelling-only"|...] }
 * build-dictionary.mjs decides from these fields what the game accepts; this script only extracts.
 *
 * Wiktionary content is CC BY-SA 4.0. See data/dictionary/README.md for attribution.
 */
import { createReadStream, createWriteStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { createGunzip, createGzip } from 'node:zlib'
import { createInterface } from 'node:readline'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const CACHE = path.resolve(opt('cache', path.join(ROOT, 'data', 'dictionary', '.cache')))
const KAIKKI_URL = 'https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz'
const OUT = path.join(ROOT, 'data', 'dictionary', 'sources', 'wiktionary.jsonl.gz')
const UA = 'anagrams-dictionary-build/1.0 (https://github.com/NeroSiegfried/anagrams2)'

const WORD = /^[a-z]{3,10}$/
const MAX_DEFS = 4
const MAX_GLOSS = 220

/** Parts of speech that are never game words. */
const SKIP_POS = new Set([
  'name', 'abbrev', 'symbol', 'character', 'prefix', 'suffix', 'infix', 'interfix', 'circumfix', 'affix',
  'combining_form', 'phrase', 'prep_phrase', 'proverb', 'punct', 'romanization', 'contraction',
])

// ── Input ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function kaikkiInput() {
  const given = opt('input')
  if (given) return path.resolve(given)
  mkdirSync(CACHE, { recursive: true })
  const file = path.join(CACHE, 'kaikki-english.jsonl.gz')
  if (existsSync(file) && statSync(file).size > 100e6) return file
  console.log(`downloading ${KAIKKI_URL} (~520 MB) …`)
  const res = await fetch(KAIKKI_URL, { headers: { 'user-agent': UA } })
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`)
  await pipeline(Readable.fromWeb(res.body), createWriteStream(file))
  return file
}

// ── English (Kaikki) ─────────────────────────────────────────────────────────────────────────────────────────────
const words = new Map() // w → record
/**
 * Per lowercased headword, across entries of ANY capitalisation: how many senses it has and how many are labelled a
 * slur or offensive. Many slurs live on the capitalised entry ("Kraut", "Chink") while the lowercase page is only an
 * "alternative letter-case form", so the counts are pooled. A word is flagged when it is mainly a slur (see
 * isFlagged); words that merely have one offensive sense among many ("trap", "shine", "monster") are not.
 * Notorious slurs that also have an innocent minor sense are handled by sources/blocklist-extra.txt instead.
 */
const senseStats = new Map() // word → { total, bad }
const SLUR_CATEGORY = /slur|offensive terms/i
function isSlurSense(s) {
  const tags = s.tags ?? []
  if (tags.includes('slur') || tags.includes('offensive')) return true
  return (s.categories ?? []).some((c) => SLUR_CATEGORY.test(typeof c === 'string' ? c : c?.name ?? ''))
}
function noteFlags(e) {
  if (e.lang_code !== 'en' || typeof e.word !== 'string' || !/^[A-Za-z]{3,10}$/.test(e.word)) return
  const key = e.word.toLowerCase()
  const st = senseStats.get(key) ?? { total: 0, bad: 0 }
  for (const s of e.senses ?? []) {
    st.total++
    if (isSlurSense(s)) st.bad++
  }
  senseStats.set(key, st)
}
/** Mainly a slur: every sense is, or at least half of three or more senses are. */
function isFlagged(word) {
  const st = senseStats.get(word.toLowerCase())
  if (!st || !st.bad) return false
  return st.bad === st.total || (st.total >= 3 && st.bad / st.total >= 0.5)
}
function rec(w, src) {
  let r = words.get(w)
  if (!r) words.set(w, (r = { w, src, pos: new Set(), tags: new Set(), defs: [], localDefs: [], formOf: new Set(), altOf: new Set(), senses: 0, own: 0, kinds: new Set() }))
  return r
}
const lastGloss = (s) => {
  const g = s.glosses?.length ? s.glosses[s.glosses.length - 1] : s.raw_glosses?.[s.raw_glosses.length - 1]
  return typeof g === 'string' ? g.trim().slice(0, MAX_GLOSS) : ''
}

function addEnglish(e) {
  if (e.lang_code !== 'en' || !WORD.test(e.word) || SKIP_POS.has(e.pos)) return
  const r = rec(e.word, 'en')
  r.pos.add(e.pos)
  for (const s of e.senses ?? []) {
    const tags = s.tags ?? []
    r.senses++
    for (const t of tags) r.tags.add(t)
    // Classify each sense, so the build can tell "only ever a misspelling/obsolete/slur" from "has a normal sense".
    // Clippings and ellipses ("jollof" from "jollof rice", "kraut" from "sauerkraut") are ordinary words.
    const shortened = tags.includes('clipping') || tags.includes('ellipsis')
    const kind = tags.includes('misspelling')
      ? 'misspelling'
      : tags.some((t) => t === 'abbreviation' || t === 'initialism' || t === 'acronym') && !s.form_of && !shortened
        ? 'abbreviation'
        : isSlurSense(s)
          ? 'slur'
          : tags.includes('obsolete')
            ? 'obsolete'
            : s.form_of?.length
              ? 'form'
              : 'normal'
    r.kinds.add(kind)
    if (s.form_of?.length) for (const f of s.form_of) if (f.word) r.formOf.add(f.word)
    // Alternative spellings ("darky" of "darkey") inherit a slur flag from their target, like inflections do.
    if (s.alt_of?.length) for (const f of s.alt_of) if (f.word) r.altOf.add(f.word)
    // Senses that mean something on their own (not just "plural of X" / "alternative spelling of X").
    if (!s.form_of?.length && !s.alt_of?.length) r.own++
    const g = lastGloss(s)
    // Nigerian senses go first: Wiktionary often lists them after older ones ("buka": gamelan intro, then the
    // roadside restaurant), and the definition sheet only shows the first few.
    const list = tags.includes('Nigeria') ? r.localDefs : r.defs
    if (g && kind !== 'slur' && list.length < MAX_DEFS && !list.some(([, d]) => d === g)) list.push([e.pos, g])
  }
  // Inflections listed on the lemma (plurals, verb forms, comparatives) are words too, even without their own page.
  for (const f of e.forms ?? []) {
    const ft = f.tags ?? []
    if (!WORD.test(f.form) || f.form === e.word) continue
    if (ft.some((t) => ['obsolete', 'archaic', 'alternative', 'dialectal', 'nonstandard', 'misspelling', 'table-tags', 'inflection-template', 'romanization'].includes(t))) continue
    if (!ft.some((t) => ['plural', 'past', 'participle', 'present', 'comparative', 'superlative', 'third-person', 'singular'].includes(t))) continue
    const fr = rec(f.form, 'en')
    fr.pos.add(e.pos)
    fr.kinds.add('form')
    fr.formOf.add(e.word)
    if (!fr.defs.length && !fr.localDefs.length) fr.defs.push([e.pos, `${ft.filter((t) => t !== 'table-tags').join(' ')} of ${e.word}`.trim()])
  }
}

// ── Nigerian Pidgin (Wiktionary API) ─────────────────────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function api(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { 'user-agent': UA } })
    if (res.ok) return res.json()
    if (res.status === 404) return null
    await sleep(1000 * (attempt + 1))
  }
  return null
}
async function addPidgin() {
  const titles = []
  let cont = ''
  do {
    const data = await api(
      `https://en.wiktionary.org/w/api.php?action=query&list=categorymembers&cmtitle=Category:Nigerian_Pidgin_lemmas&cmtype=page&cmlimit=500&format=json${cont}`,
    )
    for (const m of data?.query?.categorymembers ?? []) titles.push(m.title)
    cont = data?.continue?.cmcontinue ? `&cmcontinue=${encodeURIComponent(data.continue.cmcontinue)}` : ''
  } while (cont)
  let added = 0
  for (const t of titles) {
    const w = t.normalize('NFD').replace(/[̀-ͯ]/g, '') // bọdi → bodi
    if (!WORD.test(w)) continue
    const data = await api(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(t)}`)
    await sleep(120) // be polite to Wikimedia
    // The REST API groups languages without their own key under "other"; Nigerian Pidgin is one of them.
    const sections = [...(data?.other ?? []), ...(data?.pcm ?? [])].filter((e) => e.language === 'Nigerian Pidgin' || !e.language)
    const entries = sections.flatMap((e) => (e.definitions ?? []).map((d) => [e.partOfSpeech?.toLowerCase() ?? '', d.definition]))
    const r = words.get(w) ?? rec(w, 'pcm')
    r.tags.add('Nigerian-Pidgin')
    r.kinds.add('normal')
    for (const [pos, html] of entries) {
      const text = String(html).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_GLOSS)
      if (pos) r.pos.add(pos)
      if (text && r.localDefs.length < MAX_DEFS) r.localDefs.push([pos, text])
    }
    added++
  }
  return { titles: titles.length, added }
}

// ── Run ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const t0 = performance.now()
const input = await kaikkiInput()
const rl = createInterface({ input: createReadStream(input).pipe(createGunzip()), crlfDelay: Infinity })
let lines = 0
for await (const line of rl) {
  lines++
  // Cheap pre-filter before JSON.parse: most entries are multi-word, capitalised or too long. The top-level "word"
  // key is the one directly followed by "lang"/"lang_code" (nested hyponym/derived/translation objects also have
  // "word" keys, so the first match in a line isn't necessarily the headword). No anchor found → parse anyway.
  const m = /"word": ?"([^"]*)", ?"lang": ?"English", ?"lang_code": ?"en"/.exec(line)
  // Capitalised single words are parsed too, only to collect slur labels (see `flagged`).
  if (m && !WORD.test(m[1]) && !/^[A-Za-z]{3,10}$/.test(m[1])) continue
  try {
    const e = JSON.parse(line)
    noteFlags(e)
    addEnglish(e)
  } catch {
    // skip malformed lines
  }
  if (lines % 200000 === 0) process.stdout.write(`\r${lines.toLocaleString()} entries scanned, ${words.size.toLocaleString()} candidate words`)
}
console.log(`\n${lines.toLocaleString()} Kaikki entries → ${words.size.toLocaleString()} candidate words in ${((performance.now() - t0) / 1000).toFixed(0)} s`)
if (!args.includes('--no-pidgin')) console.log('Nigerian Pidgin:', await addPidgin())

const out = createGzip({ level: 9 })
const sink = createWriteStream(OUT)
out.pipe(sink)
for (const r of [...words.values()].sort((a, b) => (a.w < b.w ? -1 : 1))) {
  const kinds = [...r.kinds]
  const flags = []
  // A slur sense anywhere, a slur label on any capitalisation of the word, or an inflection of a flagged word.
  // Inherit from the linked word only when this word has no meaning of its own: "spics" (plural of spic) is
  // flagged, "alhaji" (alternative form of hajji, but also a Nigerian title of respect) is not.
  const linked = [...r.formOf, ...r.altOf].map((f) => f.toLowerCase())
  if (isFlagged(r.w) || (r.own === 0 && linked.some(isFlagged))) flags.push('slur')
  for (const k of ['misspelling', 'abbreviation', 'obsolete', 'form']) if (kinds.length && kinds.every((x) => x === k)) flags.push(`${k}-only`)
  const defs = [...r.localDefs, ...r.defs.filter(([, d]) => !r.localDefs.some(([, l]) => l === d))].slice(0, MAX_DEFS)
  out.write(
    JSON.stringify({ w: r.w, src: r.src, pos: [...r.pos], tags: [...r.tags].sort(), defs, formOf: [...r.formOf].slice(0, 3), flags }) + '\n',
  )
}
out.end()
await new Promise((r) => sink.on('finish', r))
console.log(`wrote ${OUT} (${(statSync(OUT).size / 1e6).toFixed(1)} MB)`)
