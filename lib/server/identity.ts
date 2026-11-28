/**
 * Identity (AD-7): a signed, httpOnly cookie carries who the browser is — a guest (created automatically) or an
 * account holder (after login). Route handlers resolve identity ONLY from this cookie, never from a request body.
 *
 * Token: base64url(JSON payload) + "." + base64url(HMAC-SHA256(SESSION_SECRET, payload)).
 * Verifying it needs no database, so gameplay routes stay DB-free.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Identity } from '@/lib/game/types'
import { createLogger } from './log'
import { normalizeDisplayName, randomGuestName } from './names'

const log = createLogger('identity')

export const IDENTITY_COOKIE = 'anagrams_id'
export const GUEST_MAX_AGE_SEC = 60 * 60 * 24 * 365
export const USER_MAX_AGE_SEC = 60 * 60 * 24 * 30

interface TokenPayload {
  v: 1
  id: string
  name: string
  kind: Identity['kind']
  /** Account session id (users only) — lets logout revoke the DB session. */
  sid?: string
  /** Issued at (epoch seconds). */
  iat: number
  /** Expires at (epoch seconds). */
  exp: number
}

export interface ResolvedIdentity extends Identity {
  /** Account session id (users only). */
  sid?: string
}

// ── Secret ───────────────────────────────────────────────────────────────────────────────────────────────────────
const SECRET_KEY = '__anagramsSessionSecret'
type SecretGlobal = typeof globalThis & { [SECRET_KEY]?: Buffer }

/** SESSION_SECRET, or a per-process random secret (identities then reset on restart) with a single warning. */
export function sessionSecret(): Buffer {
  const g = globalThis as SecretGlobal
  if (g[SECRET_KEY]) return g[SECRET_KEY]
  const env = process.env.SESSION_SECRET
  if (env && env.length >= 16) {
    g[SECRET_KEY] = Buffer.from(env, 'utf8')
  } else {
    if (env) log.warn('SESSION_SECRET is shorter than 16 characters; using a random per-process secret instead')
    else if (process.env.NODE_ENV === 'production') {
      log.error('SESSION_SECRET is not set; using a random per-process secret (identities reset on every restart)')
    } else log.warn('SESSION_SECRET is not set; using a random per-process secret (dev only)')
    g[SECRET_KEY] = randomBytes(32)
  }
  return g[SECRET_KEY]
}

// ── Token ────────────────────────────────────────────────────────────────────────────────────────────────────────
// Guests: g_…; accounts: u_… (v2) or a v1 UUID — the token is HMAC-signed, so this is hygiene, not security.
const GUEST_ID_RE = /^g_[A-Za-z0-9_-]{6,64}$/
const USER_ID_RE = /^[A-Za-z0-9_-]{6,64}$/

function mac(body: string, secret: Buffer): Buffer {
  return createHmac('sha256', secret).update(body).digest()
}

export function signIdentity(identity: ResolvedIdentity, secret: Buffer = sessionSecret(), nowMs = Date.now()): string {
  const iat = Math.floor(nowMs / 1000)
  const maxAge = identity.kind === 'user' ? USER_MAX_AGE_SEC : GUEST_MAX_AGE_SEC
  const payload: TokenPayload = { v: 1, id: identity.id, name: identity.name, kind: identity.kind, iat, exp: iat + maxAge }
  if (identity.sid) payload.sid = identity.sid
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  return `${body}.${mac(body, secret).toString('base64url')}`
}

export function verifyIdentity(
  token: string | undefined | null,
  secret: Buffer = sessionSecret(),
  nowMs = Date.now(),
): ResolvedIdentity | null {
  if (!token || token.length > 2048) return null
  const dot = token.lastIndexOf('.')
  if (dot <= 0) return null
  const body = token.slice(0, dot)
  let given: Buffer
  try {
    given = Buffer.from(token.slice(dot + 1), 'base64url')
  } catch {
    return null
  }
  const expected = mac(body, secret)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  let payload: Partial<TokenPayload>
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
  } catch {
    return null
  }
  if (payload.v !== 1 || typeof payload.id !== 'string') return null
  const kind = payload.kind
  if (kind !== 'guest' && kind !== 'user') return null
  if (!(kind === 'guest' ? GUEST_ID_RE : USER_ID_RE).test(payload.id)) return null
  if (typeof payload.exp !== 'number' || payload.exp * 1000 <= nowMs) return null
  const name = normalizeDisplayName(payload.name)
  if (!name) return null
  const out: ResolvedIdentity = { id: payload.id, name, kind }
  if (kind === 'user' && typeof payload.sid === 'string') out.sid = payload.sid
  return out
}

// ── Cookies ──────────────────────────────────────────────────────────────────────────────────────────────────────
export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get('cookie')
  if (!header) return undefined
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    if (part.slice(0, eq).trim() === name) {
      const raw = part.slice(eq + 1).trim()
      try {
        return decodeURIComponent(raw)
      } catch {
        return raw
      }
    }
  }
  return undefined
}

function isHttps(request: Request): boolean {
  const proto = request.headers.get('x-forwarded-proto')
  if (proto) return proto.split(',')[0].trim() === 'https'
  return new URL(request.url).protocol === 'https:'
}

export function identityCookie(request: Request, identity: ResolvedIdentity): string {
  const maxAge = identity.kind === 'user' ? USER_MAX_AGE_SEC : GUEST_MAX_AGE_SEC
  const attrs = [`${IDENTITY_COOKIE}=${signIdentity(identity)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`]
  if (isHttps(request)) attrs.push('Secure')
  return attrs.join('; ')
}

export function clearIdentityCookie(request: Request): string {
  const attrs = [`${IDENTITY_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0']
  if (isHttps(request)) attrs.push('Secure')
  return attrs.join('; ')
}

// ── Resolution ───────────────────────────────────────────────────────────────────────────────────────────────────
export function newGuestId(): string {
  return `g_${randomBytes(12).toString('base64url')}`
}

export function newGuest(): ResolvedIdentity {
  return { id: newGuestId(), name: randomGuestName(), kind: 'guest' }
}

/** The caller's identity from the cookie, or null (no cookie, bad signature, expired). */
export function getIdentity(request: Request): ResolvedIdentity | null {
  return verifyIdentity(readCookie(request, IDENTITY_COOKIE))
}

/**
 * The caller's identity, creating a guest when there is none. `setCookie` is the Set-Cookie header value to attach
 * to the response when a new identity was issued.
 */
export function getOrCreateIdentity(request: Request): { identity: ResolvedIdentity; setCookie?: string } {
  const existing = getIdentity(request)
  if (existing) return { identity: existing }
  const identity = newGuest()
  return { identity, setCookie: identityCookie(request, identity) }
}

/** Public shape (drops the session id). */
export function publicIdentity(identity: ResolvedIdentity): Identity {
  return { id: identity.id, name: identity.name, kind: identity.kind }
}

/** Attach a Set-Cookie header to a response (no-op when undefined). */
export function withCookie(response: Response, setCookie: string | undefined): Response {
  if (setCookie) response.headers.append('Set-Cookie', setCookie)
  return response
}
