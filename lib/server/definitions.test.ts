import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearDefinitionCache, lookupDefinition, mapUpstream } from './definitions'

const SAMPLE = [
  {
    word: 'stone',
    meanings: [
      {
        partOfSpeech: 'noun',
        definitions: [
          { definition: 'A hard earthen substance.', example: 'a stone wall' },
          { definition: 'A small piece of rock.' },
          { definition: 'A gem.' },
          { definition: 'A unit of weight.' },
        ],
      },
      { partOfSpeech: 'verb', definitions: [{ definition: 'To pelt with stones.' }, { definition: '   ' }] },
      { partOfSpeech: 'adjective', definitions: [{ definition: 'Made of stone.' }] },
    ],
  },
]

const response = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

// These cases exercise the upstream fallback, so skip the bundled Wiktionary definitions.
const UPSTREAM = { bundle: false }

afterEach(() => clearDefinitionCache())

describe('mapUpstream', () => {
  it('flattens meanings round-robin across parts of speech, max 6, skipping blanks', () => {
    expect(mapUpstream(SAMPLE)).toEqual([
      { partOfSpeech: 'noun', definition: 'A hard earthen substance.', example: 'a stone wall' },
      { partOfSpeech: 'verb', definition: 'To pelt with stones.' },
      { partOfSpeech: 'adjective', definition: 'Made of stone.' },
      { partOfSpeech: 'noun', definition: 'A small piece of rock.' },
      { partOfSpeech: 'noun', definition: 'A gem.' },
      { partOfSpeech: 'noun', definition: 'A unit of weight.' },
    ])
  })
  it('handles garbage', () => {
    expect(mapUpstream(null)).toEqual([])
    expect(mapUpstream({ title: 'No Definitions Found' })).toEqual([])
    expect(mapUpstream([{ meanings: [{ definitions: [{}] }] }])).toEqual([])
  })
})

describe('lookupDefinition', () => {
  it('returns upstream definitions and caches them', async () => {
    const fetchImpl = vi.fn(async () => response(200, SAMPLE))
    const first = await lookupDefinition('stone', fetchImpl as unknown as typeof fetch, UPSTREAM)
    expect(first).toMatchObject({ definitive: true, result: { word: 'stone', source: 'dictionaryapi' } })
    expect(first.result.entries).toHaveLength(6)
    await lookupDefinition('stone', fetchImpl as unknown as typeof fetch, UPSTREAM)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('is honest about unknown words (404 → none, definitive)', async () => {
    const fetchImpl = vi.fn(async () => response(404, { title: 'No Definitions Found' }))
    expect(await lookupDefinition('zyzzyva', fetchImpl as unknown as typeof fetch, UPSTREAM)).toEqual({
      definitive: true,
      result: { word: 'zyzzyva', entries: [], source: 'none' },
    })
  })

  it('treats network errors and 5xx as transient none', async () => {
    const boom = vi.fn(async () => {
      throw new Error('ECONNRESET')
    })
    expect(await lookupDefinition('tone', boom as unknown as typeof fetch, UPSTREAM)).toEqual({
      definitive: false,
      result: { word: 'tone', entries: [], source: 'none' },
    })
    const fiveHundred = vi.fn(async () => response(503, {}))
    expect((await lookupDefinition('note', fiveHundred as unknown as typeof fetch, UPSTREAM)).definitive).toBe(false)
  })

  it('shares one upstream request between concurrent lookups', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const fetchImpl = vi.fn(async () => {
      await gate
      return response(200, SAMPLE)
    })
    const a = lookupDefinition('onset', fetchImpl as unknown as typeof fetch, UPSTREAM)
    const b = lookupDefinition('onset', fetchImpl as unknown as typeof fetch, UPSTREAM)
    release()
    expect((await a).result).toEqual((await b).result)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('answers from the bundled Wiktionary definitions without touching the network', async () => {
    const fetchImpl = vi.fn(async () => response(500, {}))
    for (const word of ['stone', 'nyash', 'wahala']) {
      const { result, definitive } = await lookupDefinition(word, fetchImpl as unknown as typeof fetch)
      expect(definitive, word).toBe(true)
      expect(result.source, word).toBe('wiktionary')
      expect(result.entries.length, word).toBeGreaterThan(0)
      for (const e of result.entries) expect(e.definition.trim(), word).not.toBe('')
    }
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
