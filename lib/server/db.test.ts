/**
 * Database integration tests: real SQL (PGlite = Postgres in WASM) behind the same Neon-style API the server uses.
 * Covers the migration (fresh and on top of a v1 database), accounts on httpOnly cookies, solo/round persistence,
 * the leaderboard view and the definitions cache — through the actual route handlers where it matters.
 */
import bcrypt from 'bcryptjs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { MeResponse } from '@/lib/game/types'
import { POST as loginRoute } from '@/app/api/auth/login/route'
import { POST as logoutRoute } from '@/app/api/auth/logout/route'
import { POST as signupRoute } from '@/app/api/auth/signup/route'
import { GET as leaderboardRoute } from '@/app/api/leaderboard/route'
import { GET as meRoute } from '@/app/api/me/route'
import { POST as soloRoute } from '@/app/api/solo/results/route'
import { scoreWord } from '@/lib/game/core/scoring'
import { setSqlForTesting, type Sql } from './db'
import { applyMigrations, loadMigrations, splitStatements, type MigrationSql } from './migrations'
import { persistCompletedRound } from './results'
import { createPuzzle } from './puzzles'
import { createPgliteSql } from './testing/pglite-sql'

let pg: PGlite
let sql: Sql

const json = (body: unknown, cookie?: string) =>
  ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) } }) as RequestInit
const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]

/** Empty database (one PGlite instance per file; the public schema is recreated), optional v1 setup, then migrations. */
async function freshDb(setup?: (db: PGlite) => Promise<void>) {
  await pg.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  if (setup) await setup(pg)
  setSqlForTesting(sql)
  await applyMigrations(sql as unknown as MigrationSql)
}

beforeAll(async () => {
  process.env.DATABASE_URL = 'postgres://pglite/test'
  pg = await PGlite.create()
  sql = createPgliteSql(pg)
})
afterAll(async () => {
  delete process.env.DATABASE_URL
  setSqlForTesting(undefined)
  await pg?.close()
})

describe('migrations', () => {
  it('splits statements and ignores comments', () => {
    expect(splitStatements('-- a; comment\nCREATE TABLE a (x int);\n\nSELECT 1; -- trailing\nSELECT 2')).toEqual([
      'CREATE TABLE a (x int)',
      'SELECT 1',
      'SELECT 2',
    ])
    const [init] = loadMigrations()
    expect(init.name).toBe('001_init.sql')
    expect(init.statements.length).toBeGreaterThan(10)
  })

  it('applies to a fresh database once, and is a no-op the second time', async () => {
    await freshDb()
    const tables = (await sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`) as Array<{ table_name: string }>
    expect(tables.map((t) => t.table_name)).toEqual(
      expect.arrayContaining(['users', 'sessions', 'user_preferences', 'solo_results', 'round_results', 'word_definitions', 'leaderboard', 'schema_migrations']),
    )
    expect(await applyMigrations(sql as unknown as MigrationSql)).toEqual([])
    // Every statement is idempotent on its own as well.
    for (const s of loadMigrations()[0].statements) await sql.query(s)
  })

  it('upgrades a v1 database in place, and v1 accounts can still log in', async () => {
    const v1Hash = bcrypt.hashSync('hunter2hunter2', 4)
    await freshDb(async (db) => {
      await db.exec(`
        CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT,
          avatar TEXT, is_verified BOOLEAN DEFAULT false, last_login_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE sessions (id TEXT PRIMARY KEY, session_token TEXT UNIQUE NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires TIMESTAMP NOT NULL);
        CREATE TABLE games (id TEXT PRIMARY KEY, base_word TEXT NOT NULL);
      `)
      await db.query(`INSERT INTO users (id, username, email, password) VALUES ($1, 'oldtimer', 'Old@Example.com', $2)`, [
        '0b6c1c9e-3f1a-4c55-9a52-6f3f2a1b9c7d',
        v1Hash,
      ])
    })
    const res = await loginRoute(new Request('http://localhost/api/auth/login', json({ email: 'old@example.com', password: 'hunter2hunter2' })))
    expect(res.status).toBe(200)
    const me = (await res.json()) as MeResponse
    expect(me.identity).toEqual({ id: '0b6c1c9e-3f1a-4c55-9a52-6f3f2a1b9c7d', name: 'oldtimer', kind: 'user' })
    // v1-only tables are untouched
    expect(await sql`SELECT count(*)::int AS n FROM games`).toEqual([{ n: 0 }])
  })
})

describe('accounts on httpOnly cookies', () => {
  beforeEach(async () => {
    await freshDb()
  })

  it('signup → me → logout → me', async () => {
    const res = await signupRoute(
      new Request('http://localhost/api/auth/signup', json({ username: 'ada_l', email: 'Ada@Example.com', password: 'correct horse', displayName: 'Ada' })),
    )
    expect(res.status).toBe(200)
    const setCookie = res.headers.get('set-cookie') ?? ''
    expect(setCookie).toMatch(/HttpOnly/)
    expect(setCookie).toMatch(/SameSite=Lax/)
    const me = (await res.json()) as MeResponse
    expect(me).toMatchObject({ identity: { name: 'Ada', kind: 'user' }, features: { accounts: true, leaderboard: true } })
    expect(me.identity.id).toMatch(/^u_/)
    expect(JSON.stringify(me)).not.toContain('session') // the token never appears in a body

    const cookie = cookieOf(res)
    const again = (await (await meRoute(new Request('http://localhost/api/me', { headers: { cookie } }))).json()) as MeResponse
    expect(again.identity).toEqual(me.identity)

    const out = await logoutRoute(new Request('http://localhost/api/auth/logout', json({}, cookie)))
    const guest = (await out.json()) as MeResponse
    expect(guest.identity.kind).toBe('guest')
    expect(await sql`SELECT count(*)::int AS n FROM sessions`).toEqual([{ n: 0 }])

    // The old cookie no longer resolves to the account (session revoked) → /api/me downgrades to a fresh guest.
    const stale = (await (await meRoute(new Request('http://localhost/api/me', { headers: { cookie } }))).json()) as MeResponse
    expect(stale.identity.kind).toBe('guest')
  })

  it('an expired session downgrades /api/me to a fresh guest', async () => {
    const res = await signupRoute(new Request('http://localhost/', json({ username: 'expiring', email: 'e@x.io', password: 'password123' })))
    const cookie = cookieOf(res)
    await sql`UPDATE sessions SET expires = (now() AT TIME ZONE 'UTC') - interval '1 minute'`
    const me = (await (await meRoute(new Request('http://localhost/api/me', { headers: { cookie } }))).json()) as MeResponse
    expect(me.identity.kind).toBe('guest')
  })

  it('validates input and rejects duplicates', async () => {
    const bad = [
      { username: 'ab', email: 'a@b.co', password: 'longenough' },
      { username: 'ok_name', email: 'nope', password: 'longenough' },
      { username: 'ok_name', email: 'a@b.co', password: 'short' },
      { username: 'ok_name', email: 'a@b.co', password: 'longenough', displayName: 'x'.repeat(21) },
    ]
    for (const body of bad) {
      expect((await signupRoute(new Request('http://localhost/', json(body)))).status).toBe(400)
    }
    const ok = await signupRoute(new Request('http://localhost/', json({ username: 'ok_name', email: 'a@b.co', password: 'longenough' })))
    expect(ok.status).toBe(200)
    const dupEmail = await signupRoute(new Request('http://localhost/', json({ username: 'other', email: 'A@B.CO', password: 'longenough' })))
    expect(dupEmail.status).toBe(409)
    expect(await dupEmail.json()).toMatchObject({ error: 'email-taken' })
    const dupName = await signupRoute(new Request('http://localhost/', json({ username: 'OK_NAME', email: 'c@d.co', password: 'longenough' })))
    expect(await dupName.json()).toMatchObject({ error: 'username-taken' })
  })

  it('login checks the password and creates a session', async () => {
    await signupRoute(new Request('http://localhost/', json({ username: 'bob_b', email: 'bob@x.io', password: 'password123' })))
    const wrong = await loginRoute(new Request('http://localhost/', json({ email: 'bob@x.io', password: 'nope-nope' })))
    expect(wrong.status).toBe(401)
    expect(await wrong.json()).toMatchObject({ error: 'invalid-credentials' })
    const unknown = await loginRoute(new Request('http://localhost/', json({ email: 'who@x.io', password: 'password123' })))
    expect(unknown.status).toBe(401)
    const ok = await loginRoute(new Request('http://localhost/', json({ email: 'BOB@x.io', password: 'password123' })))
    expect(ok.status).toBe(200)
    expect(await sql`SELECT count(*)::int AS n FROM sessions`).toEqual([{ n: 2 }])
  })
})

describe('results, leaderboard and persistence', () => {
  let cookie = ''
  let userId = ''
  beforeAll(async () => {
    await freshDb()
    const res = await signupRoute(new Request('http://localhost/', json({ username: 'scorer', email: 's@x.io', password: 'password123' })))
    cookie = cookieOf(res)
    userId = ((await res.json()) as MeResponse).identity.id
  })

  // Words come from the puzzle itself, so the test doesn't depend on which rack a seed deals in this dictionary version.
  const puzzle = createPuzzle(6, 'k3j9x2')
  const accepted = [...puzzle.answers, ...puzzle.bonus]
  const w3 = accepted.find((w) => w.length === 3)!
  const w4 = accepted.find((w) => w.length === 4)!
  const w6 = accepted.find((w) => w.length === 6)!
  const points = (ws: string[]) => ws.reduce((n, w) => n + scoreWord(w.length), 0)

  it('persists solo results for accounts and reports the personal best', async () => {
    const post = async (words: string[]) =>
      (await (await soloRoute(new Request('http://localhost/', json({ puzzleId: '6:k3j9x2', words, durationSec: 60 }, cookie)))).json()) as Record<string, unknown>
    const first = points([w4, w3])
    const best = points([w6, w4])
    expect(await post([w4, w3])).toMatchObject({ score: first, personalBest: first, newPersonalBest: true })
    expect(await post([w3])).toMatchObject({ score: points([w3]), personalBest: first, newPersonalBest: false })
    expect(await post([w6, w4])).toMatchObject({ score: best, personalBest: best, newPersonalBest: true })
    const rows = (await sql`SELECT score, words, word_count FROM solo_results ORDER BY id`) as Array<{ score: number; words: string[] }>
    expect(rows.map((r) => r.score)).toEqual([first, points([w3]), best])
    expect(rows[2].words).toEqual([w6, w4])
  })

  it('does not persist guests', async () => {
    const before = (await sql`SELECT count(*)::int AS n FROM solo_results`) as Array<{ n: number }>
    const res = await soloRoute(new Request('http://localhost/', json({ puzzleId: '6:k3j9x2', words: [w4], durationSec: 10 })))
    expect(await res.json()).not.toHaveProperty('personalBest')
    expect(await sql`SELECT count(*)::int AS n FROM solo_results`).toEqual(before)
  })

  it('serves the leaderboard (best game per account and length)', async () => {
    const res = await leaderboardRoute(new Request('http://localhost/api/leaderboard?length=6'))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { length: number; entries: Array<Record<string, unknown>> }
    expect(body.length).toBe(6)
    expect(body.entries).toHaveLength(1)
    expect(body.entries[0]).toMatchObject({ rank: 1, name: 'scorer', score: points([w6, w4]), wordCount: 2 })
    expect((await leaderboardRoute(new Request('http://localhost/api/leaderboard?length=4'))).status).toBe(400)
  })

  it('persists finished rounds that include an account, skipping guest-only rounds', async () => {
    const base = { code: 'ROOMA', seed: 's', length: 6, durationSec: 60, endedAt: Date.now(), totals: { words: 1, maxScore: 100, byLength: { 3: 1 } } }
    await persistCompletedRound({
      ...base,
      number: 1,
      players: [{ playerId: 'g_guestguest', kind: 'guest', name: 'Guest', score: 0, words: [], rank: 1 }],
    })
    expect(await sql`SELECT count(*)::int AS n FROM round_results`).toEqual([{ n: 0 }])
    await persistCompletedRound({
      ...base,
      number: 2,
      players: [
        { playerId: userId, kind: 'user', name: 'scorer', score: 300, words: ['one'], rank: 1 },
        { playerId: 'g_guestguest', kind: 'guest', name: 'Guest', score: 0, words: [], rank: 2 },
      ],
    })
    const rows = (await sql`SELECT player_id, user_id, rank, players FROM round_results ORDER BY rank`) as Array<Record<string, unknown>>
    expect(rows).toEqual([
      { player_id: userId, user_id: userId, rank: 1, players: 2 },
      { player_id: 'g_guestguest', user_id: null, rank: 2, players: 2 },
    ])
  })
})

describe('without a database', () => {
  it('auth answers 503 accounts-disabled and the leaderboard 503', async () => {
    const saved = process.env.DATABASE_URL
    delete process.env.DATABASE_URL
    setSqlForTesting(undefined)
    try {
      const res = await signupRoute(new Request('http://localhost/', json({ username: 'x_y', email: 'x@y.io', password: 'password123' })))
      expect(res.status).toBe(503)
      expect(await res.json()).toMatchObject({ error: 'accounts-disabled' })
      expect((await loginRoute(new Request('http://localhost/', json({ email: 'x@y.io', password: 'p' })))).status).toBe(503)
      expect((await leaderboardRoute(new Request('http://localhost/api/leaderboard'))).status).toBe(503)
      const me = (await (await meRoute(new Request('http://localhost/api/me'))).json()) as MeResponse
      expect(me.features).toEqual({ accounts: false, leaderboard: false })
    } finally {
      process.env.DATABASE_URL = saved
      setSqlForTesting(sql)
    }
  })
})
