/**
 * POST /api/auth/signup { username, email, password, displayName? } → MeResponse + httpOnly session cookie.
 * 400 invalid · 409 email-taken | username-taken · 503 accounts-disabled (no database).
 */
import { signup } from '@/lib/server/accounts'
import { handleAccountRequest } from '@/lib/server/auth-routes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function POST(request: Request): Promise<Response> {
  return handleAccountRequest(request, signup)
}
