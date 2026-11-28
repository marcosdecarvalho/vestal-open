/** Server-only clinician and patient records. Never imported by client bundles. */

import type { Assessment, InterfaceLocale } from '../../domain/assessment'
import type { PatientReportSnapshot } from '../../features/patient-workspace/types'

export type ActorRole = 'owner' | 'physician'
export type CaseStatus = 'new' | 'claimed' | 'in_review' | 'forwarded'
export type Fhs7Outcome = 'positive' | 'indeterminate' | 'negative'
export type BcratState = 'not_applicable' | 'eligible_unverified' | 'not_eligible'
export type Jurisdiction = 'BR' | 'US'

export interface PhysicianRecord {
  readonly actorId: string
  readonly displayName: string
  readonly role: ActorRole
  readonly active: boolean
  readonly jurisdictions: readonly Jurisdiction[]
}

export interface AuditEvent {
  readonly id: string
  readonly caseId: string
  readonly actorId: string
  readonly actorRole: ActorRole | 'patient'
  readonly at: string
  readonly revision: number
  readonly type: string
  readonly detailCode: string
}

export interface CaseTask {
  readonly id: string
  readonly titleCode: string
  readonly createdAt: string
  readonly createdBy: string
  readonly done: boolean
}

export interface CaseMessage {
  readonly id: string
  readonly fromActorId: string
  readonly toActorId: string
  readonly body: string
  readonly at: string
}

/**
 * Immutable evidence retained when a patient submits or shares a revision.
 *
 * A legacy snapshot has only summary metadata: its body cannot be reconstructed
 * from a later assessment without fabricating clinical evidence, so it stays
 * explicitly unavailable. Current snapshots carry one frozen report per
 * supported presentation locale; locale selection never re-derives results.
 */
export type EvidenceAvailability =
  | {
      readonly state: 'available'
      readonly reports: Partial<Record<InterfaceLocale, PatientReportSnapshot>>
    }
  | {
      readonly state: 'unavailable'
      readonly reasonCode: 'snapshot.unrecoverable'
    }

/** Immutable evidence snapshot retained when a patient submits or shares a revision. */
export interface SubmittedSnapshot {
  readonly revision: number
  readonly fhs7Outcome: Fhs7Outcome
  readonly fhs7Version: string
  readonly bcratState: BcratState
  readonly reportId: string | undefined
  readonly recordedAt: string
  readonly evidence: EvidenceAvailability
}

/** Server-owned link between patient identity, assessment revision and clinical case. */
export interface PatientCaseLink {
  readonly patientId: string
  readonly assessmentId: string
  /** Revision whose evidence was submitted and is shown to the clinician. */
  readonly currentRevision: number
  readonly submittedRevision: number
  readonly submittedAt: string
  /** Report observed for the revision now shown to the clinician. */
  readonly currentReportId: string | undefined
  readonly source: 'patient_submission'
  /** Prior revisions shown to the clinician, newest last. Never overwritten. */
  readonly history: readonly SubmittedSnapshot[]
  /** Canonical append-only evidence list; initial submission then each share. */
  readonly snapshots: readonly SubmittedSnapshot[]
  /** Snapshot currently presented by the case record. */
  readonly currentSnapshotRevision: number
}

export interface CaseRecord {
  readonly id: string
  readonly reference: string
  readonly subjectCode: string
  readonly jurisdiction: Jurisdiction
  readonly status: CaseStatus
  readonly assigneeId: string | null
  readonly createdAt: string
  readonly updatedAt: string
  readonly revision: number
  readonly fhs7Version: string
  readonly fhs7Outcome: Fhs7Outcome
  readonly fhs7Indeterminate: boolean
  readonly bcratState: BcratState
  /** BCRAT numbers stay disabled; these fields make their absence explicit. */
  readonly bcratProbability: null
  readonly bcratDistribution: null
  readonly factCodes: readonly string[]
  readonly pedigreeCodes: readonly string[]
  readonly sourceIds: readonly string[]
  readonly proposalCodes: readonly string[]
  readonly tasks: readonly CaseTask[]
  readonly messages: readonly CaseMessage[]
  readonly audit: readonly AuditEvent[]
  /** Deterministic fixtures carry this marker; submitted cases carry the link below. */
  readonly summarySource?: 'fixture' | 'patient_submission'
  readonly patientLink?: PatientCaseLink
}

export type InboxKind =
  | 'forwarded'
  | 'message'
  | 'task'
  | 'contact'
  | 'clarification'
  | 'revision_shared'

export interface InboxItem {
  readonly id: string
  readonly actorId: string
  readonly caseId: string
  readonly kind: InboxKind
  readonly summaryCode: string
  readonly detailCode?: string
  readonly assessmentRevision?: number
  readonly createdAt: string
  readonly read: boolean
}

/** Browser-scoped synthetic patient identity minted and signed by the server. */
export interface PatientRecord {
  readonly actorId: string
  readonly alias: string
  readonly locale: InterfaceLocale
  readonly active: boolean
  readonly createdAt: string
}

/** One authoritative, validated assessment snapshot owned by a patient actor. */
export interface SavedAssessment {
  readonly assessmentId: string
  readonly patientId: string
  readonly revision: number
  readonly assessment: Assessment
  readonly source: 'imported_draft' | 'patient_saved'
  readonly createdAt: string
  readonly updatedAt: string
  readonly submittedCaseId?: string
  /** First revision submitted to the case store; later revisions are shared. */
  readonly submittedRevision?: number
}

export interface IdempotencyRecord {
  readonly key: string
  readonly fingerprint: string
  readonly actorId: string
  readonly response: unknown
  readonly at: string
}

export interface CaseState {
  readonly schemaVersion: 3
  readonly ownerId: string
  readonly physicians: Readonly<Record<string, PhysicianRecord>>
  readonly patients: Readonly<Record<string, PatientRecord>>
  readonly assessments: Readonly<Record<string, SavedAssessment>>
  readonly cases: Readonly<Record<string, CaseRecord>>
  readonly inbox: Readonly<Record<string, readonly InboxItem[]>>
  readonly idempotency: Readonly<Record<string, IdempotencyRecord>>
  readonly seededAt: string | null
}

export interface WorkspaceFilters {
  readonly search?: string
  readonly status?: CaseStatus | 'all'
  readonly jurisdiction?: Jurisdiction | 'all'
  readonly fhs7?: Fhs7Outcome | 'all'
  readonly bcrat?: BcratState | 'all'
  readonly assignedOnly?: boolean
}

export interface CohortMetrics {
  readonly denominator: number
  readonly generatedAt: string
  readonly scopeCode: string
  readonly statusCounts: Readonly<Record<CaseStatus, number>>
  readonly fhs7Counts: Readonly<Record<Fhs7Outcome, number>>
  readonly bcratCounts: Readonly<Record<BcratState, number>>
  readonly indeterminateCount: number
  readonly probabilityValues: readonly never[]
}

export type MutationType =
  | 'claim'
  | 'contact'
  | 'clarification'
  | 'forward'
  | 'review'
  | 'addTask'
  | 'message'

export interface MutationRequest {
  readonly type: MutationType
  readonly caseId: string
  readonly expectedRevision: number
  readonly idempotencyKey: string
  readonly targetActorId?: string
  readonly body?: string
}

export interface OperationResult {
  readonly status: number
  readonly body: unknown
}
