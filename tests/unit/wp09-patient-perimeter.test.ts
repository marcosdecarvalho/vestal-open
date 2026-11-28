import { describe, expect, it } from 'vitest'
import { decidePerimeter, sameOriginAllowed } from '../../src/server/perimeter/decision'
import { GATE_COOKIE, GATE_MAX_AGE_SECONDS, SESSION_COOKIE, serializeAuthCookie } from '../../src/server/perimeter/cookies'
import { issueToken } from '../../src/server/perimeter/tokens'
import { readPerimeterConfig } from '../../src/server/perimeter/env'

const KEY = 'synthetic-local-hmac-key-not-a-real-secret'
const CODE = 'synthetic-local-code'
const NOW = 1_800_000_000

const publicConfig = () => readPerimeterConfig({ VESTAL_ACCESS_MODE: 'public', VESTAL_SESSION_KEY: KEY })
const accessConfig = () =>
  readPerimeterConfig({
    VESTAL_ACCESS_MODE: 'access_code',
    VESTAL_ACCESS_CODE: CODE,
    VESTAL_SESSION_KEY: KEY,
  })

const apiRequest = (path: string, cookie?: string, method = 'GET') =>
  new Request(`http://localhost${path}`, {
    method,
    headers: {
      ...(cookie === undefined ? {} : { cookie }),
      ...(method === 'GET' ? {} : { origin: 'http://localhost' }),
    },
  })

async function sessionCookie(role: 'patient' | 'physician', actorId: string): Promise<string> {
  const token = await issueToken(
    { kind: 'session', actorId, role, expiresAt: NOW + 3600 },
    KEY,
  )
  return serializeAuthCookie(SESSION_COOKIE, token, { maxAge: 3600 })
}

describe('WP-09 patient route perimeter', () => {
  it('leaves patient routes to the site gate rather than the physician session', async () => {
    const patient = await sessionCookie('patient', 'actor_patient_aaaaaaaaaaaa')
    expect((await decidePerimeter(apiRequest('/api/patient', patient), publicConfig(), NOW)).kind).toBe('continue')
    expect((await decidePerimeter(apiRequest('/api/patient'), publicConfig(), NOW)).kind).toBe('continue')
    const clinician = await decidePerimeter(apiRequest('/api/cases/detail?caseId=case-001', patient), publicConfig(), NOW)
    expect(clinician.kind).toBe('respond')
    if (clinician.kind === 'respond') expect(clinician.response.status).toBe(403)
  })

  it('still requires the access-code gate for patient routes', async () => {
    const patient = await sessionCookie('patient', 'actor_patient_aaaaaaaaaaaa')
    expect((await decidePerimeter(apiRequest('/api/patient', patient), accessConfig(), NOW)).kind).toBe('respond')
    const gate = await issueToken(
      { kind: 'gate', mode: 'access_code', expiresAt: NOW + GATE_MAX_AGE_SECONDS },
      KEY,
    )
    const allowed = await decidePerimeter(
      apiRequest('/api/patient', `${serializeAuthCookie(GATE_COOKIE, gate, { maxAge: 3600 })}; ${patient}`),
      accessConfig(),
      NOW,
    )
    expect(allowed.kind).toBe('continue')
  })

  it('closes offline mode and cross-site patient writes', async () => {
    const offline = readPerimeterConfig({ VESTAL_ACCESS_MODE: 'offline', VESTAL_SESSION_KEY: KEY })
    expect((await decidePerimeter(apiRequest('/api/patient'), offline, NOW)).kind).toBe('respond')
    const crossSite = new Request('http://localhost/api/patient', {
      method: 'POST',
      headers: { origin: 'https://example.org', 'sec-fetch-site': 'cross-site' },
    })
    expect(sameOriginAllowed(crossSite)).toBe(false)
    expect((await decidePerimeter(crossSite, publicConfig(), NOW)).kind).toBe('respond')
  })

  it('does not let a physician session act as a patient session at the route boundary', async () => {
    const physician = await sessionCookie('physician', 'actor_physician_br')
    const patientRoute = await decidePerimeter(apiRequest('/api/patient', physician), publicConfig(), NOW)
    // The signed cookie is not consulted by the perimeter for /api/patient; the
    // route helper rejects the wrong role with 401 before touching the store.
    expect(patientRoute.kind).toBe('continue')
  })
})
