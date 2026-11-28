/**
 * Optional accounts (AD-7): email + password (bcryptjs). The session id lives inside the signed httpOnly identity
 * cookie — never in localStorage, never in a request body. Everything here needs DATABASE_URL; without it the auth
 * routes answer 503 `accounts-disabled`.
 *
 * Schema: db/migrations/001_init.sql (users / sessions are column-compatible with v1, so v1 accounts can log in).
 */
import bcrypt from 'bcryptjs'
import { randomBytes, randomUUID } from 'node:crypto'
import { getSql, hasDatabase } from './db'
import { USER_MAX_AGE_SEC, type ResolvedIdentity } from './identity'
import { createLogger } from './log'
import { LruCache } from './lru'
import { normalizeDisplayName } from './names'
import { renamePlayerEverywhere } from './rooms/registry'

const log = createLogger('accounts')

// 12 in production (≈250 ms per hash with bcryptjs); tests lower it via BCRYPT_COST.
const BCRYPT_COST = Math.min(14, Math.max(4, Number(process.env.BCRYPT_COST) || 12))
// Compared against when the email is unknown, so response time doesn't reveal which emails exist.
const DUMMY_HASH = '$2b$12$HEPIFzyyg3rPRgUicwMq4eyQvW2Yz97fM6Dr1AgK0hSXRklzYhXRy'

export type AccountError =
  | { ok: false; status: 400; error: 'invalid'; message: string }
  | { ok: false; status: 401; error: 'invalid-credentials'; message: string }
  | { ok: false; status: 409; error: 'email-taken' | 'username-taken'; message: string }
  | { ok: false; status: 503; error: 'accounts-disabled'; message: string }
export type AccountResult = { ok: true; identity: ResolvedIdentity } | AccountError

const disabled: AccountError = {
  ok: false,
  status: 503,
  error: 'accounts-disabled',
  message: 'Accounts are not available on this server (no database configured)',
}
const invalid = (message: string): AccountError => ({ ok: false, status: 400, error: 'invalid', message })

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/
const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/

interface UserRow {
  id: string
  username: string
  password: string | null
  display_name: string | null
}

function newUserId(): string {
  return `u_${randomBytes(12).toString('base64url')}`
}
function newSessionToken(): string {
  return randomBytes(32).toString('base64url')
}
function sessionExpiry(): string {
  return new Date(Date.now() + USER_MAX_AGE_SEC * 1000).toISOString()
}
function displayNameOf(row: Pick<UserRow, 'display_name' | 'username'>): string {
  return normalizeDisplayName(row.display_name) ?? normalizeDisplayName(row.username) ?? 'Player'
}

export async function signup(input: Record<string, unknown>): Promise<AccountResult> {
  const sql = getSql()
  if (!sql) return disabled
  const username = typeof input.username === 'string' ? input.username.trim() : ''
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  const password = typeof input.password === 'string' ? input.password : ''
  if (!USERNAME_RE.test(username)) return invalid('Username must be 3–20 letters, numbers or underscores')
  if (!EMAIL_RE.test(email) || email.length > 254) return invalid('Enter a valid email address')
  if (password.length < 8) return invalid('Password must be at least 8 characters')
  if (Buffer.byteLength(password) > 72) return invalid('Password must be at most 72 bytes')
  let displayName = username
  if (input.displayName !== undefined && input.displayName !== null && input.displayName !== '') {
    const dn = normalizeDisplayName(input.displayName)
    if (!dn) return invalid('Display name must be 1–20 characters')
    displayName = dn
  }

  const taken = (await sql`
    SELECT lower(email) = ${email} AS email_taken, lower(username) = lower(${username}) AS username_taken
    FROM users WHERE lower(email) = ${email} OR lower(username) = lower(${username}) LIMIT 1`) as Array<{
    email_taken: boolean
    username_taken: boolean
  }>
  if (taken.length) {
    return taken[0].email_taken
      ? { ok: false, status: 409, error: 'email-taken', message: 'An account with this email already exists' }
      : { ok: false, status: 409, error: 'username-taken', message: 'That username is taken' }
  }

  const id = newUserId()
  const token = newSessionToken()
  const hash = await bcrypt.hash(password, BCRYPT_COST)
  try {
    // One real transaction: user, default preferences and the first session commit together or not at all.
    await sql.transaction([
      sql`INSERT INTO users (id, username, email, password, display_name, created_at, updated_at, last_login_at)
          VALUES (${id}, ${username}, ${email}, ${hash}, ${displayName}, now(), now(), now())`,
      sql`INSERT INTO user_preferences (id, user_id) VALUES (${randomUUID()}, ${id})`,
      sql`INSERT INTO sessions (id, session_token, user_id, expires) VALUES (${randomUUID()}, ${token}, ${id}, ${sessionExpiry()})`,
    ])
  } catch (err) {
    // A concurrent signup can win the race between the check and the insert (unique violation).
    if ((err as { code?: string }).code === '23505') {
      return { ok: false, status: 409, error: 'email-taken', message: 'An account with this email or username already exists' }
    }
    throw err
  }
  return { ok: true, identity: { id, name: displayName, kind: 'user', sid: token } }
}

export async function login(input: Record<string, unknown>): Promise<AccountResult> {
  const sql = getSql()
  if (!sql) return disabled
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  const password = typeof input.password === 'string' ? input.password : ''
  if (!email || !password) return invalid('Email and password are required')

  const rows = (await sql`
    SELECT id, username, password, display_name FROM users WHERE lower(email) = ${email} LIMIT 1`) as UserRow[]
  const user = rows[0]
  const ok = await bcrypt.compare(password, user?.password ?? DUMMY_HASH)
  if (!user || !user.password || !ok) {
    return { ok: false, status: 401, error: 'invalid-credentials', message: 'Invalid email or password' }
  }
  const token = newSessionToken()
  await sql.transaction([
    sql`INSERT INTO sessions (id, session_token, user_id, expires) VALUES (${randomUUID()}, ${token}, ${user.id}, ${sessionExpiry()})`,
    sql`UPDATE users SET last_login_at = now() WHERE id = ${user.id}`,
    sql`DELETE FROM sessions WHERE user_id = ${user.id} AND expires < (now() AT TIME ZONE 'UTC')`,
  ])
  return { ok: true, identity: { id: user.id, name: displayNameOf(user), kind: 'user', sid: token } }
}

/** Revoke the account session carried by this identity (no-op for guests or without a DB). */
export async function logout(identity: ResolvedIdentity | null): Promise<void> {
  if (!identity || identity.kind !== 'user' || !identity.sid) return
  forgetSessionCheck(identity)
  const sql = getSql()
  if (!sql) return
  try {
    await sql`DELETE FROM sessions WHERE session_token = ${identity.sid}`
  } catch (err) {
    log.warn('session delete failed', { err })
  }
}

// ── Session validation (GET /api/me only — never on a gameplay path) ─────────────────────────────────────────────

const SESSION_CHECK_KEY = '__anagramsSessionChecks'
type SessionGlobal = typeof globalThis & { [SESSION_CHECK_KEY]?: LruCache<string, boolean> }
function sessionChecks(): LruCache<string, boolean> {
  const g = globalThis as SessionGlobal
  return (g[SESSION_CHECK_KEY] ??= new LruCache<string, boolean>(5000, 60_000))
}

/**
 * Is this account's session still valid? Positive answers are cached for 60 s. Without a database, account
 * identities are not valid (the server lost its accounts). On a DB outage we fail open: the cookie signature is still
 * verified and gameplay must keep working.
 */
export async function validateUserSession(identity: ResolvedIdentity): Promise<boolean> {
  if (identity.kind !== 'user') return true
  const sql = getSql()
  if (!sql || !identity.sid) return false
  const key = `${identity.id}:${identity.sid}`
  const cached = sessionChecks().get(key)
  if (cached !== undefined) return cached
  try {
    const rows = await sql`
      SELECT 1 FROM sessions
      WHERE session_token = ${identity.sid} AND user_id = ${identity.id} AND expires > (now() AT TIME ZONE 'UTC')
      LIMIT 1`
    const ok = rows.length > 0
    sessionChecks().set(key, ok)
    return ok
  } catch (err) {
    log.warn('session check failed', { err })
    return true
  }
}

export function forgetSessionCheck(identity: ResolvedIdentity): void {
  if (identity.sid) sessionChecks().set(`${identity.id}:${identity.sid}`, false)
}

/** Propagate a display-name change: live rooms (memory) and, for accounts, the users table. */
export async function onIdentityRenamed(identity: ResolvedIdentity): Promise<void> {
  renamePlayerEverywhere(identity.id, identity.name)
  if (identity.kind !== 'user' || !hasDatabase()) return
  const sql = getSql()
  if (!sql) return
  try {
    await sql`UPDATE users SET display_name = ${identity.name}, updated_at = now() WHERE id = ${identity.id}`
  } catch (err) {
    log.warn('display name update failed', { err })
  }
}
