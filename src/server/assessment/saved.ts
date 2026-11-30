/**
 * Server-only adoption and validation of untrusted assessment payloads.
 *
 * Browser drafts are evidence, not authority. The owning service re-keys an
 * imported draft to a server identifier, establishes patient ownership and an
 * authoritative revision, and re-runs every domain invariant. Later writes must
 * be a contiguous successor batch of the stored value, so a stale or fabricated
 * client snapshot cannot overwrite confirmed history.
 */

import {
  applyCommand,
  asActorId,
  asAssessmentId,
  asAuditEventId,
  asDerivedRunId,
  asRevision,
  auditEventId,
  confirmedInputIdentity,
  validateAssessment,
} from '../../domain/assessment'
import type {
  ActorId,
  Assessment,
  AssessmentCommand,
  AssessmentId,
  AuditEvent,
  CommandType,
  DomainIssue,
  Revision,
} from '../../domain/assessment'
import {
  evaluateFhs7,
  evaluateGuidance,
  FHS7_INSTRUMENT,
  FHS7_VERSION,
  GUIDANCE_CATALOG_VERSION,
  guidanceInstrumentId,
} from '../../domain/instruments'
import { FIXTURE_ASSESSMENT_ID, FIXTURE_OWNER_ID } from '../../domain/assessment/fixture'
import { BCRAT_INSTRUMENT } from '../../domain/instruments'
import { evaluateBcrat, UNAVAILABLE_BCRAT_DEPENDENCIES } from './bcrat-service'
import type { BcratServerDependencies } from './bcrat-service'
import type { SavedAssessment } from '../cases/types'

export interface ValidatedImport {
  readonly assessment: Assessment
  readonly issues: readonly DomainIssue[]
}

interface Identified {
  readonly id: string
  readonly assessmentId: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function collection(value: unknown): value is Record<string, Record<string, unknown>> {
  return isRecord(value) && Object.values(value).every(isRecord)
}

function isAuditEvent(value: unknown): value is AuditEvent {
  if (!isRecord(value)) return false
  if (
    typeof value.id !== 'string' ||
    typeof value.assessmentId !== 'string' ||
    typeof value.eventId !== 'string' ||
    typeof value.commandType !== 'string' ||
    typeof value.expectedRevision !== 'number' ||
    !Number.isInteger(value.expectedRevision) ||
    typeof value.resultingRevision !== 'number' ||
    !Number.isInteger(value.resultingRevision) ||
    typeof value.timestamp !== 'string' ||
    typeof value.summary !== 'string' ||
    !isRecord(value.actor) ||
    typeof value.actor.actorId !== 'string' ||
    typeof value.actor.role !== 'string' ||
    (value.targetId !== undefined && typeof value.targetId !== 'string')
  ) {
    return false
  }
  return true
}

/** Structural gate before the pure domain validator sees a client payload. */
export function parseAssessment(value: unknown): Assessment | undefined {
  if (!isRecord(value)) return undefined
  if (
    typeof value.id !== 'string' ||
    typeof value.ownerId !== 'string' ||
    typeof value.revision !== 'number' ||
    !Number.isInteger(value.revision) ||
    value.revision < 0 ||
    typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string' ||
    !collection(value.persons) ||
    !collection(value.relationships) ||
    !collection(value.cancerEvents) ||
    !collection(value.assertions) ||
    !collection(value.sources) ||
    !collection(value.derivedRuns) ||
    !Array.isArray(value.audit) ||
    !value.audit.every(isAuditEvent)
  ) {
    return undefined
  }
  const candidate = value as unknown as Assessment
  return validateAssessment(candidate).length === 0 ? candidate : undefined
}

function rekey<T extends Identified>(
  source: Readonly<Record<string, T>>,
  assessmentId: AssessmentId,
): Record<string, T> {
  return Object.fromEntries(
    Object.values(source).map((entity) => [
      entity.id,
      { ...entity, assessmentId },
    ]),
  ) as Record<string, T>
}

function plainPayload(value: object): Readonly<Record<string, unknown>> {
  return JSON.parse(JSON.stringify(value)) as Readonly<Record<string, unknown>>
}

/**
 * Record authoritative FHS-7, care-navigation and BCRAT status/results from
 * the stored aggregate. Client-computed runs are evidence of a browser
 * preview, never an authoritative clinical payload. BCRAT parameters are
 * supplied only through the host dependency, never from the assessment.
 */
export function recordServerDerivedRuns(
  assessment: Assessment,
  patientId: ActorId,
  now: string,
  eventPrefix: string,
  dependencies: BcratServerDependencies = UNAVAILABLE_BCRAT_DEPENDENCIES,
): Assessment {
  const fhs7 = evaluateFhs7(assessment)
  const guidance = evaluateGuidance({ assessment, fhs7 })
  const bcrat = evaluateBcrat(assessment, dependencies)
  const instruments: readonly { readonly instrument: string; readonly version: string; readonly payload: Readonly<Record<string, unknown>> }[] = [
    { instrument: FHS7_INSTRUMENT, version: FHS7_VERSION, payload: plainPayload(fhs7) },
    {
      instrument: guidanceInstrumentId(assessment.guidanceJurisdiction),
      version: GUIDANCE_CATALOG_VERSION,
      payload: plainPayload(guidance),
    },
    { instrument: BCRAT_INSTRUMENT, version: bcrat.mappingVersion, payload: plainPayload(bcrat) },
  ]
  let current = assessment
  instruments.forEach((spec, index) => {
    const identity = confirmedInputIdentity(current, spec.instrument)
    const outcome = applyCommand(
      current,
      {
        type: 'recordDerivedRun',
        expectedRevision: current.revision,
        assessmentId: current.id,
        expectedInputIdentity: identity,
        run: {
          id: asDerivedRunId(
            `${eventPrefix}_${index === 0 ? 'fhs7' : index === 1 ? 'guidance' : 'bcrat'}`,
          ),
          assessmentId: current.id,
          instrument: spec.instrument,
          version: spec.version,
          inputRevision: current.revision,
          inputIdentity: identity,
          createdAt: now,
          payload: spec.payload,
        },
      },
      {
        actor: { actorId: patientId, role: 'patient' },
        eventId: `${eventPrefix}_run_${index}`,
        timestamp: now,
      },
    )
    if (!outcome.ok) throw new Error(`server derived run rejected: ${outcome.error.code}`)
    current = outcome.assessment
  })
  return current
}

/**
 * Adopt one validated synthetic browser draft under server-owned identity.
 * Entity IDs, provenance spans and assertions are preserved; client-computed
 * derived runs are discarded and recreated from the server snapshot.
 */
export function adoptAssessment(
  imported: Assessment,
  patientId: ActorId,
  assessmentId: AssessmentId,
  now: string,
  eventId: string,
  dependencies: BcratServerDependencies = UNAVAILABLE_BCRAT_DEPENDENCIES,
): Assessment {
  const revision = asRevision(imported.revision + 1)
  const adopted: Assessment = {
    ...imported,
    id: assessmentId,
    ownerId: patientId,
    revision,
    updatedAt: now,
    persons: rekey(imported.persons, assessmentId),
    relationships: rekey(imported.relationships, assessmentId),
    cancerEvents: rekey(imported.cancerEvents, assessmentId),
    assertions: rekey(imported.assertions, assessmentId),
    sources: rekey(imported.sources, assessmentId),
    // Guest instrument output is not evidence; derive it below under the
    // verified patient identity instead of promoting browser payloads.
    derivedRuns: {},
    audit: [
      ...imported.audit.map((event) => ({ ...event, assessmentId })),
      {
        id: asAuditEventId(`audit_${eventId}`),
        assessmentId,
        eventId,
        actor: { actorId: patientId, role: 'patient' },
        commandType: 'server.adoptDraft',
        expectedRevision: imported.revision,
        resultingRevision: revision,
        timestamp: now,
        summary: 'Browser draft adopted under server-owned patient identity',
      },
    ],
  }
  if (validateAssessment(adopted).length > 0) {
    throw new Error('adopted assessment failed validation')
  }
  return recordServerDerivedRuns(adopted, patientId, now, `derive_${eventId}`, dependencies)
}

/** Only the documented synthetic guest fixture may be adopted as a draft. */
export function parseSyntheticGuestDraft(value: unknown): Assessment | undefined {
  const imported = parseAssessment(value)
  if (imported === undefined) return undefined
  if (imported.id !== FIXTURE_ASSESSMENT_ID || imported.ownerId !== FIXTURE_OWNER_ID) return undefined
  if (
    imported.audit.some(
      (event) =>
        event.actor.role === 'patient' ||
        event.actor.actorId.startsWith('actor_patient_') ||
        !['synthetic', 'owner', 'physician'].includes(event.actor.role),
    )
  ) {
    return undefined
  }
  if (
    Object.values(imported.derivedRuns).some((run) =>
      /bcrat/i.test(run.instrument) || /probability/i.test(JSON.stringify(run.payload)),
    )
  ) {
    return undefined
  }
  return imported
}

export type SuccessorCheck =
  | { readonly ok: true; readonly assessment: Assessment }
  | { readonly ok: false; readonly code: 'invalid_assessment' | 'revision_conflict' | 'ownership_mismatch' | 'history_mismatch'; readonly currentRevision: number }

/** A browser can make several local commits between two server saves. */
const MAX_SUCCESSOR_STEPS = 32

/**
 * Accept a contiguous batch of successor revisions from the stored owner.
 *
 * The stored audit prefix is immutable and every appended event must form an
 * unbroken expected/resulting revision chain. Appended events are re-attributed
 * to the verified patient on the server: the browser cannot assert an identity
 * or role, and its local audit is evidence rather than authority. A skipped,
 * shortened or fabricated history is a conflict, never a silent overwrite.
 */
export function checkSuccessor(
  current: SavedAssessment,
  payload: unknown,
  expectedRevision: number,
  patientId: string,
): SuccessorCheck {
  const candidate = parseAssessment(payload)
  if (candidate === undefined) return { ok: false, code: 'invalid_assessment', currentRevision: current.revision }
  if (expectedRevision !== current.revision) {
    return { ok: false, code: 'revision_conflict', currentRevision: current.revision }
  }
  if (candidate.id !== current.assessmentId || candidate.ownerId !== patientId) {
    return { ok: false, code: 'ownership_mismatch', currentRevision: current.revision }
  }
  const previousAudit = current.assessment.audit
  if (
    candidate.audit.length < previousAudit.length + 1 ||
    previousAudit.some((event, index) => JSON.stringify(event) !== JSON.stringify(candidate.audit[index]))
  ) {
    return { ok: false, code: 'history_mismatch', currentRevision: current.revision }
  }
  const steps = candidate.revision - current.revision
  const appended = candidate.audit.slice(previousAudit.length)
  if (steps < 1 || steps > MAX_SUCCESSOR_STEPS || appended.length !== steps) {
    return { ok: false, code: 'history_mismatch', currentRevision: current.revision }
  }
  if (
    appended.some(
      (event, index) =>
        event.expectedRevision !== asRevision(current.revision + index) ||
        event.resultingRevision !== asRevision(current.revision + index + 1),
    )
  ) {
    return { ok: false, code: 'history_mismatch', currentRevision: current.revision }
  }
  const attributed: Assessment = {
    ...candidate,
    audit: [
      ...previousAudit,
      ...appended.map((event) => ({
        ...event,
        assessmentId: asAssessmentId(current.assessmentId),
        actor: { actorId: asActorId(patientId), role: 'patient' as const },
      })),
    ],
  }
  if (validateAssessment(attributed).length > 0) {
    return { ok: false, code: 'invalid_assessment', currentRevision: current.revision }
  }
  return { ok: true, assessment: attributed }
}

const SUCCESSOR_COMMAND_TYPES: readonly CommandType[] = [
  'recordSource',
  'proposeFact',
  'confirmFact',
  'rejectFact',
  'correctFact',
  'addPerson',
  'addRelationship',
  'addCancerEvent',
  'updatePerson',
  'updateRelationship',
  'updateCancerEvent',
  'addRelative',
  'reviewProposal',
  'applyProposalBatch',
  'setGuidanceContext',
  'setAssessmentContext',
  // Accepted for backward compatibility with local review journals, then
  // discarded: the server recomputes clinical output from authoritative inputs.
  'recordDerivedRun',
]

function parseSuccessorCommand(value: unknown): AssessmentCommand | undefined {
  if (!isRecord(value) || typeof value.type !== 'string' || typeof value.assessmentId !== 'string') {
    return undefined
  }
  if (!(SUCCESSOR_COMMAND_TYPES as readonly string[]).includes(value.type)) return undefined
  if (value.type === 'setAssessmentContext') {
    if (value.interfaceLocale !== undefined && !['pt-BR', 'en-US'].includes(String(value.interfaceLocale))) {
      return undefined
    }
    if (
      value.guidanceJurisdiction !== undefined &&
      !['BR', 'US', 'UNSPECIFIED'].includes(String(value.guidanceJurisdiction))
    ) {
      return undefined
    }
    if (
      value.modelReferencePopulation !== undefined &&
      !['US_SEER_CANCER_STATISTICS', 'UNSPECIFIED'].includes(String(value.modelReferencePopulation))
    ) {
      return undefined
    }
  }
  if (value.type === 'setGuidanceContext') {
    const triStates = ['unknown', 'notAsked', 'notApplicable', 'conflicting']
    for (const key of ['symptomatic', 'knownHighRisk'] as const) {
      const entry = value[key]
      if (entry !== undefined && typeof entry !== 'boolean' && !triStates.includes(String(entry))) {
        return undefined
      }
    }
    if (
      value.ageYears !== undefined &&
      (typeof value.ageYears !== 'number' || !Number.isFinite(value.ageYears) || value.ageYears < 0)
    ) {
      return undefined
    }
  }
  return value as unknown as AssessmentCommand
}

function stampAssertion(
  assertion: import('../../domain/assessment').SourceAssertion,
  patientId: ActorId,
  revision: Revision,
  rekeyCreated: boolean,
): import('../../domain/assessment').SourceAssertion {
  return {
    ...assertion,
    actorId: asActorId(patientId),
    confirmationTier: 'user',
    revision,
    ...(rekeyCreated ? { createdAtRevision: revision } : {}),
  }
}

/** Re-attribute every provenance-bearing field to the verified patient. */
function stampCommand(
  command: AssessmentCommand,
  patientId: ActorId,
  revision: Revision,
): AssessmentCommand {
  const actor = asActorId(patientId)
  switch (command.type) {
    case 'recordSource':
      return { ...command, source: { ...command.source, actorId: actor, revision } }
    case 'proposeFact':
      return { ...command, assertion: stampAssertion(command.assertion, patientId, revision, true) }
    case 'correctFact':
      return {
        ...command,
        correction: stampAssertion(command.correction, patientId, revision, true),
      }
    case 'addPerson':
      return { ...command, person: { ...command.person, createdAtRevision: revision } }
    case 'addRelationship':
      return { ...command, relationship: { ...command.relationship, createdAtRevision: revision } }
    case 'addCancerEvent':
      return { ...command, event: { ...command.event, createdAtRevision: revision } }
    case 'addRelative':
      return {
        ...command,
        person: { ...command.person, createdAtRevision: revision },
        relationship: { ...command.relationship, createdAtRevision: revision },
      }
    case 'reviewProposal': {
      const entity =
        command.kind === 'assertion'
          ? stampAssertion(command.entity as import('../../domain/assessment').SourceAssertion, patientId, revision, false)
          : command.entity
      return {
        ...command,
        entity,
        assertions: command.assertions?.map((assertion) => stampAssertion(assertion, patientId, revision, false)),
        sources: command.sources?.map((source) => ({ ...source, actorId: actor, revision })),
      }
    }
    case 'applyProposalBatch':
      return {
        ...command,
        persons: command.persons.map((person) => ({ ...person, createdAtRevision: revision })),
        relationships: command.relationships.map((relationship) => ({
          ...relationship,
          createdAtRevision: revision,
        })),
        cancerEvents: command.cancerEvents.map((event) => ({ ...event, createdAtRevision: revision })),
        assertions: command.assertions.map((assertion) => stampAssertion(assertion, patientId, revision, false)),
        sources: command.sources.map((source) => ({ ...source, actorId: actor, revision })),
      }
    default:
      return command
  }
}

export type SuccessorReplay =
  | { readonly ok: true; readonly assessment: Assessment }
  | {
      readonly ok: false
      readonly status: number
      readonly code: string
      readonly currentRevision: number
      readonly issues?: readonly string[]
    }

/**
 * Replay a browser command batch against the stored revision.
 *
 * Every command is re-keyed to the verified patient, given a server clock and
 * a deterministic event id, and applied through the canonical domain boundary.
 * Client record-derived-run commands are discarded: results are recomputed
 * from the authoritative aggregate before the next report or summary is built.
 */
export function replaySuccessorCommands(
  current: SavedAssessment,
  payload: unknown,
  patientId: ActorId,
  now: string,
  eventId: string,
  dependencies: BcratServerDependencies = UNAVAILABLE_BCRAT_DEPENDENCIES,
): SuccessorReplay {
  if (!Array.isArray(payload) || payload.length === 0) {
    return { ok: false, status: 422, code: 'invalid_command', currentRevision: current.revision }
  }
  const parsed: AssessmentCommand[] = []
  for (const entry of payload) {
    const command = parseSuccessorCommand(entry)
    if (command === undefined) {
      return { ok: false, status: 422, code: 'invalid_command', currentRevision: current.revision }
    }
    parsed.push(command)
  }

  let working = current.assessment
  let sequence = 0
  for (const raw of parsed) {
    if (raw.type === 'recordDerivedRun') continue
    if (raw.assessmentId !== current.assessmentId) {
      return { ok: false, status: 403, code: 'ownership_mismatch', currentRevision: working.revision }
    }
    const outcome = applyCommand(
      working,
      { ...stampCommand(raw, patientId, working.revision), expectedRevision: working.revision },
      {
        actor: { actorId: asActorId(patientId), role: 'patient' },
        eventId: `${eventId}_cmd_${sequence}`,
        timestamp: now,
      },
    )
    sequence += 1
    if (!outcome.ok) {
      if (outcome.error.code === 'STALE_REVISION') {
        return { ok: false, status: 409, code: 'revision_conflict', currentRevision: working.revision }
      }
      if (outcome.error.code === 'UNAUTHORIZED') {
        return { ok: false, status: 403, code: 'ownership_mismatch', currentRevision: working.revision }
      }
      if (outcome.error.code === 'INVALID') {
        return {
          ok: false,
          status: 422,
          code: 'invalid_command',
          currentRevision: working.revision,
          issues: outcome.error.issues.map((issue) => issue.code),
        }
      }
      return { ok: false, status: 409, code: 'history_mismatch', currentRevision: working.revision }
    }
    working = outcome.assessment
  }
  try {
    working = recordServerDerivedRuns(working, patientId, now, `derive_${eventId}`, dependencies)
  } catch {
    return { ok: false, status: 422, code: 'invalid_command', currentRevision: working.revision }
  }
  return { ok: true, assessment: working }
}

export function serverAssessmentId(eventId: string): AssessmentId {
  return asAssessmentId(`asm_patient_${eventId}`)
}

export function patientActorId(eventId: string): ActorId {
  return asActorId(`actor_patient_${eventId}`)
}

export function isPatientActorId(value: string): boolean {
  return /^actor_patient_[A-Za-z0-9_-]{8,64}$/.test(value)
}

export function isServerAssessmentId(value: string): boolean {
  return /^asm_patient_[A-Za-z0-9_-]{8,64}$/.test(value)
}

export function auditIdFor(eventId: string): AuditEvent['id'] {
  return auditEventId(eventId)
}
