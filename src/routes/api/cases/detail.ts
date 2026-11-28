import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { requireSessionActor } from '../../../server/auth/route-actor'
import { callCaseStore, jsonResponse } from '../../../server/cases/client'

export const Route = createFileRoute('/api/cases/detail')({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const verified = await requireSessionActor(request)
        if ('response' in verified) return verified.response
        const caseId = new URL(request.url).searchParams.get('caseId')?.slice(0, 80) ?? ''
        if (caseId.length === 0) {
          return Response.json({ code: 'case_not_found' }, {
            status: 404,
            headers: { 'Cache-Control': 'no-store' },
          })
        }
        return jsonResponse(
          await callCaseStore(env, {
            op: 'detail',
            actorId: verified.actor.actorId,
            now: new Date().toISOString(),
            caseId,
          }),
        )
      },
    },
  },
})
