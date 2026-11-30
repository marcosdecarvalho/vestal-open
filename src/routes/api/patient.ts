/**
 * Patient perimeter.
 *
 * The site gate still applies upstream; a patient session is deliberately
 * independent of it and of the clinician session. All identity, ownership,
 * revision and case identifiers are established here or in the case store:
 * no client-supplied actor id, role or claim is ever forwarded as authority.
 */

import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { isPatientActorId, patientActorId } from '../../server/assessment/saved'
import { requirePatientActor } from '../../server/auth/patient-actor'
import { clearSessionCookie, issueSessionCookie, readSessionClaims } from '../../server/auth/session'
import { callCaseStore, jsonResponse } from '../../server/cases/client'
import {
  buildPatientShareMessage,
  buildPatientSubmitMessage,
} from '../../server/cases/requests'
import {
  LOCALE_COOKIE,
  readCookieValue,
  resolveLocale,
} from '../../i18n/locale'

const MAX_BODY_BYTES = 1_000_000
const KEY_PATTERN = /^[A-Za-z0-9_-]{8,64}$/

const noStore = { 'Cache-Control': 'no-store' } as const

const badRequest = (code = 'invalid_request'): Response =>
  Response.json({ code }, { status: 400, headers: noStore })

function newKey(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 32)
}

function validKey(value: unknown): value is string {
  return typeof value === 'string' && KEY_PATTERN.test(value)
}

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

async function currentPatient(request: Request): Promise<string | undefined> {
  const key = env.VESTAL_SESSION_KEY
  if (key === undefined) return undefined
  const claims = await readSessionClaims(request, key, true)
  if (claims === undefined || claims.role !== 'patient' || !isPatientActorId(claims.actorId)) {
    return undefined
  }
  const result = await callCaseStore(env, {
    op: 'patientLoad',
    actorId: claims.actorId,
    now: new Date().toISOString(),
  })
  return result.status === 200 ? claims.actorId : undefined
}

async function startSession(request: Request): Promise<Response> {
  const key = env.VESTAL_SESSION_KEY
  if (key === undefined) {
    return Response.json({ code: 'session_unavailable' }, { status: 503, headers: noStore })
  }
  const existing = await currentPatient(request)
  if (existing !== undefined) {
    return Response.json(
      { actorId: existing, role: 'patient', resumed: true },
      { headers: noStore },
    )
  }
  const id = newKey()
  const actorId = patientActorId(id)
  const locale = resolveLocale(readCookieValue(request.headers.get('cookie'), LOCALE_COOKIE))
  const result = await callCaseStore(env, {
    op: 'patientSession',
    actorId,
    alias: `Paciente ${id.slice(0, 4).toUpperCase()}`,
    locale,
    now: new Date().toISOString(),
  })
  if (result.status !== 200) return jsonResponse(result)
  const cookie = await issueSessionCookie(
    { actorId, role: 'patient', expiresAt: Math.floor(Date.now() / 1000) + 8 * 60 * 60 },
    key,
  )
  return Response.json(
    { ...(result.body as object), resumed: false },
    { headers: { ...noStore, 'Set-Cookie': cookie } },
  )
}

export const Route = createFileRoute('/api/patient')({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const verified = await requirePatientActor(request)
        if ('response' in verified) return verified.response
        const op = new URL(request.url).searchParams.get('op')
        if (op === 'inbox') {
          return jsonResponse(
            await callCaseStore(env, {
              op: 'patientInbox',
              actorId: verified.patient.actorId,
              now: new Date().toISOString(),
            }),
          )
        }
        return jsonResponse(
          await callCaseStore(env, {
            op: 'patientLoad',
            actorId: verified.patient.actorId,
            now: new Date().toISOString(),
          }),
        )
      },
      POST: async ({ request }: { request: Request }) => {
        const body = await readBody(request)
        if (body === undefined) return badRequest()
        const op = body.op
        if (op === 'session') return startSession(request)
        if (typeof op !== 'string') return badRequest()

        const verified = await requirePatientActor(request)
        if ('response' in verified) return verified.response
        const actorId = verified.patient.actorId
        const now = new Date().toISOString()

        if (op === 'adopt') {
          if (!validKey(body.idempotencyKey)) return badRequest()
          if (body.locale !== undefined && !['pt-BR', 'en-US'].includes(String(body.locale))) {
            return badRequest()
          }
          return jsonResponse(
            await callCaseStore(env, {
              op: 'patientAdopt',
              actorId,
              now,
              assessmentId: '',
              idempotencyKey: body.idempotencyKey,
              payload: body.assessment,
              locale: (body.locale === 'en-US' ? 'en-US' : 'pt-BR') as 'pt-BR' | 'en-US',
            }),
          )
        }
        if (op === 'save') {
          if (
            typeof body.assessmentId !== 'string' ||
            !validKey(body.idempotencyKey) ||
            typeof body.expectedRevision !== 'number' ||
            !Number.isInteger(body.expectedRevision) ||
            !Array.isArray(body.commands) ||
            body.commands.length === 0 ||
            body.commands.length > 32
          ) {
            return badRequest()
          }
          return jsonResponse(
            await callCaseStore(env, {
              op: 'patientSave',
              actorId,
              now,
              assessmentId: body.assessmentId.slice(0, 80),
              expectedRevision: body.expectedRevision,
              idempotencyKey: body.idempotencyKey,
              payload: body.commands,
            }),
          )
        }
        if (op === 'report') {
          if (
            typeof body.assessmentId !== 'string' ||
            !['pt-BR', 'en-US'].includes(String(body.renderLocale)) ||
            (body.revision !== undefined &&
              (typeof body.revision !== 'number' || !Number.isInteger(body.revision)))
          ) {
            return badRequest()
          }
          return jsonResponse(
            await callCaseStore(env, {
              op: 'patientReport',
              actorId,
              now,
              assessmentId: body.assessmentId.slice(0, 80),
              renderLocale: body.renderLocale === 'en-US' ? 'en-US' : 'pt-BR',
              reportId: `report_${newKey()}`,
              ...(body.revision === undefined ? {} : { revision: body.revision }),
            }),
          )
        }
        if (op === 'submit') {
          if (
            typeof body.assessmentId !== 'string' ||
            typeof body.expectedRevision !== 'number' ||
            !Number.isInteger(body.expectedRevision) ||
            !validKey(body.idempotencyKey) ||
            !['BR', 'US'].includes(String(body.jurisdiction))
          ) {
            return badRequest()
          }
          return jsonResponse(
            await callCaseStore(
              env,
              buildPatientSubmitMessage(
                {
                  assessmentId: body.assessmentId.slice(0, 80),
                  expectedRevision: body.expectedRevision,
                  jurisdiction: body.jurisdiction === 'US' ? 'US' : 'BR',
                  idempotencyKey: body.idempotencyKey,
                },
                actorId,
                now,
              ),
            ),
          )
        }
        if (op === 'share') {
          if (
            typeof body.caseId !== 'string' ||
            typeof body.expectedCaseRevision !== 'number' ||
            !Number.isInteger(body.expectedCaseRevision) ||
            typeof body.expectedAssessmentRevision !== 'number' ||
            !Number.isInteger(body.expectedAssessmentRevision) ||
            !validKey(body.idempotencyKey)
          ) {
            return badRequest()
          }
          return jsonResponse(
            await callCaseStore(
              env,
              buildPatientShareMessage(
                {
                  caseId: body.caseId.slice(0, 80),
                  expectedCaseRevision: body.expectedCaseRevision,
                  expectedAssessmentRevision: body.expectedAssessmentRevision,
                  idempotencyKey: body.idempotencyKey,
                },
                actorId,
                now,
              ),
            ),
          )
        }
        if (op === 'reset') {
          if (
            typeof body.assessmentId !== 'string' ||
            typeof body.expectedRevision !== 'number' ||
            !Number.isInteger(body.expectedRevision)
          ) {
            return badRequest()
          }
          const result = await callCaseStore(env, {
            op: 'patientReset',
            actorId,
            now,
            assessmentId: body.assessmentId.slice(0, 80),
            expectedRevision: body.expectedRevision,
          })
          if (result.status !== 200) return jsonResponse(result)
          return Response.json(result.body, {
            headers: { ...noStore, 'Set-Cookie': clearSessionCookie(true) },
          })
        }
        return badRequest('unknown_operation')
      },
    },
  },
})
