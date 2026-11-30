/**
 * Synthetic, fully confirmed assessment used by WP-13B integration tests.
 * Every value is artificial; no real patient data or clinical parameter table
 * appears here. The fixture is built exclusively through the canonical command
 * boundary so revisions, provenance and identity match server behaviour.
 */

import {
  applyCommand,
  buildReadModel,
  asActorId,
  asAssessmentId,
  asAssertionId,
  asCancerEventId,
  asPersonId,
  asRelationshipId,
  booleanValue,
  FACT_CONCEPTS,
  fixtureTimestamp,
  INITIAL_REVISION,
  integerValue,
  makeAssertion,
  makeCancerEvent,
  makeContext,
  makePerson,
  makeRelationship,
} from '../../src/domain/assessment'
import type {
  ActorId,
  ActorContext,
  Assessment,
  AssessmentCommand,
  FactConcept,
  FactValue,
  PersonId,
} from '../../src/domain/assessment'

export const BCRAT_OWNER_ID = asActorId('owner_bcrat_synthetic')
export const BCRAT_ASSESSMENT_ID = asAssessmentId('asm_bcrat_synthetic')
export const BCRAT_PROBAND_ID = asPersonId('person_bcrat_proband')
export const BCRAT_MOTHER_ID = asPersonId('person_bcrat_mother')
export const BCRAT_FATHER_ID = asPersonId('person_bcrat_father')

const categoryValue = (original: string, value: string): FactValue => ({
  original,
  normalized: { kind: 'category', value },
})

const unknownValue = (original = 'not documented'): FactValue => ({
  original,
  normalized: { kind: 'missing', reason: 'unknown' },
})

export interface EligibleBcratFixtureOptions {
  readonly group?: number
  readonly ageYears?: number
  readonly locale?: 'pt-BR' | 'en-US'
  readonly modelPopulation?: string
  readonly facts?: Partial<Record<FactConcept, FactValue>>
  /** Concepts to leave without any confirmed assertion. */
  readonly omit?: readonly FactConcept[]
  readonly includeDaughter?: boolean
  readonly includeFullSister?: boolean
  readonly includeHalfSister?: boolean
  readonly includePartner?: boolean
  readonly duplicateMotherCancerEvent?: boolean
  readonly secondCancerOnMother?: boolean
  readonly motherAffected?: boolean
  readonly directCount?: number
}

export interface EligibleBcratFixture {
  readonly assessment: Assessment
  readonly actor: ActorContext
  readonly ownerId: ActorId
  readonly ids: {
    readonly proband: PersonId
    readonly mother: PersonId
    readonly father: PersonId
    readonly daughter: PersonId | undefined
    readonly fullSister: PersonId | undefined
    readonly halfSister: PersonId | undefined
    readonly partner: PersonId | undefined
  }
}

const DEFAULT_FACTS: Record<FactConcept, FactValue> = {
  [FACT_CONCEPTS.MODEL_POPULATION_CATEGORY]: categoryValue(
    'U.S. SEER cancer statistics',
    'US_SEER_CANCER_STATISTICS',
  ),
  [FACT_CONCEPTS.MODEL_US_ORIGIN]: booleanValue('U.S.-born', true),
  [FACT_CONCEPTS.MODEL_US_REFERENCE_SUBGROUP]: integerValue('SEER subgroup 1', 1),
  [FACT_CONCEPTS.ASSESSMENT_EXACT_AGE_YEARS]: integerValue('age 50 at assessment', 50),
  [FACT_CONCEPTS.HISTORY_PRIOR_BREAST_CANCER]: booleanValue('no personal breast cancer', false),
  [FACT_CONCEPTS.HISTORY_DCIS_OR_LCIS]: booleanValue('no DCIS/LCIS', false),
  [FACT_CONCEPTS.HISTORY_CHEST_IRRADIATION]: booleanValue('no chest irradiation', false),
  [FACT_CONCEPTS.HISTORY_BRCA1_OR_BRCA2_VARIANT]: booleanValue('no BRCA1/2 variant', false),
  [FACT_CONCEPTS.HISTORY_RARE_BREAST_CANCER_SYNDROME]: booleanValue('no rare syndrome', false),
  [FACT_CONCEPTS.REPRODUCTIVE_MENARCHE_AGE]: integerValue('menarche at 13', 13),
  [FACT_CONCEPTS.REPRODUCTIVE_FIRST_LIVE_BIRTH_AGE]: integerValue('first live birth at 25', 25),
  [FACT_CONCEPTS.REPRODUCTIVE_NULLIPARITY]: booleanValue('not nulliparous', false),
  [FACT_CONCEPTS.REPRODUCTIVE_BIOPSY_COUNT]: integerValue('one biopsy', 1),
  [FACT_CONCEPTS.REPRODUCTIVE_ATYPIA]: categoryValue('no atypia', 'absent'),
  [FACT_CONCEPTS.BCRAT_FAMILY_COVERAGE_COMPLETE]: booleanValue('family coverage confirmed', true),
  [FACT_CONCEPTS.BCRAT_FIRST_DEGREE_BREAST_CANCER_COUNT]: integerValue('one affected relative', 1),
} as Record<FactConcept, FactValue>

/** Build an eligible synthetic assessment with fully confirmed BCRAT facts. */
export function buildEligibleBcratAssessment(
  options: EligibleBcratFixtureOptions = {},
): EligibleBcratFixture {
  const id = BCRAT_ASSESSMENT_ID
  const owner = BCRAT_OWNER_ID
  const actor: ActorContext = { actorId: owner, role: 'owner', displayName: 'Synthetic owner' }
  const daughter = options.includeDaughter ? asPersonId('person_bcrat_daughter') : undefined
  const fullSister = options.includeFullSister ? asPersonId('person_bcrat_sister') : undefined
  const halfSister = options.includeHalfSister ? asPersonId('person_bcrat_half_sister') : undefined
  const partner = options.includePartner ? asPersonId('person_bcrat_partner') : undefined

  let current: Assessment | undefined
  let sequence = 0
  const apply = (command: Omit<AssessmentCommand, 'expectedRevision'>): void => {
    sequence += 1
    const outcome = applyCommand(
      current,
      { ...command, expectedRevision: current?.revision ?? INITIAL_REVISION } as AssessmentCommand,
      makeContext(actor, `bcrat-fixture-${sequence}`, fixtureTimestamp(sequence)),
    )
    if (!outcome.ok) {
      throw new Error(`Eligible BCRAT fixture step ${sequence} failed: ${JSON.stringify(outcome.error)}`)
    }
    current = outcome.assessment
  }

  apply({
    type: 'createAssessment',
    assessmentId: id,
    ownerId: owner,
    interfaceLocale: options.locale ?? 'pt-BR',
    guidanceJurisdiction: 'BR',
    modelReferencePopulation: options.modelPopulation ?? 'US_SEER_CANCER_STATISTICS',
  } as Omit<AssessmentCommand, 'expectedRevision'>)

  const person = (personId: PersonId, sex: 'female' | 'male', label: string): void => {
    apply({
      type: 'addPerson',
      assessmentId: id,
      person: makePerson({
        id: personId,
        assessmentId: id,
        isProband: personId === BCRAT_PROBAND_ID,
        displayName: label,
        sexAssignedAtBirth: sex,
      }),
    } as Omit<AssessmentCommand, 'expectedRevision'>)
  }
  person(BCRAT_PROBAND_ID, 'female', 'Proband')
  person(BCRAT_MOTHER_ID, 'female', 'Mother')
  person(BCRAT_FATHER_ID, 'male', 'Father')
  if (daughter !== undefined) person(daughter, 'female', 'Daughter')
  if (fullSister !== undefined) person(fullSister, 'female', 'Full sister')
  if (halfSister !== undefined) person(halfSister, 'female', 'Half sister')
  if (partner !== undefined) person(partner, 'female', 'Partner')

  const relation = (suffix: string, from: PersonId, to: PersonId): void => {
    apply({
      type: 'addRelationship',
      assessmentId: id,
      relationship: makeRelationship({
        id: asRelationshipId(`rel_bcrat_${suffix}`),
        assessmentId: id,
        fromPersonId: from,
        toPersonId: to,
      }),
    } as Omit<AssessmentCommand, 'expectedRevision'>)
  }
  relation('mother_proband', BCRAT_MOTHER_ID, BCRAT_PROBAND_ID)
  relation('father_proband', BCRAT_FATHER_ID, BCRAT_PROBAND_ID)
  if (daughter !== undefined) relation('proband_daughter', BCRAT_PROBAND_ID, daughter)
  if (fullSister !== undefined) {
    relation('mother_sister', BCRAT_MOTHER_ID, fullSister)
    relation('father_sister', BCRAT_FATHER_ID, fullSister)
  }
  if (halfSister !== undefined) relation('father_half_sister', BCRAT_FATHER_ID, halfSister)
  if (partner !== undefined) {
    apply({
      type: 'addRelationship',
      assessmentId: id,
      relationship: makeRelationship({
        id: asRelationshipId('rel_bcrat_partner'),
        assessmentId: id,
        fromPersonId: partner,
        toPersonId: BCRAT_PROBAND_ID,
        kind: 'partner',
      }),
    } as Omit<AssessmentCommand, 'expectedRevision'>)
  }

  const omit = new Set<FactConcept>(options.omit ?? [])
  const facts: Record<FactConcept, FactValue> = { ...DEFAULT_FACTS }
  if (options.group !== undefined) {
    facts[FACT_CONCEPTS.MODEL_US_REFERENCE_SUBGROUP] = integerValue(
      `SEER subgroup ${options.group}`,
      options.group,
    )
  }
  if (options.ageYears !== undefined) {
    facts[FACT_CONCEPTS.ASSESSMENT_EXACT_AGE_YEARS] = integerValue(
      `age ${options.ageYears} at assessment`,
      options.ageYears,
    )
  }
  if (options.directCount !== undefined) {
    facts[FACT_CONCEPTS.BCRAT_FIRST_DEGREE_BREAST_CANCER_COUNT] = integerValue(
      `${options.directCount} affected relatives`,
      options.directCount,
    )
  }
  Object.assign(facts, options.facts ?? {})

  let factIndex = 0
  for (const concept of Object.keys(facts) as FactConcept[]) {
    if (omit.has(concept)) continue
    factIndex += 1
    const assertionId = asAssertionId(`assert_bcrat_${factIndex}`)
    apply({
      type: 'proposeFact',
      assessmentId: id,
      assertion: makeAssertion({
        id: assertionId,
        assessmentId: id,
        subjectId: BCRAT_PROBAND_ID,
        concept,
        value: facts[concept]!,
        source: 'manual',
        confirmationTier: 'synthetic',
      }),
    } as Omit<AssessmentCommand, 'expectedRevision'>)
    apply({
      type: 'confirmFact',
      assessmentId: id,
      assertionId,
    } as Omit<AssessmentCommand, 'expectedRevision'>)
  }

  if (options.motherAffected !== false) {
    apply({
      type: 'addCancerEvent',
      assessmentId: id,
      event: makeCancerEvent({
        id: asCancerEventId('event_bcrat_mother_breast'),
        assessmentId: id,
        personId: BCRAT_MOTHER_ID,
        site: 'breast',
        confirmation: 'documented',
      }),
    } as Omit<AssessmentCommand, 'expectedRevision'>)
    if (options.duplicateMotherCancerEvent) {
      apply({
        type: 'addCancerEvent',
        assessmentId: id,
        event: makeCancerEvent({
          id: asCancerEventId('event_bcrat_mother_breast_second'),
          assessmentId: id,
          personId: BCRAT_MOTHER_ID,
          site: 'breast',
          laterality: 'right',
          confirmation: 'reported',
        }),
      } as Omit<AssessmentCommand, 'expectedRevision'>)
    }
    if (options.secondCancerOnMother) {
      apply({
        type: 'addCancerEvent',
        assessmentId: id,
        event: makeCancerEvent({
          id: asCancerEventId('event_bcrat_mother_ovary'),
          assessmentId: id,
          personId: BCRAT_MOTHER_ID,
          site: 'ovary',
          confirmation: 'documented',
        }),
      } as Omit<AssessmentCommand, 'expectedRevision'>)
    }
  }

  if (current === undefined) throw new Error('Eligible BCRAT fixture was not built')
  return {
    assessment: current,
    actor,
    ownerId: owner,
    ids: { proband: BCRAT_PROBAND_ID, mother: BCRAT_MOTHER_ID, father: BCRAT_FATHER_ID, daughter, fullSister, halfSister, partner },
  }
}

/**
 * Add confirmed BCRAT facts to the canonical three-generation guest fixture,
 * which is the only draft the server is allowed to adopt.
 */
export function addBcratFactsToGuestFixture(
  base: Assessment,
  options: Pick<EligibleBcratFixtureOptions, 'group' | 'ageYears' | 'facts' | 'omit' | 'directCount'> = {},
): Assessment {
  const id = base.id
  const owner = base.ownerId
  const actor: ActorContext = { actorId: owner, role: 'owner' }
  const probandId = buildReadModel(base).proband?.id
  if (probandId === undefined) throw new Error('guest fixture has no proband')
  const facts: Record<FactConcept, FactValue> = { ...DEFAULT_FACTS }
  if (options.group !== undefined) {
    facts[FACT_CONCEPTS.MODEL_US_REFERENCE_SUBGROUP] = integerValue(
      `SEER subgroup ${options.group}`,
      options.group,
    )
  }
  if (options.ageYears !== undefined) {
    facts[FACT_CONCEPTS.ASSESSMENT_EXACT_AGE_YEARS] = integerValue(
      `age ${options.ageYears} at assessment`,
      options.ageYears,
    )
  }
  if (options.directCount !== undefined) {
    facts[FACT_CONCEPTS.BCRAT_FIRST_DEGREE_BREAST_CANCER_COUNT] = integerValue(
      `${options.directCount} affected relatives`,
      options.directCount,
    )
  }
  Object.assign(facts, options.facts ?? {})
  const omit = new Set<FactConcept>(options.omit ?? [])

  let current = base
  let sequence = 10_000
  for (const concept of Object.keys(facts) as FactConcept[]) {
    if (omit.has(concept)) continue
    sequence += 1
    const assertionId = asAssertionId(`assert_guest_bcrat_${sequence}`)
    const proposed = applyCommand(
      current,
      {
        type: 'proposeFact',
        expectedRevision: current.revision,
        assessmentId: id,
        assertion: makeAssertion({
          id: assertionId,
          assessmentId: id,
          subjectId: probandId,
          concept,
          value: facts[concept]!,
          source: 'manual',
          confirmationTier: 'synthetic',
        }),
      },
      makeContext(actor, `guest-bcrat-${sequence}a`, fixtureTimestamp(sequence)),
    )
    if (!proposed.ok) throw new Error(`guest BCRAT fact ${concept} rejected: ${JSON.stringify(proposed.error)}`)
    current = proposed.assessment
    const confirmed = applyCommand(
      current,
      {
        type: 'confirmFact',
        expectedRevision: current.revision,
        assessmentId: id,
        assertionId,
      },
      makeContext(actor, `guest-bcrat-${sequence}b`, fixtureTimestamp(sequence + 1)),
    )
    if (!confirmed.ok) throw new Error(`guest BCRAT fact ${concept} not confirmed`)
    current = confirmed.assessment
  }
  return current
}

export { unknownValue, categoryValue }
