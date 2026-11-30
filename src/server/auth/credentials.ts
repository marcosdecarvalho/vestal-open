/** Server-only derivation of local synthetic demo credentials. */

const encoder = new TextEncoder()

export const JURY_PHYSICIAN_ACTOR_ID = 'actor_physician_jury'
export const OWNER_ACTOR_ID = 'actor_owner_vestal'
export const PHYSICIAN_BR_ACTOR_ID = 'actor_physician_br'
export const PHYSICIAN_BR2_ACTOR_ID = 'actor_physician_br2'
export const PHYSICIAN_US_ACTOR_ID = 'actor_physician_us'
export const PHYSICIAN_INACTIVE_ACTOR_ID = 'actor_physician_inactive'

async function digest(value: string, key: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(value)))
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Local demo passphrases are derived from the runtime HMAC key. Nothing is
 * stored in source, shipped to the client, placed in a URL or logged. Work
 * replaces this with its own operator-managed credential store when hosting.
 */
export async function demoPassphrase(actorId: string, signingKey: string): Promise<string> {
  return (await digest(`vestal-demo-signin:${actorId}`, signingKey)).slice(0, 16)
}
