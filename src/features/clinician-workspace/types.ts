/** Wire shapes for the clinician API. Server records stay server-only. */

import type { PatientReportSnapshot } from '../patient-workspace/types'

export type ActorRole = 'owner' | 'physician'
export type CaseStatus = 'new' | 'claimed' | 'in_review' | 'forwarded'
export type Fhs7Outcome = 'positive' | 'indeterminate' | 'negative'
export type BcratState = 'not_applicable' | 'eligible_unverified' | 'not_eligible'
export type Jurisdiction = 'BR' | 'US'
export type MutationType =
  | 'claim'
  | 'contact'
  | 'clarification'
  | 'forward'
  | 'review'
  | 'addTask'
  | 'message'

export interface Actor {
  readonly actorId: string
  readonly displayName: string
  readonly role: ActorRole
  readonly jurisdictions: readonly string[]
}

export interface CaseSummary {
  readonly id: string
  readonly reference: string
  readonly subjectCode: string
  readonly jurisdiction: Jurisdiction
  readonly status: CaseStatus
  readonly assigneeId: string | null
  readonly updatedAt: string
  readonly revision: number
  readonly fhs7Outcome: Fhs7Outcome
  readonly fhs7Indeterminate: boolean
  readonly fhs7Version: string
  readonly bcratState: BcratState
}

export interface CaseDetail extends CaseSummary {
  readonly bcratProbability: null
  readonly bcratDistribution: null
  readonly factCodes: readonly string[]
  readonly pedigreeCodes: readonly string[]
  readonly sourceIds: readonly string[]
  readonly proposalCodes: readonly string[]
  readonly tasks: readonly {
    readonly id: string
    readonly titleCode: string
    readonly createdAt: string
    readonly createdBy: string
    readonly done: boolean
  }[]
  readonly messages: readonly {
    readonly id: string
    readonly fromActorId: string
    readonly toActorId: string
    readonly body: string
    readonly at: string
  }[]
  readonly audit: readonly {
    readonly id: string
    readonly caseId: string
    readonly actorId: string
    readonly actorRole: ActorRole
    readonly at: string
    readonly revision: number
    readonly type: string
    readonly detailCode: string
  }[]
  readonly submittedRevisions: readonly SubmittedRevisionRef[]
}

export interface SubmittedRevisionRef {
  readonly revision: number
  readonly reportId: string | undefined
  readonly recordedAt: string
  readonly availability: 'available' | 'unavailable'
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

export interface WorkspaceResponse {
  readonly actor: Actor
  readonly cases: readonly CaseSummary[]
  readonly metrics: CohortMetrics
}

export interface InboxItem {
  readonly id: string
  readonly actorId: string
  readonly caseId: string
  readonly kind: 'forwarded' | 'message' | 'task'
  readonly summaryCode: string
  readonly createdAt: string
  readonly read: boolean
}

export interface MutationResult {
  readonly caseId: string
  readonly revision: number
  readonly status: CaseStatus
  readonly assigneeId: string | null
  readonly type: MutationType
  readonly idempotencyKey: string
}

export interface ExportSnapshot {
  readonly case: CaseDetail
  readonly snapshot: {
    readonly watermarkCode: string
    readonly generatedAt: string
    readonly fhs7Version: string
    readonly bcratState: BcratState
    readonly probabilityAvailable: boolean
  }
  readonly revisions: readonly SubmittedRevisionRef[]
  readonly selection: {
    readonly caseId: string
    readonly caseRevision: number
    readonly assessmentId: string | undefined
    readonly assessmentRevision: number | undefined
    readonly reportId: string | undefined
    readonly jurisdiction: Jurisdiction
    readonly modelReferencePopulation: string
  }
  readonly evidence:
    | {
        readonly state: 'available'
        readonly report: PatientReportSnapshot
        readonly reportId: string | undefined
        readonly assessmentRevision: number
        readonly recordedAt: string
      }
    | {
        readonly state: 'unavailable'
        readonly reasonCode: string
        readonly reportId: string | undefined
      }
}

export interface WorkspaceFilters {
  search: string
  status: CaseStatus | 'all'
  jurisdiction: Jurisdiction | 'all'
  fhs7: Fhs7Outcome | 'all'
  bcrat: BcratState | 'all'
  assignedOnly: boolean
}

export const EMPTY_FILTERS: WorkspaceFilters = {
  search: '',
  status: 'all',
  jurisdiction: 'all',
  fhs7: 'all',
  bcrat: 'all',
  assignedOnly: false,
}

const STATUSES: readonly string[] = ['new', 'claimed', 'in_review', 'forwarded', 'all']
const JURISDICTIONS: readonly string[] = ['BR', 'US', 'all']
const OUTCOMES: readonly string[] = ['positive', 'indeterminate', 'negative', 'all']
const BCRAT_STATES: readonly string[] = [
  'not_applicable',
  'eligible_unverified',
  'not_eligible',
  'all',
]

function oneOf<T extends string>(value: unknown, allowed: readonly string[], fallback: T): T {
  return typeof value === 'string' && allowed.includes(value) ? (value as T) : fallback
}

/** Filters from localStorage are validated before they reach a request URL. */
export function restoreFilters(raw: string | null): WorkspaceFilters {
  if (raw === null) return { ...EMPTY_FILTERS }
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return { ...EMPTY_FILTERS }
  }
  if (typeof value !== 'object' || value === null) return { ...EMPTY_FILTERS }
  const record = value as Record<string, unknown>
  return {
    search: typeof record.search === 'string' ? record.search.slice(0, 80) : '',
    status: oneOf(record.status, STATUSES, 'all'),
    jurisdiction: oneOf(record.jurisdiction, JURISDICTIONS, 'all'),
    fhs7: oneOf(record.fhs7, OUTCOMES, 'all'),
    bcrat: oneOf(record.bcrat, BCRAT_STATES, 'all'),
    assignedOnly: record.assignedOnly === true,
  }
}

export function filtersToQuery(filters: WorkspaceFilters): string {
  const params = new URLSearchParams()
  if (filters.search.trim().length > 0) params.set('search', filters.search.trim().slice(0, 80))
  if (filters.status !== 'all') params.set('status', filters.status)
  if (filters.jurisdiction !== 'all') params.set('jurisdiction', filters.jurisdiction)
  if (filters.fhs7 !== 'all') params.set('fhs7', filters.fhs7)
  if (filters.bcrat !== 'all') params.set('bcrat', filters.bcrat)
  if (filters.assignedOnly) params.set('assignedOnly', 'true')
  const query = params.toString()
  return query.length === 0 ? '' : `?${query}`
}
