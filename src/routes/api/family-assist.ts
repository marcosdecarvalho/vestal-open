/**
 * Same-origin family-history assistance capability.
 *
 * The route is fixture-only: it never resolves a live provider, accepts only
 * screened synthetic text and returns a typed, versioned proposal bundle.
 * Enabling requires an explicit server-side `VESTAL_AI_ENABLED=fixture`; an
 * unset or unknown value is closed.
 */

import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { isLocale } from '../../i18n/locale'
import type { InterfaceLocale } from '../../domain/assessment'
import type { AssessmentId, PersonId } from '../../domain/assessment'
import {
  INTAKE_ASSIST_MODE,
  resolveIntakeAssist,
} from '../../server/ai/intake-proposals'

const MAX_BODY_BYTES = 20_000
const ASSESSMENT_PATTERN = /^asm_[A-Za-z0-9_-]{4,64}$/
const PERSON_PATTERN = /^person_[A-Za-z0-9_-]{4,64}$/
const KEY_PATTERN = /^[A-Za-z0-9_-]{8,64}$/
const noStore = { 'Cache-Control': 'no-store' } as const

const badRequest = (): Response =>
  Response.json({ status: 'unavailable', code: 'INVALID_REQUEST' }, { status: 400, headers: noStore })

async function readBody(request: Request): Promise<Record<string, unknown> | undefined> {
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (!Number.isFinite(declared) || declared > MAX_BODY_BYTES) return undefined
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) return undefined
  try {
    const value: unknown = JSON.parse(text)
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

export const Route = createFileRoute('/api/family-assist')({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }): Promise<Response> => {
        if (env.VESTAL_AI_ENABLED !== INTAKE_ASSIST_MODE) {
          return Response.json(
            { status: 'unavailable', code: 'AI_CAPABILITY_DISABLED' },
            { headers: noStore },
          )
        }
        const body = await readBody(request)
        if (body === undefined) return badRequest()
        const assessmentId = body.assessmentId
        const probandId = body.probandId
        const proposalKey = body.proposalKey
        const story = body.story
        if (
          typeof assessmentId !== 'string' ||
          !ASSESSMENT_PATTERN.test(assessmentId) ||
          typeof probandId !== 'string' ||
          !PERSON_PATTERN.test(probandId) ||
          typeof proposalKey !== 'string' ||
          !KEY_PATTERN.test(proposalKey) ||
          typeof story !== 'string' ||
          !isLocale(body.locale) ||
          (body.mode !== undefined && body.mode !== 'unavailable' && body.mode !== INTAKE_ASSIST_MODE)
        ) {
          return badRequest()
        }
        const result = resolveIntakeAssist({
          assessmentId: assessmentId as AssessmentId,
          probandId: probandId as PersonId,
          locale: body.locale as InterfaceLocale,
          story,
          proposalKey,
          mode: body.mode === 'unavailable' ? 'unavailable' : INTAKE_ASSIST_MODE,
        })
        return Response.json(result, { headers: noStore })
      },
    },
  },
})
