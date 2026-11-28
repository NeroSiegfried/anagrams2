/**
 * GET /api/words/:word → { word, entries: [{partOfSpeech?, definition, example?}], source: 'db'|'dictionaryapi'|'none' }
 * Never fabricates: unknown words get `entries: []` with `source: 'none'`. Only words in the game dictionary are
 * looked up upstream (so this isn't an open proxy). Cached 1 day; transient upstream failures for 5 minutes.
 */
import { lookupDefinition } from '@/lib/server/definitions'
import { getDictionary } from '@/lib/server/dictionary'
import { json } from '@/lib/server/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const DAY = 'public, max-age=86400'

export async function GET(_request: Request, { params }: { params: { word: string } }): Promise<Response> {
  let word = ''
  try {
    word = decodeURIComponent(params.word).trim().toLowerCase()
  } catch {
    word = ''
  }
  if (!/^[a-z]{1,32}$/.test(word) || !getDictionary().isWord(word)) {
    return json({ word, entries: [], source: 'none' }, { headers: { 'Cache-Control': DAY } })
  }
  const { result, definitive } = await lookupDefinition(word)
  return json(result, { headers: { 'Cache-Control': definitive ? DAY : 'public, max-age=300' } })
}
