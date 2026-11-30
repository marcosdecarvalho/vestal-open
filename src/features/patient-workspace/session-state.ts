/**
 * Pure decisions for the patient workspace.
 *
 * The expected unsigned load is a normal guest state, not a failure. A
 * submitted report selection stays pinned to the exact stored revision even
 * when a newer revision has been shared on the same case.
 */

import type { InterfaceLocale } from '../../domain/assessment'
import type { PatientReportSnapshot } from './types'

export interface LoadFailureCode {
  readonly status: number
  readonly code: string
}

export interface ReportSelection {
  readonly source: 'draft' | 'submitted'
  readonly assessmentId: string
  readonly revision: number
}

export interface ReportRequest {
  readonly assessmentId: string
  readonly revision: number
}

/** 401 `session_required` (or any missing-session 401) is guest mode. */
export function isGuestLoadFailure(failure: LoadFailureCode): boolean {
  return failure.status === 401 || failure.code === 'session_required'
}

/** Never let a late or substituted response replace the requested snapshot. */
export function isExactSubmittedSnapshot(
  report: PatientReportSnapshot,
  request: ReportRequest,
): boolean {
  return (
    report.source === 'submitted' &&
    report.assessmentId === request.assessmentId &&
    report.revision === request.revision
  )
}

export interface ShareCaseState {
  readonly caseId: string
  readonly caseRevision: number
  readonly submittedRevision: number
}

/** A later share is explicit and only allowed for the same saved case. */
export function canShareRevision(
  caseState: ShareCaseState | undefined,
  savedRevision: number | undefined,
): boolean {
  return caseState !== undefined && savedRevision !== undefined && savedRevision > caseState.submittedRevision
}

/** Explicit action or restored selection wins over the latest submitted revision. */
export function requestedSubmittedRevision(
  explicit: number | undefined,
  pinned: number | undefined,
  latest: number | undefined,
): number | undefined {
  return explicit ?? pinned ?? latest
}

/** A stored selection is restorable for its own assessment, independent of the latest share. */
export function selectionMatchesAssessment(
  selection: ReportSelection,
  assessmentId: string,
): boolean {
  return selection.assessmentId === assessmentId
}

/**
 * The target of a report fetch is kept separately from the displayed report.
 * A locale switch can therefore retarget an in-flight or unavailable selection
 * without waiting for a report body and without changing the pinned revision.
 */
export interface ReportRequestTarget {
  readonly source: 'draft' | 'submitted'
  readonly assessmentId: string
  /** Exact submitted revision only; drafts always follow the latest saved revision. */
  readonly revision?: number
  readonly locale: InterfaceLocale
}

export interface ActiveReportRequest extends ReportRequestTarget {
  readonly id: number
}

/** Only the latest request may apply a result, an error or a loading transition. */
export function isActiveReportRequest(
  current: ActiveReportRequest | undefined,
  expected: Pick<ActiveReportRequest, 'id' | 'assessmentId' | 'locale'>,
): boolean {
  return (
    current !== undefined &&
    current.id === expected.id &&
    current.assessmentId === expected.assessmentId &&
    current.locale === expected.locale
  )
}

/** Reject late or substituted responses, including responses in the old locale. */
export function isReportResponseForTarget(
  report: PatientReportSnapshot,
  target: ReportRequestTarget,
): boolean {
  if (report.assessmentId !== target.assessmentId || report.interfaceLocale !== target.locale) {
    return false
  }
  if (target.source === 'submitted') {
    return (
      report.source === 'submitted' &&
      target.revision !== undefined &&
      report.revision === target.revision
    )
  }
  return report.source === 'draft'
}
