/**
 * Build an empty fictional profile through the canonical command path.
 *
 * No clinical facts are invented: the new profile contains one person, the
 * fictional patient, and every other fact must be entered or confirmed later.
 */

import {
  FIXTURE_ASSESSMENT_ID,
  FIXTURE_OWNER_ID,
  INITIAL_REVISION,
  applyCommand,
  asPersonId,
  fixtureTimestamp,
  makeContext,
  makePerson,
} from '../../domain/assessment'
import type { Assessment, InterfaceLocale } from '../../domain/assessment'

export interface NewProfileInput {
  readonly locale: InterfaceLocale
  /** Caller-supplied opaque suffix; no random ids are created inside the domain. */
  readonly suffix: string
  readonly displayName: string
}

export function createNewProfileAssessment({
  locale,
  suffix,
  displayName,
}: NewProfileInput): Assessment {
  // Reuse the documented synthetic envelope so the existing adoption contract
  // can accept it; the contents contain only the one fictional person entered
  // here, never the prepared case's family facts.
  const assessmentId = FIXTURE_ASSESSMENT_ID
  const eventId = `wp14-new-profile-${suffix}`
  const created = applyCommand(
    undefined,
    {
      type: 'createAssessment',
      expectedRevision: INITIAL_REVISION,
      assessmentId,
      ownerId: FIXTURE_OWNER_ID,
      interfaceLocale: locale,
      guidanceJurisdiction: 'UNSPECIFIED',
      modelReferencePopulation: 'UNSPECIFIED',
    },
    makeContext(undefined, `${eventId}-create`, fixtureTimestamp(0)),
  )
  if (!created.ok) throw new Error(`Cannot create a new fictional profile: ${created.error.code}`)

  const person = makePerson({
    id: asPersonId(`person_wp14_new_${suffix}`),
    assessmentId,
    displayName,
    isProband: true,
    sexAssignedAtBirth: 'unknown',
    vitalStatus: 'alive',
    createdAtRevision: created.assessment.revision,
  })
  const withProband = applyCommand(
    created.assessment,
    {
      type: 'addPerson',
      expectedRevision: created.assessment.revision,
      assessmentId,
      person,
    },
    makeContext(undefined, `${eventId}-proband`, fixtureTimestamp(1)),
  )
  if (!withProband.ok) {
    throw new Error(`Cannot add the fictional patient: ${withProband.error.code}`)
  }
  return withProband.assessment
}
