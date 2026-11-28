import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { demoPassphrase } from '../../../server/auth/credentials'
import { issueSessionCookie } from '../../../server/auth/session'
import { callCaseStore, jsonResponse } from '../../../server/cases/client'
import { constantTimeEqual } from '../../../server/perimeter/tokens'

interface SignInBody {
  actorId?: unknown
  passphrase?: unknown
}

export const Route = createFileRoute('/api/auth/signin')({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        let body: SignInBody
        try {
          body = (await request.json()) as SignInBody
        } catch {
          return Response.json({ code: 'invalid_request' }, { status: 400 })
        }
        const actorId = typeof body.actorId === 'string' ? body.actorId.trim() : ''
        const passphrase = typeof body.passphrase === 'string' ? body.passphrase : ''
        const key = env.VESTAL_SESSION_KEY
        if (actorId.length === 0 || passphrase.length === 0 || key === undefined) {
          return Response.json({ code: 'sign_in_unavailable' }, { status: 503 })
        }
        const expected = await demoPassphrase(actorId, key)
        if (!constantTimeEqual(passphrase, expected)) {
          return Response.json({ code: 'invalid_credentials' }, { status: 401 })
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
