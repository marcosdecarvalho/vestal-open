/**
 * Pure clinician-workspace state transitions. The Durable Object adapter and
 * the unit tests share these functions so authorization, revision checks,
 * idempotency and audit effects cannot diverge.
 */

import { asActorId, asAssessmentId, type InterfaceLocale } from '../../domain/assessment'
import { buildPatientReport } from '../assessment/report'
import {
  adoptAssessment,
  isPatientActorId,
  parseSyntheticGuestDraft,
  replaySuccessorCommands,
} from '../assessment/saved'
import { deriveCaseSummary } from '../assessment/summary'
import { projectPatientAssessment, projectPatientResponse } from '../assessment/patient-projection'
import type { BcratServerDependencies } from '../assessment/bcrat-service'
import { seedState } from './seed'
import type {
  AuditEvent,
  BcratState,
  CaseRecord,
  ClarificationChoice,
  ClarificationEvidenceRef,
  CaseState,
  CohortMetrics,
  Fhs7Outcome,
  InboxItem,
  Jurisdiction,
  MutationRequest,
  OperationResult,
  PatientRecord,
  PhysicianRecord,
  SavedAssessment,
  SubmittedSnapshot,
  WorkspaceFilters,
} from './types'

export type StoreMessage =
  | { readonly op: 'seed'; readonly actorId: string; readonly now: string; readonly jury?: boolean }
  | { readonly op: 'session'; readonly actorId: string; readonly now: string }
  | {
      readonly op: 'workspace'
      readonly actorId: string
      readonly now: string
      readonly filters: WorkspaceFilters
    }
  | {
      readonly op: 'detail'
      readonly actorId: string
      readonly now: string
      readonly caseId: string
      readonly revision?: number
      readonly reportId?: string
    }
  | {
      readonly op: 'export'
      readonly actorId: string
      readonly now: string
      readonly caseId: string
      readonly renderLocale?: InterfaceLocale
      readonly revision?: number
      readonly reportId?: string
      readonly expectedCaseRevision?: number
    }
  | { readonly op: 'inbox'; readonly actorId: string; readonly now: string }
  | {
      readonly op: 'mutate'
      readonly actorId: string
      readonly now: string
      readonly request: MutationRequest
    }
  | {
      readonly op: 'patientSession'
      readonly actorId: string
      readonly now: string
      readonly alias: string
      readonly locale: InterfaceLocale
    }
  | { readonly op: 'patientLoad'; readonly actorId: string; readonly now: string }
  | {
      readonly op: 'patientAdopt'
      readonly actorId: string
      readonly now: string
      readonly assessmentId: string
      readonly idempotencyKey: string
      readonly payload: unknown
      readonly locale: InterfaceLocale
    }
  | {
      readonly op: 'patientSave'
      readonly actorId: string
      readonly now: string
      readonly assessmentId: string
      readonly expectedRevision: number
      readonly idempotencyKey: string
      readonly payload: unknown
    }
  | {
      readonly op: 'patientReport'
      readonly actorId: string
      readonly now: string
      readonly assessmentId: string
      readonly renderLocale: InterfaceLocale
      readonly reportId: string
      readonly revision?: number
    }
  | {
      readonly op: 'patientSubmit'
      readonly actorId: string
      readonly now: string
      readonly assessmentId: string
      readonly expectedRevision: number
      readonly idempotencyKey: string
      readonly caseId: string
      readonly reportId: string
      readonly jurisdiction: Jurisdiction
    }
  | {
      readonly op: 'patientShare'
      readonly actorId: string
      readonly now: string
      readonly caseId: string
      readonly expectedCaseRevision: number
      readonly expectedAssessmentRevision: number
      readonly idempotencyKey: string
      readonly reportId: string
    }
  | { readonly op: 'patientInbox'; readonly actorId: string; readonly now: string }
  | {
      readonly op: 'patientReset'
      readonly actorId: string
      readonly now: string
      readonly assessmentId: string
      readonly expectedRevision: number
    }

const ok = (body: unknown, status = 200): OperationResult => ({ status, body })
const fail = (status: number, code: string, extra: Record<string, unknown> = {}): OperationResult => ({
  status,
  body: { code, ...extra },
})

const PATIENT_OPS: readonly StoreMessage['op'][] = [
  'patientSession',
  'patientLoad',
  'patientAdopt',
  'patientSave',
  'patientReport',
  'patientSubmit',
  'patientShare',
  'patientInbox',
  'patientReset',
]

const isPatientOp = (op: StoreMessage['op']): boolean => (PATIENT_OPS as readonly string[]).includes(op)

export function patientRecord(state: CaseState, actorId: string): PatientRecord | undefined {
  const record = state.patients[actorId]
  return record?.active === true ? record : undefined
}

function patientSummary(record: PatientRecord) {
  return {
    actorId: record.actorId,
    role: 'patient' as const,
    alias: record.alias,
    locale: record.locale,
  }
}

function savedSummary(record: SavedAssessment, state?: CaseState) {
  const caseRecord =
    record.submittedCaseId === undefined ? undefined : state?.cases[record.submittedCaseId]
  const link = caseRecord?.patientLink
  return {
    assessmentId: record.assessmentId,
    revision: record.revision,
    updatedAt: record.updatedAt,
    source: record.source,
    submittedCaseId: record.submittedCaseId,
    submittedRevision: record.submittedRevision,
    /** Latest frozen revision, including an explicit later share. */
    submittedReportRevision: link?.currentSnapshotRevision ?? record.submittedRevision,
    submittedCaseRevision: caseRecord?.revision,
  }
}

function replayOrFail(
  state: CaseState,
  key: string,
  fingerprint: string,
  actorId: string,
): OperationResult | undefined {
  const previous = state.idempotency[key]
  if (previous === undefined) return undefined
  if (previous.fingerprint !== fingerprint || previous.actorId !== actorId) {
    return fail(409, 'idempotency_conflict')
  }
  return ok(previous.response)
}

/** Patient replays project stored bodies so older records cannot leak runs. */
function replayPatientOrFail(
  state: CaseState,
  key: string,
  fingerprint: string,
  actorId: string,
): OperationResult | undefined {
  const replay = replayOrFail(state, key, fingerprint, actorId)
  if (replay === undefined) return undefined
  return { ...replay, body: projectPatientResponse(replay.body) }
}

function remember(
  state: CaseState,
  key: string,
  fingerprint: string,
  actorId: string,
  response: unknown,
  now: string,
): CaseState {
  return {
    ...state,
    idempotency: {
      ...state.idempotency,
      [key]: { key, fingerprint, actorId, response, at: now },
    },
  }
}

/** Canonical serialization for idempotency fingerprints. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, nested]) => nested !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
  return `{${entries.map(([key, nested]) => `${JSON.stringify(key)}:${stableStringify(nested)}`).join(',')}}`
}

export function actorRecord(state: CaseState, actorId: string): PhysicianRecord | undefined {
  const record = state.physicians[actorId]
  return record?.active === true ? record : undefined
}

export function isCaseVisible(
  state: CaseState,
  actorId: string,
  record: CaseRecord,
): boolean {
  const actor = actorRecord(state, actorId)
  if (actor === undefined) return false
  if (actor.role === 'owner') return true
  return (
    record.assigneeId === actorId ||
    (record.assigneeId === null && actor.jurisdictions.includes(record.jurisdiction))
  )
}

export function visibleCase(state: CaseState, actorId: string, caseId: string): CaseRecord | undefined {
  const record = state.cases[caseId]
  return record !== undefined && isCaseVisible(state, actorId, record) ? record : undefined
}

export function listVisibleCases(
  state: CaseState,
  actorId: string,
  filters: WorkspaceFilters,
): CaseRecord[] {
  return Object.values(state.cases)
    .filter((record) => isCaseVisible(state, actorId, record))
    .filter((record) => {
      if (filters.assignedOnly === true && record.assigneeId !== actorId) return false
      if (filters.status !== undefined && filters.status !== 'all' && record.status !== filters.status) {
        return false
      }
      if (
        filters.jurisdiction !== undefined &&
        filters.jurisdiction !== 'all' &&
        record.jurisdiction !== filters.jurisdiction
      ) {
        return false
      }
      if (filters.fhs7 !== undefined && filters.fhs7 !== 'all' && record.fhs7Outcome !== filters.fhs7) {
        return false
      }
      if (filters.bcrat !== undefined && filters.bcrat !== 'all' && record.bcratState !== filters.bcrat) {
        return false
      }
      const search = filters.search?.trim().toLowerCase()
      if (search !== undefined && search.length > 0) {
        const haystack = `${record.reference} ${record.subjectCode} ${record.id}`.toLowerCase()
        if (!haystack.includes(search)) return false
      }
      return true
    })
    .sort((left, right) => left.id.localeCompare(right.id))
}

function zeroCounts<T extends string>(values: readonly T[]): Record<T, number> {
  return Object.fromEntries(values.map((value) => [value, 0])) as Record<T, number>
}

export function computeMetrics(cases: readonly CaseRecord[], now: string): CohortMetrics {
  const statusCounts = zeroCounts<CaseRecord['status']>([
    'new',
    'claimed',
    'awaiting_info',
    'in_review',
    'reviewed',
    'forwarded',
  ])
  const fhs7Counts = zeroCounts<Fhs7Outcome>(['positive', 'indeterminate', 'negative'])
  const bcratCounts = zeroCounts<BcratState>([
    'not_applicable',
    'eligible_unverified',
    'not_eligible',
  ])
  let indeterminateCount = 0
  let openTaskCount = 0
  for (const record of cases) {
    statusCounts[record.status] += 1
    fhs7Counts[record.fhs7Outcome] += 1
    bcratCounts[record.bcratState] += 1
    if (record.fhs7Indeterminate) indeterminateCount += 1
    openTaskCount += record.tasks.filter((task) => !task.done).length
  }
  return {
    denominator: cases.length,
    generatedAt: now,
    scopeCode: 'metrics.authorizedFilteredCohort',
    statusCounts,
    fhs7Counts,
    bcratCounts,
    indeterminateCount,
    openTaskCount,
    probabilityValues: [],
  }
}

function caseSummary(record: CaseRecord) {
  return {
    id: record.id,
    reference: record.reference,
    subjectCode: record.subjectCode,
    jurisdiction: record.jurisdiction,
    status: record.status,
    assigneeId: record.assigneeId,
    reviewPending: record.reviewPending === true,
    updatedAt: record.updatedAt,
    revision: record.revision,
    fhs7Outcome: record.fhs7Outcome,
    fhs7Indeterminate: record.fhs7Indeterminate,
    fhs7Version: record.fhs7Version,
    bcratState: record.bcratState,
  }
}

function actorSummary(actor: PhysicianRecord) {
  return {
    actorId: actor.actorId,
    displayName: actor.displayName,
    role: actor.role,
    jurisdictions: [...actor.jurisdictions],
  }
}

/**
 * Forwarding choices are computed server-side for each authorized case. The
 * browser never supplies an unverified recipient and only renders display names.
 */
function forwardCandidates(
  state: CaseState,
  cases: readonly CaseRecord[],
  actorId: string,
): Record<string, { actorId: string; displayName: string }[]> {
  const activePhysicians = Object.values(state.physicians).filter(
    (candidate) => candidate.active && candidate.role === 'physician' && candidate.actorId !== actorId,
  )
  return Object.fromEntries(
    cases.map((record) => [
      record.id,
      activePhysicians
        .filter((candidate) => candidate.jurisdictions.includes(record.jurisdiction))
        .map((candidate) => ({ actorId: candidate.actorId, displayName: candidate.displayName })),
    ]),
  )
}

function withCase(state: CaseState, record: CaseRecord): CaseState {
  return { ...state, cases: { ...state.cases, [record.id]: record } }
}

function auditOf(
  record: CaseRecord,
  actor: PhysicianRecord,
  now: string,
  type: string,
  detailCode: string,
  detailText?: string,
  evidenceRevision?: number,
  context?: string,
): AuditEvent {
  return {
    id: `audit_${record.id}_${record.revision}_${type}`,
    caseId: record.id,
    actorId: actor.actorId,
    actorRole: actor.role,
    at: now,
    revision: record.revision,
    type,
    detailCode,
    ...(detailText === undefined ? {} : { detailText }),
    ...(evidenceRevision === undefined ? {} : { evidenceRevision }),
    ...(context === undefined ? {} : { context }),
  }
}

const MUTATION_AUDIT: Record<MutationRequest['type'], string> = {
  claim: 'audit.caseClaimed',
  contact: 'audit.contactRecorded',
  clarification: 'audit.clarificationRequested',
  forward: 'audit.caseForwarded',
  review: 'audit.caseReviewed',
  addTask: 'audit.followUpAdded',
  message: 'audit.messageRecorded',
}

function mutationDetail(request: MutationRequest): string {
  if (request.type === 'forward') return 'audit.forwardTo'
  if (request.type === 'message') return 'audit.messageTo'
  if (request.type === 'addTask') return `audit.task:${request.note === undefined ? 'task.followUp' : 'task.withNote'}`
  return MUTATION_AUDIT[request.type]
}

function canActOnCase(actor: PhysicianRecord, record: CaseRecord): boolean {
  return actor.role === 'owner' || record.assigneeId === actor.actorId
}

function addInbox(
  state: CaseState,
  actorId: string,
  item: InboxItem,
): CaseState {
  return {
    ...state,
    inbox: { ...state.inbox, [actorId]: [...(state.inbox[actorId] ?? []), item] },
  }
}

function applyMutation(
  state: CaseState,
  actor: PhysicianRecord,
  request: MutationRequest,
  now: string,
): { readonly state: CaseState; readonly result: OperationResult } {
  const fingerprint = stableStringify({
    actorId: actor.actorId,
    type: request.type,
    caseId: request.caseId,
    targetActorId: request.targetActorId,
    body: request.body,
    note: request.note,
    dueDate: request.dueDate,
    reason: request.reason,
    itemCodes: request.itemCodes,
    expectedEvidenceRevision: request.expectedEvidenceRevision,
    context: request.context,
  })
  const previous = state.idempotency[request.idempotencyKey]
  if (previous !== undefined) {
    if (previous.fingerprint !== fingerprint || previous.actorId !== actor.actorId) {
      return {
        state,
        result: fail(409, 'idempotency_conflict'),
      }
    }
    return { state, result: ok(previous.response) }
  }

  const record = visibleCase(state, actor.actorId, request.caseId)
  if (record === undefined) return { state, result: fail(404, 'case_not_found') }
  if (request.expectedRevision !== record.revision) {
    return {
      state,
      result: fail(409, 'revision_conflict', { currentRevision: record.revision }),
    }
  }
  if (request.type !== 'claim' && !canActOnCase(actor, record)) {
    return { state, result: fail(403, 'not_case_assignee') }
  }

  let nextRevision = record.revision + 1
  let status = record.status
  let assigneeId = record.assigneeId
  let tasks = record.tasks
  let messages = record.messages
  let reviewPending = record.reviewPending === true
  let reviewNote = record.reviewNote
  let reviewEvidenceRevision = record.reviewEvidenceRevision
  let forwardContext = record.forwardContext
  let nextState = state
  let auditDetail = mutationDetail(request)
  let auditText: string | undefined
  let auditEvidenceRevision: number | undefined
  let auditContext: string | undefined
  let inboxActor: string | undefined
  let inboxKind: InboxItem['kind'] | undefined
  let inboxText: string | undefined
  let inboxTargetCodes: readonly string[] | undefined
  let messageEvidence: readonly ClarificationEvidenceRef[] | undefined
  let inboxEvidence: readonly ClarificationEvidenceRef[] | undefined
  let inboxContext: string | undefined
  let inboxRecipientActorId: string | undefined

  const text = (value: string | undefined): string | undefined => {
    const trimmed = value?.trim()
    return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed.slice(0, 1000)
  }
  const itemCodes = (request.itemCodes ?? [])
    .filter((code): code is string => typeof code === 'string')
    .map((code) => code.slice(0, 80))
    .filter((code) => code.length > 0)

  if (request.type === 'claim') {
    if (record.assigneeId !== null && actor.role !== 'owner') {
      return { state, result: fail(409, 'case_already_assigned') }
    }
    assigneeId = actor.actorId
    status = 'claimed'
  } else if (request.type === 'forward') {
    const target = request.targetActorId === undefined ? undefined : actorRecord(state, request.targetActorId)
    const context = text(request.context)
    if (target === undefined || target.role !== 'physician' || target.actorId === actor.actorId) {
      return { state, result: fail(422, 'recipient_unavailable') }
    }
    if (!target.jurisdictions.includes(record.jurisdiction)) {
      return { state, result: fail(422, 'recipient_out_of_scope') }
    }
    if (context === undefined) return { state, result: fail(422, 'context_required') }
    assigneeId = target.actorId
    status = 'forwarded'
    forwardContext = context
    inboxActor = target.actorId
    inboxKind = 'forwarded'
    inboxText = context
    inboxContext = context
    inboxRecipientActorId = target.actorId
    auditText = target.displayName
    auditContext = context
  } else if (request.type === 'message') {
    const target =
      request.targetActorId === undefined ? undefined : actorRecord(state, request.targetActorId)
    const body = text(request.body)
    if (target === undefined || target.role !== 'physician' || body === undefined) {
      return { state, result: fail(422, 'recipient_unavailable') }
    }
    if (!target.jurisdictions.includes(record.jurisdiction)) {
      return { state, result: fail(422, 'recipient_out_of_scope') }
    }
    messages = [
      ...record.messages,
      {
        id: `msg_${record.id}_${nextRevision}`,
        kind: 'message',
        fromActorId: actor.actorId,
        toActorId: target.actorId,
        body,
        targetCodes: undefined,
        at: now,
      },
    ]
    inboxActor = target.actorId
    inboxKind = 'message'
    inboxText = body
    auditText = body
  } else if (request.type === 'addTask') {
    const note = text(request.note)
    const dueDate = request.dueDate
    if (dueDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      return { state, result: fail(422, 'invalid_request') }
    }
    tasks = [
      ...record.tasks,
      {
        id: `task_${record.id}_${nextRevision}`,
        kind: 'follow_up',
        titleCode: 'task.followUp',
        note,
        dueDate,
        createdAt: now,
        createdBy: actor.actorId,
        done: false,
      },
    ]
    inboxActor = actor.actorId
    inboxKind = 'task'
    inboxText = note
    auditText = note === undefined ? undefined : `${note}${dueDate === undefined ? '' : ` · ${dueDate}`}`
  } else if (request.type === 'review') {
    const link = record.patientLink
    const currentEvidenceRevision = link?.currentSnapshotRevision
    if (link !== undefined) {
      const snapshot = selectSnapshot(link.snapshots, currentEvidenceRevision)
      if (request.expectedEvidenceRevision !== currentEvidenceRevision || snapshot === undefined) {
        return {
          state,
          result: fail(409, 'evidence_revision_conflict', {
            currentRevision: record.revision,
            currentEvidenceRevision,
          }),
        }
      }
      reviewEvidenceRevision = currentEvidenceRevision
      auditEvidenceRevision = currentEvidenceRevision
      auditDetail = `audit.caseReviewed:${currentEvidenceRevision}`
    } else {
      if (request.expectedEvidenceRevision !== undefined) {
        return {
          state,
          result: fail(409, 'evidence_revision_conflict', { currentRevision: record.revision }),
        }
      }
      // Seed and legacy cases have no recoverable submitted report. The review
      // is still auditable, but no evidence revision is invented.
      reviewEvidenceRevision = undefined
      auditDetail = 'audit.caseReviewed.fallback'
    }
    status = 'reviewed'
    reviewPending = false
    reviewNote = text(request.reason)
    auditText = reviewNote
  } else {
    if (request.targetActorId !== undefined) {
      return { state, result: fail(422, 'recipient_not_allowed') }
    }
    if (request.type !== 'clarification' && itemCodes.length > 0) {
      return { state, result: fail(422, 'invalid_request') }
    }
    const body = text(request.body)
    if (body === undefined) return { state, result: fail(422, 'invalid_request') }
    const link = record.patientLink
    const snapshot =
      request.expectedEvidenceRevision === undefined || link === undefined
        ? undefined
        : selectSnapshot(link.snapshots, request.expectedEvidenceRevision)
    if (request.expectedEvidenceRevision !== undefined && snapshot === undefined) {
      return {
        state,
        result: fail(409, 'evidence_revision_conflict', {
          currentRevision: record.revision,
          currentEvidenceRevision: link?.currentSnapshotRevision,
        }),
      }
    }
    let resolved: { readonly refs: ClarificationEvidenceRef[]; readonly valid: boolean } = {
      refs: [],
      valid: true,
    }
    if (request.type === 'clarification' && itemCodes.length > 0) {
      if (snapshot === undefined) {
        return { state, result: fail(422, 'evidence_revision_required') }
      }
      resolved = evidenceForCodes(snapshot, itemCodes)
      if (!resolved.valid) {
        return { state, result: fail(422, 'invalid_evidence_selection') }
      }
      messageEvidence = resolved.refs
      inboxEvidence = resolved.refs
    }
    const patientId = link?.patientId
    const recipient = patientId === undefined ? undefined : patientRecord(state, patientId)
    messages = [
      ...record.messages,
      {
        id: `msg_${record.id}_${nextRevision}`,
        kind: request.type,
        fromActorId: actor.actorId,
        toActorId: recipient?.actorId ?? 'patient.unlinked',
        body,
        targetCodes: itemCodes.length === 0 ? undefined : itemCodes,
        evidence: messageEvidence,
        at: now,
      },
    ]
    // Only a linked, active patient receives a delivery; seed cases remain
    // audit-and-case-content only, with no invented inbox entry.
    if (recipient !== undefined) {
      inboxActor = recipient.actorId
      inboxKind = request.type
      inboxText = body
      inboxTargetCodes = itemCodes.length === 0 ? undefined : itemCodes
    }
    if (request.type === 'clarification') status = 'awaiting_info'
    auditDetail = `${MUTATION_AUDIT[request.type]}:${record.id}`
    auditText =
      resolved.refs.length === 0
        ? body
        : [body, ...resolved.refs.map((ref) => ref.sourceText)].join(' · ')
  }

  const updated: CaseRecord = {
    ...record,
    status,
    assigneeId,
    reviewPending,
    reviewNote,
    reviewEvidenceRevision,
    forwardContext,
    revision: nextRevision,
    updatedAt: now,
    tasks,
    messages,
    audit: [
      ...record.audit,
      auditOf(record, actor, now, request.type, auditDetail, auditText, auditEvidenceRevision, auditContext),
    ],
  }
  nextState = withCase(nextState, updated)

  if (inboxActor !== undefined && inboxKind !== undefined) {
    const patientRecipient = inboxActor === record.patientLink?.patientId
    nextState = addInbox(nextState, inboxActor, {
      id: `inbox_${record.id}_${nextRevision}_${inboxKind}`,
      actorId: inboxActor,
      caseId: record.id,
      kind: inboxKind,
      summaryCode: inboxKind === 'forwarded' ? 'inbox.forwarded' : `inbox.${inboxKind}`,
      ...(patientRecipient
        ? {
            detailCode: `inbox.${inboxKind}.detail:${record.reference}`,
            assessmentRevision: record.patientLink?.currentRevision,
          }
        : {}),
      ...(inboxText === undefined ? {} : { detailText: inboxText }),
      ...(inboxTargetCodes === undefined ? {} : { targetCodes: inboxTargetCodes }),
      ...(inboxEvidence === undefined ? {} : { evidence: inboxEvidence }),
      ...(inboxContext === undefined ? {} : { context: inboxContext }),
      ...(inboxRecipientActorId === undefined ? {} : { recipientActorId: inboxRecipientActorId }),
      createdAt: now,
      read: false,
    })
  }

  const response = {
    caseId: record.id,
    revision: updated.revision,
    status: updated.status,
    assigneeId: updated.assigneeId,
    type: request.type,
    inboxDelivered: inboxActor !== undefined,
    evidenceRevision: auditEvidenceRevision,
    idempotencyKey: request.idempotencyKey,
  }
  nextState = {
    ...nextState,
    idempotency: {
      ...nextState.idempotency,
      [request.idempotencyKey]: {
        key: request.idempotencyKey,
        fingerprint,
        actorId: actor.actorId,
        response,
        at: now,
      },
    },
  }
  return { state: nextState, result: ok(response) }
}

function ownAssessment(
  state: CaseState,
  patientId: string,
  assessmentId: string,
): SavedAssessment | undefined {
  const record = state.assessments[assessmentId]
  return record?.patientId === patientId ? record : undefined
}

function serverAssessmentIdFor(patientId: string): string {
  const suffix = patientId.startsWith('actor_patient_') ? patientId.slice('actor_patient_'.length) : patientId
  return asAssessmentId(`asm_patient_${suffix}`)
}

export function patientCaseIdFor(idempotencyKey: string): string {
  return `case_patient_${idempotencyKey.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48)}`
}

/** Stable report identity derived from the idempotency key, never per attempt. */
export function patientReportIdFor(operation: 'submit' | 'share', idempotencyKey: string): string {
  return `report_${operation}_${idempotencyKey.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48)}`
}

function selectSnapshot(
  snapshots: readonly SubmittedSnapshot[],
  revision?: number,
  reportId?: string,
): SubmittedSnapshot | undefined {
  if (reportId !== undefined) {
    return snapshots.find((entry) => entry.reportId === reportId)
  }
  if (revision !== undefined) {
    return snapshots.find((entry) => entry.revision === revision)
  }
  return snapshots.at(-1)
}

function isRenderLocale(value: string): value is InterfaceLocale {
  return value === 'pt-BR' || value === 'en-US'
}

/**
 * Frozen evidence predates the explicit draft/submitted marker. The stored
 * report body is never edited; only the wire marker is restored on read so an
 * old submitted snapshot cannot be mistaken for a later saved draft.
 */
function frozenReport(
  snapshot: SubmittedSnapshot | undefined,
  locale: InterfaceLocale,
) {
  if (snapshot?.evidence.state !== 'available') return undefined
  const report = snapshot.evidence.reports[locale]
  return report === undefined ? undefined : { ...report, source: 'submitted' as const }
}

/** Compact, version-derived evidence for the case detail header and groups. */
function detailEvidence(record: CaseRecord, snapshot?: SubmittedSnapshot) {
  const report = frozenReport(snapshot, 'pt-BR') ?? frozenReport(snapshot, 'en-US')
  const latestRevision = record.patientLink?.currentSnapshotRevision
  const revision = snapshot?.revision
  const available = report !== undefined
  const outcome = report?.fhs7.outcome
  const factCodes = available
    ? [...new Set((report?.facts ?? []).map((fact) => fact.concept))]
    : record.factCodes
  const pedigreeCodes = available
    ? [
        ...new Set([
          ...(report?.pedigree ?? []).map((person) =>
            person.isProband ? 'pedigree.proband' : `pedigree.${person.id}`,
          ),
          ...(report?.pedigree ?? []).flatMap((person) =>
            person.relationshipCodes.map((code) => `pedigree.${code}`),
          ),
        ]),
      ]
    : record.pedigreeCodes
  const sourceIds = available
    ? [
        ...new Set([
          ...(report?.facts ?? []).map((fact) => fact.source),
          ...(report?.guidance.sourceIds ?? []),
        ]),
      ]
    : record.sourceIds
  const proposalCodes = available
    ? (report?.reviewQueue ?? []).map((item) => `${item.status}:${item.concept}`)
    : record.proposalCodes
  return {
    revision,
    latestRevision,
    historical: revision !== undefined && latestRevision !== undefined && revision !== latestRevision,
    source: available ? ('submitted' as const) : ('case' as const),
    reportId: snapshot?.reportId,
    availability: snapshot?.evidence.state ?? 'unavailable',
    factCodes,
    pedigreeCodes,
    sourceIds,
    proposalCodes,
    fhs7Outcome: outcome === 'positive' || outcome === 'indeterminate' || outcome === 'negative'
      ? outcome
      : undefined,
    fhs7Items: (report?.fhs7.items ?? []).map((item) => ({
      id: item.id,
      status: item.status,
      rationaleCode: item.rationaleCode,
    })),
    guidanceJurisdiction: report?.guidance.jurisdiction ?? record.jurisdiction,
    guidancePath: report?.guidance.path,
    guidanceSourceIds: report?.guidance.sourceIds ?? [],
    bcratAvailable: false,
    bcratReasonCode: 'bcrat.unavailable',
  }
}

/**
 * Clarification choices are derived only from a frozen submitted revision. The
 * browser receives stable codes plus verbatim source text; presentation labels
 * stay in the locale layer. Seed and unrecoverable legacy snapshots yield no
 * targeted choices rather than invented evidence.
 */
export function clarificationChoicesFor(snapshot: SubmittedSnapshot | undefined): ClarificationChoice[] {
  const report = frozenReport(snapshot, 'pt-BR') ?? frozenReport(snapshot, 'en-US')
  if (report === undefined) return []
  const choices: ClarificationChoice[] = []
  const seen = new Set<string>()
  const push = (choice: ClarificationChoice): void => {
    if (seen.has(choice.code)) return
    seen.add(choice.code)
    choices.push(choice)
  }
  for (const item of report.reviewQueue) {
    if (item.status !== 'proposed' && item.status !== 'contradicted' && item.status !== 'rejected') continue
    push({
      kind: 'unresolved',
      code: `review:${item.status}:${item.concept}:${item.subjectId}`,
      labelCode: item.concept,
      sourceText: item.original,
      subjectId: item.subjectId,
    })
  }
  for (const item of report.fhs7.items) {
    if (item.status !== 'unknown' && item.status !== 'conflicting') continue
    const related = report.reviewQueue.find((entry) => entry.concept === item.id || entry.status === item.status)
    push({
      kind: 'fhs7',
      code: `fhs:${item.id}:${item.rationaleCode}`,
      labelCode: item.id,
      sourceText: related?.original ?? `${item.status} · ${item.rationaleCode}`,
      subjectId: related?.subjectId,
    })
  }
  return choices.slice(0, 24)
}

function evidenceForCodes(
  snapshot: SubmittedSnapshot | undefined,
  codes: readonly string[],
): { readonly refs: ClarificationEvidenceRef[]; readonly valid: boolean } {
  if (codes.length === 0) return { refs: [], valid: true }
  const choices = clarificationChoicesFor(snapshot)
  const refs = codes.flatMap((code) => {
    const choice = choices.find((entry) => entry.code === code)
    return choice === undefined
      ? []
      : [{
          code: choice.code,
          labelCode: choice.labelCode,
          sourceText: choice.sourceText,
          subjectId: choice.subjectId,
        }]
  })
  return { refs, valid: refs.length === codes.length }
}

function patientAudit(
  caseId: string,
  patientId: string,
  now: string,
  type: string,
  detailCode: string,
  revision: number,
): AuditEvent {
  return {
    id: `audit_${caseId}_${type}_${revision}`,
    caseId,
    actorId: patientId,
    actorRole: 'patient',
    at: now,
    revision,
    type,
    detailCode,
  }
}

/** Apply one server-only operation atomically at the state level. */
export function applyOperation(
  state: CaseState,
  message: StoreMessage,
  bcratDependencies: BcratServerDependencies = {},
): { readonly state: CaseState; readonly result: OperationResult } {
  const patientOp = isPatientOp(message.op)
  const patient = patientOp ? patientRecord(state, message.actorId) : undefined
  if (patientOp && message.op !== 'patientSession' && patient === undefined) {
    return { state, result: fail(401, 'patient_session_required') }
  }
  const actor = state.physicians[message.actorId]
  if (!patientOp && message.op !== 'seed' && (actor === undefined || !actor.active)) {
    return { state, result: fail(403, 'actor_unavailable') }
  }

  switch (message.op) {
    case 'seed': {
      if (actor === undefined || actor.role !== 'owner' || !actor.active) {
        return { state, result: fail(403, 'owner_required') }
      }
      const seeded = seedState(state, message.jury)
      return {
        state: seeded,
        result: ok({
          seeded: state.seededAt === null,
          seededAt: seeded.seededAt,
          caseCount: Object.keys(seeded.cases).length,
          physicians: Object.values(seeded.physicians).map((record) => ({
            ...actorSummary(record),
            active: record.active,
          })),
        }),
      }
    }
    case 'session': {
      if (actor === undefined) return { state, result: fail(403, 'actor_unavailable') }
      return { state, result: ok(actorSummary(actor)) }
    }
    case 'patientSession': {
      if (!isPatientActorId(message.actorId)) return { state, result: fail(422, 'invalid_patient_identity') }
      if (!isRenderLocale(message.locale)) return { state, result: fail(422, 'invalid_locale') }
      if (patient !== undefined) {
        return { state, result: ok(patientSummary(patient)) }
      }
      const existing = state.patients[message.actorId]
      if (existing !== undefined) return { state, result: fail(403, 'patient_inactive') }
      const created: PatientRecord = {
        actorId: asActorId(message.actorId),
        alias: message.alias.slice(0, 40) || 'Paciente sintético',
        locale: message.locale,
        active: true,
        createdAt: message.now,
      }
      return {
        state: { ...state, patients: { ...state.patients, [created.actorId]: created } },
        result: ok(patientSummary(created)),
      }
    }
    case 'patientLoad': {
      if (patient === undefined) return { state, result: fail(401, 'patient_session_required') }
      const saved = ownAssessment(state, patient.actorId, serverAssessmentIdFor(patient.actorId))
      return {
        state,
        result: ok({
          actor: patientSummary(patient),
          assessment: saved === undefined ? null : projectPatientAssessment(saved.assessment),
          saved: saved === undefined ? null : savedSummary(saved, state),
        }),
      }
    }
    case 'patientAdopt': {
      if (patient === undefined) return { state, result: fail(401, 'patient_session_required') }
      const fingerprint = stableStringify({
        operation: 'patientAdopt',
        actorId: patient.actorId,
        payload: message.payload,
        locale: message.locale,
      })
      const replay = replayPatientOrFail(state, message.idempotencyKey, fingerprint, patient.actorId)
      if (replay !== undefined) return { state, result: replay }
      const assessmentId = serverAssessmentIdFor(patient.actorId)
      if (ownAssessment(state, patient.actorId, assessmentId) !== undefined) {
        return { state, result: fail(409, 'assessment_exists', { assessmentId }) }
      }
      if (!isRenderLocale(message.locale)) return { state, result: fail(422, 'invalid_locale') }
      const imported = parseSyntheticGuestDraft(message.payload)
      if (imported === undefined) return { state, result: fail(422, 'invalid_assessment') }
      const adopted = adoptAssessment(
        imported,
        asActorId(patient.actorId),
        asAssessmentId(assessmentId),
        message.now,
        `adopt_${message.idempotencyKey}`,
        bcratDependencies,
      )
      const saved: SavedAssessment = {
        assessmentId,
        patientId: patient.actorId,
        revision: adopted.revision,
        assessment: adopted,
        source: 'imported_draft',
        createdAt: message.now,
        updatedAt: message.now,
      }
      const response = {
        actor: patientSummary(patient),
        assessment: projectPatientAssessment(adopted),
        saved: savedSummary(saved),
      }
      const next = remember(
        { ...state, assessments: { ...state.assessments, [assessmentId]: saved } },
        message.idempotencyKey,
        fingerprint,
        patient.actorId,
        response,
        message.now,
      )
      return { state: next, result: ok(response) }
    }
    case 'patientSave': {
      if (patient === undefined) return { state, result: fail(401, 'patient_session_required') }
      const fingerprint = stableStringify({
        operation: 'patientSave',
        actorId: patient.actorId,
        assessmentId: message.assessmentId,
        expectedRevision: message.expectedRevision,
        payload: message.payload,
      })
      const replay = replayPatientOrFail(state, message.idempotencyKey, fingerprint, patient.actorId)
      if (replay !== undefined) return { state, result: replay }
      const current = ownAssessment(state, patient.actorId, message.assessmentId)
      if (current === undefined) return { state, result: fail(404, 'assessment_not_found') }
      if (message.expectedRevision !== current.revision) {
        return { state, result: fail(409, 'revision_conflict', { currentRevision: current.revision }) }
      }
      const succeeded = replaySuccessorCommands(
        current,
        message.payload,
        asActorId(patient.actorId),
        message.now,
        message.idempotencyKey,
        bcratDependencies,
      )
      if (!succeeded.ok) {
        return {
          state,
          result: fail(succeeded.status, succeeded.code, {
            currentRevision: succeeded.currentRevision,
            ...(succeeded.issues === undefined ? {} : { issues: succeeded.issues }),
          }),
        }
      }
      const saved: SavedAssessment = {
        ...current,
        revision: succeeded.assessment.revision,
        assessment: succeeded.assessment,
        source: 'patient_saved',
        updatedAt: message.now,
      }
      const summary = savedSummary(saved, state)
      const response = {
        assessment: projectPatientAssessment(saved.assessment),
        saved: summary,
        submittedCaseRevision: summary.submittedCaseRevision,
        submittedReportRevision: summary.submittedReportRevision,
      }
      const next = remember(
        { ...state, assessments: { ...state.assessments, [saved.assessmentId]: saved } },
        message.idempotencyKey,
        fingerprint,
        patient.actorId,
        response,
        message.now,
      )
      return { state: next, result: ok(response) }
    }
    case 'patientReport': {
      if (patient === undefined) return { state, result: fail(401, 'patient_session_required') }
      if (!isRenderLocale(message.renderLocale)) return { state, result: fail(422, 'invalid_locale') }
      const saved = ownAssessment(state, patient.actorId, message.assessmentId)
      if (saved === undefined) return { state, result: fail(404, 'assessment_not_found') }
      if (message.revision !== undefined) {
        const linkRecord = Object.values(state.cases).find(
          (record) =>
            record.patientLink?.patientId === patient.actorId &&
            record.patientLink.assessmentId === saved.assessmentId,
        )
        const snapshot = selectSnapshot(linkRecord?.patientLink?.snapshots ?? [], message.revision)
        if (snapshot === undefined) {
          return { state, result: fail(410, 'revision_unavailable') }
        }
        const frozen = frozenReport(snapshot, message.renderLocale)
        if (frozen !== undefined) return { state, result: ok(frozen) }
        return { state, result: fail(410, 'snapshot_unavailable') }
      }
      return {
        state,
        result: ok(
          buildPatientReport(
            saved.assessment,
            message.reportId,
            message.now,
            message.renderLocale,
            'draft',
          ),
        ),
      }
    }
    case 'patientSubmit': {
      if (patient === undefined) return { state, result: fail(401, 'patient_session_required') }
      const fingerprint = stableStringify({
        operation: 'patientSubmit',
        actorId: patient.actorId,
        assessmentId: message.assessmentId,
        expectedRevision: message.expectedRevision,
        caseId: message.caseId,
        reportId: message.reportId,
        jurisdiction: message.jurisdiction,
      })
      const replay = replayOrFail(state, message.idempotencyKey, fingerprint, patient.actorId)
      if (replay !== undefined) return { state, result: replay }
      const saved = ownAssessment(state, patient.actorId, message.assessmentId)
      if (saved === undefined) return { state, result: fail(404, 'assessment_not_found') }
      if (message.expectedRevision !== saved.revision) {
        return { state, result: fail(409, 'revision_conflict', { currentRevision: saved.revision }) }
      }
      const jurisdiction = saved.assessment.guidanceJurisdiction
      if (jurisdiction === 'UNSPECIFIED') return { state, result: fail(422, 'jurisdiction_unspecified') }
      if (message.jurisdiction !== jurisdiction) return { state, result: fail(422, 'jurisdiction_mismatch') }
      const caseId = patientCaseIdFor(message.idempotencyKey)
      if (message.caseId !== caseId) return { state, result: fail(422, 'invalid_case_id') }
      const prior = Object.values(state.cases).find(
        (record) => record.patientLink?.assessmentId === saved.assessmentId,
      )
      if (prior !== undefined) {
        return { state, result: fail(409, 'already_submitted', { caseId: prior.id }) }
      }
      if (state.cases[caseId] !== undefined) return { state, result: fail(409, 'case_exists') }
      const summary = deriveCaseSummary(saved.assessment, message.reportId, message.now)
      const snapshot: SubmittedSnapshot = summary.snapshot
      const record: CaseRecord = {
        id: caseId,
        reference: `PT-${caseId.slice(-8).toUpperCase()}`,
        subjectCode: 'subject.synthetic.patient',
        jurisdiction,
        status: 'new',
        assigneeId: null,
        createdAt: message.now,
        updatedAt: message.now,
        revision: 1,
        fhs7Version: summary.fhs7Version,
        fhs7Outcome: summary.fhs7Outcome,
        fhs7Indeterminate: summary.fhs7Indeterminate,
        bcratState: summary.bcratState,
        bcratStatus: summary.bcratStatus,
        bcratReasonCodes: [...summary.bcratReasonCodes],
        bcratProbability: null,
        bcratDistribution: null,
        factCodes: summary.factCodes,
        pedigreeCodes: summary.pedigreeCodes,
        sourceIds: summary.sourceIds,
        proposalCodes: summary.proposalCodes,
        tasks: [],
        messages: [],
        audit: [
          patientAudit(
            caseId,
            patient.actorId,
            message.now,
            'patientSubmitted',
            `audit.patientSubmitted:${saved.assessmentId}:${saved.revision}`,
            1,
          ),
        ],
        summarySource: 'patient_submission',
        patientLink: {
          patientId: patient.actorId,
          assessmentId: saved.assessmentId,
          currentRevision: saved.revision,
          submittedRevision: saved.revision,
          submittedAt: message.now,
          currentReportId: message.reportId,
          source: 'patient_submission',
          history: [],
          snapshots: [snapshot],
          currentSnapshotRevision: snapshot.revision,
        },
      }
      const response = {
        caseId,
        caseRevision: record.revision,
        assessmentId: saved.assessmentId,
        assessmentRevision: saved.revision,
        submittedCaseRevision: record.revision,
        submittedReportRevision: snapshot.revision,
        reportId: message.reportId,
        idempotencyKey: message.idempotencyKey,
      }
      const next = remember(
        {
          ...state,
          cases: { ...state.cases, [caseId]: record },
          assessments: {
            ...state.assessments,
            [saved.assessmentId]: {
              ...saved,
              submittedCaseId: caseId,
              submittedRevision: saved.revision,
            },
          },
        },
        message.idempotencyKey,
        fingerprint,
        patient.actorId,
        response,
        message.now,
      )
      return { state: next, result: ok(response) }
    }
    case 'patientShare': {
      if (patient === undefined) return { state, result: fail(401, 'patient_session_required') }
      const fingerprint = stableStringify({
        operation: 'patientShare',
        actorId: patient.actorId,
        caseId: message.caseId,
        expectedCaseRevision: message.expectedCaseRevision,
        expectedAssessmentRevision: message.expectedAssessmentRevision,
        reportId: message.reportId,
      })
      const replay = replayOrFail(state, message.idempotencyKey, fingerprint, patient.actorId)
      if (replay !== undefined) return { state, result: replay }
      const record = state.cases[message.caseId]
      const link = record?.patientLink
      if (record === undefined || link === undefined || link.patientId !== patient.actorId) {
        return { state, result: fail(404, 'case_not_found') }
      }
      if (message.expectedCaseRevision !== record.revision) {
        const savedForConflict = ownAssessment(state, patient.actorId, link.assessmentId)
        return {
          state,
          result: fail(409, 'revision_conflict', {
            currentRevision: record.revision,
            currentCaseRevision: record.revision,
            ...(savedForConflict === undefined
              ? {}
              : { currentAssessmentRevision: savedForConflict.revision }),
          }),
        }
      }
      const saved = ownAssessment(state, patient.actorId, link.assessmentId)
      if (saved === undefined) return { state, result: fail(404, 'assessment_not_found') }
      const revisions = {
        currentCaseRevision: record.revision,
        currentAssessmentRevision: saved.revision,
      }
      if (message.expectedAssessmentRevision !== saved.revision) {
        return { state, result: fail(409, 'revision_conflict', revisions) }
      }
      if (saved.revision <= link.currentRevision) {
        return { state, result: fail(409, 'no_newer_revision', revisions) }
      }
      const summary = deriveCaseSummary(saved.assessment, message.reportId, message.now)
      const snapshot: SubmittedSnapshot = summary.snapshot
      const revision = record.revision + 1
      const updated: CaseRecord = {
        ...record,
        revision,
        // A patient answer closes an awaiting-information pause or a prior
        // review and makes the newly shared evidence pending a fresh decision.
        status:
          record.status === 'awaiting_info' || record.status === 'reviewed'
            ? record.assigneeId === null
              ? 'new'
              : 'claimed'
            : record.status,
        reviewPending: true,
        updatedAt: message.now,
        fhs7Version: summary.fhs7Version,
        fhs7Outcome: summary.fhs7Outcome,
        fhs7Indeterminate: summary.fhs7Indeterminate,
        bcratState: summary.bcratState,
        bcratStatus: summary.bcratStatus,
        bcratReasonCodes: [...summary.bcratReasonCodes],
        factCodes: summary.factCodes,
        pedigreeCodes: summary.pedigreeCodes,
        sourceIds: summary.sourceIds,
        proposalCodes: summary.proposalCodes,
        audit: [
          ...record.audit,
          patientAudit(
            record.id,
            patient.actorId,
            message.now,
            'patientRevisionShared',
            `audit.patientRevisionShared:${saved.revision}`,
            revision,
          ),
        ],
        patientLink: {
          ...link,
          currentRevision: saved.revision,
          currentReportId: message.reportId,
          history: [
            ...link.history,
            {
              revision: link.currentRevision,
              fhs7Outcome: record.fhs7Outcome,
              fhs7Version: record.fhs7Version,
              bcratState: record.bcratState,
              bcratStatus: record.bcratStatus ?? 'unmapped',
              bcratReasonCodes: [...(record.bcratReasonCodes ?? [])],
              reportId: link.currentReportId,
              recordedAt: record.updatedAt,
              evidence: { state: 'unavailable', reasonCode: 'snapshot.unrecoverable' },
            },
          ],
          snapshots: [...link.snapshots, snapshot],
          currentSnapshotRevision: snapshot.revision,
        },
      }
      const inboxItem: InboxItem = {
        id: `inbox_${record.id}_${revision}_revision_shared`,
        actorId: patient.actorId,
        caseId: record.id,
        kind: 'revision_shared',
        summaryCode: 'inbox.revisionShared',
        detailCode: `inbox.revisionShared.detail:${saved.revision}`,
        detailText: undefined,
        targetCodes: undefined,
        assessmentRevision: saved.revision,
        createdAt: message.now,
        read: false,
      }
      const response = {
        caseId: record.id,
        caseRevision: revision,
        assessmentId: saved.assessmentId,
        assessmentRevision: saved.revision,
        submittedCaseRevision: revision,
        submittedReportRevision: snapshot.revision,
        reportId: message.reportId,
        idempotencyKey: message.idempotencyKey,
      }
      const next = remember(
        {
          ...state,
          cases: { ...state.cases, [record.id]: updated },
          inbox: { ...state.inbox, [patient.actorId]: [...(state.inbox[patient.actorId] ?? []), inboxItem] },
        },
        message.idempotencyKey,
        fingerprint,
        patient.actorId,
        response,
        message.now,
      )
      return { state: next, result: ok(response) }
    }
    case 'patientInbox': {
      if (patient === undefined) return { state, result: fail(401, 'patient_session_required') }
      const items = (state.inbox[patient.actorId] ?? [])
        .slice()
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        .map((item) => ({ ...item, reference: state.cases[item.caseId]?.reference }))
      return { state, result: ok({ actorId: patient.actorId, items }) }
    }
    case 'patientReset': {
      if (patient === undefined) return { state, result: fail(401, 'patient_session_required') }
      const saved = ownAssessment(state, patient.actorId, message.assessmentId)
      if (saved !== undefined && message.expectedRevision !== saved.revision) {
        return { state, result: fail(409, 'revision_conflict', { currentRevision: saved.revision }) }
      }
      const deactivated: PatientRecord = { ...patient, active: false }
      return {
        state: {
          ...state,
          patients: { ...state.patients, [patient.actorId]: deactivated },
        },
        result: ok({
          ended: true,
          submittedCaseId: saved?.submittedCaseId ?? null,
          noteCode: 'patient.reset.note',
        }),
      }
    }
    case 'workspace': {
      if (actor === undefined) return { state, result: fail(403, 'actor_unavailable') }
      const cases = listVisibleCases(state, actor.actorId, message.filters)
      return {
        state,
        result: ok({
          actor: actorSummary(actor),
          cases: cases.map(caseSummary),
          metrics: computeMetrics(cases, message.now),
          forwardCandidates: forwardCandidates(state, cases, actor.actorId),
        }),
      }
    }
    case 'detail': {
      const record = visibleCase(state, actor?.actorId ?? '', message.caseId)
      if (record === undefined) return { state, result: fail(404, 'case_not_found') }
      const snapshot =
        record.patientLink === undefined
          ? undefined
          : selectSnapshot(record.patientLink.snapshots, message.revision, message.reportId)
      if (
        (message.revision !== undefined || message.reportId !== undefined) &&
        snapshot === undefined
      ) {
        return { state, result: fail(410, 'revision_unavailable') }
      }
      return {
        state,
        result: ok({
          ...record,
          reviewPending: record.reviewPending === true,
          submittedRevisions: (record.patientLink?.snapshots ?? []).map((entry) => ({
            revision: entry.revision,
            reportId: entry.reportId,
            recordedAt: entry.recordedAt,
            availability: entry.evidence.state,
          })),
          evidenceSummary: detailEvidence(record, snapshot),
          clarificationChoices: clarificationChoicesFor(snapshot),
          forwardCandidates:
            actor === undefined ? {} : forwardCandidates(state, [record], actor.actorId),
        }),
      }
    }
    case 'export': {
      const record = visibleCase(state, actor?.actorId ?? '', message.caseId)
      if (record === undefined) return { state, result: fail(404, 'case_not_found') }
      if (message.expectedCaseRevision !== undefined && message.expectedCaseRevision !== record.revision) {
        return {
          state,
          result: fail(409, 'revision_conflict', { currentRevision: record.revision }),
        }
      }
      const link = record.patientLink
      const revisions = (link?.snapshots ?? []).map((entry) => ({
        revision: entry.revision,
        reportId: entry.reportId,
        recordedAt: entry.recordedAt,
        availability: entry.evidence.state,
      }))
      const renderLocale = message.renderLocale ?? 'pt-BR'
      const snapshot = link === undefined ? undefined : selectSnapshot(link.snapshots, message.revision, message.reportId)
      const report = frozenReport(snapshot, renderLocale)
      const selection = {
        caseId: record.id,
        caseRevision: record.revision,
        assessmentId: link?.assessmentId,
        assessmentRevision: snapshot?.revision ?? link?.currentSnapshotRevision,
        reportId: snapshot?.reportId,
        jurisdiction: record.jurisdiction,
        modelReferencePopulation: report?.modelReferencePopulation ?? 'unavailable',
      }
      const evidence =
        snapshot === undefined
          ? { state: 'unavailable', reasonCode: 'snapshot.unrecoverable' }
          : snapshot.evidence.state === 'available' && report !== undefined
            ? {
                state: 'available',
                report,
                reportId: snapshot.reportId,
                assessmentRevision: snapshot.revision,
                recordedAt: snapshot.recordedAt,
              }
            : { state: 'unavailable', reasonCode: 'snapshot.unrecoverable', reportId: snapshot.reportId }
      return {
        state,
        result: ok({
          case: record,
          snapshot: {
            watermarkCode: 'export.watermark',
            generatedAt: message.now,
            fhs7Version: record.fhs7Version,
            bcratState: record.bcratState,
            bcratStatus: record.bcratStatus ?? 'unmapped',
            bcratReasonCodes: [...(record.bcratReasonCodes ?? [])],
            probabilityAvailable: false,
          },
          revisions,
          selection,
          evidence,
        }),
      }
    }
    case 'inbox': {
      const items = (state.inbox[message.actorId] ?? [])
        .slice()
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      return { state, result: ok({ actorId: message.actorId, items }) }
    }
    case 'mutate': {
      if (actor === undefined) return { state, result: fail(403, 'actor_unavailable') }
      return applyMutation(state, actor, message.request, message.now)
    }
  }
}
