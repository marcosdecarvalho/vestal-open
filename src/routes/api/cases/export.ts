import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { requireSessionActor } from '../../../server/auth/route-actor'
import { callCaseStore, jsonResponse } from '../../../server/cases/client'

export const Route = createFileRoute('/api/cases/export')({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const verified = await requireSessionActor(request)
        if ('response' in verified) return verified.response
        const url = new URL(request.url)
        const caseId = url.searchParams.get('caseId')?.slice(0, 80) ?? ''
        if (caseId.length === 0) {
          return Response.json({ code: 'case_not_found' }, {
            status: 404,
            headers: { 'Cache-Control': 'no-store' },
          })
        }
        const revisionText = url.searchParams.get('revision')
        const revision = revisionText === null ? undefined : Number(revisionText)
        return jsonResponse(
          await callCaseStore(env, {
            op: 'export',
            actorId: verified.actor.actorId,
            now: new Date().toISOString(),
            caseId,
            renderLocale: url.searchParams.get('renderLocale') === 'en-US' ? 'en-US' : 'pt-BR',
            ...(revision !== undefined && Number.isInteger(revision) ? { revision } : {}),
            ...(url.searchParams.get('reportId') === null
              ? {}
              : { reportId: url.searchParams.get('reportId')!.slice(0, 80) }),
          }),
        )
      },
    },
  },
})
