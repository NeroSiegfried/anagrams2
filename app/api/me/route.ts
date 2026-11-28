/**
 * GET   /api/me            → MeResponse (issues the guest cookie when missing)
 * PATCH /api/me {name}     → MeResponse (renames the guest/user; 1–20 chars, trimmed)
 */
import type { MeResponse } from '@/lib/game/types'
import { serverFeatures } from '@/lib/server/features'
import { BadRequest, isPlainObject, json, jsonError, readJson } from '@/lib/server/http'
import { getOrCreateIdentity, identityCookie, publicIdentity, withCookie } from '@/lib/server/identity'
import { normalizeDisplayName } from '@/lib/server/names'
import { onIdentityRenamed, validateUserSession } from '@/lib/server/accounts'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request): Promise<Response> {
  let { identity, setCookie } = getOrCreateIdentity(request)
  if (identity.kind === 'user') {
    // Accounts only: make sure the session wasn't revoked (logout elsewhere / expired). Not a gameplay path.
    const valid = await validateUserSession(identity)
    if (!valid) {
      const fresh = getOrCreateIdentity(new Request(request.url))
      identity = fresh.identity
      setCookie = fresh.setCookie
    }
  }
  const body: MeResponse = { identity: publicIdentity(identity), features: serverFeatures() }
  return withCookie(json(body), setCookie)
}

export async function PATCH(request: Request): Promise<Response> {
  let input: unknown
  try {
    input = await readJson(request, 1024)
  } catch (err) {
    return jsonError(400, 'invalid', err instanceof BadRequest ? err.message : 'Bad request')
  }
  const name = normalizeDisplayName(isPlainObject(input) ? input.name : undefined)
  if (!name) return jsonError(400, 'invalid', 'name must be 1–20 characters')

  const { identity } = getOrCreateIdentity(request)
  const renamed = { ...identity, name }
  await onIdentityRenamed(renamed)
  const body: MeResponse = { identity: publicIdentity(renamed), features: serverFeatures() }
  return withCookie(json(body), identityCookie(request, renamed))
}
