/**
 * Signed, expiring gate and session tokens. HMAC-SHA256 uses a server-only
 * runtime binding; no secret, actor id or code is placed in a URL or log.
 */

const encoder = new TextEncoder()

export type TokenKind = 'gate' | 'session'

export interface GateClaims {
  readonly kind: 'gate'
  readonly mode: 'access_code'
  readonly expiresAt: number
}

export interface SessionClaims {
  readonly kind: 'session'
  readonly actorId: string
  readonly role: 'owner' | 'physician' | 'patient' | 'visitor'
  readonly expiresAt: number
}

export type TokenClaims = GateClaims | SessionClaims

function base64UrlEncode(input: string): string {
  const bytes = encoder.encode(input)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlDecode(input: string): string | undefined {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return undefined
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=')
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}

/** Length-independent comparison that does not short-circuit on content. */
export function constantTimeEqual(left: string, right: string): boolean {
  const leftBytes = encoder.encode(left)
  const rightBytes = encoder.encode(right)
  let difference = leftBytes.length ^ rightBytes.length
  const length = Math.max(leftBytes.length, rightBytes.length)
  for (let index = 0; index < length; index += 1) {
    difference |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0)
  }
  return difference === 0
}

async function hmac(value: string, key: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(value))
  const bytes = new Uint8Array(signature)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function issueToken(claims: TokenClaims, key: string): Promise<string> {
  const payload = base64UrlEncode(JSON.stringify(claims))
  return `${payload}.${await hmac(payload, key)}`
}

function isClaims(value: unknown, kind: TokenKind): value is TokenClaims {
  if (typeof value !== 'object' || value === null) return false
  const claims = value as Record<string, unknown>
  if (claims.kind !== kind || typeof claims.expiresAt !== 'number' || !Number.isFinite(claims.expiresAt)) {
    return false
  }
  if (kind === 'gate') return claims.mode === 'access_code'
  return (
    typeof claims.actorId === 'string' &&
    claims.actorId.length > 0 &&
    ['owner', 'physician', 'patient', 'visitor'].includes(String(claims.role))
  )
}

export async function verifyToken(
  token: string | undefined,
  key: string | undefined,
  kind: TokenKind,
  nowSeconds: number,
): Promise<TokenClaims | undefined> {
  if (token === undefined || key === undefined || key.length === 0) return undefined
  const separator = token.indexOf('.')
  if (separator <= 0 || token.indexOf('.', separator + 1) !== -1) return undefined
  const payload = token.slice(0, separator)
  const signature = token.slice(separator + 1)
  if (!(await constantTimeEqual(await hmac(payload, key), signature))) return undefined
  const decoded = base64UrlDecode(payload)
  if (decoded === undefined) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(decoded)
  } catch {
    return undefined
  }
  if (!isClaims(parsed, kind) || parsed.expiresAt <= nowSeconds) return undefined
  return parsed
}
