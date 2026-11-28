/**
 * POST /api/auth/logout {} → MeResponse for a fresh guest identity. Revokes the account session (if any) and
 * replaces the cookie. Works without a database (then it simply issues a new guest).
 */
import type { MeResponse } from '@/lib/game/types'
import { logout } from '@/lib/server/accounts'
import { serverFeatures } from '@/lib/server/features'
import { json } from '@/lib/server/http'
import { getIdentity, identityCookie, newGuest, publicIdentity, withCookie } from '@/lib/server/identity'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request): Promise<Response> {
  const current = getIdentity(request)
  await logout(current)
  // A guest "logging out" keeps their guest identity; an account becomes a brand-new guest.
  const identity = current && current.kind === 'guest' ? current : newGuest()
  const me: MeResponse = { identity: publicIdentity(identity), features: serverFeatures() }
  return withCookie(json(me), identityCookie(request, identity))
}
