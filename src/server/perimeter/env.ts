/**
 * Server-only deployment mode and credential inspection.
 *
 * Nothing here is available to client bundles. A missing, blank or unknown
 * mode is closed: the Worker behaves as if it were offline. Local preview must
 * state its mode explicitly in the ignored `.dev.vars` file; the committed
 * Wrangler default is also closed.
 */

export type AccessMode = 'public' | 'access_code' | 'offline'

export interface PerimeterBindings {
  readonly VESTAL_ACCESS_MODE?: string
  readonly VESTAL_ACCESS_CODE?: string
  readonly VESTAL_SESSION_KEY?: string
}

export interface PerimeterConfig {
  readonly mode: AccessMode
  readonly code: string | undefined
  readonly signingKey: string | undefined
}

const MODES: readonly string[] = ['public', 'access_code', 'offline']

export function resolveAccessMode(bindings: PerimeterBindings): AccessMode {
  const value = bindings.VESTAL_ACCESS_MODE?.trim()
  return MODES.includes(value ?? '') ? (value as AccessMode) : 'offline'
}

/** Credentials are read from runtime bindings only, never from source or URLs. */
export function readPerimeterConfig(bindings: PerimeterBindings): PerimeterConfig {
  const code = bindings.VESTAL_ACCESS_CODE?.trim()
  const signingKey = bindings.VESTAL_SESSION_KEY?.trim()
  return {
    mode: resolveAccessMode(bindings),
    code: code !== undefined && code.length > 0 ? code : undefined,
    signingKey: signingKey !== undefined && signingKey.length > 0 ? signingKey : undefined,
  }
}

/** Access-code mode needs both a verifier and a signing key before it can open. */
export function canOpenAccessCode(config: PerimeterConfig): boolean {
  return config.code !== undefined && config.signingKey !== undefined
}
