import { describe, expect, it } from 'vitest'
import { decidePerimeter, sameOriginAllowed } from '../../src/server/perimeter/decision'
import {
  cookieValue,
  GATE_COOKIE,
  GATE_MAX_AGE_SECONDS,
  SESSION_COOKIE,
  serializeAuthCookie,
} from '../../src/server/perimeter/cookies'
import { readPerimeterConfig, resolveAccessMode } from '../../src/server/perimeter/env'
import {
  constantTimeEqual,
  issueToken,
  verifyToken,
} from '../../src/server/perimeter/tokens'
import { safeNext } from '../../src/server/perimeter/pages'

const KEY = 'synthetic-local-hmac-key-not-a-real-secret'
const CODE = 'synthetic-local-code'

function config(overrides: Partial<ReturnType<typeof readPerimeterConfig>> = {}) {
  return {
    mode: 'access_code' as const,
    code: CODE,
    signingKey: KEY,
    ...overrides,
  }
}

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`http://localhost${path}`, init)
}

const documentRequest = (path: string, headers: HeadersInit = {}) =>
  request(path, { headers: { accept: 'text/html', ...headers } })

const assetRequest = (path = '/assets/index.js') =>
  request(path, { headers: { accept: '*/*' } })

async function gateCookie(now: number): Promise<string> {
  return issueToken(
    { kind: 'gate', mode: 'access_code', expiresAt: now + GATE_MAX_AGE_SECONDS },
    KEY,
  )
}

async function sessionCookie(
  role: 'owner' | 'physician' | 'patient' | 'visitor',
  now: number,
  key = KEY,
): Promise<string> {
  return issueToken(
    { kind: 'session', actorId: `actor_${role}`, role, expiresAt: now + 3600 },
    key,
  )
}

const NOW = 1_800_000_000

describe('WP-08 Worker request perimeter', () => {
  describe('bindings and tokens', () => {
    it('closes missing, blank and unknown modes', () => {
      expect(resolveAccessMode({})).toBe('offline')
      expect(resolveAccessMode({ VESTAL_ACCESS_MODE: '   ' })).toBe('offline')
      expect(resolveAccessMode({ VESTAL_ACCESS_MODE: 'admin' })).toBe('offline')
      expect(resolveAccessMode({ VESTAL_ACCESS_MODE: 'public' })).toBe('public')
      expect(resolveAccessMode({ VESTAL_ACCESS_MODE: 'access_code' })).toBe('access_code')
      expect(resolveAccessMode({ VESTAL_ACCESS_MODE: 'offline' })).toBe('offline')
    })

    it('requires both a code verifier and signing key to open access-code mode', () => {
      expect(readPerimeterConfig({})).toEqual({ mode: 'offline', code: undefined, signingKey: undefined })
      expect(
        readPerimeterConfig({ VESTAL_ACCESS_MODE: 'access_code', VESTAL_ACCESS_CODE: CODE }),
      ).toMatchObject({ code: CODE, signingKey: undefined })
    })

    it('verifies signed gate and session tokens and rejects tampering, expiry and wrong kind', async () => {
      const gate = await gateCookie(NOW)
      const session = await sessionCookie('physician', NOW)
      expect((await verifyToken(gate, KEY, 'gate', NOW))?.kind).toBe('gate')
      expect((await verifyToken(session, KEY, 'session', NOW))?.kind).toBe('session')
      expect(await verifyToken(session, KEY, 'gate', NOW)).toBeUndefined()
      expect(await verifyToken(gate, KEY, 'session', NOW)).toBeUndefined()
      expect(await verifyToken(gate, 'rotated-key', 'gate', NOW)).toBeUndefined()
      expect(await verifyToken(`${gate}x`, KEY, 'gate', NOW)).toBeUndefined()
      expect(await verifyToken('not-a-token', KEY, 'gate', NOW)).toBeUndefined()
      const expired = await issueToken(
        { kind: 'gate', mode: 'access_code', expiresAt: NOW - 1 },
        KEY,
      )
      expect(await verifyToken(expired, KEY, 'gate', NOW)).toBeUndefined()
      expect(constantTimeEqual(CODE, CODE)).toBe(true)
      expect(constantTimeEqual(CODE, `${CODE}x`)).toBe(false)
    })

    it('serializes HttpOnly, Secure, SameSite=Lax cookies', () => {
      const cookie = serializeAuthCookie(GATE_COOKIE, 'value', { maxAge: 123 })
      expect(cookie).toContain('vestal_gate=value')
      expect(cookie).toContain('Max-Age=123')
      expect(cookie).toContain('HttpOnly')
      expect(cookie).toContain('Secure')
      expect(cookie).toContain('SameSite=Lax')
      const parsed = cookieValue(
        request('/', { headers: { cookie: `vestal_locale=en-US; ${cookie}` } }),
        GATE_COOKIE,
      )
      expect(parsed).toBe('value')
    })
  })

  describe('offline mode', () => {
    it('returns a blank no-store document and denies assets, APIs and cookie-bearing requests', async () => {
      const offline = config({ mode: 'offline' })
      const document = await decidePerimeter(documentRequest('/experience'), offline, NOW)
      expect(document.kind).toBe('respond')
      if (document.kind !== 'respond') throw new Error('unreachable')
      expect(document.response.status).toBe(200)
      expect(document.response.headers.get('cache-control')).toBe('no-store')
      expect(await document.response.text()).not.toContain('<script')

      for (const target of [assetRequest(), request('/api/health'), request('/_serverFn/x')]) {
        const decision = await decidePerimeter(target, offline, NOW)
        expect(decision.kind).toBe('respond')
        if (decision.kind !== 'respond') throw new Error('unreachable')
        expect(decision.response.status).toBe(404)
        expect(decision.response.headers.get('cache-control')).toBe('no-store')
      }

      const withCookies = documentRequest('/', {
        cookie: `${GATE_COOKIE}=${await gateCookie(NOW)}; ${SESSION_COOKIE}=${await sessionCookie('physician', NOW)}`,
      })
      expect((await decidePerimeter(withCookies, offline, NOW)).kind).toBe('respond')
    })
  })

  describe('public mode', () => {
    it('allows landing, patient demo, health and assets but still gates clinician APIs', async () => {
      const publicConfig = config({ mode: 'public' })
      for (const path of ['/', '/experience', '/api/health', '/assets/index.js']) {
        expect((await decidePerimeter(documentRequest(path), publicConfig, NOW)).kind).toBe('continue')
      }
      expect((await decidePerimeter(assetRequest(), publicConfig, NOW)).kind).toBe('continue')

      const protectedPath = '/api/cases/case_001'
      const denied = await decidePerimeter(documentRequest(protectedPath), publicConfig, NOW)
      expect(denied.kind).toBe('respond')
      if (denied.kind !== 'respond') throw new Error('unreachable')
      expect(denied.response.status).toBe(403)

      const allowed = documentRequest(protectedPath, {
        cookie: `${SESSION_COOKIE}=${await sessionCookie('physician', NOW)}`,
      })
      expect((await decidePerimeter(allowed, publicConfig, NOW)).kind).toBe('continue')
    })

    it('rejects cross-site state changes before credentials are considered', async () => {
      const publicConfig = config({ mode: 'public' })
      expect(sameOriginAllowed(request('/', { method: 'GET' }))).toBe(true)
      expect(
        sameOriginAllowed(
          request('/', { method: 'POST', headers: { origin: 'http://localhost' } }),
        ),
      ).toBe(true)
      expect(
        sameOriginAllowed(
          request('/', { method: 'POST', headers: { origin: 'https://attacker.example' } }),
        ),
      ).toBe(false)
      expect(
        sameOriginAllowed(
          request('/', {
            method: 'POST',
            headers: { origin: 'http://localhost', 'sec-fetch-site': 'cross-site' },
          }),
        ),
      ).toBe(false)
      const decision = await decidePerimeter(
        request('/', { method: 'POST', headers: { origin: 'https://attacker.example' } }),
        publicConfig,
        NOW,
      )
      expect(decision.kind).toBe('respond')
    })
  })

  describe('access-code mode', () => {
    it('closes when runtime credentials are absent even if mode says access_code', async () => {
      const closed = config({ code: undefined, signingKey: undefined })
      const decision = await decidePerimeter(documentRequest('/'), closed, NOW)
      expect(decision.kind).toBe('respond')
      if (decision.kind !== 'respond') throw new Error('unreachable')
      expect(await decision.response.text()).not.toContain('<form')
    })

    it('serves a minimal bilingual code entry page without application assets', async () => {
      for (const locale of ['pt-BR', 'en-US'] as const) {
        const decision = await decidePerimeter(
          documentRequest('/clinician', {
            cookie: `vestal_locale=${encodeURIComponent(locale)}`,
          }),
          config(),
          NOW,
        )
        expect(decision.kind).toBe('respond')
        if (decision.kind !== 'respond') throw new Error('unreachable')
        const html = await decision.response.text()
        expect(html).toContain(`lang="${locale}"`)
        expect(html).toContain('action="/gate/code"')
        expect(html).toContain('value="/clinician"')
        expect(html).not.toContain('/assets/')
        expect(html).not.toContain('<script')
        expect(decision.response.headers.get('cache-control')).toBe('no-store')
      }
    })

    it('denies assets and APIs until a valid gate cookie is presented', async () => {
      const open = config()
      const asset = await decidePerimeter(assetRequest(), open, NOW)
      expect(asset.kind).toBe('respond')
      if (asset.kind !== 'respond') throw new Error('unreachable')
      expect(asset.response.status).toBe(404)

      const api = await decidePerimeter(request('/api/health'), open, NOW)
      expect(api.kind).toBe('respond')

      const withGate = request('/assets/index.js', {
        headers: { cookie: `${GATE_COOKIE}=${await gateCookie(NOW)}`, accept: '*/*' },
      })
      expect((await decidePerimeter(withGate, open, NOW)).kind).toBe('continue')
    })

    it('verifies the posted code server-side and issues a signed expiring gate cookie', async () => {
      const open = config()
      const valid = await decidePerimeter(
        request('/gate/code', {
          method: 'POST',
          headers: {
            origin: 'http://localhost',
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({ code: CODE, next: '/experience' }).toString(),
        }),
        open,
        NOW,
      )
      expect(valid.kind).toBe('respond')
      if (valid.kind !== 'respond') throw new Error('unreachable')
      expect(valid.response.status).toBe(303)
      expect(valid.response.headers.get('location')).toBe('/experience')
      const setCookie = valid.response.headers.get('set-cookie') ?? ''
      expect(setCookie).toContain('HttpOnly')
      expect(setCookie).toContain('Secure')
      expect(setCookie).toContain('SameSite=Lax')
      const token = setCookie.match(/vestal_gate=([^;]+)/)?.[1] ?? ''
      expect(
        (await verifyToken(decodeURIComponent(token), KEY, 'gate', NOW))?.kind,
      ).toBe('gate')

      const invalid = await decidePerimeter(
        request('/gate/code', {
          method: 'POST',
          headers: {
            origin: 'http://localhost',
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({ code: 'wrong', next: '/experience' }).toString(),
        }),
        open,
        NOW,
      )
      expect(invalid.kind).toBe('respond')
      if (invalid.kind !== 'respond') throw new Error('unreachable')
      expect(invalid.response.status).toBe(200)
      expect(invalid.response.headers.get('set-cookie')).toBeNull()
      expect(await invalid.response.text()).toContain('role="alert"')

      expect(safeNext('//attacker.example/path')).toBe('/')
      expect(safeNext('/\\attacker.example/path')).toBe('/')
      expect(safeNext('/%5Cattacker.example')).toBe('/')
      expect(safeNext('/experience')).toBe('/experience')
    })

    it('rejects expired, forged and rotated gate cookies', async () => {
      const open = config()
      const expired = await issueToken(
        { kind: 'gate', mode: 'access_code', expiresAt: NOW - 1 },
        KEY,
      )
      const forged = await issueToken(
        { kind: 'gate', mode: 'access_code', expiresAt: NOW + 3600 },
        'other-key',
      )
      for (const token of [expired, forged]) {
        const decision = await decidePerimeter(
          documentRequest('/', { cookie: `${GATE_COOKIE}=${token}` }),
          open,
          NOW,
        )
        expect(decision.kind).toBe('respond')
      }
      const rotated = config({ signingKey: 'rotated-key' })
      const beforeRotation = documentRequest('/', { cookie: `${GATE_COOKIE}=${await gateCookie(NOW)}` })
      expect((await decidePerimeter(beforeRotation, rotated, NOW)).kind).toBe('respond')
    })

    it('never lets the site gate grant physician access', async () => {
      const open = config()
      const gate = await gateCookie(NOW)
      const protectedPath = '/api/cases/case_001'
      const denied = await decidePerimeter(
        documentRequest(protectedPath, { cookie: `${GATE_COOKIE}=${gate}` }),
        open,
        NOW,
      )
      expect(denied.kind).toBe('respond')
      if (denied.kind !== 'respond') throw new Error('unreachable')
      expect(denied.response.status).toBe(403)

      for (const role of ['owner', 'physician'] as const) {
        const allowed = await decidePerimeter(
          documentRequest(protectedPath, {
            cookie: `${GATE_COOKIE}=${gate}; ${SESSION_COOKIE}=${await sessionCookie(role, NOW)}`,
          }),
          open,
          NOW,
        )
        expect(allowed.kind).toBe('continue')
      }
      for (const role of ['patient', 'visitor'] as const) {
        const deniedRole = await decidePerimeter(
          documentRequest(protectedPath, {
            cookie: `${GATE_COOKIE}=${gate}; ${SESSION_COOKIE}=${await sessionCookie(role, NOW)}`,
          }),
          open,
          NOW,
        )
        expect(deniedRole.kind).toBe('respond')
      }
    })
  })
})
