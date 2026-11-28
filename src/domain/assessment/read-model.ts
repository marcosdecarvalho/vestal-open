/**
 * Deterministic read model over the canonical aggregate.
 *
 * Instrument adapters consume this view instead of re-collecting facts.
 * It exposes only confirmed, unambiguous evidence as canonical data while
 * keeping proposals and contradictions available in a separate review queue.
 * Output is stably ordered and keyed so identical revisions produce identical
 * results.
 */

import { compareById, isConfirmedEntity } from './invariants'
import type {
  ActorId,
  AgeValue,
  AssertionId,
  Assessment,
  CancerEvent,
  CancerSite,
  ConfirmationTier,
  ExtractionAmbiguity,
  FactConcept,
  FactValue,
  FamilyRelationship,
  GuidanceJurisdiction,
  InterfaceLocale,
  Laterality,
  ModelReferencePopulation,
  NormalizedValue,
  Person,
  PersonId,
  Revision,
  SourceAssertion,
  SourceKind,
  SourceStatement,
} from './types'

export interface ConfirmedFactView {
  readonly assertionId: AssertionId
  readonly subjectId: PersonId
  readonly concept: FactConcept
  readonly value: FactValue
  readonly normalized: NormalizedValue | undefined
  readonly source: SourceKind
  readonly confirmationTier: ConfirmationTier
  readonly actorId: ActorId
  readonly recordedAt: string
  readonly revision: Revision
  readonly spanQuotes: readonly string[]
}

export interface ReviewItem {
  readonly assertionId: AssertionId
  readonly subjectId: PersonId
  readonly concept: FactConcept
  readonly status: 'proposed' | 'contradicted' | 'rejected'
  readonly value: FactValue
  readonly ambiguity: ExtractionAmbiguity
  readonly source: SourceKind
  readonly note: string | undefined
  readonly spanQuotes: readonly string[]
}

/**
 * A cancer event projected through its own evidence chain. Its displayed
 * fields agree with the latest confirmed assertion linked to that event; a
 * correction on one primary never leaks into another primary's event.
 */
export interface EffectiveCancerEvent extends CancerEvent {
  /** Evidence ids after following supersession to the active assertions. */
  readonly evidenceAssertionIds: readonly AssertionId[]
  /** Superseded ids retained for the inspector's history view. */
  readonly supersededEvidenceIds: readonly AssertionId[]
  readonly evidence: readonly ConfirmedFactView[]
}

export interface ReadModel {
  readonly assessmentId: Assessment['id']
  readonly ownerId: ActorId
  readonly inputRevision: Revision
  readonly interfaceLocale: InterfaceLocale
  readonly guidanceJurisdiction: GuidanceJurisdiction
  readonly modelReferencePopulation: ModelReferencePopulation
  readonly proband: Person | undefined
  readonly persons: readonly Person[]
  /** Recorded narratives available to the provenance inspector. */
  readonly sources: readonly SourceStatement[]
  /** Confirmed, unambiguous relationships only. */
  readonly relationships: readonly FamilyRelationship[]
  /** Confirmed events with effective values from their own evidence chains. */
  readonly cancerEvents: readonly EffectiveCancerEvent[]
  readonly facts: readonly ConfirmedFactView[]
  /** Latest confirmed value for each (subject, concept), keyed by `factKey`. */
  readonly effectiveFacts: Readonly<Record<string, ConfirmedFactView>>
  readonly reviewQueue: readonly ReviewItem[]
}

export const factKey = (subjectId: PersonId, concept: FactConcept): string =>
  `${subjectId}::${concept}`

const byAssertionOrder = (a: ConfirmedFactView, b: ConfirmedFactView): number => {
  if (a.subjectId !== b.subjectId) return a.subjectId < b.subjectId ? -1 : 1
  if (a.concept !== b.concept) return a.concept < b.concept ? -1 : 1
  if (a.revision !== b.revision) return b.revision - a.revision
  if (a.recordedAt !== b.recordedAt) return a.recordedAt < b.recordedAt ? 1 : -1
  return a.assertionId < b.assertionId ? -1 : a.assertionId > b.assertionId ? 1 : 0
}

function toFactView(
  assessment: Assessment,
  assertionId: AssertionId,
): ConfirmedFactView | undefined {
  const assertion = assessment.assertions[assertionId]
  if (assertion === undefined || !isConfirmedEntity(assertion)) return undefined
  const spanQuotes = assertion.spans
    .map((span) => {
      const source = assessment.sources[span.sourceId]
      if (source === undefined) return undefined
      return source.text.slice(span.start, span.end)
    })
    .filter((quote): quote is string => quote !== undefined)
  return {
    assertionId: assertion.id,
    subjectId: assertion.subjectId,
    concept: assertion.concept,
    value: assertion.value,
    normalized: assertion.value.normalized,
    source: assertion.source,
    confirmationTier: assertion.confirmationTier,
    actorId: assertion.actorId,
    recordedAt: assertion.recordedAt,
    revision: assertion.revision,
    spanQuotes,
  }
}

/** Map a superseded assertion to the newest confirmed replacement. */
function replacementMap(assertions: Readonly<Record<string, SourceAssertion>>): Map<string, SourceAssertion> {
  const replacements = new Map<string, SourceAssertion>()
  for (const assertion of Object.values(assertions)) {
    if (assertion.supersedes === undefined || !isConfirmedEntity(assertion)) continue
    const previous = replacements.get(assertion.supersedes)
    if (previous === undefined || assertion.revision > previous.revision) {
      replacements.set(assertion.supersedes, assertion)
    }
  }
  return replacements
}

function resolveAssertion(
  assertion: SourceAssertion,
  replacements: ReadonlyMap<string, SourceAssertion>,
): SourceAssertion {
  let current = assertion
  const visited = new Set<string>()
  while (!visited.has(current.id)) {
    visited.add(current.id)
    const next = replacements.get(current.id)
    if (next === undefined) break
    current = next
  }
  return current
}

function ageFromNormalized(normalized: NormalizedValue | undefined): AgeValue | undefined {
  if (normalized?.kind !== 'integer') return undefined
  return {
    years: normalized.value,
    ...(normalized.lowerBound === undefined ? {} : { lowerBound: normalized.lowerBound }),
    ...(normalized.upperBound === undefined ? {} : { upperBound: normalized.upperBound }),
    ...(normalized.approximate === undefined ? {} : { approximate: normalized.approximate }),
  }
}

/**
 * Project one event through only its own evidence references. This is the
 * single projection the editor and later instrument adapters consume, so an
 * age correction on one primary cannot change a different primary.
 */
function effectiveEventOf(
  assessment: Assessment,
  event: CancerEvent,
  replacements: ReadonlyMap<string, SourceAssertion>,
  factViews: ReadonlyMap<AssertionId, ConfirmedFactView>,
): EffectiveCancerEvent {
  let projected: CancerEvent = { ...event }
  const evidence: ConfirmedFactView[] = []
  const supersededEvidenceIds: AssertionId[] = []
  const evidenceAssertionIds: AssertionId[] = []

  for (const originalId of event.sourceAssertionIds) {
    const original = assessment.assertions[originalId]
    if (original === undefined) continue
    const active = resolveAssertion(original, replacements)
    if (!isConfirmedEntity(active)) continue
    if (active.id !== original.id) supersededEvidenceIds.push(original.id)
    evidenceAssertionIds.push(active.id)
    const view = factViews.get(active.id)
    if (view !== undefined) evidence.push(view)
    const normalized = active.value.normalized

    switch (active.concept) {
      case 'cancer.diagnosisAge': {
        const age = ageFromNormalized(normalized)
        if (age !== undefined) projected = { ...projected, diagnosisAge: age }
        break
      }
      case 'cancer.site':
      case 'history.priorBreastCancer':
      case 'history.priorOvarianCancer':
        if (normalized?.kind === 'category') {
          projected = { ...projected, site: normalized.value as CancerSite }
        }
        break
      case 'cancer.laterality':
        if (normalized?.kind === 'category') {
          projected = { ...projected, laterality: normalized.value as Laterality }
        }
        break
      case 'cancer.distinctPrimary':
        if (normalized?.kind === 'category') {
          projected = { ...projected, distinctPrimaryGroup: normalized.value }
        }
        break
      default:
        break
    }
  }

  return {
    ...projected,
    evidenceAssertionIds: [...new Set(evidenceAssertionIds)],
    supersededEvidenceIds: [...new Set(supersededEvidenceIds)],
    evidence: evidence.slice().sort((a, b) => (a.assertionId < b.assertionId ? -1 : 1)),
  }
}

/** Build the canonical confirmed-evidence view of an assessment revision. */
export function buildReadModel(assessment: Assessment): ReadModel {
  const persons = Object.values(assessment.persons).slice().sort(compareById)

  const facts = Object.keys(assessment.assertions)
    .sort()
    .map((id) => toFactView(assessment, id as AssertionId))
    .filter((view): view is ConfirmedFactView => view !== undefined)
    .sort(byAssertionOrder)

  const factViews = new Map<AssertionId, ConfirmedFactView>(
    facts.map((fact) => [fact.assertionId, fact]),
  )
  const replacements = replacementMap(assessment.assertions)

  const effectiveFacts: Record<string, ConfirmedFactView> = {}
  for (const fact of facts) {
    const key = factKey(fact.subjectId, fact.concept)
    if (effectiveFacts[key] === undefined) effectiveFacts[key] = fact
  }

  const reviewQueue: ReviewItem[] = []
  for (const a of Object.values(assessment.assertions)) {
    if (a.status === 'proposed' || a.status === 'contradicted' || a.status === 'rejected') {
      reviewQueue.push({
        assertionId: a.id,
        subjectId: a.subjectId,
        concept: a.concept,
        status: a.status,
        value: a.value,
        ambiguity: a.ambiguity,
        source: a.source,
        note: a.note,
        spanQuotes: a.spans
          .map((span) => assessment.sources[span.sourceId]?.text.slice(span.start, span.end))
          .filter((quote): quote is string => quote !== undefined),
      })
    }
  }
  reviewQueue.sort((a, b) =>
    a.assertionId < b.assertionId ? -1 : a.assertionId > b.assertionId ? 1 : 0,
  )

  return {
    assessmentId: assessment.id,
    ownerId: assessment.ownerId,
    inputRevision: assessment.revision,
    interfaceLocale: assessment.interfaceLocale,
    guidanceJurisdiction: assessment.guidanceJurisdiction,
    modelReferencePopulation: assessment.modelReferencePopulation,
    proband: persons.find((p) => p.isProband),
    persons,
    sources: Object.values(assessment.sources).sort(compareById),
    relationships: Object.values(assessment.relationships)
      .filter(isConfirmedEntity)
      .sort(compareById),
    cancerEvents: Object.values(assessment.cancerEvents)
      .filter(isConfirmedEntity)
      .sort(compareById)
      .map((event) => effectiveEventOf(assessment, event, replacements, factViews)),
    facts,
    effectiveFacts,
    reviewQueue,
  }
}

/** The effective normalized value for one subject/concept, if confirmed. */
export function effectiveNormalized(
  model: ReadModel,
  subjectId: PersonId,
  concept: FactConcept,
): NormalizedValue | undefined {
  return model.effectiveFacts[factKey(subjectId, concept)]?.normalized
}
