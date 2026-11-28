import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { requireSessionActor } from '../../../server/auth/route-actor'
import { callCaseStore, jsonResponse } from '../../../server/cases/client'

export const Route = createFileRoute('/api/messages/inbox')({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const verified = await requireSessionActor(request)
        if ('response' in verified) return verified.response
        return jsonResponse(
          await callCaseStore(env, {
            op: 'inbox',
            actorId: verified.actor.actorId,
            now: new Date().toISOString(),
          }),
        )
      },
    },
  },
})
