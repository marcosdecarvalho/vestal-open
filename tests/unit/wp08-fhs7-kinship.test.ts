import { describe, expect, it } from 'vitest'
import {
  asActorId,
  asAssessmentId,
  asCancerEventId,
  asDerivedRunId,
  asPersonId,
  asRelationshipId,
  CURRENT_INSTRUMENT_VERSIONS,
  confirmedInputIdentity,
  fixtureTimestamp,
  INITIAL_REVISION,
  makeCancerEvent,
  makePerson,
  makeRelationship,
  runFreshness,
} from '../../src/domain/assessment'
import type {
  Assessment,
  AssessmentCommand,
  InterfaceLocale,
  PersonId,
  RelationshipKind,
} from '../../src/domain/assessment'
import type { Fhs7ItemId } from '../../src/domain/instruments'
import {
  evaluateFhs7,
  FHS7_INSTRUMENT,
  FHS7_VERSION,
} from '../../src/domain/instruments'
import { expectOk, attempt } from './assessment-support'

const owner = asActorId('actor_wp08_kinship_owner')

function newCase(locale: InterfaceLocale = 'pt-BR') {
  let state: Assessment = expectOk(
    attempt(undefined, {
      type: 'createAssessment',
      expectedRevision: INITIAL_REVISION,
      assessmentId: asAssessmentId('asm_wp08_kinship'),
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
    person(id: string, options: Partial<Parameters<typeof makePerson>[0]> = {}) {
      apply({
        type: 'addPerson',
        expectedRevision: state.revision,
        assessmentId: state.id,
        person: makePerson({ id: asPersonId(id), assessmentId: state.id, ...options }),
      })
      return asPersonId(id)
    },
    parent(from: PersonId, to: PersonId, kind: RelationshipKind = 'biological_parent') {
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
        }),
      })
    },
    event(id: string, personId: PersonId, age: number) {
      apply({
        type: 'addCancerEvent',
        expectedRevision: state.revision,
        assessmentId: state.id,
        event: makeCancerEvent({
          id: asCancerEventId(id),
          assessmentId: state.id,
          personId,
          diagnosisAge: { years: age },
        }),
      })
    },
  }
}

type Evaluation = ReturnType<typeof evaluateFhs7>
const itemOf = (result: Evaluation, id: Fhs7ItemId) =>
  result.items.find((entry) => entry.id === id)
const statusOf = (result: Evaluation, id: Fhs7ItemId) => itemOf(result, id)?.status
const evidenceIdsOf = (result: Evaluation, id: Fhs7ItemId) =>
  itemOf(result, id)?.evidence.map((link) => link.id) ?? []

describe('WP-08 FHS-7 kinship correction (ACT-0036)', () => {
  it('excludes an unrelated co-parent reached through a shared child', () => {
    const scenario = newCase()
    const proband = scenario.person('p_proband', { isProband: true, sexAssignedAtBirth: 'female' })
    const child = scenario.person('p_child', { sexAssignedAtBirth: 'female' })
    const coParent = scenario.person('p_coparent', { sexAssignedAtBirth: 'female' })
    scenario.parent(proband, child)
    scenario.parent(coParent, child)
    scenario.event('ca_coparent_breast', coParent, 45)

    const result = evaluateFhs7(scenario.state)
    expect(result.coverage.relativeCount).toBe(1)
    expect(result.outcome).not.toBe('positive')
    expect(statusOf(result, 'FHS7-05')).not.toBe('yes')
    expect(statusOf(result, 'FHS7-06')).not.toBe('yes')
    expect(result.evidence.map((link) => link.id)).not.toContain('ca_coparent_breast')
    expect(result.evidence.map((link) => link.id)).not.toContain('p_coparent')
  })

  it('keeps a confirmed maternal aunt as collateral evidence, not first degree', () => {
    const scenario = newCase()
    const proband = scenario.person('p_proband', { isProband: true, sexAssignedAtBirth: 'female' })
    const mother = scenario.person('p_mother', { sexAssignedAtBirth: 'female' })
    const grandfather = scenario.person('p_mgf', { sexAssignedAtBirth: 'male' })
    const grandmother = scenario.person('p_mgm', { sexAssignedAtBirth: 'female' })
    const aunt = scenario.person('p_maternal_aunt', { sexAssignedAtBirth: 'female' })
    scenario.parent(mother, proband)
    scenario.parent(grandfather, mother)
    scenario.parent(grandmother, mother)
    scenario.parent(grandfather, aunt)
    scenario.parent(grandmother, aunt)
    scenario.event('ca_aunt_breast', aunt, 45)

    const result = evaluateFhs7(scenario.state)
    expect(result.coverage.relativeCount).toBe(4)
    expect(result.coverage.firstDegreeCount).toBe(1)
    expect(statusOf(result, 'FHS7-01')).not.toBe('yes')
    expect(statusOf(result, 'FHS7-05')).toBe('yes')
    expect(evidenceIdsOf(result, 'FHS7-05')).toEqual(
      expect.arrayContaining(['ca_aunt_breast', 'p_maternal_aunt']),
    )
  })

  it('treats a confirmed full sibling as first-degree evidence for item 01', () => {
    const scenario = newCase()
    const proband = scenario.person('p_proband', { isProband: true, sexAssignedAtBirth: 'female' })
    const mother = scenario.person('p_mother', { sexAssignedAtBirth: 'female' })
    const father = scenario.person('p_father', { sexAssignedAtBirth: 'male' })
    const sibling = scenario.person('p_full_sibling', { sexAssignedAtBirth: 'female' })
    scenario.parent(mother, proband)
    scenario.parent(father, proband)
    scenario.parent(mother, sibling)
    scenario.parent(father, sibling)
    scenario.event('ca_full_sibling_breast', sibling, 45)

    const result = evaluateFhs7(scenario.state)
    expect(result.coverage.firstDegreeCount).toBe(3)
    expect(result.coverage.halfSiblingCount).toBe(0)
    expect(statusOf(result, 'FHS7-01')).toBe('yes')
    expect(evidenceIdsOf(result, 'FHS7-01')).toContain('ca_full_sibling_breast')
  })

  it('treats a confirmed half-sibling as second degree but keeps broader items eligible', () => {
    const scenario = newCase()
    const proband = scenario.person('p_proband', { isProband: true, sexAssignedAtBirth: 'female' })
    const mother = scenario.person('p_mother', { sexAssignedAtBirth: 'female' })
    const father = scenario.person('p_father', { sexAssignedAtBirth: 'male' })
    const otherParent = scenario.person('p_other_parent', { sexAssignedAtBirth: 'male' })
    const sibling = scenario.person('p_half_sibling', { sexAssignedAtBirth: 'female' })
    scenario.parent(mother, proband)
    scenario.parent(father, proband)
    scenario.parent(mother, sibling)
    scenario.parent(otherParent, sibling)
    scenario.event('ca_half_sibling_breast', sibling, 45)

    const result = evaluateFhs7(scenario.state)
    expect(result.coverage.halfSiblingCount).toBe(1)
    expect(result.coverage.firstDegreeCount).toBe(2)
    expect(statusOf(result, 'FHS7-01')).not.toBe('yes')
    expect(statusOf(result, 'FHS7-05')).toBe('yes')
    expect(evidenceIdsOf(result, 'FHS7-01')).toContain('half-sibling')
  })

  it('preserves unresolved sibling degree without making item 01 positive', () => {
    const scenario = newCase()
    const proband = scenario.person('p_proband', { isProband: true, sexAssignedAtBirth: 'female' })
    const mother = scenario.person('p_mother', { sexAssignedAtBirth: 'female' })
    const father = scenario.person('p_father', { sexAssignedAtBirth: 'male' })
    const sibling = scenario.person('p_sibling', { sexAssignedAtBirth: 'female' })
    scenario.parent(mother, proband)
    scenario.parent(father, proband)
    scenario.parent(mother, sibling)
    scenario.event('ca_sibling_breast', sibling, 45)

    const result = evaluateFhs7(scenario.state)
    expect(result.coverage.halfSiblingCount).toBe(0)
    expect(result.coverage.firstDegreeCount).toBe(2)
    expect(statusOf(result, 'FHS7-01')).toBe('conflicting')
    expect(evidenceIdsOf(result, 'FHS7-01')).toEqual(
      expect.arrayContaining([
        'sibling-degree-unresolved',
        'ca_sibling_breast',
        `sibling-degree-${sibling}`,
      ]),
    )
  })

  it('is locale independent and keeps the evaluator version registered as current', () => {
    const build = (locale: InterfaceLocale) => {
      const scenario = newCase(locale)
      const proband = scenario.person('p_proband', { isProband: true, sexAssignedAtBirth: 'female' })
      const mother = scenario.person('p_mother', { sexAssignedAtBirth: 'female' })
      scenario.parent(mother, proband)
      return scenario.state
    }
    expect(evaluateFhs7(build('pt-BR'))).toEqual(evaluateFhs7(build('en-US')))
    expect(CURRENT_INSTRUMENT_VERSIONS[FHS7_INSTRUMENT]).toBe(FHS7_VERSION)
  })

  it('stops presenting pre-correction runs as current', () => {
    const scenario = newCase()
    const proband = scenario.person('p_proband', { isProband: true, sexAssignedAtBirth: 'female' })
    const mother = scenario.person('p_mother', { sexAssignedAtBirth: 'female' })
    scenario.parent(mother, proband)
    const identity = confirmedInputIdentity(scenario.state, FHS7_INSTRUMENT)
    const run = (id: string, version: string) => ({
      id: asDerivedRunId(id),
      assessmentId: scenario.state.id,
      instrument: FHS7_INSTRUMENT,
      version,
      inputRevision: scenario.state.revision,
      inputIdentity: identity,
      createdAt: fixtureTimestamp(80),
      payload: { outcome: 'indeterminate' },
    })
    expect(runFreshness(run('run_old', '1.0.0'), scenario.state)).toBe('unavailable')
    expect(runFreshness(run('run_current', FHS7_VERSION), scenario.state)).toBe('current')
  })
})
