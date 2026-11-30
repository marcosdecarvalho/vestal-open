/** Read-only projections used by the compact intake forms and summary. */

import type { Assessment, CancerSite, PersonId } from '../../domain/assessment'
import { hasNoCancerHistory, hasUnknownCancerHistory } from './intake-commands'
import type { IntakeMessageKey } from './messages'
import type { IntakeAnswer, IntakeRelation } from './steps'

export interface IntakeRelativeRow {
  readonly id: PersonId
  readonly name: string
  readonly relation: IntakeRelation
  readonly connectedTo: PersonId
  readonly sex: '' | 'female' | 'male' | 'intersex' | 'unknown'
  readonly cancer: '' | IntakeAnswer
  readonly site: CancerSite
  readonly diagnosisAge: string
}

const relationOf = (
  assessment: Assessment,
  probandId: PersonId,
  personId: PersonId,
): { relation: IntakeRelation; connectedTo: PersonId } => {
  const edge = Object.values(assessment.relationships).find(
    (relationship) =>
      relationship.status !== 'rejected' &&
      (relationship.fromPersonId === personId || relationship.toPersonId === personId),
  )
  if (edge === undefined) return { relation: 'other', connectedTo: probandId }
  if (edge.kind === 'partner') {
    return {
      relation: 'partner',
      connectedTo: edge.fromPersonId === personId ? edge.toPersonId : edge.fromPersonId,
    }
  }
  if (edge.kind === 'biological_parent') {
    const parentIsRelative = edge.fromPersonId === personId
    return {
      relation: parentIsRelative ? 'parent' : 'child',
      connectedTo: parentIsRelative ? edge.toPersonId : edge.fromPersonId,
    }
  }
  return {
    relation: 'other',
    connectedTo: edge.fromPersonId === personId ? edge.toPersonId : edge.fromPersonId,
  }
}

/** Only people entered through the intake are returned; proposed AI facts stay secondary. */
export function relativeRows(assessment: Assessment): readonly IntakeRelativeRow[] {
  const proband = Object.values(assessment.persons).find((person) => person.isProband)
  if (proband === undefined) return []
  return Object.values(assessment.persons)
    .filter((person) => !person.isProband && person.status !== 'rejected')
    .map((person) => {
      const event = Object.values(assessment.cancerEvents).find(
        (entry) => entry.personId === person.id && entry.status !== 'rejected',
      )
      const { relation, connectedTo } = relationOf(assessment, proband.id, person.id)
      return {
        id: person.id,
        name: person.displayName ?? 'unknown',
        relation,
        connectedTo,
        sex: person.sexAssignedAtBirth ?? '',
        cancer:
          event !== undefined
            ? ('yes' as const)
            : hasUnknownCancerHistory(assessment, person.id)
              ? ('unknown' as const)
              : hasNoCancerHistory(assessment, person.id)
                ? ('no' as const)
                : ('' as const),
        site: event?.site ?? 'unknown',
        diagnosisAge: event?.diagnosisAge === undefined ? '' : `${event.diagnosisAge.years}`,
      }
    })
}

export function sexKey(sex: IntakeRelativeRow['sex']): string | undefined {
  return sex === '' ? undefined : `intake.about.${sex}`
}

export function relationKey(relation: IntakeRelation): string {
  return `intake.family.${relation}`
}

export function siteKey(site: CancerSite): string {
  return site === 'other' ? 'intake.family.otherSite' : `intake.family.${site}`
}

/**
 * A confirmed cancer event with an unspecified site is not an unknown cancer
 * history. Keep the four answers distinct everywhere the intake summarizes a
 * relative, including the review list.
 */
export function cancerAnswerKey(
  row: IntakeRelativeRow,
  context: 'family' | 'review' = 'family',
): IntakeMessageKey {
  if (row.cancer === 'yes') {
    return row.site === 'unknown'
      ? 'intake.family.cancerUnknownSite'
      : (siteKey(row.site) as IntakeMessageKey)
  }
  if (row.cancer === 'unknown') {
    return context === 'review' ? 'intake.review.unknown' : 'intake.family.unknown'
  }
  if (row.cancer === 'no') return 'intake.family.no'
  return context === 'review' ? 'intake.review.unanswered' : 'intake.family.unanswered'
}
