/**
 * Migration helpers shared by scripts/db-migrate.mjs and the DB tests. Migrations are db/migrations/NNN_name.sql,
 * applied in order, each inside one real transaction, and recorded in schema_migrations.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

export interface Migration {
  name: string
  statements: string[]
}

/** Split a migration into statements: strips `--` comments, splits on `;` at the end of a line. */
export function splitStatements(sqlText: string): string[] {
  const withoutComments = sqlText
    .split(/\r?\n/)
    .map((line) => {
      const i = line.indexOf('--')
      return i === -1 ? line : line.slice(0, i)
    })
    .join('\n')
  return withoutComments
    .split(/;[ \t]*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function loadMigrations(dir: string = path.join(process.cwd(), 'db', 'migrations')): Migration[] {
  return readdirSync(dir)
    .filter((f) => /^\d+_[\w-]+\.sql$/.test(f))
    .sort()
    .map((name) => ({ name, statements: splitStatements(readFileSync(path.join(dir, name), 'utf8')) }))
}

export const MIGRATIONS_TABLE_SQL =
  'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())'

/** The two driver calls the runner needs (Neon ≥ 1 `sql.query` + `sql.transaction`, or the PGlite test adapter). */
export interface MigrationSql {
  query(text: string, params?: unknown[]): PromiseLike<unknown[]>
  transaction(queries: PromiseLike<unknown[]>[]): Promise<unknown[]>
}

/** Apply pending migrations, each in one real transaction together with its bookkeeping row. Returns applied names. */
export async function applyMigrations(
  sql: MigrationSql,
  migrations: Migration[] = loadMigrations(),
  options: { dryRun?: boolean } = {},
): Promise<string[]> {
  await sql.query(MIGRATIONS_TABLE_SQL)
  const rows = (await sql.query('SELECT name FROM schema_migrations')) as Array<{ name: string }>
  const applied = new Set(rows.map((r) => r.name))
  const pending = migrations.filter((m) => !applied.has(m.name))
  if (options.dryRun) return pending.map((m) => m.name)
  for (const m of pending) {
    await sql.transaction([
      ...m.statements.map((s) => sql.query(s)),
      sql.query('INSERT INTO schema_migrations (name) VALUES ($1)', [m.name]),
    ])
  }
  return pending.map((m) => m.name)
}
