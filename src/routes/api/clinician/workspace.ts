import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { requireSessionActor } from '../../../server/auth/route-actor'
import { callCaseStore, jsonResponse } from '../../../server/cases/client'
import type { WorkspaceFilters } from '../../../server/cases/types'

function oneOf<T extends string>(value: string | null, allowed: readonly T[]): T | undefined {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : undefined
}

export const Route = createFileRoute('/api/clinician/workspace')({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const verified = await requireSessionActor(request)
        if ('response' in verified) return verified.response
        const params = new URL(request.url).searchParams
        const filters: WorkspaceFilters = {
          search: params.get('search')?.slice(0, 80) ?? undefined,
          status: oneOf(params.get('status'), [
            'new',
            'claimed',
            'awaiting_info',
            'in_review',
            'reviewed',
            'forwarded',
            'all',
          ] as const),
          jurisdiction: oneOf(params.get('jurisdiction'), ['BR', 'US', 'all'] as const),
          fhs7: oneOf(params.get('fhs7'), ['positive', 'indeterminate', 'negative', 'all'] as const),
          bcrat: oneOf(params.get('bcrat'), [
            'not_applicable',
            'eligible_unverified',
            'not_eligible',
            'all',
          ] as const),
          assignedOnly: params.get('assignedOnly') === 'true',
        }
        return jsonResponse(
          await callCaseStore(env, {
            op: 'workspace',
            actorId: verified.actor.actorId,
            now: new Date().toISOString(),
            filters,
          }),
        )
      },
    },
  },
})
