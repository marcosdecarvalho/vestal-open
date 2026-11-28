import { describe, expect, it } from 'vitest'
import {
  asActorId,
  asAssertionId,
  asAssessmentId,
  asCancerEventId,
  asPersonId,
  asRelationshipId,
  booleanValue,
  buildThreeGenerationFixture,
  FACT_CONCEPTS,
  INITIAL_REVISION,
  makeAssertion,
  makeCancerEvent,
  makePerson,
  makeRelationship,
} from '../../src/domain/assessment'
import type {
  Assessment,
  AssessmentCommand,
  FactConcept,
  InterfaceLocale,
  NormalizedValue,
  PersonId,
  RelationshipKind,
} from '../../src/domain/assessment'
import {
  evaluateFhs7,
  FHS7_INSTRUMENT,
  FHS7_VERSION,
} from '../../src/domain/instruments'
import { expectOk, attempt } from './assessment-support'

const owner = asActorId('actor_wp06_fhs7_owner')

function newCase(locale: InterfaceLocale = 'pt-BR') {
  let state: Assessment = expectOk(
    attempt(undefined, {
      type: 'createAssessment',
      expectedRevision: INITIAL_REVISION,
      assessmentId: asAssessmentId('asm_wp06_fhs7'),
      ownerId: owner,
      interfaceLocale: locale,
      guidanceJurisdiction: 'BR',
      modelReferencePopulation: 'US_SEER_CANCER_STATISTICS',
    }),
  )
  const apply = (command: AssessmentCommand) => {
    state = expectOk(attempt(state, command))
  }
  return {
    get state() {
      return state
    },
    set state(next: Assessment) {
      state = next
    },
    person(id: string, options: Partial<Parameters<typeof makePerson>[0]> = {}) {
      apply({
        type: 'addPerson',
        expectedRevision: state.revision,
        assessmentId: state.id,
        person: makePerson({
          id: asPersonId(id),
          assessmentId: state.id,
          ...options,
        }),
      })
      return asPersonId(id)
    },
    parent(from: PersonId, to: PersonId, kind: RelationshipKind = 'biological_parent', status: 'confirmed' | 'proposed' = 'confirmed') {
      apply({
        type: 'addRelationship',
        expectedRevision: state.revision,
        assessmentId: state.id,
        relationship: makeRelationship({
          id: asRelationshipId(`rel_${from}_${to}_${kind}`),
          assessmentId: state.id,
          fromPersonId: from,
          toPersonId: to,
          kind,
          status,
          ...(kind === 'uncertain' ? { ambiguity: 'relationship' as const } : {}),
        }),
      })
    },
    event(
      id: string,
      personId: PersonId,
      options: Partial<Parameters<typeof makeCancerEvent>[0]> = {},
    ) {
      apply({
        type: 'addCancerEvent',
        expectedRevision: state.revision,
        assessmentId: state.id,
        event: makeCancerEvent({
          id: asCancerEventId(id),
          assessmentId: state.id,
          personId,
          ...options,
        }),
      })
    },
    fact(id: string, subjectId: PersonId, concept: FactConcept, normalized: NormalizedValue) {
      const assertion = makeAssertion({
        id: asAssertionId(id),
        assessmentId: state.id,
        subjectId,
        concept,
        value: { original: id, normalized },
        status: 'proposed',
      })
      apply({
        type: 'proposeFact',
        expectedRevision: state.revision,
        assessmentId: state.id,
        assertion,
      })
      apply({
        type: 'confirmFact',
        expectedRevision: state.revision,
        assessmentId: state.id,
        assertionId: assertion.id,
      })
      return assertion.id
    },
    branches() {
      const proband = this.person('p_proband', { isProband: true, sexAssignedAtBirth: 'female' })
      const mother = this.person('p_mother', { sexAssignedAtBirth: 'female' })
      const father = this.person('p_father', { sexAssignedAtBirth: 'male' })
      const mgf = this.person('p_mgf', { sexAssignedAtBirth: 'male' })
      const mgm = this.person('p_mgm', { sexAssignedAtBirth: 'female' })
      const pgf = this.person('p_pgf', { sexAssignedAtBirth: 'male' })
      const pgm = this.person('p_pgm', { sexAssignedAtBirth: 'female' })
      this.parent(mother, proband)
      this.parent(father, proband)
      this.parent(mgf, mother)
      this.parent(mgm, mother)
      this.parent(pgf, father)
      this.parent(pgm, father)
      return { proband, mother, father, mgf, mgm, pgf, pgm }
    },
  }
}

const statusOf = (result: ReturnType<typeof evaluateFhs7>, id: string) =>
  result.items.find((item) => item.id === id)?.status

describe('WP-06 FHS-7 deterministic evaluation', () => {
  it('marks the fixture positive, excludes the proband and links evidence', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const result = evaluateFhs7(assessment)

    expect(result.instrument).toBe(FHS7_INSTRUMENT)
    expect(result.version).toBe(FHS7_VERSION)
    expect(result.sourceIds).toEqual(['ashton-prolla-2009'])
    expect(result.outcome).toBe('positive')
    expect(result.items.map((item) => item.id)).toEqual([
      'FHS7-01',
      'FHS7-02',
      'FHS7-03',
      'FHS7-04',
      'FHS7-05',
      'FHS7-06',
      'FHS7-07',
    ])
    expect(statusOf(result, 'FHS7-01')).toBe('yes')
    // The maternal age is 54 after correction, not an early-onset positive.
    expect(statusOf(result, 'FHS7-05')).not.toBe('yes')
    expect(statusOf(result, 'FHS7-06')).toBe('yes')
    // Mother's breast and maternal grandmother's ovarian cancer are two women,
    // not one woman with both diseases.
    expect(statusOf(result, 'FHS7-04')).not.toBe('yes')
    // The fixture's proposed uncertain aunt remains an unresolved pedigree item.
    expect(statusOf(result, 'FHS7-07')).toBe('conflicting')
    expect(result.items.every((item) => item.evidence.length > 0)).toBe(true)
    expect(result.evidence.some((link) => link.kind === 'event' && link.id === 'ca_mother_breast_left')).toBe(
      true,
    )
    expect(
      result.evidence.some((link) => link.kind === 'assertion' && link.id === String(ids.correctedAgeAssertion)),
    ).toBe(true)
  })

  it('separates first-degree from second-degree kinship and uncertain links', () => {
    const secondDegree = newCase()
    const { mgm } = secondDegree.branches()
    secondDegree.event('ca_gm_breast', mgm)
    expect(statusOf(evaluateFhs7(secondDegree.state), 'FHS7-01')).not.toBe('yes')

    const firstDegree = newCase()
    const first = firstDegree.branches()
    firstDegree.event('ca_mother_breast', first.mother)
    expect(statusOf(evaluateFhs7(firstDegree.state), 'FHS7-01')).toBe('yes')

    const uncertain = newCase()
    const u = uncertain.branches()
    const aunt = uncertain.person('p_aunt', { sexAssignedAtBirth: 'female' })
    uncertain.parent(u.mgf, aunt, 'uncertain', 'proposed')
    uncertain.event('ca_aunt_breast', aunt)
    const result = evaluateFhs7(uncertain.state)
    expect(statusOf(result, 'FHS7-01')).not.toBe('yes')
    expect(result.items.some((item) => item.status === 'conflicting')).toBe(true)
  })

  it('includes confirmed collateral blood relatives in the family set', () => {
    const scenario = newCase()
    const people = scenario.branches()
    const maternalAunt = scenario.person('p_maternal_aunt', { sexAssignedAtBirth: 'female' })
    const paternalAunt = scenario.person('p_paternal_aunt', { sexAssignedAtBirth: 'female' })
    scenario.parent(people.mgf, maternalAunt)
    scenario.parent(people.mgm, maternalAunt)
    scenario.parent(people.pgf, paternalAunt)
    scenario.parent(people.pgm, paternalAunt)
    scenario.event('ca_maternal_aunt_breast', maternalAunt, { diagnosisAge: { years: 45 } })
    scenario.event('ca_paternal_aunt_ovary', paternalAunt, { diagnosisAge: { years: 60 } })

    const result = evaluateFhs7(scenario.state)
    expect(result.coverage.relativeCount).toBe(8)
    // An aunt is a second-degree relative: she cannot satisfy the first-degree item.
    expect(statusOf(result, 'FHS7-01')).not.toBe('yes')
    // She can satisfy the family-wide items, including early breast disease.
    expect(statusOf(result, 'FHS7-05')).toBe('yes')
    expect(statusOf(result, 'FHS7-06')).toBe('yes')
    expect(result.outcome).toBe('positive')
    expect(result.evidence.some((link) => link.kind === 'event' && link.id === 'ca_maternal_aunt_breast')).toBe(
      true,
    )
    expect(
      result.evidence.some((link) => link.kind === 'person' && link.id === String(paternalAunt)),
    ).toBe(true)
  })

  it('excludes partners, adoptive links and uncertain kinship from the family set', () => {
    const scenario = newCase()
    const people = scenario.branches()
    const partner = scenario.person('p_partner', { sexAssignedAtBirth: 'female' })
    const adopted = scenario.person('p_adopted', { sexAssignedAtBirth: 'female' })
    const uncertain = scenario.person('p_uncertain', { sexAssignedAtBirth: 'female' })
    scenario.parent(people.mother, partner, 'partner')
    scenario.parent(people.mother, adopted, 'adoptive_parent')
    scenario.parent(people.mgf, uncertain, 'uncertain', 'proposed')
    scenario.event('ca_partner_breast', partner, { diagnosisAge: { years: 45 } })
    scenario.event('ca_adopted_breast', adopted, { diagnosisAge: { years: 45 } })
    scenario.event('ca_uncertain_breast', uncertain, { diagnosisAge: { years: 45 } })

    const result = evaluateFhs7(scenario.state)
    expect(result.coverage.relativeCount).toBe(6)
    expect(statusOf(result, 'FHS7-01')).not.toBe('yes')
    expect(statusOf(result, 'FHS7-05')).not.toBe('yes')
    expect(statusOf(result, 'FHS7-06')).not.toBe('yes')
    expect(result.outcome).toBe('indeterminate')
    expect(result.items.some((item) => item.status === 'conflicting')).toBe(true)
  })

  it('audits confirmed half-sibling degree separately from a full first-degree sibling', () => {
    const half = newCase()
    const proband = half.person('p_proband', { isProband: true, sexAssignedAtBirth: 'female' })
    const mother = half.person('p_mother', { sexAssignedAtBirth: 'female' })
    const father = half.person('p_father', { sexAssignedAtBirth: 'male' })
    const otherParent = half.person('p_other_parent', { sexAssignedAtBirth: 'male' })
    const halfSibling = half.person('p_half_sibling', { sexAssignedAtBirth: 'female' })
    half.parent(mother, proband)
    half.parent(father, proband)
    half.parent(mother, halfSibling)
    half.parent(otherParent, halfSibling)
    half.event('ca_half_sibling_breast', halfSibling, { diagnosisAge: { years: 45 } })

    const halfResult = evaluateFhs7(half.state)
    expect(halfResult.coverage.halfSiblingCount).toBe(1)
    expect(halfResult.coverage.firstDegreeCount).toBe(2)
    expect(statusOf(halfResult, 'FHS7-01')).not.toBe('yes')
    expect(statusOf(halfResult, 'FHS7-05')).toBe('yes')
    expect(halfResult.items.find((item) => item.id === 'FHS7-01')?.evidence).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'half-sibling', labelKey: 'coverage.halfSibling' })]),
    )

    const full = newCase()
    const fp = full.person('p_proband', { isProband: true, sexAssignedAtBirth: 'female' })
    const fm = full.person('p_mother', { sexAssignedAtBirth: 'female' })
    const ff = full.person('p_father', { sexAssignedAtBirth: 'male' })
    const fullSibling = full.person('p_full_sibling', { sexAssignedAtBirth: 'female' })
    full.parent(fm, fp)
    full.parent(ff, fp)
    full.parent(fm, fullSibling)
    full.parent(ff, fullSibling)
    full.event('ca_full_sibling_breast', fullSibling, { diagnosisAge: { years: 45 } })
    const fullResult = evaluateFhs7(full.state)
    expect(fullResult.coverage.halfSiblingCount).toBe(0)
    expect(fullResult.coverage.firstDegreeCount).toBe(3)
    expect(statusOf(fullResult, 'FHS7-01')).toBe('yes')
  })

  it('keeps sibling degree unresolved when only one biological parent is confirmed', () => {
    const scenario = newCase()
    const proband = scenario.person('p_proband', { isProband: true, sexAssignedAtBirth: 'female' })
    const mother = scenario.person('p_mother', { sexAssignedAtBirth: 'female' })
    const sibling = scenario.person('p_sibling', { sexAssignedAtBirth: 'female' })
    scenario.parent(mother, proband)
    scenario.parent(mother, sibling)
    scenario.event('ca_sibling_breast', sibling, { diagnosisAge: { years: 45 } })

    const result = evaluateFhs7(scenario.state)
    // One confirmed parent is first degree, but full versus half cannot be
    // asserted. The sibling's disease must not make item 01 positive.
    expect(result.coverage.firstDegreeCount).toBe(1)
    expect(result.coverage.halfSiblingCount).toBe(0)
    expect(statusOf(result, 'FHS7-01')).toBe('conflicting')
    expect(statusOf(result, 'FHS7-05')).toBe('yes')
    expect(result.items.find((item) => item.id === 'FHS7-01')?.evidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'sibling-degree-unresolved',
          labelKey: 'coverage.siblingDegreeUnresolved',
        }),
        expect.objectContaining({ id: 'ca_sibling_breast', labelKey: 'evidence.event' }),
      ]),
    )
  })

  it('excludes proband disease and distinguishes distinct people from repeated primaries', () => {
    const probandOnly = newCase()
    const p = probandOnly.branches()
    probandOnly.event('ca_proband_breast', p.proband)
    expect(statusOf(evaluateFhs7(probandOnly.state), 'FHS7-06')).not.toBe('yes')

    const oneWoman = newCase()
    const one = oneWoman.branches()
    oneWoman.event('ca_mother_left', one.mother, { laterality: 'left' })
    oneWoman.event('ca_mother_right', one.mother, {
      laterality: 'right',
      distinctPrimaryGroup: 'mother-second-primary',
    })
    expect(statusOf(evaluateFhs7(oneWoman.state), 'FHS7-06')).not.toBe('yes')

    const twoWomen = newCase()
    const two = twoWomen.branches()
    twoWomen.event('ca_mother_breast', two.mother)
    twoWomen.event('ca_mgm_breast', two.mgm)
    expect(statusOf(evaluateFhs7(twoWomen.state), 'FHS7-06')).toBe('yes')
  })

  it('excludes partners and unconnected people from family-history evidence', () => {
    const scenario = newCase()
    const people = scenario.branches()
    const partner = scenario.person('p_partner', { sexAssignedAtBirth: 'female' })
    scenario.parent(people.mother, partner, 'partner')
    scenario.event('ca_partner_breast', partner)
    const result = evaluateFhs7(scenario.state)
    expect(result.outcome).not.toBe('positive')
    expect(statusOf(result, 'FHS7-06')).not.toBe('yes')
    expect(result.coverage.relativeCount).toBe(6)
  })

  it('separates bilateral disease from repeated unilateral primaries', () => {
    const bilateral = newCase()
    const b = bilateral.branches()
    bilateral.event('ca_mother_bilateral', b.mother, { laterality: 'bilateral' })
    expect(statusOf(evaluateFhs7(bilateral.state), 'FHS7-02')).toBe('yes')

    const repeated = newCase()
    const r = repeated.branches()
    repeated.event('ca_mother_left', r.mother, { laterality: 'left' })
    repeated.event('ca_mother_again', r.mother, {
      laterality: 'left',
      distinctPrimaryGroup: 'other-primary',
    })
    expect(statusOf(evaluateFhs7(repeated.state), 'FHS7-02')).not.toBe('yes')
  })

  it('handles ages 49, 50, 51 and intervals that cross the cutoff', () => {
    const cases: Array<[string, Parameters<ReturnType<typeof newCase>['event']>[2], string]> = [
      ['ca_age_49', { diagnosisAge: { years: 49 } }, 'yes'],
      ['ca_age_50', { diagnosisAge: { years: 50 } }, 'not-yes'],
      ['ca_age_51', { diagnosisAge: { years: 51 } }, 'not-yes'],
      ['ca_age_below', { diagnosisAge: { years: 45, upperBound: 49 } }, 'yes'],
      ['ca_age_crossing', { diagnosisAge: { years: 45, upperBound: 55 } }, 'not-yes'],
    ]
    for (const [id, options, expected] of cases) {
      const scenario = newCase()
      const people = scenario.branches()
      scenario.event(id, people.mother, options)
      const status = statusOf(evaluateFhs7(scenario.state), 'FHS7-05')
      expect(status === 'yes', id).toBe(expected === 'yes')
    }
  })

  it('requires explicit negatives for all seven items and isolates proposals', () => {
    const allNegative = newCase()
    const people = allNegative.branches()
    for (const person of [people.mother, people.father, people.mgf, people.mgm, people.pgf, people.pgm]) {
      allNegative.fact(
        `assert_${String(person)}_breast_no`,
        person,
        FACT_CONCEPTS.HISTORY_PRIOR_BREAST_CANCER,
        booleanValue('no breast cancer', false).normalized as NormalizedValue,
      )
      allNegative.fact(
        `assert_${String(person)}_ovary_no`,
        person,
        FACT_CONCEPTS.HISTORY_PRIOR_OVARIAN_CANCER,
        booleanValue('no ovarian cancer', false).normalized as NormalizedValue,
      )
      allNegative.fact(
        `assert_${String(person)}_bowel_no`,
        person,
        FACT_CONCEPTS.HISTORY_PRIOR_COLORECTAL_CANCER,
        booleanValue('no bowel cancer', false).normalized as NormalizedValue,
      )
    }
    const result = evaluateFhs7(allNegative.state)
    expect(result.outcome).toBe('negative')
    expect(result.items.every((item) => item.status === 'no')).toBe(true)

    const pending = newCase()
    const p = pending.branches()
    pending.event('ca_mother_breast', p.mother)
    const proposed = makeAssertion({
      id: asAssertionId('assert_pending_no'),
      assessmentId: pending.state.id,
      subjectId: p.mother,
      concept: FACT_CONCEPTS.HISTORY_PRIOR_BREAST_CANCER,
      value: booleanValue('pending denial', false),
    })
    pending.state = expectOk(
      attempt(pending.state, {
        type: 'proposeFact',
        expectedRevision: pending.state.revision,
        assessmentId: pending.state.id,
        assertion: proposed,
      }),
    )
    expect(statusOf(evaluateFhs7(pending.state), 'FHS7-01')).toBe('yes')
    pending.state = expectOk(
      attempt(pending.state, {
        type: 'reviewProposal',
        expectedRevision: pending.state.revision,
        assessmentId: pending.state.id,
        kind: 'assertion',
        id: String(proposed.id),
        decision: 'reject',
        entity: { ...proposed, status: 'rejected' },
      }),
    )
    expect(statusOf(evaluateFhs7(pending.state), 'FHS7-01')).toBe('yes')
  })

  it('produces identical outcomes for identical confirmed inputs in either locale', () => {
    const { assessment } = buildThreeGenerationFixture()
    const pt = evaluateFhs7(assessment)
    const en = expectOk(
      attempt(assessment, {
        type: 'setAssessmentContext',
        expectedRevision: assessment.revision,
        assessmentId: assessment.id,
        interfaceLocale: 'en-US',
      }),
    )
    expect(evaluateFhs7(en)).toEqual(pt)
  })
})
