#!/usr/bin/env node
/**
 * Apply db/migrations/*.sql to DATABASE_URL (Neon HTTP driver). Each migration runs as ONE real transaction
 * (`sql.transaction([...])`) together with its schema_migrations bookkeeping row.
 *
 *   npm run db:migrate              # apply pending migrations
 *   npm run db:migrate -- --dry-run # list pending migrations
 *
 * DATABASE_URL is read from the environment, then .env.local / .env.
 */
import { neon } from '@neondatabase/serverless'
import { applyMigrations } from '../lib/server/migrations.ts'

for (const file of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(file)
  } catch {
    // optional
  }
}

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set. The game runs without a database; set it only to enable accounts/leaderboard.')
  process.exit(1)
}
const dryRun = process.argv.includes('--dry-run')
const t0 = performance.now()
const names = await applyMigrations(neon(url), undefined, { dryRun })
if (!names.length) console.log('Database is up to date.')
else if (dryRun) console.log(`Pending: ${names.join(', ')}`)
else console.log(`Applied ${names.join(', ')} in ${Math.round(performance.now() - t0)} ms`)
