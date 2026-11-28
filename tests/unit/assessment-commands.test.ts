import { describe, expect, it } from 'vitest'
import {
  LocalSyntheticAssessmentAdapter,
  asActorId,
  asAssertionId,
  asCancerEventId,
  asPersonId,
  asRelationshipId,
  asRevision,
  booleanValue,
  buildReadModel,
  buildThreeGenerationFixture,
  effectiveNormalized,
  fixtureTimestamp,
  INITIAL_REVISION,
  makeAssertion,
  makeContext,
  makePerson,
  makeRelationship,
  staleRuns,
  validateAssessment,
} from '../../src/domain/assessment'
import type {
  ActorContext,
  ActorId,
  AssessmentCommand,
  AssessmentId,
  FactConcept,
  NormalizedValue,
} from '../../src/domain/assessment'
import { errorCode, expectOk, issueCodes, attempt } from './assessment-support'

const concurrentAssessmentId = 'asm_concurrent' as AssessmentId
const concurrentOwner = asActorId('actor_owner')

function createCommand(assessmentId: AssessmentId, ownerId: ActorId): AssessmentCommand {
  return {
    type: 'createAssessment',
    expectedRevision: INITIAL_REVISION,
    assessmentId,
    ownerId,
    interfaceLocale: 'en-US',
    guidanceJurisdiction: 'US',
    modelReferencePopulation: 'US_SEER_CANCER_STATISTICS',
  }
}

describe('WP-04 revision-safe command boundary', () => {
  it('isolates owners and accepts trusted physician and synthetic actors', () => {
    const { assessment: base } = buildThreeGenerationFixture()
    const person = makePerson({
      id: asPersonId('person_actor_probe'),
      assessmentId: base.id,
    })
    const otherOwner: ActorContext = { actorId: asActorId('actor_other'), role: 'owner' }
    const denied = attempt(
      base,
      {
        type: 'addPerson',
        expectedRevision: base.revision,
        assessmentId: base.id,
        person,
      },
      'owner-denied',
      makeContext(otherOwner, 'owner-denied', fixtureTimestamp(99)),
    )
    expect(errorCode(denied)).toBe('UNAUTHORIZED')

    for (const role of ['physician', 'synthetic'] as const) {
      const trusted: ActorContext = { actorId: asActorId(`actor_${role}`), role }
      const allowed = attempt(
        base,
        {
          type: 'addPerson',
          expectedRevision: base.revision,
          assessmentId: base.id,
          person,
        },
        `allowed-${role}`,
        makeContext(trusted, `allowed-${role}`, fixtureTimestamp(100)),
      )
      expect(allowed.ok).toBe(true)
    }
  })

  it('rejects a stale revision with typed expected and actual values', () => {
    const { assessment: base } = buildThreeGenerationFixture()
    const staleRevision = asRevision(base.revision - 1)
    const outcome = attempt(base, {
      type: 'addCancerEvent',
      expectedRevision: staleRevision,
      assessmentId: base.id,
      event: {
        id: asCancerEventId('ca_stale'),
        assessmentId: base.id,
        personId: base.persons[Object.keys(base.persons)[0] as string]!.id,
        site: 'breast',
        confirmation: 'reported',
        status: 'confirmed',
        ambiguity: 'none',
        sourceAssertionIds: [],
        createdAtRevision: INITIAL_REVISION,
      },
    })
    expect(errorCode(outcome)).toBe('STALE_REVISION')
    if (!outcome.ok && outcome.error.code === 'STALE_REVISION') {
      expect(outcome.error.expected).toBe(staleRevision)
      expect(outcome.error.actual).toBe(base.revision)
    }
  })

  it('applies exactly one of two competing writes against the same revision', async () => {
    const adapter = new LocalSyntheticAssessmentAdapter()
    const created = await adapter.submit(
      createCommand(concurrentAssessmentId, concurrentOwner),
      makeContext(undefined, 'concurrent-create', fixtureTimestamp(1)),
    )
    expect(created.ok).toBe(true)

    const addPerson = (id: string): AssessmentCommand => ({
      type: 'addPerson',
      expectedRevision: asRevision(1),
      assessmentId: concurrentAssessmentId,
      person: makePerson({
        id: asPersonId(id),
        assessmentId: concurrentAssessmentId,
        isProband: true,
      }),
    })

    const [first, second] = await Promise.all([
      adapter.submit(addPerson('person_first_writer'), makeContext(undefined, 'writer-1', fixtureTimestamp(2))),
      adapter.submit(addPerson('person_second_writer'), makeContext(undefined, 'writer-2', fixtureTimestamp(3))),
    ])

    expect([first.ok, second.ok].filter(Boolean)).toHaveLength(1)
    const loser = first.ok ? second : first
    expect(errorCode(loser)).toBe('STALE_REVISION')

    const state = adapter.snapshot(concurrentAssessmentId)
    expect(state?.revision).toBe(2)
    expect(Object.keys(state?.persons ?? {})).toHaveLength(1)
    expect(state?.audit).toHaveLength(2)
  })

  it('leaves state and audit untouched when a command is rejected', async () => {
    const { assessment } = buildThreeGenerationFixture()
    const adapter = new LocalSyntheticAssessmentAdapter([assessment])
    const before = adapter.snapshot(assessment.id)
    const outcome = await adapter.submit(
      {
        type: 'addRelationship',
        expectedRevision: assessment.revision,
        assessmentId: assessment.id,
        relationship: makeRelationship({
          id: asRelationshipId('rel_rejected'),
          assessmentId: assessment.id,
          fromPersonId: asPersonId('person_mother'),
          toPersonId: asPersonId('person_mother'),
        }),
      },
      makeContext(undefined, 'rejected-command', fixtureTimestamp(99)),
    )
    expect(outcome.ok).toBe(false)
    expect(issueCodes(outcome)).toContain('SELF_LINK')
    expect(adapter.snapshot(assessment.id)).toBe(before)
    expect(adapter.snapshot(assessment.id)?.audit).toHaveLength(before?.audit.length ?? 0)
  })

  it('enforces the trusted event id as an idempotency key', async () => {
    const adapter = new LocalSyntheticAssessmentAdapter()
    const command = createCommand('asm_idempotent' as AssessmentId, concurrentOwner)
    const context = makeContext(undefined, 'single-create', fixtureTimestamp(1))
    expect((await adapter.submit(command, context)).ok).toBe(true)
    const replay = await adapter.submit(command, context)
    expect(errorCode(replay)).toBe('CONFLICT')
    expect(adapter.snapshot('asm_idempotent' as AssessmentId)?.audit).toHaveLength(1)
  })

  it('records a confirmed correction, advances the revision and invalidates earlier runs', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const superseded = assessment.assertions[ids.ageAssertion]
    const correction = assessment.assertions[ids.correctedAgeAssertion]
    expect(superseded?.status).toBe('superseded')
    expect(correction?.status).toBe('confirmed')
    expect(correction?.supersedes).toBe(superseded?.id)
    expect(correction?.confirmationTier).toBe('physician')
    expect(correction?.revision).toBe(assessment.revision)
    expect(staleRuns(assessment).map((run) => run.id)).toEqual([ids.initialRunId])
    expect(effectiveNormalized(buildReadModel(assessment), ids.mother, 'cancer.diagnosisAge')).toEqual({
      kind: 'integer',
      value: 54,
    })
  })

  it('does not let unconfirmed proposals change confirmed inputs', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const before = buildReadModel(assessment)
    const withProposal = expectOk(
      attempt(assessment, {
        type: 'proposeFact',
        expectedRevision: assessment.revision,
        assessmentId: assessment.id,
        assertion: makeAssertion({
          id: asAssertionId('assert_contradictory_proposal'),
          assessmentId: assessment.id,
          subjectId: ids.mother,
          concept: 'history.priorBreastCancer',
          value: booleanValue('No breast cancer reported', false),
          note: 'Contradictory proposal retained for review only.',
        }),
      }),
    )
    const after = buildReadModel(withProposal)
    expect(effectiveNormalized(after, ids.mother, 'history.priorBreastCancer')).toEqual({
      kind: 'boolean',
      value: true,
    })
    expect(after.facts).toEqual(before.facts)
    expect(after.reviewQueue.map((item) => item.assertionId)).toContain(
      'assert_contradictory_proposal',
    )
  })

  it('distinguishes confirmed negatives from every missingness reason', () => {
    const id = 'asm_missingness' as AssessmentId
    let state = expectOk(
      attempt(undefined, {
        type: 'createAssessment',
        expectedRevision: INITIAL_REVISION,
        assessmentId: id,
        ownerId: concurrentOwner,
        interfaceLocale: 'pt-BR',
        guidanceJurisdiction: 'BR',
        modelReferencePopulation: 'UNSPECIFIED',
      }),
    )
    const probandId = asPersonId('person_missingness')
    state = expectOk(
      attempt(state, {
        type: 'addPerson',
        expectedRevision: state.revision,
        assessmentId: id,
        person: makePerson({ id: probandId, assessmentId: id, isProband: true }),
      }),
    )

    const cases: Array<[FactConcept, NormalizedValue]> = [
      ['history.priorBreastCancer', { kind: 'boolean', value: false }],
      ['history.priorOvarianCancer', { kind: 'boolean', value: true }],
      ['history.chestIrradiation', { kind: 'missing', reason: 'unknown' }],
      ['history.knownVariant', { kind: 'missing', reason: 'notAsked' }],
      ['history.symptoms', { kind: 'missing', reason: 'notApplicable' }],
      ['model.usOrigin', { kind: 'missing', reason: 'conflicting' }],
    ]

    for (const [index, [concept, normalized]] of cases.entries()) {
      const assertionId = asAssertionId(`assert_missingness_${index}`)
      state = expectOk(
        attempt(state, {
          type: 'proposeFact',
          expectedRevision: state.revision,
          assessmentId: id,
          assertion: makeAssertion({
            id: assertionId,
            assessmentId: id,
            subjectId: probandId,
            concept,
            value: { original: `case-${index}`, normalized },
          }),
        }),
      )
      state = expectOk(
        attempt(state, {
          type: 'confirmFact',
          expectedRevision: state.revision,
          assessmentId: id,
          assertionId,
        }),
      )
    }

    const model = buildReadModel(state)
    for (const [concept, normalized] of cases) {
      expect(effectiveNormalized(model, probandId, concept)).toEqual(normalized)
    }
    expect(effectiveNormalized(model, probandId, 'history.priorBreastCancer')).toEqual({
      kind: 'boolean',
      value: false,
    })
    expect(model.facts).toHaveLength(cases.length)
    expect(validateAssessment(state)).toEqual([])
  })

  it('supports a valid partial assessment before any family data is entered', () => {
    const id = 'asm_partial' as AssessmentId
    const created = expectOk(attempt(undefined, createCommand(id, concurrentOwner)))
    expect(created.revision).toBe(1)
    expect(validateAssessment(created)).toEqual([])
    const model = buildReadModel(created)
    expect(model.proband).toBeUndefined()
    expect(model.persons).toHaveLength(0)
    expect(model.facts).toHaveLength(0)
  })

  it('rejects creation with a non-initial revision and creation over an existing id', () => {
    const id = 'asm_creation_rules' as AssessmentId
    const wrongRevision = attempt(undefined, {
      ...createCommand(id, concurrentOwner),
      expectedRevision: asRevision(1),
    })
    expect(issueCodes(wrongRevision)).toContain('INVALID_REVISION')

    const created = expectOk(attempt(undefined, createCommand(id, concurrentOwner)))
    const again = attempt(created, createCommand(id, concurrentOwner))
    expect(errorCode(again)).toBe('CONFLICT')
  })
})
