import type { ServerFeatures } from '@/lib/game/types'

/** True when a Postgres database is configured. Gameplay never depends on it. */
export function hasDatabase(): boolean {
  return Boolean(process.env.DATABASE_URL)
}

/** What the UI may offer: accounts and the persistent leaderboard need a database. */
export function serverFeatures(): ServerFeatures {
  const db = hasDatabase()
  return { accounts: db, leaderboard: db }
}
