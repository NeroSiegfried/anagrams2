/**
 * POST /api/auth/login { email, password } → MeResponse + httpOnly session cookie.
 * 400 invalid · 401 invalid-credentials · 503 accounts-disabled (no database).
 */
import { login } from '@/lib/server/accounts'
import { handleAccountRequest } from '@/lib/server/auth-routes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function POST(request: Request): Promise<Response> {
  return handleAccountRequest(request, login)
}
