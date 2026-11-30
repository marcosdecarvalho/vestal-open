import { juryScope } from '../cases/jury-scope'
/** Server-only session helpers shared by the Worker perimeter and API routes. */

import { SESSION_COOKIE, cookieValue, serializeAuthCookie } from '../perimeter/cookies'
import { issueToken, verifyToken, type SessionClaims } from '../perimeter/tokens'

export type { SessionClaims }

function sessionCookie(patient: boolean): string {
  return patient && juryScope() !== undefined ? 'vestal_jury_patient' : SESSION_COOKIE
}

export async function readSessionClaims(
  request: Request,
  signingKey: string | undefined,
  patient = false,
): Promise<SessionClaims | undefined> {
  const now = Math.floor(Date.now() / 1000)
  const claims = await verifyToken(cookieValue(request, sessionCookie(patient)) ?? undefined, signingKey, 'session', now)
  return claims?.kind === 'session' ? claims : undefined
}

export async function issueSessionCookie(
  claims: Omit<SessionClaims, 'kind'>,
  signingKey: string,
): Promise<string> {
  const token = await issueToken({ kind: 'session', ...claims }, signingKey)
  return serializeAuthCookie(sessionCookie(claims.role === 'patient'), token, { maxAge: 8 * 60 * 60 })
}

export function clearSessionCookie(patient = false): string {
  return `${sessionCookie(patient)}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure`
}
