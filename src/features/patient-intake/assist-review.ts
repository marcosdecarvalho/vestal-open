/**
 * Confirmation-gated review of fixture proposals.
 *
 * A bundle enters local state only as proposed entities. Every entity stays
 * proposed until the visitor explicitly confirms it. A site correction rejects
 * the original projected site and records a new, attributed assertion that the
 * corrected event links to; the supporting source text is never rewritten.
 */

import {
  FACT_CONCEPTS,
  asAssertionId,
  fixtureTimestamp,
  makeAssertion,
} from '../../domain/assessment'
import type { Assessment, AssessmentCommand, CancerSite } from '../../domain/assessment'
import type { IntakeProposalBundle } from '../../server/ai/intake-proposals'

export type ProposalDecision = 'confirm' | 'ignore' | 'correct'

export interface ProposalReviewInput {
  readonly assessment: Assessment
  readonly bundle: IntakeProposalBundle
  readonly decision: ProposalDecision
  readonly correctedSite?: CancerSite
}

/** Build the full atomic batch followed by individually reviewed entities. */
export function buildProposalReviewCommands({
  assessment,
  bundle,
  decision,
  correctedSite,
}: ProposalReviewInput): readonly AssessmentCommand[] {
  const revision = assessment.revision
  const commands: AssessmentCommand[] = [
    {
      type: 'applyProposalBatch',
      expectedRevision: revision,
      assessmentId: assessment.id,
      label: bundle.fixtureId,
      sources: [bundle.source],
      persons: bundle.persons,
      relationships: bundle.relationships,
      cancerEvents: bundle.cancerEvents,
      assertions: bundle.assertions,
    },
  ]

  const entityDecision = decision === 'ignore' ? 'reject' : 'confirm'
  const event = bundle.cancerEvents[0]
  const siteAssertion = bundle.assertions.find(
    (assertion) => assertion.concept === FACT_CONCEPTS.CANCER_SITE,
  )
  const correcting = decision === 'correct' && correctedSite !== undefined && event !== undefined

  const review = (command: AssessmentCommand): void => {
    commands.push(command)
  }

  for (const person of bundle.persons) {
    review({
      type: 'reviewProposal',
      expectedRevision: revision,
      assessmentId: assessment.id,
      kind: 'person',
      id: person.id,
      decision: entityDecision,
      entity: {
        ...person,
        status: decision === 'ignore' ? 'proposed' : 'confirmed',
      },
    })
  }
  for (const relationship of bundle.relationships) {
    review({
      type: 'reviewProposal',
      expectedRevision: revision,
      assessmentId: assessment.id,
      kind: 'relationship',
      id: relationship.id,
      decision: entityDecision,
      entity: {
        ...relationship,
        status: decision === 'ignore' ? 'proposed' : 'confirmed',
      },
    })
  }
  for (const assertion of bundle.assertions) {
    const rejectedSite = correcting && assertion.id === siteAssertion?.id
    review({
      type: 'reviewProposal',
      expectedRevision: revision,
      assessmentId: assessment.id,
      kind: 'assertion',
      id: assertion.id,
      decision: rejectedSite ? 'reject' : entityDecision,
      entity: {
        ...assertion,
        status: rejectedSite || decision === 'ignore' ? 'proposed' : 'confirmed',
      },
    })
  }

  if (event === undefined) return commands
  if (!correcting || correctedSite === undefined) {
    review({
      type: 'reviewProposal',
      expectedRevision: revision,
      assessmentId: assessment.id,
      kind: 'cancerEvent',
      id: event.id,
      decision: entityDecision,
      entity: {
        ...event,
        status: decision === 'ignore' ? 'proposed' : 'confirmed',
      },
    })
    return commands
  }

  const evidence = makeAssertion({
    id: asAssertionId(`assert_intake_event_correction_${event.id}`),
    assessmentId: assessment.id,
    subjectId: event.personId,
    concept: FACT_CONCEPTS.CANCER_SITE,
    value: {
      original: correctedSite,
      normalized: { kind: 'category', value: correctedSite },
    },
    source: 'manual',
    status: 'confirmed',
    confirmationTier: 'synthetic',
    spans: siteAssertion?.spans ?? [],
    actorId: assessment.ownerId,
    recordedAt: fixtureTimestamp(600),
    revision,
  })
  review({
    type: 'reviewProposal',
    expectedRevision: revision,
    assessmentId: assessment.id,
    kind: 'cancerEvent',
    id: event.id,
    decision: 'correct',
    entity: {
      ...event,
      status: 'confirmed',
      site: correctedSite,
      sourceAssertionIds: [
        ...event.sourceAssertionIds.filter((id) => id !== siteAssertion?.id),
        evidence.id,
      ],
    },
    assertions: [evidence],
  })
  return commands
}
