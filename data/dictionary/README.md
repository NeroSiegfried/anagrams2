# Dictionary data

The game's word list and definitions are build artifacts (AD-1 in `docs/architecture/README.md`). `lib/server/dictionary.ts` loads the word list once per server process into an in-memory anagram index. `lib/server/definitions.ts` reads definitions on demand. No database is involved.

## Two tiers: counted words and bonus words

The game accepts **438,355 words** (3–10 letters). Most of them are words almost nobody knows (`xyzzy`, `fealer`). If all of them counted, a 10-letter rack would list 500+ "missed" words, so accepted words are split into two tiers:

| Tier | Words | What it does |
|---|---|---|
| **core** (counted) | 22,732 | Counts toward a puzzle's total and its "N / M words" progress, and shows up as missed in results. Made up of common English (`popular.txt`), every word Wiktionary labels **Nigeria** (nyash, wahala, japa, danfo, tokunbo, okada, alhaji, …) and everything in `extra-words.txt`. |
| **bonus** | 415,623 | Accepted and scored normally, shown with a dashed outline and listed under "Bonus words" in results. It never counts toward the total and is never shown as missed. |

Median answers per rack, from `manifest.json`:

| Rack length | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|
| counted | 10 | 19 | 35 | 56 | 85 | 125 |
| bonus | 17 | 42 | 82 | 158 | 275 | 431 |

## Files

| File | What it is | Generated? |
|---|---|---|
| `index.txt` | The anagram index, one line per signature: `<sorted letters> <word> +<bonus word> …`. A `+` marks a bonus word. | yes |
| `base-words.json` | Base-word candidates per rack length 5–10: core words from `popular.txt` whose rack yields a counted-answer count inside the quality gate. **The order is part of puzzle determinism.** | yes |
| `defs/<ab>.json.gz` | Wiktionary definitions, sharded by the first two letters and gzipped: `{ word: [[partOfSpeech, text], …] }`. 562 shards, about 10 MB. They cover 99.3% of accepted words. | yes |
| `manifest.json` | Version hash, pool, core and bonus counts, exclusion counts, gate thresholds, distributions and source checksums. | yes |
| `sources/wiktionary.jsonl.gz` | Every candidate word from English Wiktionary, plus Nigerian Pidgin lemmas, with part of speech, labels, up to 4 glosses and flags. Produced by `scripts/fetch-wiktionary.mjs`. | fetched |
| `sources/enable1.txt` | ENABLE word list | source |
| `sources/popular.txt` | Common-word subset of ENABLE (see `sources/popular-README.md`) | source |
| `sources/extra-words.txt` | **Hand-edited.** Words that must always be accepted *and* counted. | source |
| `sources/blocklist-extra.txt` | **Hand-edited.** Slurs that Wiktionary's labels miss. | source |
| `sources/ldnoobw-en.txt` | English profanity blocklist | source |

## Updating

```sh
npm run fetch:dict   # re-extract from Wiktionary: downloads ~520 MB once into data/dictionary/.cache (gitignored)
npm run build:dict   # rebuild the artifacts from sources/ (~15 s)
npm run check:dict   # fail if the committed artifacts don't match the sources
```

To make a word count, add it to `sources/extra-words.txt`. To ban a word, add it to `sources/blocklist-extra.txt`. Then run `npm run build:dict`. Neither file needs a re-fetch.

`fetch:dict` takes `--input <file>` to use a Kaikki download you already have.

> Changing the artifacts changes which puzzle a given `(length, seed)` produces. Puzzles are served with `Cache-Control: immutable`, so regenerate only when you mean to, and expect previously shared puzzle links to show a different rack afterwards.

## Rules

`scripts/fetch-wiktionary.mjs` (extraction):

- **What it keeps.** English entries of 3–10 letters a–z, skipping proper nouns, abbreviations, symbols, affixes and phrases. Inflected forms listed on lemma pages (plurals, past tenses, participles, comparatives) are kept as words. So are Nigerian Pidgin lemmas from `Category:Nigerian_Pidgin_lemmas`.
- **Flags.**
  - A word is flagged `slur` when **all** its senses are labelled slur or offensive, or when at least half of 3 or more senses are. Counts are pooled across capitalisations (`Kraut`/`kraut`).
  - A word with no senses of its own inherits the flag from the word it is an alternative spelling or inflection of (`darky` → `darkie`).
  - This keeps `trap`, `shine` and `monster`, which have one offensive sense among many.
  - It also flags words whose senses are *only* misspellings, *only* abbreviations or *only* obsolete.

`scripts/build-dictionary.mjs` (build):

- **Pool.**
  - Included: ENABLE ∪ Wiktionary words with a definition or a "form of" link ∪ `extra-words.txt`.
  - Removed:
    - Words flagged slur, misspelling-only, abbreviation-only or obsolete-only.
    - Words in `ldnoobw-en.txt` or `blocklist-extra.txt`, together with their inflections (`+s/es/ed/er/ers/ing/in/y/ies/ier/iest/ings`). Stems whose inflections are mostly innocent words are exempt (`butt` → butter, `cum` → cumin, `spic` → spicy, …). The full list is `KEEP_INFLECTIONS_OF` in the script.
  - `manifest.json` → `excluded` has the counts.
- **Core.** `extra-words.txt` ∪ `popular.txt` ∪ the Wiktionary label "Nigeria".
- **Base words** (the word players unscramble):
  - Taken from `popular.txt`, with at least 2 distinct letters.
  - Its rack's counted-answer total must fall within p10–p99 of all candidates for that length:

  | Rack length | 5 | 6 | 7 | 8 | 9 | 10 |
  |---|---|---|---|---|---|---|
  | min counted answers | 4 | 9 | 16 | 25 | 38 | 56 |
  | max counted answers | 28 | 55 | 103 | 166 | 265 | 363 |

## Sources, licences and attribution

- **Wiktionary**, `sources/wiktionary.jsonl.gz` and `defs/`. Content from [Wiktionary](https://en.wiktionary.org/), licensed **[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)**.
  - English entries come via the structured extract published by [kaikki.org](https://kaikki.org/dictionary/English/) (wiktextract, Tatu Ylonen). Nigerian Pidgin entries come from the Wiktionary API.
  - The definitions are adapted: trimmed to at most 4 senses per word.
  - The definition sheet credits Wiktionary and links the licence wherever a bundled definition is shown. Any redistribution of `defs/` or `sources/wiktionary.jsonl.gz` must stay under CC BY-SA 4.0.
- **ENABLE** (Enhanced North American Benchmark LExicon), `sources/enable1.txt`. **Public domain.** Retrieved from [github.com/dolph/dictionary](https://github.com/dolph/dictionary).
- **popular.txt**, `sources/popular.txt`, from [github.com/dolph/dictionary](https://github.com/dolph/dictionary).
  - It's ENABLE intersected with [Wiktionary's English frequency lists](https://en.wiktionary.org/wiki/Wiktionary:Frequency_lists#English) (CC BY-SA). See `sources/popular-README.md`.
- **List of Dirty, Naughty, Obscene, and Otherwise Bad Words** (English), `sources/ldnoobw-en.txt`. © Shutterstock, Inc., **CC BY 4.0**, from [github.com/LDNOOBW](https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words). Used only as an exclusion filter.

At runtime, `GET /api/words/:word` tries sources in this order and never makes up a definition:

1. The bundled Wiktionary definitions.
2. The database.
3. [dictionaryapi.dev](https://dictionaryapi.dev/).
4. Otherwise it returns `source: 'none'`.
