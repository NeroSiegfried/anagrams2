/**
 * Durable results (AD-6): written once per round end / solo game, asynchronously, only when DATABASE_URL is set.
 * Nothing here runs on a gameplay request path.
 */
import { getSql } from './db'
import { createLogger } from './log'
import type { CompletedRound } from './rooms/service'

const log = createLogger('results')

/** Persist a finished multiplayer round. Guest-only rounds are skipped (no durable identity to attach them to). */
export async function persistCompletedRound(round: CompletedRound): Promise<void> {
  const sql = getSql()
  if (!sql || !round.players.some((p) => p.kind === 'user')) return
  const endedAt = new Date(round.endedAt).toISOString()
  const playerCount = round.players.length
  await sql.transaction(
    round.players.map(
      (p) => sql`
        INSERT INTO round_results
          (room_code, round_number, seed, length, duration_sec, player_id, user_id, name, score, words, rank, players, ended_at)
        VALUES
          (${round.code}, ${round.number}, ${round.seed}, ${round.length}, ${round.durationSec}, ${p.playerId},
           ${p.kind === 'user' ? p.playerId : null}, ${p.name}, ${p.score}, ${JSON.stringify(p.words)}::jsonb,
           ${p.rank}, ${playerCount}, ${endedAt})
        ON CONFLICT (room_code, round_number, player_id, ended_at) DO NOTHING`,
    ),
  )
  log.debug('round persisted', { code: round.code, number: round.number })
}

export interface SoloRecord {
  userId: string
  puzzleId: string
  length: number
  score: number
  words: string[]
  maxScore: number
  totalWords: number
  durationSec: number
}

/**
 * Store a solo result and return the player's best score for this rack length (including this game).
 * One real transaction: the insert and the read see the same snapshot. Returns null without a database.
 */
export async function persistSoloResult(
  record: SoloRecord,
): Promise<{ personalBest: number; newPersonalBest: boolean } | null> {
  const sql = getSql()
  if (!sql) return null
  const [previous] = await sql.transaction([
    sql`
      SELECT COALESCE(MAX(score), 0)::int AS best
      FROM solo_results
      WHERE user_id = ${record.userId} AND length = ${record.length}`,
    sql`
      INSERT INTO solo_results (user_id, puzzle_id, length, score, words, word_count, max_score, total_words, duration_sec)
      VALUES (${record.userId}, ${record.puzzleId}, ${record.length}, ${record.score}, ${JSON.stringify(record.words)}::jsonb,
              ${record.words.length}, ${record.maxScore}, ${record.totalWords}, ${record.durationSec})`,
  ])
  const prevBest = Number((previous as Array<{ best: number }>)[0]?.best ?? 0)
  return { personalBest: Math.max(prevBest, record.score), newPersonalBest: record.score > prevBest }
}
