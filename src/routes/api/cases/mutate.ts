import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { requireSessionActor } from '../../../server/auth/route-actor'
import { callCaseStore, jsonResponse } from '../../../server/cases/client'
import type { MutationRequest, MutationType } from '../../../server/cases/types'

const TYPES: readonly MutationType[] = [
  'claim',
  'contact',
  'clarification',
  'forward',
  'review',
  'addTask',
  'message',
]

export const Route = createFileRoute('/api/cases/mutate')({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const verified = await requireSessionActor(request)
        if ('response' in verified) return verified.response
        let body: Record<string, unknown>
        try {
          body = (await request.json()) as Record<string, unknown>
        } catch {
          return Response.json({ code: 'invalid_request' }, {
            status: 400,
            headers: { 'Cache-Control': 'no-store' },
          })
        }
        const type = body.type
        const caseId = body.caseId
        const expectedRevision = body.expectedRevision
        const idempotencyKey = body.idempotencyKey
        if (
          typeof type !== 'string' ||
          !TYPES.includes(type as MutationType) ||
          typeof caseId !== 'string' ||
          caseId.length === 0 ||
          typeof expectedRevision !== 'number' ||
          !Number.isInteger(expectedRevision) ||
          typeof idempotencyKey !== 'string' ||
          idempotencyKey.length === 0 ||
          idempotencyKey.length > 128
        ) {
          return Response.json({ code: 'invalid_request' }, {
            status: 400,
            headers: { 'Cache-Control': 'no-store' },
          })
        }
        const mutation: MutationRequest = {
          type: type as MutationType,
          caseId: caseId.slice(0, 80),
          expectedRevision,
          idempotencyKey,
          targetActorId:
            typeof body.targetActorId === 'string' ? body.targetActorId.slice(0, 80) : undefined,
          body: typeof body.body === 'string' ? body.body.slice(0, 1000) : undefined,
        }
        return jsonResponse(
          await callCaseStore(env, {
            op: 'mutate',
            actorId: verified.actor.actorId,
            now: new Date().toISOString(),
            request: mutation,
          }),
        )
      },
    },
  },
})
