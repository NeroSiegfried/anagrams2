/** GET /api/health → liveness + readiness facts for deploys and the benchmark harness (no DB round trip). */
import { getDictionary } from '@/lib/server/dictionary'
import { hasDatabase } from '@/lib/server/features'
import { json } from '@/lib/server/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function GET(): Response {
  const dict = getDictionary().stats
  const mem = process.memoryUsage()
  return json({
    ok: true,
    dictionary: { version: dict.version, words: dict.words, loadMs: Math.round(dict.loadMs) },
    database: hasDatabase() ? 'configured' : 'none',
    uptimeSec: Math.round(process.uptime()),
    memoryMB: { rss: Math.round(mem.rss / 1e6), heapUsed: Math.round(mem.heapUsed / 1e6) },
  })
}
