/** Server-only clinician and patient records. Never imported by client bundles. */

import type { Assessment, InterfaceLocale } from '../../domain/assessment'
import type { PatientReportSnapshot } from '../../features/patient-workspace/types'

export type ActorRole = 'owner' | 'physician'
/** `in_review` is retained only for historical records; `reviewed` is terminal. */
export type CaseStatus =
  | 'new'
  | 'claimed'
  | 'awaiting_info'
  | 'in_review'
  | 'reviewed'
  | 'forwarded'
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
  /** Verbatim synthetic content needed to reconstruct an action, never an ID. */
  readonly detailText?: string
  /** Evidence revision a review actually decided; absent for seed/legacy fallback. */
  readonly evidenceRevision?: number
  /** Sender context preserved with a transfer. */
  readonly context?: string
}

export interface CaseTask {
  readonly id: string
  readonly kind: 'follow_up'
  readonly titleCode: string
  readonly note: string | undefined
  readonly dueDate: string | undefined
  readonly createdAt: string
  readonly createdBy: string
  readonly done: boolean
}

/** Verbatim evidence reference carried with a targeted clarification. */
export interface ClarificationEvidenceRef {
  readonly code: string
  readonly labelCode: string
  readonly sourceText: string
  readonly subjectId: string | undefined
}

/** Server-derived choices from the submitted revision under review. */
export interface ClarificationChoice extends ClarificationEvidenceRef {
  readonly kind: 'unresolved' | 'fhs7'
}

export interface CaseMessage {
  readonly id: string
  readonly kind: 'message' | 'contact' | 'clarification'
  readonly fromActorId: string
  readonly toActorId: string
  /** The clinician's actual question or message, always kept verbatim. */
  readonly body: string
  readonly targetCodes: readonly string[] | undefined
  readonly evidence?: readonly ClarificationEvidenceRef[]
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
  readonly bcratStatus: string
  readonly bcratReasonCodes: readonly string[]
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
  /** A later shared revision is awaiting a new clinician decision. */
  readonly reviewPending?: boolean
  readonly reviewNote?: string
  readonly reviewEvidenceRevision?: number
  readonly forwardContext?: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly revision: number
  readonly fhs7Version: string
  readonly fhs7Outcome: Fhs7Outcome
  readonly fhs7Indeterminate: boolean
  readonly bcratState: BcratState
  /** Mapping status from confirmed facts; never a probability or parameter table. */
  readonly bcratStatus?: string
  readonly bcratReasonCodes?: readonly string[]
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
  /** Actual synthetic question or message, not a code. */
  readonly detailText?: string
  readonly targetCodes?: readonly string[]
  readonly evidence?: readonly ClarificationEvidenceRef[]
  /** Short sender note carried with a transfer to another clinician. */
  readonly context?: string
  readonly recipientActorId?: string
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

/** Server-derived forwarding choices; only the display name is shown in UI copy. */
export interface ForwardCandidate {
  readonly actorId: string
  readonly displayName: string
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
  /** Open follow-up tasks across the authorized, filtered cohort. */
  readonly openTaskCount: number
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
  readonly note?: string
  readonly dueDate?: string
  readonly reason?: string
  readonly itemCodes?: readonly string[]
  /** Case/submitted evidence revision the action was composed against. */
  readonly expectedEvidenceRevision?: number
  /** Short note shown to the recipient when forwarding. */
  readonly context?: string
}

export interface OperationResult {
  readonly status: number
  readonly body: unknown
}
