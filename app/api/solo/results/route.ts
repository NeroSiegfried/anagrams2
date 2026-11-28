/**
 * POST /api/solo/results { puzzleId, words, durationSec }
 *   → { score, accepted, rejected, totals, personalBest?, newPersonalBest? }
 * The server rebuilds the puzzle from its id and re-judges every word with the shared engine (AD-3/AD-8): the
 * client's score is never trusted. Persisted (and personalBest computed) only for accounts when a DB is configured.
 */
import { judge } from '@/lib/game/core/judge'
import { parsePuzzleId } from '@/lib/game/core/puzzle'
import { BadRequest, isPlainObject, json, jsonError, readJson } from '@/lib/server/http'
import { getIdentity } from '@/lib/server/identity'
import { createLogger } from '@/lib/server/log'
import { getPuzzle } from '@/lib/server/puzzles'
import { persistSoloResult } from '@/lib/server/results'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const log = createLogger('solo')
const MAX_WORDS = 2000

export async function POST(request: Request): Promise<Response> {
  let body: unknown
  try {
    body = await readJson(request, 64 * 1024)
  } catch (err) {
    return jsonError(400, 'invalid', err instanceof BadRequest ? err.message : 'Bad request')
  }
  if (!isPlainObject(body)) return jsonError(400, 'invalid', 'Body must be an object')
  const parsed = parsePuzzleId(body.puzzleId)
  if (!parsed) return jsonError(400, 'invalid', 'puzzleId must look like "6:k3j9x2"')
  const words = body.words
  if (!Array.isArray(words) || words.length > MAX_WORDS || !words.every((w) => typeof w === 'string' && w.length <= 32)) {
    return jsonError(400, 'invalid', `words must be an array of at most ${MAX_WORDS} strings`)
  }
  const durationSec = Number(body.durationSec)
  if (!Number.isFinite(durationSec) || durationSec < 0 || durationSec > 24 * 3600) {
    return jsonError(400, 'invalid', 'durationSec must be a non-negative number')
  }

  const { puzzle, answerSet } = getPuzzle(parsed.length, parsed.seed)
  const found = new Set<string>()
  const accepted: string[] = []
  const rejected: string[] = []
  let score = 0
  for (const raw of words as string[]) {
    const outcome = judge(raw, { rack: puzzle.letters, isAnswer: (w) => answerSet.has(w), found })
    if (outcome.ok) {
      found.add(outcome.word)
      accepted.push(outcome.word)
      score += outcome.points
    } else {
      rejected.push(outcome.word)
    }
  }

  const response: {
    score: number
    accepted: string[]
    rejected: string[]
    totals: typeof puzzle.totals
    personalBest?: number
    newPersonalBest?: boolean
  } = { score, accepted, rejected, totals: puzzle.totals }

  const identity = getIdentity(request)
  if (identity?.kind === 'user') {
    try {
      const best = await persistSoloResult({
        userId: identity.id,
        puzzleId: puzzle.id,
        length: puzzle.length,
        score,
        words: accepted,
        maxScore: puzzle.totals.maxScore,
        totalWords: puzzle.totals.words,
        durationSec: Math.round(durationSec),
      })
      if (best) {
        response.personalBest = best.personalBest
        response.newPersonalBest = best.newPersonalBest
      }
    } catch (err) {
      // Never fail the player's results screen because of persistence.
      log.warn('solo result not persisted', { err })
    }
  }
  return json(response)
}
