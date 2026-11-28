/**
 * Labeled, versioned synthetic proposal fixtures for WP-05.
 *
 * No provider is contacted. The adapter has three deterministic modes so the
 * studio can demonstrate success, outage and invalid-output handling while
 * live AI stays disabled. Every fixture carries exact half-open spans into a
 * recorded source statement and is validated through the canonical domain
 * command boundary before it can enter browser-local state.
 */

import {
  applyCommand,
  asActorId,
  asAssertionId,
  asCancerEventId,
  asPersonId,
  asRelationshipId,
  asRevision,
  fixtureTimestamp,
  makeAssertion,
  makeCancerEvent,
  makeContext,
  makePerson,
  makeRelationship,
  makeSource,
} from '../../domain/assessment'
import type {
  Assessment,
  AssessmentId,
  CancerEvent,
  ExtractionAmbiguity,
  FamilyRelationship,
  InterfaceLocale,
  Person,
  PersonId,
  SourceAssertion,
  SourceId,
  SourceSpan,
  SourceStatement,
} from '../../domain/assessment'

export const PROPOSAL_FIXTURE_VERSION = 'vestal.family-proposals.v1'
export const PROPOSAL_FIXTURE_ID = 'fx_wp05_three_gen_proposals_v1'
export const PROPOSAL_SOURCE_ID = 'src_wp05_proposal_intake' as SourceId

export type ProposalAdapterMode = 'success' | 'unavailable' | 'invalid-output'

export type ProposalEntityKind = 'person' | 'relationship' | 'cancerEvent' | 'assertion'

export interface ProposalItemMeta {
  readonly id: string
  readonly kind: ProposalEntityKind
  readonly entityId: string
  readonly phrase: string
  readonly proposedValue: string
  readonly ambiguity: ExtractionAmbiguity
  readonly span: SourceSpan
  readonly correctionHint?: string
}

export interface FamilyProposalFixture {
  readonly version: string
  readonly fixtureId: string
  readonly assessmentId: AssessmentId
  readonly locale: InterfaceLocale
  readonly source: SourceStatement
  readonly persons: readonly Person[]
  readonly relationships: readonly FamilyRelationship[]
  readonly cancerEvents: readonly CancerEvent[]
  readonly assertions: readonly SourceAssertion[]
  readonly items: readonly ProposalItemMeta[]
}

export type ProposalAdapterResult =
  | { readonly status: 'proposed'; readonly fixture: FamilyProposalFixture }
  | { readonly status: 'unavailable'; readonly code: 'SYNTHETIC_ADAPTER_OFFLINE' }
  | { readonly status: 'invalid-output'; readonly issues: readonly string[] }

const SOURCE_TEXT: Record<InterfaceLocale, string> = {
  'pt-BR':
    'Tia materna: câncer de mama aos 48. Primo paterno: câncer colorretal aos 55. Relação incerta.',
  'en-US':
    'Maternal aunt: breast cancer at 48. Paternal cousin: colorectal cancer at 55. Relation uncertain.',
}

const PHRASES: Record<InterfaceLocale, Record<string, string>> = {
  'pt-BR': {
    aunt: 'Tia materna',
    auntHistory: 'câncer de mama aos 48',
    auntAge: '48',
    cousin: 'Primo paterno',
    cousinSite: 'câncer colorretal aos 55',
    cousinAge: '55',
    uncertain: 'Relação incerta',
  },
  'en-US': {
    aunt: 'Maternal aunt',
    auntHistory: 'breast cancer at 48',
    auntAge: '48',
    cousin: 'Paternal cousin',
    cousinSite: 'colorectal cancer at 55',
    cousinAge: '55',
    uncertain: 'Relation uncertain',
  },
}

const VALUES: Record<InterfaceLocale, Record<string, string>> = {
  'pt-BR': {
    auntPerson: 'Tia materna, sexo feminino',
    auntHistory: 'Câncer de mama confirmado como proposta',
    auntAge: 'Idade no diagnóstico: 48 anos',
    auntEvent: 'Câncer de mama aos 48 anos',
    auntLink: 'Ligação biológica com o avô materno',
    cousinPerson: 'Primo paterno, sexo masculino',
    cousinRelation: 'Ligação paterna incerta',
    cousinSite: 'Câncer colorretal',
    cousinAge: 'Idade no diagnóstico: 55 anos',
    cousinEvent: 'Câncer colorretal aos 55 anos',
  },
  'en-US': {
    auntPerson: 'Maternal aunt, female',
    auntHistory: 'Breast cancer proposed as true',
    auntAge: 'Age at diagnosis: 48 years',
    auntEvent: 'Breast cancer at age 48',
    auntLink: 'Biological link to maternal grandfather',
    cousinPerson: 'Paternal cousin, male',
    cousinRelation: 'Uncertain paternal link',
    cousinSite: 'Colorectal cancer',
    cousinAge: 'Age at diagnosis: 55 years',
    cousinEvent: 'Colorectal cancer at age 55',
  },
}

const spanFor = (sourceId: SourceId, text: string, needle: string): SourceSpan => {
  const start = text.indexOf(needle)
  if (start < 0) throw new Error(`Synthetic proposal phrase missing: ${needle}`)
  return { sourceId, start, end: start + needle.length, quote: needle }
}

/** Build the versioned fixture for one presentation locale. */
export function buildSyntheticProposalFixture(
  assessmentId: AssessmentId,
  locale: InterfaceLocale,
): FamilyProposalFixture {
  const text = SOURCE_TEXT[locale]
  const phrase = PHRASES[locale]
  const value = VALUES[locale]
  const source = makeSource({
    id: PROPOSAL_SOURCE_ID,
    assessmentId,
    text,
    language: locale,
    actorId: asActorId('actor_synthetic_proposal_fixture'),
    recordedAt: fixtureTimestamp(90),
    revision: asRevision(1),
  })
  const span = (needle: string): SourceSpan => spanFor(source.id, text, needle)

  const auntId = asPersonId('person_wp05_maternal_aunt')
  const cousinId = asPersonId('person_wp05_paternal_cousin')
  const auntHistoryId = asAssertionId('assert_wp05_aunt_breast')
  const auntAgeId = asAssertionId('assert_wp05_aunt_age')
  const auntEventId = asCancerEventId('ca_wp05_aunt_breast')
  const auntLinkId = asRelationshipId('rel_wp05_aunt')
  const cousinRelationId = asAssertionId('assert_wp05_cousin_relation')
  const cousinSiteId = asAssertionId('assert_wp05_cousin_site')
  const cousinAgeId = asAssertionId('assert_wp05_cousin_age')
  const cousinEventId = asCancerEventId('ca_wp05_cousin_colorectal')
  const cousinLinkId = asRelationshipId('rel_wp05_cousin')

  const persons: Person[] = [
    makePerson({
      id: auntId,
      assessmentId,
      displayName: 'Possible maternal aunt',
      sexAssignedAtBirth: 'female',
      status: 'proposed',
      ambiguity: 'none',
    }),
    makePerson({
      id: cousinId,
      assessmentId,
      displayName: 'Possible paternal cousin',
      sexAssignedAtBirth: 'male',
      status: 'proposed',
      ambiguity: 'relationship',
    }),
  ]

  const relationships: FamilyRelationship[] = [
    makeRelationship({
      id: auntLinkId,
      assessmentId,
      fromPersonId: 'person_maternal_gf' as PersonId,
      toPersonId: auntId,
      kind: 'biological_parent',
      status: 'proposed',
      ambiguity: 'none',
    }),
    makeRelationship({
      id: cousinLinkId,
      assessmentId,
      fromPersonId: 'person_father' as PersonId,
      toPersonId: cousinId,
      kind: 'uncertain',
      status: 'proposed',
      ambiguity: 'relationship',
      sourceAssertionIds: [cousinRelationId],
    }),
  ]

  const assertions: SourceAssertion[] = [
    makeAssertion({
      id: auntHistoryId,
      assessmentId,
      subjectId: auntId,
      concept: 'history.priorBreastCancer',
      value: {
        original: phrase.auntHistory,
        normalized: { kind: 'boolean', value: true },
      },
      spans: [span(phrase.auntHistory)],
    }),
    makeAssertion({
      id: auntAgeId,
      assessmentId,
      subjectId: auntId,
      concept: 'cancer.diagnosisAge',
      value: {
        original: phrase.auntAge,
        normalized: { kind: 'integer', value: 48 },
      },
      spans: [span(phrase.auntAge)],
    }),
    makeAssertion({
      id: cousinRelationId,
      assessmentId,
      subjectId: cousinId,
      concept: 'relationship.biologicalParent',
      value: { original: phrase.cousin, normalized: { kind: 'category', value: 'father' } },
      ambiguity: 'relationship',
      spans: [span(phrase.cousin)],
      note: 'The exact paternal link needs clarification before confirmation.',
    }),
    makeAssertion({
      id: cousinSiteId,
      assessmentId,
      subjectId: cousinId,
      concept: 'cancer.site',
      value: {
        original: phrase.cousinSite,
        normalized: { kind: 'category', value: 'colorectal' },
      },
      spans: [span(phrase.cousinSite)],
    }),
    makeAssertion({
      id: cousinAgeId,
      assessmentId,
      subjectId: cousinId,
      concept: 'cancer.diagnosisAge',
      value: {
        original: phrase.cousinAge,
        normalized: { kind: 'integer', value: 55 },
      },
      spans: [span(phrase.cousinAge)],
    }),
  ]

  const cancerEvents: CancerEvent[] = [
    makeCancerEvent({
      id: auntEventId,
      assessmentId,
      personId: auntId,
      site: 'breast',
      laterality: 'unknown',
      diagnosisAge: { years: 48 },
      status: 'proposed',
      ambiguity: 'none',
      sourceAssertionIds: [auntHistoryId, auntAgeId],
    }),
    makeCancerEvent({
      id: cousinEventId,
      assessmentId,
      personId: cousinId,
      site: 'colorectal',
      laterality: 'unknown',
      diagnosisAge: { years: 55 },
      status: 'proposed',
      ambiguity: 'none',
      sourceAssertionIds: [cousinSiteId, cousinAgeId],
    }),
  ]

  const meta = (
    id: string,
    kind: ProposalEntityKind,
    entityId: string,
    phraseKey: string,
    valueKey: string,
    ambiguity: ExtractionAmbiguity = 'none',
    correctionHint?: string,
  ): ProposalItemMeta => ({
    id,
    kind,
    entityId,
    phrase: phrase[phraseKey] as string,
    proposedValue: value[valueKey] as string,
    ambiguity,
    span: span(phrase[phraseKey] as string),
    ...(correctionHint ? { correctionHint } : {}),
  })

  const items: ProposalItemMeta[] = [
    meta('proposal-aunt-person', 'person', auntId, 'aunt', 'auntPerson'),
    meta('proposal-aunt-history', 'assertion', auntHistoryId, 'auntHistory', 'auntHistory'),
    meta('proposal-aunt-age', 'assertion', auntAgeId, 'auntAge', 'auntAge'),
    meta('proposal-aunt-event', 'cancerEvent', auntEventId, 'auntHistory', 'auntEvent'),
    meta('proposal-aunt-link', 'relationship', auntLinkId, 'aunt', 'auntLink'),
    meta(
      'proposal-cousin-person',
      'person',
      cousinId,
      'cousin',
      'cousinPerson',
      'relationship',
      'ambiguousRelationship',
    ),
    meta(
      'proposal-cousin-relation',
      'assertion',
      cousinRelationId,
      'cousin',
      'cousinRelation',
      'relationship',
      'ambiguousRelationship',
    ),
    meta('proposal-cousin-site', 'assertion', cousinSiteId, 'cousinSite', 'cousinSite'),
    meta('proposal-cousin-age', 'assertion', cousinAgeId, 'cousinAge', 'cousinAge'),
    meta('proposal-cousin-event', 'cancerEvent', cousinEventId, 'cousinSite', 'cousinEvent'),
  ]

  return {
    version: PROPOSAL_FIXTURE_VERSION,
    fixtureId: PROPOSAL_FIXTURE_ID,
    assessmentId,
    locale,
    source,
    persons,
    relationships,
    cancerEvents,
    assertions,
    items,
  }
}

/** Convert a fixture into the atomic domain command used by the studio. */
export function fixtureToBatchCommand(fixture: FamilyProposalFixture) {
  return {
    type: 'applyProposalBatch' as const,
    expectedRevision: asRevision(0),
    assessmentId: fixture.assessmentId,
    label: fixture.fixtureId,
    sources: [fixture.source],
    persons: fixture.persons,
    relationships: fixture.relationships,
    cancerEvents: fixture.cancerEvents,
    assertions: fixture.assertions,
  }
}

/**
 * Validate fixture shape, exact spans, same-assessment references and graph
 * constraints without changing any state. The domain owns the final decision.
 */
export function validateProposalFixture(
  fixture: FamilyProposalFixture | null | undefined,
  assessment: Assessment,
): readonly string[] {
  if (fixture === null || typeof fixture !== 'object') return ['schema.missing']
  if (fixture.version !== PROPOSAL_FIXTURE_VERSION) return ['schema.versionMismatch']
  if (fixture.fixtureId !== PROPOSAL_FIXTURE_ID) return ['schema.fixtureMismatch']
  if (fixture.assessmentId !== assessment.id) return ['assessment.mismatch']
  if (fixture.source.assessmentId !== assessment.id) return ['source.assessmentMismatch']
  if (Array.isArray(fixture.items) === false) return ['schema.itemsMissing']

  for (const item of fixture.items) {
    if (item.span.sourceId !== fixture.source.id) return ['span.sourceMismatch']
    if (
      !Number.isInteger(item.span.start) ||
      !Number.isInteger(item.span.end) ||
      item.span.start < 0 ||
      item.span.end <= item.span.start ||
      item.span.end > fixture.source.text.length
    ) {
      return ['span.outOfRange']
    }
    const quote = fixture.source.text.slice(item.span.start, item.span.end)
    if (quote !== item.span.quote || quote !== item.phrase) return ['span.quoteMismatch']
  }

  const command = { ...fixtureToBatchCommand(fixture), expectedRevision: assessment.revision }
  const outcome = applyCommand(
    assessment,
    command,
    makeContext(
      { actorId: assessment.ownerId, role: 'synthetic' },
      'validate-synthetic-proposal-fixture',
      fixtureTimestamp(99),
    ),
  )
  if (outcome.ok) return []
  return outcome.error.code === 'INVALID'
    ? outcome.error.issues.map((issue) => `${issue.code}:${issue.path ?? ''}`)
    : [outcome.error.code]
}

/** Injected adapter: deterministic success, outage and invalid-output paths. */
export class SyntheticProposalAdapter {
  async propose(input: {
    readonly assessment: Assessment
    readonly locale: InterfaceLocale
    readonly mode: ProposalAdapterMode
  }): Promise<ProposalAdapterResult> {
    if (input.mode === 'unavailable') {
      return { status: 'unavailable', code: 'SYNTHETIC_ADAPTER_OFFLINE' }
    }
    if (input.mode === 'invalid-output') {
      return {
        status: 'invalid-output',
        issues: ['schema.versionMismatch', 'span.quoteMismatch'],
      }
    }

    const fixture = buildSyntheticProposalFixture(input.assessment.id, input.locale)
    const issues = validateProposalFixture(fixture, input.assessment)
    if (issues.length > 0) return { status: 'invalid-output', issues }
    return { status: 'proposed', fixture }
  }
}
