/**
 * Optional Postgres access (AD-6, AD-12). Active only when DATABASE_URL is set; nothing on a gameplay path calls it.
 *
 * Uses Neon's HTTP driver: one round trip per query, and `sql.transaction([...])` for REAL multi-statement
 * transactions (v1's `sql\`BEGIN\`` … `sql\`COMMIT\`` over HTTP were separate requests, i.e. no-ops).
 * The schema lives in db/migrations/*.sql (apply with `npm run db:migrate`).
 */
import { neon, type NeonQueryFunction } from '@neondatabase/serverless'
import { hasDatabase } from './features'

export type Sql = NeonQueryFunction<false, false>

const GLOBAL_KEY = '__anagramsSql'
const OVERRIDE_KEY = '__anagramsSqlOverride'
type DbGlobal = typeof globalThis & { [GLOBAL_KEY]?: Sql; [OVERRIDE_KEY]?: Sql | null }

/** The shared query function, or null when no database is configured. */
export function getSql(): Sql | null {
  const g = globalThis as DbGlobal
  if (g[OVERRIDE_KEY] !== undefined) return g[OVERRIDE_KEY]
  if (!hasDatabase()) return null
  return (g[GLOBAL_KEY] ??= neon(process.env.DATABASE_URL as string))
}

/**
 * Tests only: route all queries to another Neon-compatible tagged-template function (e.g. PGlite via
 * lib/server/testing/pglite-sql.ts). Pass `undefined` to restore the default.
 */
export function setSqlForTesting(sql: Sql | null | undefined): void {
  const g = globalThis as DbGlobal
  if (sql === undefined) delete g[OVERRIDE_KEY]
  else g[OVERRIDE_KEY] = sql
}

export { hasDatabase }
