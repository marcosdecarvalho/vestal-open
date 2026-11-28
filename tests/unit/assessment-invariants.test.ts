import { describe, expect, it } from 'vitest'
import {
  ancestorsOf,
  biologicalParentsOf,
  buildThreeGenerationFixture,
  findDistinctPrimaries,
  makeAssertion,
  makeCancerEvent,
  makePerson,
  makeRelationship,
  makeSource,
} from '../../src/domain/assessment'
import { asAssertionId } from '../../src/domain/assessment'
import type { AssessmentId, CancerEventId, PersonId, RelationshipId, SourceId, SourceSpan } from '../../src/domain/assessment'
import { errorCode, expectOk, issueCodes, attempt } from './assessment-support'

const OTHER_ASSESSMENT = 'asm_other' as AssessmentId

function setup() {
  const fixture = buildThreeGenerationFixture()
  return { fixture, base: fixture.assessment, ids: fixture.ids }
}

describe('WP-04 pedigree invariants', () => {
  it('rejects a self-link', () => {
    const { base, ids } = setup()
    const outcome = attempt(
      base,
      {
        type: 'addRelationship',
        expectedRevision: base.revision,
        assessmentId: base.id,
        relationship: makeRelationship({
          id: 'rel_self' as RelationshipId,
          assessmentId: base.id,
          fromPersonId: ids.mother,
          toPersonId: ids.mother,
        }),
      },
      'self-link',
    )
    expect(issueCodes(outcome)).toContain('SELF_LINK')
  })

  it('rejects a duplicate biological link', () => {
    const { base, ids } = setup()
    const outcome = attempt(base, {
      type: 'addRelationship',
      expectedRevision: base.revision,
      assessmentId: base.id,
      relationship: makeRelationship({
        id: 'rel_duplicate' as RelationshipId,
        assessmentId: base.id,
        fromPersonId: ids.mother,
        toPersonId: ids.proband,
      }),
    })
    expect(issueCodes(outcome)).toContain('DUPLICATE_LINK')
  })

  it('treats partner links as undirected for duplicate detection', () => {
    const { base, ids } = setup()
    const first = expectOk(
      attempt(base, {
        type: 'addRelationship',
        expectedRevision: base.revision,
        assessmentId: base.id,
        relationship: makeRelationship({
          id: 'rel_partner_1' as RelationshipId,
          assessmentId: base.id,
          fromPersonId: ids.father,
          toPersonId: ids.mother,
          kind: 'partner',
        }),
      }),
    )
    const second = attempt(first, {
      type: 'addRelationship',
      expectedRevision: first.revision,
      assessmentId: base.id,
      relationship: makeRelationship({
        id: 'rel_partner_2' as RelationshipId,
        assessmentId: base.id,
        fromPersonId: ids.mother,
        toPersonId: ids.father,
        kind: 'partner',
      }),
    })
    expect(issueCodes(second)).toContain('DUPLICATE_LINK')
  })

  it('rejects a biological-parent cycle while preserving partial ancestry', () => {
    const { base, ids } = setup()
    const outcome = attempt(base, {
      type: 'addRelationship',
      expectedRevision: base.revision,
      assessmentId: base.id,
      relationship: makeRelationship({
        id: 'rel_cycle' as RelationshipId,
        assessmentId: base.id,
        fromPersonId: ids.proband,
        toPersonId: ids.maternalGrandfather,
      }),
    })
    expect(issueCodes(outcome)).toContain('BIOLOGICAL_CYCLE')
    expect(base.relationships['rel_cycle']).toBeUndefined()
  })

  it('rejects cross-assessment references at every entity boundary', () => {
    const { base, ids } = setup()
    const baseCommand = { expectedRevision: base.revision } as const

    expect(
      issueCodes(
        attempt(base, {
          ...baseCommand,
          type: 'addPerson',
          assessmentId: base.id,
          person: makePerson({
            id: 'person_foreign' as PersonId,
            assessmentId: OTHER_ASSESSMENT,
          }),
        }),
      ),
    ).toContain('CROSS_ASSESSMENT_REFERENCE')

    expect(
      issueCodes(
        attempt(base, {
          ...baseCommand,
          type: 'addRelationship',
          assessmentId: base.id,
          relationship: makeRelationship({
            id: 'rel_unknown_endpoint' as RelationshipId,
            assessmentId: base.id,
            fromPersonId: ids.mother,
            toPersonId: 'person_missing' as PersonId,
          }),
        }),
      ),
    ).toContain('UNKNOWN_ENTITY')

    expect(
      issueCodes(
        attempt(base, {
          ...baseCommand,
          type: 'addCancerEvent',
          assessmentId: base.id,
          event: makeCancerEvent({
            id: 'ca_unknown_subject' as CancerEventId,
            assessmentId: base.id,
            personId: 'person_missing' as PersonId,
          }),
        }),
      ),
    ).toContain('UNKNOWN_ENTITY')

    expect(
      issueCodes(
        attempt(base, {
          ...baseCommand,
          type: 'recordSource',
          assessmentId: base.id,
          source: makeSource({
            id: 'src_foreign' as SourceId,
            assessmentId: OTHER_ASSESSMENT,
            text: 'Other assessment text',
          }),
        }),
      ),
    ).toContain('CROSS_ASSESSMENT_REFERENCE')
  })

  it('keeps adoptive, partner and uncertain links out of biological ancestry', () => {
    const { base, ids } = setup()
    const withAdoptive = expectOk(
      attempt(base, {
        type: 'addRelationship',
        expectedRevision: base.revision,
        assessmentId: base.id,
        relationship: makeRelationship({
          id: 'rel_adoptive' as RelationshipId,
          assessmentId: base.id,
          fromPersonId: ids.paternalGrandfather,
          toPersonId: ids.proband,
          kind: 'adoptive_parent',
        }),
      }),
    )
    expect(biologicalParentsOf(withAdoptive, ids.proband).map((p) => p.id).sort()).toEqual(
      [ids.mother, ids.father].sort(),
    )
    expect(ancestorsOf(withAdoptive, ids.proband)).toHaveLength(6)
  })

  it('refuses to confirm ambiguous relationships, diagnoses or extractions', () => {
    const { base, ids } = setup()
    expect(
      issueCodes(
        attempt(base, {
          type: 'addRelationship',
          expectedRevision: base.revision,
          assessmentId: base.id,
          relationship: makeRelationship({
            id: 'rel_ambiguous' as RelationshipId,
            assessmentId: base.id,
            fromPersonId: ids.paternalGrandmother,
            toPersonId: ids.proband,
            ambiguity: 'relationship',
          }),
        }),
      ),
    ).toContain('AMBIGUOUS_REPORT')

    expect(
      issueCodes(
        attempt(base, {
          type: 'addCancerEvent',
          expectedRevision: base.revision,
          assessmentId: base.id,
          event: makeCancerEvent({
            id: 'ca_ambiguous' as CancerEventId,
            assessmentId: base.id,
            personId: ids.proband,
            ambiguity: 'diagnosis',
          }),
        }),
      ),
    ).toContain('AMBIGUOUS_REPORT')

    expect(
      issueCodes(
        attempt(base, {
          type: 'confirmFact',
          expectedRevision: base.revision,
          assessmentId: base.id,
          assertionId: ids.ambiguousProposal,
        }),
      ),
    ).toContain('AMBIGUOUS_REPORT')
  })

  it('validates diagnosis-age bounds independently of the event', () => {
    const { base, ids } = setup()
    const outcome = attempt(base, {
      type: 'addCancerEvent',
      expectedRevision: base.revision,
      assessmentId: base.id,
      event: makeCancerEvent({
        id: 'ca_bad_age' as CancerEventId,
        assessmentId: base.id,
        personId: ids.mother,
        diagnosisAge: { years: 40, lowerBound: 50 },
      }),
    })
    expect(issueCodes(outcome)).toContain('INVALID_AGE_BOUNDS')
  })

  it('validates source spans against the recorded source text', () => {
    const { base, ids } = setup()
    const badQuote: SourceSpan = {
      sourceId: 'src_intake_narrative' as SourceId,
      start: 0,
      end: 7,
      quote: 'WRONG!!',
    }
    expect(
      issueCodes(
        attempt(base, {
          type: 'proposeFact',
          expectedRevision: base.revision,
          assessmentId: base.id,
          assertion: makeAssertion({
            id: asAssertionId('assert_bad_span'),
            assessmentId: base.id,
            subjectId: ids.mother,
            concept: 'history.priorBreastCancer',
            value: { original: 'wrong', normalized: { kind: 'boolean', value: false } },
            spans: [badQuote],
          }),
        }),
      ),
    ).toContain('INVALID_SPAN')
  })

  it('rejects duplicate confirmed cancer events but allows distinct primaries', () => {
    const { base, ids } = setup()
    const duplicate = attempt(base, {
      type: 'addCancerEvent',
      expectedRevision: base.revision,
      assessmentId: base.id,
      event: makeCancerEvent({
        id: 'ca_duplicate' as CancerEventId,
        assessmentId: base.id,
        personId: ids.mother,
        site: 'breast',
        laterality: 'left',
        diagnosisAge: { years: 52 },
      }),
    })
    expect(issueCodes(duplicate)).toContain('DUPLICATE_ENTITY')

    const withRightPrimary = expectOk(
      attempt(base, {
        type: 'addCancerEvent',
        expectedRevision: base.revision,
        assessmentId: base.id,
        event: makeCancerEvent({
          id: 'ca_mother_breast_right' as CancerEventId,
          assessmentId: base.id,
          personId: ids.mother,
          site: 'breast',
          laterality: 'right',
          diagnosisAge: { years: 60 },
        }),
      }),
    )
    expect(findDistinctPrimaries(withRightPrimary, ids.mother)).toHaveLength(2)
  })

  it('rejects a second proband', () => {
    const { base } = setup()
    const outcome = attempt(base, {
      type: 'addPerson',
      expectedRevision: base.revision,
      assessmentId: base.id,
      person: makePerson({
        id: 'person_second_proband' as PersonId,
        assessmentId: base.id,
        isProband: true,
      }),
    })
    expect(issueCodes(outcome)).toContain('MULTIPLE_PROBANDS')
    expect(errorCode(outcome)).toBe('INVALID')
  })
})
