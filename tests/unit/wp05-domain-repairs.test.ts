import { describe, expect, it } from 'vitest'
import {
  biologicalParentsOf,
  buildReadModel,
  buildThreeGenerationFixture,
  fixtureTimestamp,
  makeAssertion,
  makeCancerEvent,
  makeContext,
  makePerson,
  makeRelationship,
  makeSource,
} from '../../src/domain/assessment'
import {
  asAssertionId,
  asCancerEventId,
  asPersonId,
  asRelationshipId,
  asSourceId,
  asActorId,
  asRevision,
} from '../../src/domain/assessment'
import type { AssessmentId, PersonId } from '../../src/domain/assessment'
import { errorCode, expectOk, issueCodes, attempt } from './assessment-support'
import {
  buildSyntheticProposalFixture,
  fixtureToBatchCommand,
} from '../../src/features/pedigree-studio/proposals'

const OTHER_ASSESSMENT = 'asm_wp05_other' as AssessmentId

describe('WP-05 editor-facing domain repairs', () => {
  it('rejects a command aimed at another assessment without changing the aggregate', () => {
    const { assessment } = buildThreeGenerationFixture()
    const before = JSON.stringify(assessment)
    const outcome = attempt(assessment, {
      type: 'addPerson',
      expectedRevision: assessment.revision,
      assessmentId: OTHER_ASSESSMENT,
      person: makePerson({ id: asPersonId('person_wrong_target'), assessmentId: assessment.id }),
    })

    expect(errorCode(outcome)).toBe('INVALID')
    expect(issueCodes(outcome)).toContain('CROSS_ASSESSMENT_REFERENCE')
    expect(JSON.stringify(assessment)).toBe(before)
  })

  it('does not reactivate superseded, rejected or ambiguous assertions', () => {
    const { assessment, ids } = buildThreeGenerationFixture()

    const superseded = attempt(assessment, {
      type: 'confirmFact',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      assertionId: ids.ageAssertion,
    })
    expect(issueCodes(superseded)).toContain('INVALID_STATUS')

    const ambiguous = attempt(assessment, {
      type: 'confirmFact',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      assertionId: ids.ambiguousProposal,
    })
    expect(issueCodes(ambiguous)).toContain('AMBIGUOUS_REPORT')

    const rejected = expectOk(
      attempt(assessment, {
        type: 'rejectFact',
        expectedRevision: assessment.revision,
        assessmentId: assessment.id,
        assertionId: ids.ambiguousProposal,
      }),
    )
    const reactivated = attempt(rejected, {
      type: 'confirmFact',
      expectedRevision: rejected.revision,
      assessmentId: assessment.id,
      assertionId: ids.ambiguousProposal,
    })
    expect(issueCodes(reactivated)).toContain('INVALID_STATUS')
  })

  it('does not let a review confirmation erase ambiguity without new evidence', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const ambiguousAssertion = assessment.assertions[ids.ambiguousProposal]
    if (ambiguousAssertion === undefined) throw new Error('Ambiguous assertion missing')
    const assertionReview = attempt(assessment, {
      type: 'reviewProposal',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      kind: 'assertion',
      id: ambiguousAssertion.id,
      decision: 'confirm',
      entity: { ...ambiguousAssertion, ambiguity: 'none' },
    })
    expect(issueCodes(assertionReview)).toContain('AMBIGUOUS_REPORT')

    const ambiguousRelationship = Object.values(assessment.relationships).find(
      (relationship) => relationship.ambiguity !== 'none' && relationship.status === 'proposed',
    )
    if (ambiguousRelationship === undefined) throw new Error('Ambiguous relationship missing')
    const relationshipReview = attempt(assessment, {
      type: 'reviewProposal',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      kind: 'relationship',
      id: ambiguousRelationship.id,
      decision: 'confirm',
      entity: { ...ambiguousRelationship, status: 'confirmed', ambiguity: 'none' },
    })
    expect(issueCodes(relationshipReview)).toContain('AMBIGUOUS_REPORT')
  })

  it('projects the confirmed age into the event while preserving the historical assertion', () => {
    const { assessment, ids, readModel } = buildThreeGenerationFixture()
    const event = readModel.cancerEvents.find((item) => item.id === 'ca_mother_breast_left')

    expect(event?.diagnosisAge).toEqual({ years: 54 })
    expect(event?.evidenceAssertionIds).toContain(ids.correctedAgeAssertion)
    expect(event?.supersededEvidenceIds).toContain(ids.ageAssertion)
    expect(event?.evidence.map((fact) => fact.assertionId)).toContain(ids.correctedAgeAssertion)
    expect(assessment.assertions[ids.ageAssertion]?.status).toBe('superseded')
    expect(assessment.assertions[ids.ageAssertion]?.value.normalized).toEqual({
      kind: 'integer',
      value: 52,
    })
  })

  it('keeps a correction on one primary out of another primary’s effective event', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const subject = ids.mother
    const secondAgeId = asAssertionId('assert_mother_second_age')
    const secondCorrectionId = asAssertionId('assert_mother_second_age_corrected')

    let state = expectOk(
      attempt(assessment, {
        type: 'proposeFact',
        expectedRevision: assessment.revision,
        assessmentId: assessment.id,
        assertion: makeAssertion({
          id: secondAgeId,
          assessmentId: assessment.id,
          subjectId: subject,
          concept: 'cancer.diagnosisAge',
          value: { original: 'right breast at 60', normalized: { kind: 'integer', value: 60 } },
        }),
      }),
    )
    state = expectOk(
      attempt(state, {
        type: 'confirmFact',
        expectedRevision: state.revision,
        assessmentId: assessment.id,
        assertionId: secondAgeId,
      }),
    )
    state = expectOk(
      attempt(state, {
        type: 'addCancerEvent',
        expectedRevision: state.revision,
        assessmentId: assessment.id,
        event: makeCancerEvent({
          id: asCancerEventId('ca_mother_breast_right'),
          assessmentId: assessment.id,
          personId: subject,
          site: 'breast',
          laterality: 'right',
          distinctPrimaryGroup: 'mother-right-primary',
          diagnosisAge: { years: 60 },
          sourceAssertionIds: [secondAgeId],
        }),
      }),
    )
    state = expectOk(
      attempt(
        state,
        {
          type: 'correctFact',
          expectedRevision: state.revision,
          assessmentId: assessment.id,
          supersedes: secondAgeId,
          correction: makeAssertion({
            id: secondCorrectionId,
            assessmentId: assessment.id,
            subjectId: subject,
            concept: 'cancer.diagnosisAge',
            value: { original: 'chart age 61', normalized: { kind: 'integer', value: 61 } },
            status: 'confirmed',
            source: 'physicianCorrection',
          }),
        },
        'wp05-second-primary-correction',
        makeContext(undefined, 'wp05-second-primary-correction', fixtureTimestamp(95)),
      ),
    )

    const model = buildReadModel(state)
    const left = model.cancerEvents.find((event) => event.id === 'ca_mother_breast_left')
    const right = model.cancerEvents.find((event) => event.id === 'ca_mother_breast_right')
    expect(left?.diagnosisAge).toEqual({ years: 54 })
    expect(right?.diagnosisAge).toEqual({ years: 61 })
    expect(right?.evidenceAssertionIds).toEqual([secondCorrectionId])
    expect(left?.evidenceAssertionIds).not.toContain(secondCorrectionId)
  })

  it('validates the evidence references shown by the inspector', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const unknownEvidence = attempt(assessment, {
      type: 'addCancerEvent',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      event: makeCancerEvent({
        id: asCancerEventId('ca_unknown_evidence'),
        assessmentId: assessment.id,
        personId: ids.mother,
        sourceAssertionIds: [asAssertionId('assert_does_not_exist')],
      }),
    })
    expect(issueCodes(unknownEvidence)).toContain('INVALID_EVIDENCE_REFERENCE')

    const foreignEvidence = attempt(assessment, {
      type: 'addCancerEvent',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      event: makeCancerEvent({
        id: asCancerEventId('ca_foreign_evidence'),
        assessmentId: assessment.id,
        personId: ids.mother,
        sourceAssertionIds: [ids.ovarianAssertion],
      }),
    })
    expect(issueCodes(foreignEvidence)).toContain('INVALID_EVIDENCE_REFERENCE')
  })

  it('corrects an ambiguous assertion with a new confirmed chain', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const source = makeSource({
      id: asSourceId('src_wp05_ambiguous_clarification'),
      assessmentId: assessment.id,
      text: 'Clarified: no breast cancer on the father side.',
      actorId: asActorId('actor_wp05_clarifier'),
      revision: asRevision(1),
    })
    const quote = 'no breast cancer on the father side'
    const start = source.text.indexOf(quote)
    const correction = makeAssertion({
      id: asAssertionId('assert_wp05_ambiguous_corrected'),
      assessmentId: assessment.id,
      subjectId: ids.father,
      concept: 'history.priorBreastCancer',
      value: { original: quote, normalized: { kind: 'boolean', value: false } },
      status: 'confirmed',
      source: 'manual',
      confirmationTier: 'user',
      spans: [{ sourceId: source.id, start, end: start + quote.length, quote }],
    })
    const corrected = expectOk(
      attempt(assessment, {
        type: 'reviewProposal',
        expectedRevision: assessment.revision,
        assessmentId: assessment.id,
        kind: 'assertion',
        id: ids.ambiguousProposal,
        decision: 'correct',
        entity: correction,
        sources: [source],
      }),
    )
    expect(corrected.assertions[ids.ambiguousProposal]?.status).toBe('superseded')
    expect(corrected.assertions[correction.id]?.supersedes).toBe(ids.ambiguousProposal)
    expect(buildReadModel(corrected).facts.map((fact) => fact.assertionId)).toContain(correction.id)
    expect(buildReadModel(corrected).facts.map((fact) => fact.assertionId)).not.toContain(
      ids.ambiguousProposal,
    )
  })

  it('adds a relative and its edge in one atomic revision', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const relativeId = asPersonId('person_wp05_manual_aunt')
    const relationshipId = asRelationshipId('rel_wp05_manual_aunt')
    const command = {
      type: 'addRelative' as const,
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      person: makePerson({
        id: relativeId,
        assessmentId: assessment.id,
        displayName: 'Manually entered aunt',
      }),
      relationship: makeRelationship({
        id: relationshipId,
        assessmentId: assessment.id,
        fromPersonId: ids.maternalGrandfather,
        toPersonId: relativeId,
      }),
    }

    const added = expectOk(attempt(assessment, command, 'wp05-add-relative'))
    expect(added.revision).toBe(assessment.revision + 1)
    expect(added.persons[relativeId]?.status).toBe('confirmed')
    expect(added.relationships[relationshipId]?.status).toBe('confirmed')

    const invalidEdge = attempt(assessment, {
      ...command,
      relationship: { ...command.relationship, toPersonId: ids.mother },
    })
    expect(issueCodes(invalidEdge)).toContain('INVALID_EVIDENCE_REFERENCE')
    expect(assessment.persons[relativeId]).toBeUndefined()
  })

  it('resolves an ambiguous proposed entity only with a recorded clarification', () => {
    const { assessment } = buildThreeGenerationFixture()
    const proposal = buildSyntheticProposalFixture(assessment.id, 'en-US')
    const withProposal = expectOk(
      attempt(
        assessment,
        { ...fixtureToBatchCommand(proposal), expectedRevision: assessment.revision },
        'wp05-review-setup',
      ),
    )
    const cousin = proposal.persons.find((person) => person.id === 'person_wp05_paternal_cousin')
    if (cousin === undefined) throw new Error('Cousin fixture missing')

    const withoutEvidence = attempt(withProposal, {
      type: 'reviewProposal',
      expectedRevision: withProposal.revision,
      assessmentId: assessment.id,
      kind: 'person',
      id: cousin.id,
      decision: 'correct',
      entity: { ...cousin, status: 'confirmed', ambiguity: 'none' },
    })
    expect(issueCodes(withoutEvidence)).toContain('AMBIGUOUS_REPORT')

    const source = makeSource({
      id: asSourceId('src_wp05_clarification'),
      assessmentId: assessment.id,
      text: 'Clarified: male cousin.',
      actorId: asActorId('actor_synthetic_proposal_fixture'),
      revision: asRevision(1),
    })
    const assertion = makeAssertion({
      id: asAssertionId('assert_wp05_clarification'),
      assessmentId: assessment.id,
      subjectId: cousin.id,
      concept: 'person.sexAssignedAtBirth',
      value: { original: 'male cousin', normalized: { kind: 'category', value: 'male' } },
      status: 'confirmed',
      spans: [{ sourceId: source.id, start: 11, end: 22, quote: 'male cousin' }],
    })
    const corrected = expectOk(
      attempt(
        withProposal,
        {
          type: 'reviewProposal',
          expectedRevision: withProposal.revision,
          assessmentId: assessment.id,
          kind: 'person',
          id: cousin.id,
          decision: 'correct',
          entity: {
            ...cousin,
            status: 'confirmed',
            ambiguity: 'none',
            sourceAssertionIds: [assertion.id],
          },
          sources: [source],
          assertions: [assertion],
        },
        'wp05-review-correct',
      ),
    )
    expect(corrected.persons[cousin.id]?.status).toBe('confirmed')
    expect(corrected.persons[cousin.id]?.sourceAssertionIds).toEqual([assertion.id])

    const rejected = expectOk(
      attempt(withProposal, {
        type: 'reviewProposal',
        expectedRevision: withProposal.revision,
        assessmentId: assessment.id,
        kind: 'person',
        id: cousin.id,
        decision: 'reject',
        entity: cousin,
      }),
    )
    expect(
      issueCodes(
        attempt(rejected, {
          type: 'reviewProposal',
          expectedRevision: rejected.revision,
          assessmentId: assessment.id,
          kind: 'person',
          id: cousin.id,
          decision: 'confirm',
          entity: { ...cousin, status: 'confirmed', ambiguity: 'none' },
        }),
      ),
    ).toContain('INVALID_STATUS')
  })

  it('applies a multi-entity proposal atomically or not at all', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const proposedPersonId = asPersonId('person_proposed_cousin')
    const proposedAssertionId = asAssertionId('assert_proposed_cousin_age')
    const proposedRelationshipId = asRelationshipId('rel_proposed_cousin')
    const proposedEventId = asCancerEventId('ca_proposed_cousin')

    const batch = {
      type: 'applyProposalBatch' as const,
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      label: 'wp05-synthetic-proposal',
      sources: [],
      persons: [
        makePerson({
          id: proposedPersonId,
          assessmentId: assessment.id,
          displayName: 'Possible maternal cousin',
          status: 'proposed',
          ambiguity: 'unresolved',
        }),
      ],
      relationships: [
        makeRelationship({
          id: proposedRelationshipId,
          assessmentId: assessment.id,
          fromPersonId: ids.maternalGrandfather,
          toPersonId: proposedPersonId,
          status: 'proposed',
          ambiguity: 'relationship',
        }),
      ],
      cancerEvents: [
        makeCancerEvent({
          id: proposedEventId,
          assessmentId: assessment.id,
          personId: proposedPersonId,
          site: 'breast',
          status: 'proposed',
          ambiguity: 'diagnosis',
          sourceAssertionIds: [proposedAssertionId],
        }),
      ],
      assertions: [
        makeAssertion({
          id: proposedAssertionId,
          assessmentId: assessment.id,
          subjectId: proposedPersonId,
          concept: 'cancer.diagnosisAge',
          value: { original: 'around 45', normalized: { kind: 'integer', value: 45 } },
          status: 'proposed',
          ambiguity: 'unresolved',
        }),
      ],
    }

    const applied = expectOk(
      attempt(assessment, batch, 'wp05-valid-batch', makeContext(undefined, 'wp05-valid-batch', fixtureTimestamp(91))),
    )
    expect(applied.revision).toBe(assessment.revision + 1)
    expect(applied.audit).toHaveLength(assessment.audit.length + 1)
    expect(applied.persons[proposedPersonId]?.status).toBe('proposed')
    expect(biologicalParentsOf(applied, proposedPersonId as PersonId)).toEqual([])
    expect(buildReadModel(applied).reviewQueue.map((item) => item.assertionId)).toContain(
      proposedAssertionId,
    )

    const invalid = attempt(assessment, {
      ...batch,
      assertions: batch.assertions.map((assertion) => ({
        ...assertion,
        assessmentId: OTHER_ASSESSMENT,
      })),
    })
    expect(errorCode(invalid)).toBe('INVALID')
    expect(issueCodes(invalid)).toContain('CROSS_ASSESSMENT_REFERENCE')
    expect(assessment.assertions[proposedAssertionId]).toBeUndefined()
  })
})
