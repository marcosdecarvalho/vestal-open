/**
 * Deterministic synthetic three-generation fixture spanning both parental
 * branches. Every value, identifier and timestamp is fixed; no clock, network
 * or random source is used. The script runs exclusively through `applyCommand`
 * so the final aggregate demonstrates creation, proposal, confirmation,
 * relationship and cancer-event entry, a derived run and a correction.
 */

import { applyCommand } from './commands'
import { asActorId, asDerivedRunId, asRevision, INITIAL_REVISION } from './ids'
import { buildReadModel } from './read-model'
import type { ReadModel } from './read-model'
import type {
  ActorContext,
  ActorId,
  AgeValue,
  Assessment,
  AssessmentCommand,
  AssertionId,
  AssessmentId,
  CancerEvent,
  CancerEventId,
  CommandContext,
  CommandOutcome,
  FactConcept,
  FactValue,
  FamilyRelationship,
  NormalizedValue,
  Person,
  PersonId,
  RelationshipId,
  Revision,
  SourceAssertion,
  SourceId,
  SourceStatement,
} from './types'

export const FIXTURE_ASSESSMENT_ID = 'asm_wp04_three_gen' as AssessmentId
export const FIXTURE_OWNER_ID = 'actor_owner_synthetic' as ActorId
export const FIXTURE_NARRATIVE_SOURCE_ID = 'src_intake_narrative' as SourceId
export const FIXTURE_CHART_SOURCE_ID = 'src_chart_review' as SourceId

export const FIXTURE_NARRATIVE =
  'Mother: breast cancer, left side, diagnosed at 52. Maternal grandmother: ovarian cancer at 70. Father side unknown.'
export const FIXTURE_CHART = 'Chart review confirms age at diagnosis 54.'

const FIXTURE_ACTOR: ActorContext = {
  actorId: FIXTURE_OWNER_ID,
  role: 'synthetic',
  displayName: 'Synthetic fixture actor',
}

/** Trusted synthetic reviewer used for the attributed correction step. */
export const FIXTURE_PHYSICIAN: ActorContext = {
  actorId: asActorId('actor_physician_synthetic'),
  role: 'physician',
  displayName: 'Synthetic physician reviewer',
}

/** Stable statement clock: one second per command, starting at noon UTC. */
export const fixtureTimestamp = (sequence: number): string =>
  new Date(Date.UTC(2026, 10, 22, 12, 0, sequence)).toISOString()

export function makeContext(
  actor: ActorContext = FIXTURE_ACTOR,
  eventId = 'unspecified-event',
  timestamp = fixtureTimestamp(0),
): CommandContext {
  return { actor, eventId, timestamp }
}

// ---------------------------------------------------------------------------
// Entity builders (exported for contract tests).
// ---------------------------------------------------------------------------

interface PersonOverrides extends Partial<Person> {
  id: PersonId
  assessmentId: AssessmentId
}

export function makePerson(overrides: PersonOverrides): Person {
  return {
    isProband: false,
    vitalStatus: 'alive',
    status: 'confirmed',
    ambiguity: 'none',
    sourceAssertionIds: [],
    createdAtRevision: INITIAL_REVISION,
    ...overrides,
  }
}

interface RelationshipOverrides extends Partial<FamilyRelationship> {
  id: RelationshipId
  assessmentId: AssessmentId
  fromPersonId: PersonId
  toPersonId: PersonId
}

export function makeRelationship(overrides: RelationshipOverrides): FamilyRelationship {
  return {
    kind: 'biological_parent',
    status: 'confirmed',
    ambiguity: 'none',
    sourceAssertionIds: [],
    createdAtRevision: INITIAL_REVISION,
    ...overrides,
  }
}

interface EventOverrides extends Partial<CancerEvent> {
  id: CancerEventId
  assessmentId: AssessmentId
  personId: PersonId
}

export function makeCancerEvent(overrides: EventOverrides): CancerEvent {
  return {
    site: 'breast',
    confirmation: 'reported',
    status: 'confirmed',
    ambiguity: 'none',
    sourceAssertionIds: [],
    createdAtRevision: INITIAL_REVISION,
    ...overrides,
  }
}

interface SourceOverrides extends Partial<SourceStatement> {
  id: SourceId
  assessmentId: AssessmentId
  text: string
}

export function makeSource(overrides: SourceOverrides): SourceStatement {
  return {
    language: 'pt-BR',
    actorId: FIXTURE_OWNER_ID,
    recordedAt: fixtureTimestamp(0),
    revision: INITIAL_REVISION,
    ...overrides,
  }
}

interface AssertionOverrides extends Partial<SourceAssertion> {
  id: AssertionId
  assessmentId: AssessmentId
  subjectId: PersonId
  concept: FactConcept
  value: FactValue
}

export function makeAssertion(overrides: AssertionOverrides): SourceAssertion {
  return {
    status: 'proposed',
    source: 'aiProposal',
    confirmationTier: 'synthetic',
    ambiguity: 'none',
    spans: [],
    actorId: FIXTURE_OWNER_ID,
    recordedAt: fixtureTimestamp(0),
    revision: INITIAL_REVISION,
    ...overrides,
  }
}

export const booleanValue = (original: string, value: boolean): FactValue => ({
  original,
  normalized: { kind: 'boolean', value } satisfies NormalizedValue,
})

export const integerValue = (original: string, value: number): FactValue => ({
  original,
  normalized: { kind: 'integer', value } satisfies NormalizedValue,
})

const narrativeSpan = (needle: string) => {
  const start = FIXTURE_NARRATIVE.indexOf(needle)
  if (start < 0) throw new Error(`Fixture narrative missing: ${needle}`)
  return {
    sourceId: FIXTURE_NARRATIVE_SOURCE_ID,
    start,
    end: start + needle.length,
    quote: needle,
  }
}

const chartSpan = (needle: string) => {
  const start = FIXTURE_CHART.indexOf(needle)
  if (start < 0) throw new Error(`Fixture chart missing: ${needle}`)
  return {
    sourceId: FIXTURE_CHART_SOURCE_ID,
    start,
    end: start + needle.length,
    quote: needle,
  }
}

// ---------------------------------------------------------------------------
// Fixture script.
// ---------------------------------------------------------------------------

export interface FixtureStep {
  readonly command: AssessmentCommand
  readonly context: CommandContext
  readonly resultingRevision: Revision
  readonly ok: boolean
}

export interface ThreeGenerationFixture {
  readonly assessment: Assessment
  readonly readModel: ReadModel
  readonly actor: ActorContext
  readonly ownerId: ActorId
  readonly assessmentId: AssessmentId
  readonly history: readonly FixtureStep[]
  readonly ids: {
    readonly proband: PersonId
    readonly mother: PersonId
    readonly father: PersonId
    readonly maternalGrandfather: PersonId
    readonly maternalGrandmother: PersonId
    readonly paternalGrandfather: PersonId
    readonly paternalGrandmother: PersonId
    readonly possibleAunt: PersonId
    readonly breastProposal: AssertionId
    readonly ageAssertion: AssertionId
    readonly correctedAgeAssertion: AssertionId
    readonly ovarianAssertion: AssertionId
    readonly ambiguousProposal: AssertionId
    readonly initialRunId: string
  }
}

/** Build the fixture by applying a fixed command script through the boundary. */
export function buildThreeGenerationFixture(): ThreeGenerationFixture {
  const id = FIXTURE_ASSESSMENT_ID
  const owner = FIXTURE_OWNER_ID
  const ids = {
    proband: 'person_proband' as PersonId,
    mother: 'person_mother' as PersonId,
    father: 'person_father' as PersonId,
    maternalGrandfather: 'person_maternal_gf' as PersonId,
    maternalGrandmother: 'person_maternal_gm' as PersonId,
    paternalGrandfather: 'person_paternal_gf' as PersonId,
    paternalGrandmother: 'person_paternal_gm' as PersonId,
    possibleAunt: 'person_possible_aunt' as PersonId,
    breastProposal: 'assert_mother_breast_history' as AssertionId,
    ageAssertion: 'assert_mother_diagnosis_age' as AssertionId,
    correctedAgeAssertion: 'assert_mother_diagnosis_age_corrected' as AssertionId,
    ovarianAssertion: 'assert_mgm_ovarian_history' as AssertionId,
    ambiguousProposal: 'assert_paternal_ambiguous' as AssertionId,
    initialRunId: 'run_fhs7_initial',
  }

  let state: Assessment | undefined
  let sequence = 0
  const history: FixtureStep[] = []

  const apply = (command: AssessmentCommand, actor: ActorContext = FIXTURE_ACTOR): void => {
    sequence += 1
    const context = makeContext(actor, `fixture-${sequence}`, fixtureTimestamp(sequence))
    const outcome: CommandOutcome = applyCommand(state, command, context)
    if (!outcome.ok) {
      throw new Error(`Fixture step ${sequence} failed: ${JSON.stringify(outcome.error)}`)
    }
    state = outcome.assessment
    history.push({
      command,
      context,
      resultingRevision: outcome.assessment.revision,
      ok: true,
    })
  }

  const born = (year: number): { readonly year: number } => ({ year })
  const approx52: AgeValue = { years: 52, lowerBound: 50, upperBound: 54, approximate: true }

  apply({
    type: 'createAssessment',
    expectedRevision: INITIAL_REVISION,
    assessmentId: id,
    ownerId: owner,
    interfaceLocale: 'pt-BR',
    guidanceJurisdiction: 'BR',
    modelReferencePopulation: 'US_SEER_CANCER_STATISTICS',
  })

  apply({
    type: 'recordSource',
    expectedRevision: asRevision(1),
    assessmentId: id,
    source: makeSource({
      id: FIXTURE_NARRATIVE_SOURCE_ID,
      assessmentId: id,
      text: FIXTURE_NARRATIVE,
      language: 'pt-BR',
    }),
  })

  apply({
    type: 'addPerson',
    expectedRevision: asRevision(2),
    assessmentId: id,
    person: makePerson({
      id: ids.proband,
      assessmentId: id,
      isProband: true,
      displayName: 'Proband',
      sexAssignedAtBirth: 'female',
      birthYear: born(1990),
    }),
  })
  apply({
    type: 'addPerson',
    expectedRevision: asRevision(3),
    assessmentId: id,
    person: makePerson({
      id: ids.mother,
      assessmentId: id,
      displayName: 'Mother',
      sexAssignedAtBirth: 'female',
      birthYear: born(1965),
    }),
  })
  apply({
    type: 'addPerson',
    expectedRevision: asRevision(4),
    assessmentId: id,
    person: makePerson({
      id: ids.father,
      assessmentId: id,
      displayName: 'Father',
      sexAssignedAtBirth: 'male',
      birthYear: born(1963),
    }),
  })
  apply({
    type: 'addPerson',
    expectedRevision: asRevision(5),
    assessmentId: id,
    person: makePerson({
      id: ids.maternalGrandfather,
      assessmentId: id,
      displayName: 'Maternal grandfather',
      sexAssignedAtBirth: 'male',
      birthYear: born(1940),
    }),
  })
  apply({
    type: 'addPerson',
    expectedRevision: asRevision(6),
    assessmentId: id,
    person: makePerson({
      id: ids.maternalGrandmother,
      assessmentId: id,
      displayName: 'Maternal grandmother',
      sexAssignedAtBirth: 'female',
      birthYear: born(1942),
    }),
  })
  apply({
    type: 'addPerson',
    expectedRevision: asRevision(7),
    assessmentId: id,
    person: makePerson({
      id: ids.paternalGrandfather,
      assessmentId: id,
      displayName: 'Paternal grandfather',
      sexAssignedAtBirth: 'male',
      birthYear: born(1938),
    }),
  })
  apply({
    type: 'addPerson',
    expectedRevision: asRevision(8),
    assessmentId: id,
    person: makePerson({
      id: ids.paternalGrandmother,
      assessmentId: id,
      displayName: 'Paternal grandmother',
      sexAssignedAtBirth: 'female',
      birthYear: born(1941),
    }),
  })
  apply({
    type: 'addPerson',
    expectedRevision: asRevision(9),
    assessmentId: id,
    person: makePerson({
      id: ids.possibleAunt,
      assessmentId: id,
      displayName: 'Possible maternal aunt',
      sexAssignedAtBirth: 'female',
      status: 'proposed',
      ambiguity: 'relationship',
    }),
  })

  apply({
    type: 'recordSource',
    expectedRevision: asRevision(10),
    assessmentId: id,
    source: makeSource({
      id: FIXTURE_CHART_SOURCE_ID,
      assessmentId: id,
      text: FIXTURE_CHART,
      language: 'en-US',
    }),
  })

  apply({
    type: 'proposeFact',
    expectedRevision: asRevision(11),
    assessmentId: id,
    assertion: makeAssertion({
      id: ids.breastProposal,
      assessmentId: id,
      subjectId: ids.mother,
      concept: 'history.priorBreastCancer',
      value: booleanValue('breast cancer, left side, diagnosed at 52', true),
      spans: [narrativeSpan('breast cancer, left side, diagnosed at 52')],
    }),
  })
  apply({
    type: 'confirmFact',
    expectedRevision: asRevision(12),
    assessmentId: id,
    assertionId: ids.breastProposal,
  })
  apply({
    type: 'proposeFact',
    expectedRevision: asRevision(13),
    assessmentId: id,
    assertion: makeAssertion({
      id: ids.ageAssertion,
      assessmentId: id,
      subjectId: ids.mother,
      concept: 'cancer.diagnosisAge',
      value: integerValue('diagnosed at 52', 52),
      spans: [narrativeSpan('diagnosed at 52')],
    }),
  })
  apply({
    type: 'confirmFact',
    expectedRevision: asRevision(14),
    assessmentId: id,
    assertionId: ids.ageAssertion,
  })
  apply({
    type: 'proposeFact',
    expectedRevision: asRevision(15),
    assessmentId: id,
    assertion: makeAssertion({
      id: ids.ovarianAssertion,
      assessmentId: id,
      subjectId: ids.maternalGrandmother,
      concept: 'history.priorOvarianCancer',
      value: booleanValue('ovarian cancer at 70', true),
      spans: [narrativeSpan('ovarian cancer at 70')],
    }),
  })
  apply({
    type: 'confirmFact',
    expectedRevision: asRevision(16),
    assessmentId: id,
    assertionId: ids.ovarianAssertion,
  })
  apply({
    type: 'proposeFact',
    expectedRevision: asRevision(17),
    assessmentId: id,
    assertion: makeAssertion({
      id: ids.ambiguousProposal,
      assessmentId: id,
      subjectId: ids.father,
      concept: 'history.priorBreastCancer',
      value: booleanValue('Father side unknown', true),
      ambiguity: 'diagnosis',
      spans: [narrativeSpan('Father side unknown')],
      note: 'Ambiguous extraction retained for review; not confirmed.',
    }),
  })

  const biological = (
    idSuffix: string,
    from: PersonId,
    to: PersonId,
  ): FamilyRelationship =>
    makeRelationship({
      id: `rel_${idSuffix}` as RelationshipId,
      assessmentId: id,
      fromPersonId: from,
      toPersonId: to,
    })

  apply({
    type: 'addRelationship',
    expectedRevision: asRevision(18),
    assessmentId: id,
    relationship: biological('mother_proband', ids.mother, ids.proband),
  })
  apply({
    type: 'addRelationship',
    expectedRevision: asRevision(19),
    assessmentId: id,
    relationship: biological('father_proband', ids.father, ids.proband),
  })
  apply({
    type: 'addRelationship',
    expectedRevision: asRevision(20),
    assessmentId: id,
    relationship: biological('mgf_mother', ids.maternalGrandfather, ids.mother),
  })
  apply({
    type: 'addRelationship',
    expectedRevision: asRevision(21),
    assessmentId: id,
    relationship: biological('mgm_mother', ids.maternalGrandmother, ids.mother),
  })
  apply({
    type: 'addRelationship',
    expectedRevision: asRevision(22),
    assessmentId: id,
    relationship: biological('pgf_father', ids.paternalGrandfather, ids.father),
  })
  apply({
    type: 'addRelationship',
    expectedRevision: asRevision(23),
    assessmentId: id,
    relationship: biological('pgm_father', ids.paternalGrandmother, ids.father),
  })
  apply({
    type: 'addRelationship',
    expectedRevision: asRevision(24),
    assessmentId: id,
    relationship: makeRelationship({
      id: 'rel_possible_aunt' as RelationshipId,
      assessmentId: id,
      fromPersonId: ids.maternalGrandfather,
      toPersonId: ids.possibleAunt,
      kind: 'uncertain',
      status: 'proposed',
      ambiguity: 'relationship',
    }),
  })

  apply({
    type: 'addCancerEvent',
    expectedRevision: asRevision(25),
    assessmentId: id,
    event: makeCancerEvent({
      id: 'ca_mother_breast_left' as CancerEventId,
      assessmentId: id,
      personId: ids.mother,
      site: 'breast',
      laterality: 'left',
      diagnosisAge: approx52,
      confirmation: 'reported',
      sourceAssertionIds: [ids.breastProposal, ids.ageAssertion],
    }),
  })
  apply({
    type: 'addCancerEvent',
    expectedRevision: asRevision(26),
    assessmentId: id,
    event: makeCancerEvent({
      id: 'ca_mgm_ovary' as CancerEventId,
      assessmentId: id,
      personId: ids.maternalGrandmother,
      site: 'ovary',
      diagnosisAge: { years: 70 },
      confirmation: 'reported',
      sourceAssertionIds: [ids.ovarianAssertion],
    }),
  })

  apply({
    type: 'recordDerivedRun',
    expectedRevision: asRevision(27),
    assessmentId: id,
    run: {
      id: asDerivedRunId(ids.initialRunId),
      assessmentId: id,
      instrument: 'FHS-7',
      version: 'planned-v0',
      inputRevision: INITIAL_REVISION,
      createdAt: fixtureTimestamp(28),
      payload: { status: 'not-evaluated', reason: 'instrument adapter assigned to WP-06' },
    },
  })

  apply({
    type: 'correctFact',
    expectedRevision: asRevision(28),
    assessmentId: id,
    supersedes: ids.ageAssertion,
    correction: makeAssertion({
      id: ids.correctedAgeAssertion,
      assessmentId: id,
      subjectId: ids.mother,
      concept: 'cancer.diagnosisAge',
      value: integerValue('age at diagnosis 54', 54),
      status: 'confirmed',
      source: 'physicianCorrection',
      confirmationTier: 'physician',
      spans: [chartSpan('age at diagnosis 54')],
      note: 'Chart-verified age at diagnosis supersedes the approximate narrative value.',
    }),
  }, FIXTURE_PHYSICIAN)

  if (state === undefined) throw new Error('Fixture produced no assessment')
  const assessment = state
  return {
    assessment,
    readModel: buildReadModel(assessment),
    actor: FIXTURE_ACTOR,
    ownerId: owner,
    assessmentId: id,
    history,
    ids,
  }
}
