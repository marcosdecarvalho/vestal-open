/** Server-only cookie names and serialization for the site gate and sessions. */

import { readCookieValue } from '../../i18n/locale'

export const GATE_COOKIE = 'vestal_gate'
export const SESSION_COOKIE = 'vestal_session'
export const GATE_MAX_AGE_SECONDS = 60 * 60 * 8
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 8

export interface CookieOptions {
  readonly maxAge: number
  readonly secure?: boolean
}

export function serializeAuthCookie(
  name: string,
  value: string,
  options: CookieOptions,
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${options.maxAge}`,
    'HttpOnly',
    'SameSite=Lax',
  ]
  if (options.secure !== false) parts.push('Secure')
  return parts.join('; ')
}

export function cookieValue(request: Request, name: string): string | null {
  return readCookieValue(request.headers.get('cookie') ?? '', name)
}
