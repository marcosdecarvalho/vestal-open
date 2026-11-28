import { createFileRoute } from '@tanstack/react-router'
import { requireSessionActor } from '../../../server/auth/route-actor'

export const Route = createFileRoute('/api/clinician/session')({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const verified = await requireSessionActor(request)
        if ('response' in verified) return verified.response
        return Response.json(verified.actor, {
          headers: { 'Cache-Control': 'no-store' },
        })
      },
    },
  },
})
