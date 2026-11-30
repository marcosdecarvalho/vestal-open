/** Browser helpers for the server-owned patient perimeter. */

import type { Assessment, AssessmentCommand } from '../../domain/assessment'
import type { InterfaceLocale } from '../../domain/assessment'
import type {
  PatientInboxEntry,
  PatientLoad,
  PatientReportSnapshot,
  PatientSession,
  SubmitResult,
} from './types'

export type PatientApiResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false
      readonly status: number
      readonly code: string
      readonly currentRevision?: number
      readonly currentCaseRevision?: number
      readonly currentAssessmentRevision?: number
    }

async function parse<T>(response: Response): Promise<PatientApiResult<T>> {
  let body: Record<string, unknown> = {}
  try {
    body = (await response.json()) as Record<string, unknown>
  } catch {
    // A non-JSON error still maps to a stable code.
  }
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      code: typeof body.code === 'string' ? body.code : `http_${response.status}`,
      ...(typeof body.currentRevision === 'number' ? { currentRevision: body.currentRevision } : {}),
      ...(typeof body.currentCaseRevision === 'number'
        ? { currentCaseRevision: body.currentCaseRevision }
        : {}),
      ...(typeof body.currentAssessmentRevision === 'number'
        ? { currentAssessmentRevision: body.currentAssessmentRevision }
        : {}),
    }
  }
  return { ok: true, data: body as T }
}

async function post<T>(body: Record<string, unknown>): Promise<PatientApiResult<T>> {
  let response: Response
  try {
    response = await fetch('/api/patient', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    return { ok: false, status: 0, code: 'network_unavailable' }
  }
  return parse<T>(response)
}

async function get<T>(op?: string): Promise<PatientApiResult<T>> {
  let response: Response
  try {
    response = await fetch(op === undefined ? '/api/patient' : `/api/patient?op=${op}`, {
      credentials: 'same-origin',
    })
  } catch {
    return { ok: false, status: 0, code: 'network_unavailable' }
  }
  return parse<T>(response)
}

export const patientApi = {
  session: () => post<PatientSession & { resumed: boolean }>({ op: 'session' }),
  load: () => get<PatientLoad>(),
  inbox: () => get<{ actorId: string; items: readonly PatientInboxEntry[] }>('inbox'),
  adopt: (assessment: Assessment, idempotencyKey: string, locale: InterfaceLocale) =>
    post<PatientLoad>({ op: 'adopt', assessment, idempotencyKey, locale }),
  save: (
    assessmentId: string,
    expectedRevision: number,
    commands: readonly AssessmentCommand[],
    idempotencyKey: string,
  ) =>
    post<{
      assessment: Assessment
      saved: PatientLoad['saved']
      submittedCaseRevision?: number
      submittedReportRevision?: number
    }>({
      op: 'save',
      assessmentId,
      expectedRevision,
      commands,
      idempotencyKey,
    }),
  report: (assessmentId: string, renderLocale: InterfaceLocale, revision?: number) =>
    post<PatientReportSnapshot>({
      op: 'report',
      assessmentId,
      renderLocale,
      ...(revision === undefined ? {} : { revision }),
    }),
  submit: (
    assessmentId: string,
    expectedRevision: number,
    jurisdiction: 'BR' | 'US',
    idempotencyKey: string,
  ) =>
    post<SubmitResult>({
      op: 'submit',
      assessmentId,
      expectedRevision,
      jurisdiction,
      idempotencyKey,
    }),
  share: (
    caseId: string,
    expectedCaseRevision: number,
    expectedAssessmentRevision: number,
    idempotencyKey: string,
  ) =>
    post<SubmitResult>({
      op: 'share',
      caseId,
      expectedCaseRevision,
      expectedAssessmentRevision,
      idempotencyKey,
    }),
  reset: (assessmentId: string, expectedRevision: number) =>
    post<{ ended: boolean; submittedCaseId: string | null; noteCode: string }>({
      op: 'reset',
      assessmentId,
      expectedRevision,
    }),
}

export function newPatientKey(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 32)
}
