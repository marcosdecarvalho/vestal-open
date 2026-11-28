import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { demoPassphrase } from '../../server/auth/credentials'
import { requireSessionActor } from '../../server/auth/route-actor'
import { callCaseStore, jsonResponse } from '../../server/cases/client'

export const Route = createFileRoute('/api/provision')({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const verified = await requireSessionActor(request)
        if ('response' in verified) return verified.response
        if (verified.actor.role !== 'owner') {
          return Response.json(
            { code: 'owner_required' },
            { status: 403, headers: { 'Cache-Control': 'no-store' } },
          )
        }
        let includeCredentials = false
        try {
          const body = (await request.json()) as { includeCredentials?: unknown }
          includeCredentials = body.includeCredentials === true
        } catch {
          // An empty body is valid; only an explicit true requests credentials.
        }
        const result = await callCaseStore(env, {
          op: 'seed',
          actorId: verified.actor.actorId,
          now: new Date().toISOString(),
        })
        if (result.status !== 200 || !includeCredentials || env.VESTAL_SESSION_KEY === undefined) {
          return jsonResponse(result)
        }
        const physicians = (result.body as { physicians: { actorId: string }[] }).physicians
        const credentials = await Promise.all(
          physicians.map(async (physician) => ({
            actorId: physician.actorId,
            passphrase: await demoPassphrase(physician.actorId, env.VESTAL_SESSION_KEY as string),
          })),
        )
        return Response.json(
          { ...(result.body as Record<string, unknown>), credentials },
          { status: result.status, headers: { 'Cache-Control': 'no-store' } },
        )
      },
    },
  },
})
