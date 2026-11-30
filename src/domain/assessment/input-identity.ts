/**
 * Confirmed-input identity for derived results.
 *
 * A write revision identifies an aggregate snapshot, not the exact inputs an
 * instrument evaluated. Recording another result or changing the presentation
 * locale changes the write history but not those inputs. This module derives a
 * stable, instrument-scoped identity from the evaluator's confirmed read-model
 * snapshot, including its review queue: a pending proposal that can change an
 * outcome or evidence trace therefore changes the identity and stales the run.
 * The digest is deterministic and non-cryptographic; a durable adapter may
 * replace it with SHA-256 while preserving the same canonical snapshot.
 */

import { asConfirmedInputIdentity } from './ids'
import { buildReadModel } from './read-model'
import { BCRAT_IDENTITY_CONCEPTS } from './types'
import type { Assessment, ConfirmedInputIdentity, DerivedRun } from './types'

export const INPUT_IDENTITY_ALGORITHM = 'vestal-canonical-json-fnv1a32-v1'
export const LEGACY_INPUT_IDENTITY = asConfirmedInputIdentity('legacy-unresolved')

/**
 * Evaluator semantic versions. A stored run produced by a different version is
 * retained in the audit trail but is never presented as current, even when the
 * confirmed inputs are unchanged. WP-08 bumps FHS-7 for the ACT-0036 kinship
 * correction; instrument packages must update this registry when semantics
 * change. Tests check that the registry matches each evaluator declaration.
 */
export const CURRENT_INSTRUMENT_VERSIONS: Readonly<Record<string, string>> = {
  'FHS-7-v1': '1.1.0',
  'BCRAT-v1': '1.0.0',
}

/**
 * BCRAT identity is intentionally narrow: the interface locale, display names,
 * unrelated facts and later write history must never stale a result. Only
 * facts that can change the mapped input, the reference population and the
 * mother/full-sister/daughter structure that defines the first-degree count
 * are included.
 */
function bcratRelevantPersonIds(model: ReturnType<typeof buildReadModel>): ReadonlySet<string> {
  const proband = model.proband
  if (proband === undefined) return new Set()
  const parentRelationships = model.relationships.filter(
    (relationship) =>
      relationship.kind === 'biological_parent' && relationship.toPersonId === proband.id,
  )
  const parents = parentRelationships.map((relationship) => relationship.fromPersonId)
  const childrenByParent = new Map<string, Set<string>>()
  for (const relationship of model.relationships) {
    if (relationship.kind !== 'biological_parent' || !parents.includes(relationship.fromPersonId)) {
      continue
    }
    const children = childrenByParent.get(relationship.fromPersonId) ?? new Set<string>()
    children.add(relationship.toPersonId)
    childrenByParent.set(relationship.fromPersonId, children)
  }
  const fullSiblings =
    parents.length === 0
      ? []
      : [...new Set([...childrenByParent.values()].flatMap((children) => [...children]))].filter(
          (child) =>
            child !== proband.id &&
            parents.every((parent) => childrenByParent.get(parent)?.has(child) === true),
        )
  const children = model.relationships
    .filter(
      (relationship) =>
        relationship.kind === 'biological_parent' && relationship.fromPersonId === proband.id,
    )
    .map((relationship) => relationship.toPersonId)
  return new Set<string>([proband.id, ...parents, ...fullSiblings, ...children])
}

function bcratSnapshotOf(assessment: Assessment): Record<string, unknown> {
  const model = buildReadModel(assessment)
  const concepts = new Set<string>(BCRAT_IDENTITY_CONCEPTS)
  const relevant = bcratRelevantPersonIds(model)
  const probandId = model.proband?.id
  return {
    schema: 3,
    assessmentId: assessment.id,
    modelReferencePopulation: assessment.modelReferencePopulation,
    persons: model.persons
      .filter((person) => relevant.has(person.id))
      .map((person) => ({
        id: person.id,
        isProband: person.isProband,
        status: person.status,
        ambiguity: person.ambiguity,
        sexAssignedAtBirth: person.sexAssignedAtBirth,
      })),
    relationships: model.relationships
      .filter(
        (relationship) =>
          relationship.kind === 'biological_parent' &&
          (relevant.has(relationship.fromPersonId) ||
            relevant.has(relationship.toPersonId) ||
            relationship.toPersonId === probandId),
      )
      .map((relationship) => ({
        id: relationship.id,
        fromPersonId: relationship.fromPersonId,
        toPersonId: relationship.toPersonId,
        kind: relationship.kind,
        status: relationship.status,
        ambiguity: relationship.ambiguity,
      })),
    cancerEvents: model.cancerEvents
      .filter((event) => event.site === 'breast' && relevant.has(event.personId))
      .map((event) => ({
        id: event.id,
        personId: event.personId,
        site: event.site,
        confirmation: event.confirmation,
        status: event.status,
        ambiguity: event.ambiguity,
      })),
    facts: model.facts
      .filter((fact) => concepts.has(fact.concept) && relevant.has(fact.subjectId))
      .map((fact) => ({
        assertionId: fact.assertionId,
        subjectId: fact.subjectId,
        concept: fact.concept,
        normalized: fact.normalized,
        confirmationTier: fact.confirmationTier,
        revision: fact.revision,
      })),
    reviewQueue: model.reviewQueue
      .filter((item) => concepts.has(item.concept) && relevant.has(item.subjectId))
      .map((item) => ({
        assertionId: item.assertionId,
        subjectId: item.subjectId,
        concept: item.concept,
        status: item.status,
        value: item.value,
      })),
  }
}

export type RunFreshness = 'current' | 'stale' | 'unavailable'

/** Deterministic 32-bit digest of a canonical JSON string; not a security hash. */
function digest(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/**
 * Guidance depends on the selected jurisdiction and the facts that route a
 * symptom or screening context. BCRAT-family instruments depend on the model
 * reference population. FHS-7 and generic placeholder instruments depend only
 * on confirmed family facts and stay independent of presentation settings.
 */
function snapshotOf(assessment: Assessment, instrument: string): Record<string, unknown> {
  const model = buildReadModel(assessment)
  const clinical: Record<string, unknown> = {
    schema: 1,
    assessmentId: assessment.id,
    persons: model.persons.map((person) => ({
      id: person.id,
      isProband: person.isProband,
      status: person.status,
      ambiguity: person.ambiguity,
      sexAssignedAtBirth: person.sexAssignedAtBirth,
      vitalStatus: person.vitalStatus,
      birthYear: person.birthYear,
      ageAtDeath: person.ageAtDeath,
      sourceAssertionIds: person.sourceAssertionIds,
    })),
    relationships: model.relationships.map((relationship) => ({
      id: relationship.id,
      fromPersonId: relationship.fromPersonId,
      toPersonId: relationship.toPersonId,
      kind: relationship.kind,
      status: relationship.status,
      ambiguity: relationship.ambiguity,
      sourceAssertionIds: relationship.sourceAssertionIds,
    })),
    cancerEvents: model.cancerEvents.map((event) => ({
      id: event.id,
      personId: event.personId,
      site: event.site,
      siteDetail: event.siteDetail,
      laterality: event.laterality,
      diagnosisAge: event.diagnosisAge,
      confirmation: event.confirmation,
      distinctPrimaryGroup: event.distinctPrimaryGroup,
      status: event.status,
      ambiguity: event.ambiguity,
      evidenceAssertionIds: event.evidenceAssertionIds,
    })),
    facts: model.facts.map((fact) => ({
      assertionId: fact.assertionId,
      subjectId: fact.subjectId,
      concept: fact.concept,
      original: fact.value.original,
      normalized: fact.normalized,
      confirmationTier: fact.confirmationTier,
      revision: fact.revision,
    })),
    // Proposals, contradictions and rejects are evaluator inputs too: FHS-7
    // surfaces them as unresolved evidence and guidance uses unresolved symptom
    // proposals. Omitting them let a pending proposal change an outcome while
    // the stored result kept the same identity.
    reviewQueue: model.reviewQueue.map((item) => ({
      assertionId: item.assertionId,
      subjectId: item.subjectId,
      concept: item.concept,
      status: item.status,
      value: item.value,
      ambiguity: item.ambiguity,
      source: item.source,
      note: item.note,
      spanQuotes: item.spanQuotes,
    })),
  }

  if (instrument.startsWith('GUIDANCE')) {
    return {
      ...clinical,
      guidanceJurisdiction: assessment.guidanceJurisdiction,
      guidanceContext: assessment.guidanceContext ?? null,
    }
  }
  if (instrument.startsWith('BCRAT')) return bcratSnapshotOf(assessment)
  return clinical
}

/** Identity of the confirmed inputs an instrument would evaluate right now. */
export function confirmedInputIdentity(
  assessment: Assessment,
  instrument: string,
): ConfirmedInputIdentity {
  return asConfirmedInputIdentity(
    `${INPUT_IDENTITY_ALGORITHM}:${digest(JSON.stringify(snapshotOf(assessment, instrument)))}`,
  )
}

/**
 * A run with no recorded identity is a legacy record: it is retained for the
 * audit trail but cannot be presented as current.
 */
export function runFreshness(run: DerivedRun, assessment: Assessment): RunFreshness {
  if (run.assessmentId !== assessment.id) return 'unavailable'
  if (run.inputIdentity === undefined || run.inputIdentity === LEGACY_INPUT_IDENTITY) {
    return 'unavailable'
  }
  const currentVersion = CURRENT_INSTRUMENT_VERSIONS[run.instrument]
  if (currentVersion !== undefined && run.version !== currentVersion) return 'unavailable'
  return run.inputIdentity === confirmedInputIdentity(assessment, run.instrument)
    ? 'current'
    : 'stale'
}

export function isRunFresh(run: DerivedRun, assessment: Assessment): boolean {
  return runFreshness(run, assessment) === 'current'
}

export function staleRuns(assessment: Assessment): DerivedRun[] {
  return Object.values(assessment.derivedRuns)
    .filter((run) => runFreshness(run, assessment) !== 'current')
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

export function unavailableRuns(assessment: Assessment): DerivedRun[] {
  return Object.values(assessment.derivedRuns)
    .filter((run) => runFreshness(run, assessment) === 'unavailable')
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}
