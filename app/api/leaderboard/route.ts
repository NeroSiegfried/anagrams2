/**
 * GET /api/leaderboard?length=6 → { length, entries: [{ rank, name, score, wordCount, playedAt }] }
 * Each account's best solo score for that rack length (top 20). 503 leaderboard-disabled without a database.
 */
import { isRackLength } from '@/lib/game/core/puzzle'
import { getSql } from '@/lib/server/db'
import { json, jsonError } from '@/lib/server/http'
import { createLogger } from '@/lib/server/log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const log = createLogger('leaderboard')

export async function GET(request: Request): Promise<Response> {
  const sql = getSql()
  if (!sql) return jsonError(503, 'leaderboard-disabled', 'The leaderboard needs a database')
  const raw = new URL(request.url).searchParams.get('length') ?? '6'
  const length = /^\d{1,2}$/.test(raw) ? Number(raw) : NaN
  if (!isRackLength(length)) return jsonError(400, 'invalid', 'length must be an integer from 5 to 10')
  try {
    const rows = (await sql`
      SELECT name, score, word_count, played_at FROM leaderboard
      WHERE length = ${length}
      ORDER BY score DESC, played_at ASC
      LIMIT 20`) as Array<{ name: string; score: number; word_count: number; played_at: string | Date }>
    const entries = rows.map((r, i) => ({
      rank: i + 1,
      name: r.name,
      score: Number(r.score),
      wordCount: Number(r.word_count),
      playedAt: new Date(r.played_at).toISOString(),
    }))
    return json({ length, entries }, { headers: { 'Cache-Control': 'public, max-age=30' } })
  } catch (err) {
    log.error('leaderboard query failed', { err })
    return jsonError(500, 'internal', 'Could not load the leaderboard')
  }
}
