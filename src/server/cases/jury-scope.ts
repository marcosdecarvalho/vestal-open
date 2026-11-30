import { AsyncLocalStorage } from 'node:async_hooks'
import { cookieValue, serializeAuthCookie } from '../perimeter/cookies'
import { issueToken, verifyToken } from '../perimeter/tokens'

const scope = new AsyncLocalStorage<string>()
const COOKIE = 'vestal_jury'
const TTL = 8 * 60 * 60

export const juryScope = (): string | undefined => scope.getStore()

export async function runJuryRequest(
  request: Request,
  key: string,
  handler: () => Response | Promise<Response>,
): Promise<Response> {
  const now = Math.floor(Date.now() / 1000)
  const claims = await verifyToken(cookieValue(request, COOKIE) ?? undefined, key, 'session', now)
  if (claims?.kind === 'session' && claims.role === 'visitor' && /^[a-f0-9-]{36}$/.test(claims.actorId)) {
    return scope.run(claims.actorId, handler)
  }
  const visitor = crypto.randomUUID()
  const result = await scope.run(visitor, handler)
  const token = await issueToken({ kind: 'session', role: 'visitor', actorId: visitor, expiresAt: now + TTL }, key)
  const response = new Response(result.body, result)
  response.headers.append('Set-Cookie', serializeAuthCookie(COOKIE, token, { maxAge: TTL }))
  response.headers.set('Cache-Control', 'no-store')
  return response
}
