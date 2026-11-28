/**
 * Pure request-perimeter decisions. The Cloudflare Worker entry calls this
 * before TanStack Start, routing or asset delivery, so `run_worker_first` is
 * required for the asset path to be covered.
 */

import { canOpenAccessCode, type PerimeterConfig } from './env'
import {
  cookieValue,
  GATE_COOKIE,
  GATE_MAX_AGE_SECONDS,
  SESSION_COOKIE,
  serializeAuthCookie,
} from './cookies'
import {
  blankPage,
  codeEntryPage,
  deniedResponse,
  forbiddenResponse,
  localeFromCookie,
  safeNext,
} from './pages'
import {
  constantTimeEqual,
  issueToken,
  verifyToken,
  type GateClaims,
  type SessionClaims,
} from './tokens'

export type PerimeterDecision =
  | { readonly kind: 'continue' }
  | { readonly kind: 'respond'; readonly response: Response }

const MAX_CODE_BODY_BYTES = 4096
const MAX_CODE_LENGTH = 128

const PHYSICIAN_PATH_PREFIXES = [
  '/api/clinician/',
  '/api/cases/',
  '/api/messages/',
  '/api/provision',
  '/api/auth/signout',
] as const

const STATE_CHANGING_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'] as const

const isStateChanging = (method: string): boolean =>
  (STATE_CHANGING_METHODS as readonly string[]).includes(method.toUpperCase())

const isDocumentRequest = (request: Request, path: string): boolean => {
  if (path.startsWith('/api/') || path.startsWith('/_serverFn/') || path.startsWith('/gate/')) {
    return false
  }
  const accept = request.headers.get('accept') ?? ''
  return accept.includes('text/html') || (!path.includes('.') && request.method === 'GET')
}

/** Reject cross-site writes before any credential is considered. */
export function sameOriginAllowed(request: Request): boolean {
  if (!isStateChanging(request.method)) return true
  const origin = request.headers.get('origin')
  if (origin === null || origin !== new URL(request.url).origin) return false
  return request.headers.get('sec-fetch-site') !== 'cross-site'
}

const offlineDecision = (request: Request, path: string): PerimeterDecision => ({
  kind: 'respond',
  response: isDocumentRequest(request, path) ? blankPage() : deniedResponse(),
})

async function gateClaims(
  request: Request,
  config: PerimeterConfig,
  nowSeconds: number,
): Promise<GateClaims | undefined> {
  const claims = await verifyToken(
    cookieValue(request, GATE_COOKIE) ?? undefined,
    config.signingKey,
    'gate',
    nowSeconds,
  )
  return claims?.kind === 'gate' ? claims : undefined
}

async function sessionClaims(
  request: Request,
  config: PerimeterConfig,
  nowSeconds: number,
): Promise<SessionClaims | undefined> {
  const claims = await verifyToken(
    cookieValue(request, SESSION_COOKIE) ?? undefined,
    config.signingKey,
    'session',
    nowSeconds,
  )
  return claims?.kind === 'session' ? claims : undefined
}

async function handleCodeSubmission(
  request: Request,
  config: PerimeterConfig,
  nowSeconds: number,
): Promise<PerimeterDecision> {
  const declaredLength = Number(request.headers.get('content-length') ?? '0')
  if (!Number.isFinite(declaredLength) || declaredLength > MAX_CODE_BODY_BYTES) {
    return { kind: 'respond', response: forbiddenResponse() }
  }
  const body = await request.text()
  if (body.length > MAX_CODE_BODY_BYTES) {
    return { kind: 'respond', response: forbiddenResponse() }
  }
  let fields: URLSearchParams
  try {
    fields = new URLSearchParams(body)
  } catch {
    return { kind: 'respond', response: forbiddenResponse() }
  }
  const code = fields.get('code') ?? ''
  const next = safeNext(fields.get('next') ?? undefined)
  const locale = localeFromCookie(request.headers.get('cookie'))
  if (
    config.code === undefined ||
    config.signingKey === undefined ||
    code.length === 0 ||
    code.length > MAX_CODE_LENGTH ||
    !constantTimeEqual(code, config.code)
  ) {
    return { kind: 'respond', response: codeEntryPage(locale, next, true) }
  }
  const token = await issueToken(
    { kind: 'gate', mode: 'access_code', expiresAt: nowSeconds + GATE_MAX_AGE_SECONDS },
    config.signingKey,
  )
  return {
    kind: 'respond',
    response: new Response(null, {
      status: 303,
      headers: {
        Location: next,
        'Set-Cookie': serializeAuthCookie(GATE_COOKIE, token, {
          maxAge: GATE_MAX_AGE_SECONDS,
        }),
        'Cache-Control': 'no-store',
      },
    }),
  }
}

/**
 * Decide whether the Start handler may see this request. Health responses are
 * deliberately passed through unchanged wherever the perimeter permits them.
 */
export async function decidePerimeter(
  request: Request,
  config: PerimeterConfig,
  nowSeconds: number,
): Promise<PerimeterDecision> {
  const url = new URL(request.url)
  const path = url.pathname

  if (!sameOriginAllowed(request)) {
    return { kind: 'respond', response: forbiddenResponse() }
  }
  if (config.mode === 'offline') return offlineDecision(request, path)
  if (config.mode === 'access_code' && !canOpenAccessCode(config)) {
    return offlineDecision(request, path)
  }

  if (config.mode === 'access_code') {
    if (path === '/gate/code') {
      return request.method.toUpperCase() === 'POST'
        ? handleCodeSubmission(request, config, nowSeconds)
        : {
            kind: 'respond',
            response: codeEntryPage(
              localeFromCookie(request.headers.get('cookie')),
              safeNext(url.searchParams.get('next') ?? undefined),
              false,
            ),
          }
    }
    const gate = await gateClaims(request, config, nowSeconds)
    if (gate === undefined || gate.mode !== 'access_code') {
      return {
        kind: 'respond',
        response: isDocumentRequest(request, path)
          ? codeEntryPage(localeFromCookie(request.headers.get('cookie')), `${path}${url.search}`, false)
          : deniedResponse(),
      }
    }
  } else if (path === '/gate/code') {
    return { kind: 'respond', response: deniedResponse() }
  }

  const needsPhysician = PHYSICIAN_PATH_PREFIXES.some((prefix) => path.startsWith(prefix))
  if (needsPhysician) {
    const session = await sessionClaims(request, config, nowSeconds)
    if (session === undefined || !['owner', 'physician'].includes(session.role)) {
      return { kind: 'respond', response: forbiddenResponse() }
    }
  }
  return { kind: 'continue' }
}
