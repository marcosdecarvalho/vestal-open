/** Client-safe wire types for the synthetic patient save/report/submit flow. */

import type { Assessment, InterfaceLocale } from '../../domain/assessment'

export type ReportInstrumentState = 'current' | 'stale' | 'unavailable' | 'not_recorded'

export interface ReportEvidenceLink {
  readonly kind: 'person' | 'event' | 'assertion' | 'coverage'
  readonly id: string
  readonly labelKey: string
}

export interface ReportFhs7Item {
  readonly id: string
  readonly status: 'yes' | 'no' | 'unknown' | 'conflicting'
  readonly rationaleCode: string
  readonly evidence: readonly ReportEvidenceLink[]
}

export interface PatientPersonRow {
  readonly id: string
  readonly displayName: string
  readonly isProband: boolean
  readonly vitalStatus: string
  readonly relationshipCodes: readonly string[]
  readonly eventCodes: readonly string[]
}

export interface PatientFactRow {
  readonly concept: string
  readonly original: string
  readonly source: string
  readonly confirmationTier: string
  readonly actorId: string
  readonly revision: number
  readonly spanQuotes: readonly string[]
}

export interface PatientReviewRow {
  readonly concept: string
  readonly status: string
  readonly original: string
  readonly subjectId: string
}

/**
 * Locale-neutral, server-generated report snapshot. The client localizes codes
 * only; evidence, jurisdiction, versions and model population stay unchanged
 * when the interface language switches.
 */
export interface PatientReportSnapshot {
  readonly reportId: string
  readonly reportVersion: '1.0.0'
  /** Draft reports follow the latest save; submitted reports are frozen evidence. */
  readonly source: 'draft' | 'submitted'
  readonly generatedAt: string
  readonly watermarkCode: 'report.watermark'
  readonly assessmentId: string
  readonly revision: number
  readonly interfaceLocale: InterfaceLocale
  readonly guidanceJurisdiction: string
  readonly modelReferencePopulation: string
  readonly summary: {
    readonly personCount: number
    readonly relationshipCount: number
    readonly eventCount: number
    readonly factCount: number
    readonly reviewQueueCount: number
  }
  readonly pedigree: readonly PatientPersonRow[]
  readonly facts: readonly PatientFactRow[]
  readonly reviewQueue: readonly PatientReviewRow[]
  readonly fhs7: {
    readonly state: ReportInstrumentState
    readonly instrument: string
    readonly version: string
    readonly outcome: string
    readonly items: readonly ReportFhs7Item[]
    readonly evidence: readonly ReportEvidenceLink[]
    readonly coverage: {
      readonly relativeCount: number
      readonly firstDegreeCount: number
      readonly halfSiblingCount: number
      readonly familyBranchesComplete: boolean
    }
    readonly openQuestions: readonly string[]
    readonly inputIdentity: string | undefined
    readonly runId: string | undefined
    readonly createdAt: string | undefined
  }
  readonly guidance: {
    readonly state: ReportInstrumentState
    readonly catalogId: string
    readonly catalogVersion: string
    readonly jurisdiction: string
    readonly path: string
    readonly reasonCodes: readonly string[]
    readonly ruleIds: readonly string[]
    readonly sourceIds: readonly string[]
    readonly reviewRequired: boolean
    readonly ageBand: { readonly min: number; readonly max: number; readonly intervalYears: number } | undefined
  }
  /**
   * ADR-008: probabilities are structurally absent from every report wire
   * payload. Only mapping status, freshness and provenance are exposed; the
   * authoritative full-precision result stays in the server-side derived run.
   */
  readonly bcrat: {
    readonly available: false
    readonly state: ReportInstrumentState
    readonly status: string
    readonly reasonCodes: readonly string[]
    readonly stateCode: 'report.bcratUnavailable'
    readonly instrument: string | undefined
    readonly version: string | undefined
    readonly inputIdentity: string | undefined
    readonly runId: string | undefined
    readonly createdAt: string | undefined
    readonly referenceGroup: number | undefined
    readonly modelVersion: string | undefined
    readonly parameterVersion: string | undefined
    readonly referenceVersion: string | undefined
  }
  readonly runs: readonly {
    readonly instrument: string
    readonly version: string
    readonly inputIdentity: string | undefined
    readonly state: ReportInstrumentState
    readonly createdAt: string
  }[]
}

export interface PatientSession {
  readonly actorId: string
  readonly role: 'patient'
  readonly alias: string
  readonly locale: InterfaceLocale
}

export interface SavedAssessmentSummary {
  readonly assessmentId: string
  readonly revision: number
  readonly updatedAt: string
  readonly source: 'imported_draft' | 'patient_saved'
  readonly submittedCaseId: string | undefined
  readonly submittedRevision: number | undefined
  /** Latest frozen revision, including a later share; first submission otherwise. */
  readonly submittedReportRevision: number | undefined
  /** Case revision at the last submit/share, needed to restore the case link. */
  readonly submittedCaseRevision: number | undefined
}

export interface PatientLoad {
  readonly actor: PatientSession
  readonly assessment: Assessment | null
  readonly saved: SavedAssessmentSummary | null
}

export interface PatientEvidenceReference {
  readonly code: string
  readonly labelCode: string
  readonly sourceText: string
  readonly subjectId: string | undefined
}

export interface PatientInboxEntry {
  readonly id: string
  readonly caseId: string
  readonly kind: 'contact' | 'clarification' | 'revision_shared'
  readonly summaryCode: string
  readonly detailCode: string | undefined
  /** Verbatim synthetic question or contact message when delivered. */
  readonly detailText: string | undefined
  readonly targetCodes: readonly string[] | undefined
  readonly evidence: readonly PatientEvidenceReference[] | undefined
  readonly assessmentRevision: number | undefined
  readonly createdAt: string
  readonly read: boolean
  readonly reference?: string
}

export interface SubmitResult {
  readonly caseId: string
  readonly caseRevision: number
  readonly assessmentId: string
  readonly assessmentRevision: number
  /** Current linked case revision and latest frozen report revision at success. */
  readonly submittedCaseRevision: number
  readonly submittedReportRevision: number
  readonly reportId: string | undefined
  readonly idempotencyKey: string
}
