/** Pure route-to-store message builders shared by the API and its regressions. */

import type { Jurisdiction } from './types'
import { patientCaseIdFor, patientReportIdFor, type StoreMessage } from './state'

export interface PatientSubmitRequest {
  readonly assessmentId: string
  readonly expectedRevision: number
  readonly jurisdiction: Jurisdiction
  readonly idempotencyKey: string
}

export interface PatientShareRequest {
  readonly caseId: string
  readonly expectedCaseRevision: number
  readonly expectedAssessmentRevision: number
  readonly idempotencyKey: string
}

/**
 * Report identity is derived from the idempotency key, so two identical HTTP
 * attempts produce byte-identical store messages and replay the original
 * response instead of conflicting on a freshly minted report id.
 */
export function buildPatientSubmitMessage(
  request: PatientSubmitRequest,
  actorId: string,
  now: string,
): StoreMessage {
  return {
    op: 'patientSubmit',
    actorId,
    now,
    assessmentId: request.assessmentId,
    expectedRevision: request.expectedRevision,
    idempotencyKey: request.idempotencyKey,
    caseId: patientCaseIdFor(request.idempotencyKey),
    reportId: patientReportIdFor('submit', request.idempotencyKey),
    jurisdiction: request.jurisdiction,
  }
}

export function buildPatientShareMessage(
  request: PatientShareRequest,
  actorId: string,
  now: string,
): StoreMessage {
  return {
    op: 'patientShare',
    actorId,
    now,
    caseId: request.caseId,
    expectedCaseRevision: request.expectedCaseRevision,
    expectedAssessmentRevision: request.expectedAssessmentRevision,
    idempotencyKey: request.idempotencyKey,
    reportId: patientReportIdFor('share', request.idempotencyKey),
  }
}
