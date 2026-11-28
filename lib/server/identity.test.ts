import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  getIdentity,
  getOrCreateIdentity,
  IDENTITY_COOKIE,
  identityCookie,
  newGuest,
  readCookie,
  signIdentity,
  verifyIdentity,
} from './identity'
import { normalizeDisplayName, randomGuestName } from './names'

const secret = randomBytes(32)
const guest = { id: 'g_abcdefghijkl', name: 'Clever Fox', kind: 'guest' as const }

describe('signed identity token', () => {
  it('round-trips', () => {
    expect(verifyIdentity(signIdentity(guest, secret), secret)).toEqual(guest)
  })

  it('carries the session id for users only', () => {
    const user = { id: 'u_abcdefghijkl', name: 'Ada', kind: 'user' as const, sid: 's1' }
    expect(verifyIdentity(signIdentity(user, secret), secret)).toEqual(user)
  })

  it('rejects tampering with the payload or the signature', () => {
    const token = signIdentity(guest, secret)
    const [body, mac] = token.split('.')
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString())
    const forged = Buffer.from(JSON.stringify({ ...payload, id: 'g_someoneelse1' })).toString('base64url')
    expect(verifyIdentity(`${forged}.${mac}`, secret)).toBeNull()
    expect(verifyIdentity(`${body}.${mac.slice(0, -2)}AA`, secret)).toBeNull()
    expect(verifyIdentity(token, randomBytes(32))).toBeNull()
  })

  it('rejects garbage, expired and malformed tokens', () => {
    for (const bad of [undefined, null, '', 'abc', '.', 'a.b', 'x'.repeat(5000)]) expect(verifyIdentity(bad, secret)).toBeNull()
    const old = signIdentity(guest, secret, Date.now() - 400 * 24 * 3600_000)
    expect(verifyIdentity(old, secret)).toBeNull()
    const badKind = Buffer.from(JSON.stringify({ v: 1, id: 'g_abcdefghijkl', name: 'X', kind: 'admin', iat: 0, exp: 9e9 })).toString('base64url')
    expect(verifyIdentity(badKind + '.sig', secret)).toBeNull()
  })
})

describe('cookies', () => {
  it('parses the Cookie header', () => {
    const req = new Request('http://x/', { headers: { cookie: `a=1; ${IDENTITY_COOKIE}=tok%2Ben; b=2` } })
    expect(readCookie(req, IDENTITY_COOKIE)).toBe('tok+en')
    expect(readCookie(req, 'missing')).toBeUndefined()
  })

  it('issues an httpOnly, SameSite=Lax cookie; Secure only over https', () => {
    const http = identityCookie(new Request('http://localhost/'), guest)
    expect(http).toMatch(/^anagrams_id=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+$/)
    expect(identityCookie(new Request('https://example.com/'), guest)).toContain('; Secure')
    expect(identityCookie(new Request('http://x/', { headers: { 'x-forwarded-proto': 'https' } }), guest)).toContain('; Secure')
  })

  it('creates a guest when the cookie is missing and reuses it afterwards', () => {
    const first = getOrCreateIdentity(new Request('http://localhost/'))
    expect(first.identity.kind).toBe('guest')
    expect(first.setCookie).toBeDefined()
    const cookie = (first.setCookie as string).split(';')[0]
    const again = getOrCreateIdentity(new Request('http://localhost/', { headers: { cookie } }))
    expect(again.identity).toEqual(first.identity)
    expect(again.setCookie).toBeUndefined()
    expect(getIdentity(new Request('http://localhost/', { headers: { cookie } }))).toEqual(first.identity)
  })
})

describe('names', () => {
  it('generates friendly two-word names within 20 chars', () => {
    for (let i = 0; i < 200; i++) {
      const n = randomGuestName()
      expect(n).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
      expect(n.length).toBeLessThanOrEqual(20)
    }
    expect(newGuest().id).toMatch(/^g_[A-Za-z0-9_-]{16}$/)
  })

  it('normalises display names to 1–20 visible characters', () => {
    expect(normalizeDisplayName('  Ada   Lovelace ')).toBe('Ada Lovelace')
    expect(normalizeDisplayName('Ada\u0000​')).toBe('Ada')
    expect(normalizeDisplayName('')).toBeNull()
    expect(normalizeDisplayName('   ')).toBeNull()
    expect(normalizeDisplayName('x'.repeat(21))).toBeNull()
    expect(normalizeDisplayName('😀'.repeat(20))).toBe('😀'.repeat(20))
    expect(normalizeDisplayName(42)).toBeNull()
  })
})
