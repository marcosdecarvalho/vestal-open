import { JURY_PHYSICIAN_ACTOR_ID } from '../auth/credentials'
/**
 * Deterministic synthetic seed for the local clinician workspace. No raw
 * project evidence, hosted data, real identifiers or BCRAT numbers are used.
 */

import {
  OWNER_ACTOR_ID,
  PHYSICIAN_BR_ACTOR_ID,
  PHYSICIAN_BR2_ACTOR_ID,
  PHYSICIAN_INACTIVE_ACTOR_ID,
  PHYSICIAN_US_ACTOR_ID,
} from '../auth/credentials'
import { FHS7_VERSION } from '../../domain/instruments/fhs7'
import type {
  AuditEvent,
  BcratState,
  CaseRecord,
  CaseState,
  Fhs7Outcome,
  Jurisdiction,
  PhysicianRecord,
  PatientCaseLink,
  SubmittedSnapshot,
} from './types'

export const SEEDED_CASE_COUNT = 42

const SEED_TIME = '2026-11-20T12:00:00.000Z'

const OWNER: PhysicianRecord = {
  actorId: OWNER_ACTOR_ID,
  displayName: 'Owner (synthetic)',
  role: 'owner',
  active: true,
  jurisdictions: ['BR', 'US'],
}

const DEMO_PHYSICIANS: readonly PhysicianRecord[] = [
  {
    actorId: PHYSICIAN_BR_ACTOR_ID,
    displayName: 'Dra. Ana (synthetic)',
    role: 'physician',
    active: true,
    jurisdictions: ['BR'],
  },
  {
    actorId: PHYSICIAN_BR2_ACTOR_ID,
    displayName: 'Dr. Bruno (synthetic)',
    role: 'physician',
    active: true,
    jurisdictions: ['BR'],
  },
  {
    actorId: PHYSICIAN_US_ACTOR_ID,
    displayName: 'Dr. João (synthetic)',
    role: 'physician',
    active: true,
    jurisdictions: ['US'],
  },
  {
    actorId: PHYSICIAN_INACTIVE_ACTOR_ID,
    displayName: 'Inactive physician (synthetic)',
    role: 'physician',
    active: false,
    jurisdictions: ['BR', 'US'],
  },
]

const FHS7_OUTCOMES: readonly Fhs7Outcome[] = ['indeterminate', 'positive', 'indeterminate', 'negative']
const BCRAT_STATES: readonly BcratState[] = [
  'eligible_unverified',
  'not_applicable',
  'eligible_unverified',
  'not_eligible',
]
const FACT_CODES: readonly string[][] = [
  ['fact.breastReported', 'fact.firstDegreeBreast', 'fact.ageAtDiagnosis'],
  ['fact.ovaryReported', 'fact.familyHistory', 'fact.confirmationSource'],
  ['fact.unknownAge', 'fact.secondDegreeBreast', 'fact.lineageUncertain'],
  ['fact.noCancerReported', 'fact.jurisdictionRecorded'],
]
const PEDIGREE_CODES: readonly string[][] = [
  ['pedigree.mother', 'pedigree.fullSibling'],
  ['pedigree.father', 'pedigree.maternalAunt'],
  ['pedigree.mother', 'pedigree.proposedLink'],
  ['pedigree.probandOnly'],
]
const SOURCE_SETS: readonly string[][] = [
  ['src.reported', 'src.record'],
  ['src.reported'],
  ['src.proposed', 'src.reported'],
  ['src.record'],
]
const PROPOSAL_SETS: readonly string[][] = [
  ['proposal.accepted'],
  ['proposal.accepted', 'proposal.clarified'],
  ['proposal.pending'],
  [],
]

function pad(value: number): string {
  return String(value).padStart(3, '0')
}

function makeCase(index: number): CaseRecord {
  const number = index + 1
  const id = `case-${pad(number)}`
  const jurisdiction: Jurisdiction = number % 2 === 1 ? 'BR' : 'US'
  // Advance the fact variant per jurisdiction pair so each scoped physician
  // sees a mix of FHS-7 outcomes and BCRAT states, not a single value.
  const variant = Math.floor(index / 2) % 4
  const fhs7Outcome = FHS7_OUTCOMES[variant] as Fhs7Outcome
  const initialAudit: AuditEvent = {
    id: `audit_${id}_created`,
    caseId: id,
    actorId: OWNER_ACTOR_ID,
    actorRole: 'owner',
    at: SEED_TIME,
    revision: 1,
    type: 'case.created',
    detailCode: 'audit.syntheticSeed',
  }
  return {
    id,
    reference: `VTL-2026-${pad(number)}`,
    subjectCode: `SINT-${pad(number)}`,
    jurisdiction,
    status: 'new',
    assigneeId: null,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
    revision: 1,
    summarySource: 'fixture',
    fhs7Version: FHS7_VERSION,
    fhs7Outcome,
    fhs7Indeterminate: fhs7Outcome === 'indeterminate',
    bcratState: BCRAT_STATES[variant] as BcratState,
    bcratProbability: null,
    bcratDistribution: null,
    factCodes: FACT_CODES[variant] as string[],
    pedigreeCodes: PEDIGREE_CODES[variant] as string[],
    sourceIds: SOURCE_SETS[variant] as string[],
    proposalCodes: PROPOSAL_SETS[variant] as string[],
    tasks: [],
    messages: [],
    audit: [initialAudit],
  }
}

export function createEmptyState(): CaseState {
  return {
    schemaVersion: 3,
    ownerId: OWNER_ACTOR_ID,
    physicians: { [OWNER_ACTOR_ID]: OWNER },
    patients: {},
    assessments: {},
    cases: {},
    inbox: {},
    idempotency: {},
    seededAt: null,
  }
}

function legacySubmittedSnapshot(
  revision: number,
  caseRecord: CaseRecord,
  link: PatientCaseLink,
  recordedAt: string,
): SubmittedSnapshot {
  const prior = link.history?.find((entry) => entry.revision === revision)
  return {
    revision,
    fhs7Outcome: prior?.fhs7Outcome ?? caseRecord.fhs7Outcome,
    fhs7Version: prior?.fhs7Version ?? caseRecord.fhs7Version,
    bcratState: prior?.bcratState ?? caseRecord.bcratState,
    bcratStatus: prior?.bcratStatus ?? caseRecord.bcratStatus ?? 'unmapped',
    bcratReasonCodes: [...(prior?.bcratReasonCodes ?? caseRecord.bcratReasonCodes ?? [])],
    reportId: prior?.reportId,
    recordedAt,
    // The body is not recoverable from a later assessment or the summary codes.
    evidence: { state: 'unavailable', reasonCode: 'snapshot.unrecoverable' },
  }
}

/**
 * Upgrade an older durable snapshot before any read.
 *
 * Patient records, saved assessments and frozen evidence did not exist in the
 * earlier schemas. Missing collections are added without inventing evidence:
 * legacy submitted revisions are marked explicitly unavailable.
 */
export function normalizeState(value: CaseState | undefined): CaseState {
  if (value === undefined) return createEmptyState()
  const record = value as unknown as Record<string, unknown>
  const hasCollections =
    typeof record.patients === 'object' &&
    record.patients !== null &&
    typeof record.assessments === 'object' &&
    record.assessments !== null
  const upgraded: CaseState = hasCollections
    ? value
    : { ...value, patients: {}, assessments: {} }
  if (upgraded.schemaVersion >= 3) return upgraded

  const cases: Record<string, CaseRecord> = {}
  for (const [caseId, caseRecord] of Object.entries(upgraded.cases)) {
    const link = caseRecord.patientLink
    if (link === undefined) {
      cases[caseId] = caseRecord
      continue
    }
    const revisions = [
      link.submittedRevision,
      ...(link.history ?? []).map((entry) => entry.revision),
      link.currentRevision,
    ]
    const snapshots: SubmittedSnapshot[] = [...new Set(revisions)]
      .filter((revision) => Number.isInteger(revision) && revision > 0)
      .sort((left, right) => left - right)
      .map((revision) =>
        legacySubmittedSnapshot(
          revision,
          caseRecord,
          link,
          revision === link.currentRevision ? caseRecord.updatedAt : link.submittedAt,
        ),
      )
    cases[caseId] = {
      ...caseRecord,
      patientLink: {
        ...link,
        history: link.history ?? [],
        snapshots: link.snapshots ?? snapshots,
        currentSnapshotRevision: link.currentSnapshotRevision ?? link.currentRevision,
      },
    }
  }
  return { ...upgraded, schemaVersion: 3, cases }
}

/** Idempotent owner-controlled seeding; an already seeded state is unchanged. */
export function seedState(state: CaseState, jury = false): CaseState {
  if (jury && state.physicians[JURY_PHYSICIAN_ACTOR_ID] === undefined) {
    const physician: PhysicianRecord = {
      actorId: JURY_PHYSICIAN_ACTOR_ID,
      displayName: 'Vestal Demo',
      role: 'physician',
      active: true,
      jurisdictions: ['BR', 'US'],
    }
    state = { ...state, physicians: { ...state.physicians, [physician.actorId]: physician } }
  }
  if (state.seededAt !== null) return state
  const physicians: Record<string, PhysicianRecord> = { ...state.physicians }
  for (const physician of DEMO_PHYSICIANS) physicians[physician.actorId] = physician
  // A patient may submit before an owner provisions the fixture cohort. Keep
  // those authoritative cases and add fixtures only where an id is unused.
  const cases: Record<string, CaseRecord> = { ...state.cases }
  for (let index = 0; index < SEEDED_CASE_COUNT; index += 1) {
    const record = makeCase(index)
    if (cases[record.id] === undefined) cases[record.id] = record
  }
  return { ...state, physicians, cases, seededAt: SEED_TIME }
}

export function seededPhysicianSummaries(state: CaseState) {
  return Object.values(state.physicians).map((physician) => ({
    actorId: physician.actorId,
    displayName: physician.displayName,
    role: physician.role,
    active: physician.active,
    jurisdictions: [...physician.jurisdictions],
  }))
}
