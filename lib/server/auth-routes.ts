/** Shared handling for POST /api/auth/{signup,login}: run the account op, set the identity cookie, reply MeResponse. */
import type { MeResponse } from '@/lib/game/types'
import type { AccountResult } from './accounts'
import { serverFeatures } from './features'
import { BadRequest, isPlainObject, json, jsonError, readJson } from './http'
import { identityCookie, publicIdentity, withCookie } from './identity'
import { createLogger } from './log'

const log = createLogger('auth')

export async function handleAccountRequest(
  request: Request,
  op: (input: Record<string, unknown>) => Promise<AccountResult>,
): Promise<Response> {
  if (!serverFeatures().accounts) {
    return jsonError(503, 'accounts-disabled', 'Accounts are not available on this server (no database configured)')
  }
  let body: unknown
  try {
    body = await readJson(request, 4096)
  } catch (err) {
    return jsonError(400, 'invalid', err instanceof BadRequest ? err.message : 'Bad request')
  }
  if (!isPlainObject(body)) return jsonError(400, 'invalid', 'Body must be an object')
  let result: AccountResult
  try {
    result = await op(body)
  } catch (err) {
    log.error('account operation failed', { err })
    return jsonError(500, 'internal', 'Something went wrong; please try again')
  }
  if (!result.ok) return jsonError(result.status, result.error, result.message)
  const me: MeResponse = { identity: publicIdentity(result.identity), features: serverFeatures() }
  return withCookie(json(me), identityCookie(request, result.identity))
}
