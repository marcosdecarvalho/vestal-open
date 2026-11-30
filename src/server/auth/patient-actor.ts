/** Route-level verification for browser-scoped synthetic patient sessions. */

import { env } from 'cloudflare:workers'
import { callCaseStore } from '../cases/client'
import { isPatientActorId } from '../assessment/saved'
import { readSessionClaims } from './session'

export interface VerifiedPatient {
  readonly actorId: string
  readonly role: 'patient'
  readonly alias: string
  readonly locale: 'pt-BR' | 'en-US'
}

const denied = (code: string, status: number): Response =>
  Response.json({ code }, { status, headers: { 'Cache-Control': 'no-store' } })

/**
 * The signed cookie grants a patient role claim; the case store re-verifies
 * that the identity is still active. No clinician route accepts this actor.
 */
export async function requirePatientActor(
  request: Request,
): Promise<{ readonly patient: VerifiedPatient } | { readonly response: Response }> {
  const claims = await readSessionClaims(request, env.VESTAL_SESSION_KEY, true)
  if (claims === undefined || claims.role !== 'patient' || !isPatientActorId(claims.actorId)) {
    return { response: denied('session_required', 401) }
  }
  const result = await callCaseStore(env, {
    op: 'patientLoad',
    actorId: claims.actorId,
    now: new Date().toISOString(),
  })
  if (result.status !== 200) {
    return {
      response: Response.json(result.body, {
        status: result.status,
        headers: { 'Cache-Control': 'no-store' },
      }),
    }
  }
  const patient = (result.body as { actor?: VerifiedPatient }).actor
  if (patient === undefined || patient.actorId !== claims.actorId || patient.role !== 'patient') {
    return { response: denied('session_role_mismatch', 403) }
  }
  return { patient }
}
