import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { demoPassphrase, JURY_PHYSICIAN_ACTOR_ID, OWNER_ACTOR_ID } from '../../../server/auth/credentials'
import { juryScope } from '../../../server/cases/jury-scope'
import { issueSessionCookie } from '../../../server/auth/session'
import { callCaseStore, jsonResponse } from '../../../server/cases/client'
import { constantTimeEqual } from '../../../server/perimeter/tokens'

interface SignInBody {
  actorId?: unknown
  passphrase?: unknown
  demo?: unknown
}

export const Route = createFileRoute('/api/auth/signin')({
  server: {
    handlers: {
      GET: () => Response.json({ demo: juryScope() !== undefined }, { headers: { 'Cache-Control': 'no-store' } }),
      POST: async ({ request }: { request: Request }) => {
        let body: SignInBody
        try {
          body = (await request.json()) as SignInBody
        } catch {
          return Response.json({ code: 'invalid_request' }, { status: 400 })
        }
        if (typeof body !== 'object' || body === null) {
          return Response.json({ code: 'invalid_request' }, { status: 400 })
        }
        const key = env.VESTAL_SESSION_KEY
        if (!key) return Response.json({ code: 'sign_in_unavailable' }, { status: 503 })
        const demo = body.demo === true
        const actorId = demo ? JURY_PHYSICIAN_ACTOR_ID : typeof body.actorId === 'string' ? body.actorId.trim() : ''
        if (demo) {
          if (juryScope() === undefined) return Response.json({ code: 'sign_in_unavailable' }, { status: 503 })
          const seeded = await callCaseStore(env, { op: 'seed', actorId: OWNER_ACTOR_ID, now: new Date().toISOString(), jury: true })
          if (seeded.status !== 200) return jsonResponse(seeded)
        } else {
          const passphrase = typeof body.passphrase === 'string' ? body.passphrase : ''
          if (!actorId || !passphrase) return Response.json({ code: 'sign_in_unavailable' }, { status: 503 })
          if (!constantTimeEqual(passphrase, await demoPassphrase(actorId, key))) {
            return Response.json({ code: 'invalid_credentials' }, { status: 401 })
          }
        }
        const verified = await callCaseStore(env, {
          op: 'session',
          actorId,
          now: new Date().toISOString(),
        })
        if (verified.status !== 200) return jsonResponse(verified)
        const actor = verified.body as { actorId: string; role: 'owner' | 'physician' }
        const cookie = await issueSessionCookie(
          {
            actorId: actor.actorId,
            role: actor.role,
            expiresAt: Math.floor(Date.now() / 1000) + 8 * 60 * 60,
          },
          key,
        )
        return Response.json(actor, {
          status: 200,
          headers: { 'Set-Cookie': cookie, 'Cache-Control': 'no-store' },
        })
      },
    },
  },
})
