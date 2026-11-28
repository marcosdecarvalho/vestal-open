/** Server-only session helpers shared by the Worker perimeter and API routes. */

import { SESSION_COOKIE, cookieValue, serializeAuthCookie } from '../perimeter/cookies'
import { issueToken, verifyToken, type SessionClaims } from '../perimeter/tokens'

export type { SessionClaims }

export async function readSessionClaims(
  request: Request,
  signingKey: string | undefined,
): Promise<SessionClaims | undefined> {
  const now = Math.floor(Date.now() / 1000)
  const claims = await verifyToken(cookieValue(request, SESSION_COOKIE) ?? undefined, signingKey, 'session', now)
  return claims?.kind === 'session' ? claims : undefined
}

export async function issueSessionCookie(
  claims: Omit<SessionClaims, 'kind'>,
  signingKey: string,
): Promise<string> {
  const token = await issueToken({ kind: 'session', ...claims }, signingKey)
  return serializeAuthCookie(SESSION_COOKIE, token, { maxAge: 8 * 60 * 60 })
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure`
}
