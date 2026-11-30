import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { requireSessionActor } from '../../../server/auth/route-actor'
import { callCaseStore, jsonResponse } from '../../../server/cases/client'
import type { MutationRequest, MutationType } from '../../../server/cases/types'

const text = (value: unknown, limit: number): string | undefined =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim().slice(0, limit) : undefined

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
        const evidenceText = body.expectedEvidenceRevision
        const expectedEvidenceRevision =
          typeof evidenceText === 'number' && Number.isInteger(evidenceText) ? evidenceText : undefined
        const mutation: MutationRequest = {
          type: type as MutationType,
          caseId: caseId.slice(0, 80),
          expectedRevision,
          idempotencyKey,
          targetActorId: text(body.targetActorId, 80),
          body: text(body.body, 1000),
          note: text(body.note, 1000),
          dueDate: text(body.dueDate, 10),
          reason: text(body.reason, 1000),
          itemCodes: Array.isArray(body.itemCodes)
            ? body.itemCodes
                .filter((code): code is string => typeof code === 'string')
                .map((code) => code.slice(0, 80))
            : undefined,
          expectedEvidenceRevision,
          context: text(body.context, 280),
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
