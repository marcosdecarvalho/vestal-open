/** Shared route-level session verification: cookies are never trusted directly. */

import { env } from 'cloudflare:workers'
import { callCaseStore } from '../cases/client'
import { readSessionClaims } from './session'

export interface VerifiedActor {
  readonly actorId: string
  readonly role: 'owner' | 'physician'
  readonly displayName: string
  readonly jurisdictions: readonly string[]
}

export async function requireSessionActor(
  request: Request,
): Promise<{ readonly actor: VerifiedActor } | { readonly response: Response }> {
  const claims = await readSessionClaims(request, env.VESTAL_SESSION_KEY)
  if (claims === undefined || !['owner', 'physician'].includes(claims.role)) {
    return {
      response: Response.json({ code: 'session_required' }, {
        status: 401,
        headers: { 'Cache-Control': 'no-store' },
      }),
    }
  }
  const result = await callCaseStore(env, {
    op: 'session',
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
  const actor = result.body as VerifiedActor
  if (actor.actorId !== claims.actorId || actor.role !== claims.role) {
    return {
      response: Response.json(
        { code: 'session_role_mismatch' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } },
      ),
    }
  }
  return { actor }
}
