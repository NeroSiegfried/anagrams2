/**
 * GET /api/puzzle?length=6&seed=k3j9x2  → SoloPuzzle, immutable (AD-2)
 * GET /api/puzzle?length=6&daily=1      → today's puzzle (seed `daily-YYYY-MM-DD`), cached until UTC midnight
 */
import { dailySeed, isRackLength, isValidSeed } from '@/lib/game/core/puzzle'
import { jsonError, serverTiming } from '@/lib/server/http'
import { getPuzzle } from '@/lib/server/puzzles'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function GET(request: Request): Response {
  const t0 = performance.now()
  const params = new URL(request.url).searchParams
  const lengthParam = params.get('length')
  const length = lengthParam !== null && /^\d{1,2}$/.test(lengthParam) ? Number(lengthParam) : NaN
  if (!isRackLength(length)) {
    return jsonError(400, 'invalid', 'length must be an integer from 5 to 10')
  }

  const daily = params.get('daily') === '1'
  const now = new Date()
  const seed = daily ? dailySeed(now) : params.get('seed')
  if (!isValidSeed(seed)) {
    return jsonError(400, 'invalid', 'seed is required: 1–64 characters of A–Z, a–z, 0–9, "_" or "-"')
  }

  let result
  try {
    result = getPuzzle(length, seed)
  } catch {
    return jsonError(500, 'internal', 'Could not generate a puzzle')
  }

  let cacheControl = 'public, max-age=31536000, immutable'
  if (daily) {
    const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
    cacheControl = `public, max-age=${Math.max(60, Math.floor((midnight - now.getTime()) / 1000))}`
  }

  return new Response(result.body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'Server-Timing': serverTiming({
        dict: result.dictMs,
        gen: result.genMs,
        total: performance.now() - t0,
      }),
      'X-Puzzle-Cache': result.cached ? 'hit' : 'miss',
    },
  })
}
