/**
 * Pure command builders for the form-first intake.
 *
 * The browser never writes a whole assessment: every answer becomes a bounded
 * canonical command with the observed revision. Yes, no and “I do not know”
 * are distinct confirmed facts; an unanswered form is written as no fact at
 * all. Corrections supersede prior assertions instead of erasing them.
 */

import {
  FACT_CONCEPTS,
  asAssertionId,
  asCancerEventId,
  asPersonId,
  asRelationshipId,
  asSourceId,
  fixtureTimestamp,
  makeAssertion,
  makeCancerEvent,
  makePerson,
  makeRelationship,
  makeSource,
} from '../../domain/assessment'
import type {
  Assessment,
  AssessmentCommand,
  CancerSite,
  FamilyRelationship,
  FactValue,
  NormalizedValue,
  PersonId,
} from '../../domain/assessment'
import type { IntakeMessageKey } from './messages'
import type { IntakeDetails, IntakeRelativeForm } from './steps'

export type DetailsErrors = Partial<
  Record<'name' | 'birthYear' | 'age' | 'jurisdiction', IntakeMessageKey>
>

const wholeNumber = (value: string): number | undefined => {
  const text = value.trim()
  if (text === '') return undefined
  if (!/^\d+$/.test(text)) return Number.NaN
  return Number(text)
}

const isNumber = (value: number | undefined): value is number =>
  value !== undefined && Number.isInteger(value) && Number.isFinite(value)

export function validateDetails(details: IntakeDetails): DetailsErrors {
  const errors: DetailsErrors = {}
  if (details.displayName.trim().length < 2) errors.name = 'intake.about.error.name'
  if (details.jurisdiction === 'UNSPECIFIED') {
    errors.jurisdiction = 'intake.about.error.jurisdiction'
  }
  const birthYear = wholeNumber(details.birthYear)
  if (
    birthYear !== undefined &&
    (!isNumber(birthYear) || birthYear < 1900 || birthYear > new Date().getUTCFullYear())
  ) {
    errors.birthYear = 'intake.about.error.birthYear'
  }
  const age = wholeNumber(details.age)
  if (age !== undefined && (!isNumber(age) || age < 0 || age > 120)) {
    errors.age = 'intake.about.error.age'
  }
  return errors
}

const tri = (answer: 'yes' | 'no' | 'unknown'): boolean | 'unknown' =>
  answer === 'yes' ? true : answer === 'no' ? false : 'unknown'

/** Personal details use only fields the current assessment and guidance read. */
export function buildDetailsCommands(
  details: IntakeDetails,
  assessment: Assessment,
): readonly AssessmentCommand[] {
  const proband = Object.values(assessment.persons).find((person) => person.isProband)
  if (proband === undefined) return []
  const birthYear = wholeNumber(details.birthYear)
  const age = wholeNumber(details.age)
  return [
    {
      type: 'updatePerson',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      person: {
        ...proband,
        displayName: details.displayName.trim(),
        ...(details.sex === '' ? {} : { sexAssignedAtBirth: details.sex }),
        ...(isNumber(birthYear) ? { birthYear: { year: birthYear } } : {}),
      },
    },
    {
      type: 'setGuidanceContext',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      ...(isNumber(age) ? { ageYears: age } : {}),
      symptomatic: tri(details.symptoms),
      knownHighRisk: tri(details.highRisk),
      note: isNumber(age) ? undefined : 'Age explicitly left unknown in patient intake',
    },
    {
      type: 'setAssessmentContext',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      guidanceJurisdiction: details.jurisdiction,
    },
  ]
}

const safeToken = (value: string): string =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'relative'

export interface RelativeValidation {
  name?: IntakeMessageKey
  relation?: IntakeMessageKey
  cancer?: IntakeMessageKey
  diagnosisAge?: IntakeMessageKey
}

export function validateRelative(form: IntakeRelativeForm): RelativeValidation {
  const errors: RelativeValidation = {}
  if (form.name.trim().length === 0) errors.name = 'intake.family.error.name'
  if (form.relation === '') errors.relation = 'intake.family.error.relation'
  if (form.cancer === '') errors.cancer = 'intake.family.error.cancer'
  const age = wholeNumber(form.diagnosisAge)
  if (age !== undefined && (!isNumber(age) || age < 0 || age > 120)) {
    errors.diagnosisAge = 'intake.family.error.age'
  }
  return errors
}

const activeCancerAssertion = (assessment: Assessment, subjectId: PersonId) =>
  Object.values(assertionsOf(assessment))
    .filter(
      (assertion) =>
        assertion.subjectId === subjectId &&
        assertion.concept === FACT_CONCEPTS.CANCER_SITE &&
        assertion.status === 'confirmed',
    )
    .sort((a, b) => b.revision - a.revision || (a.id < b.id ? 1 : -1))[0]

function assertionsOf(assessment: Assessment) {
  return assessment.assertions
}

interface CancerFactInput {
  readonly assessment: Assessment
  readonly personId: PersonId
  readonly label: string
  readonly answer: 'yes' | 'no' | 'unknown'
  readonly site: CancerSite
  readonly sequence: number
}

const normalizedFor = (input: CancerFactInput): NormalizedValue =>
  input.answer === 'yes'
    ? { kind: 'boolean', value: true }
    : input.answer === 'no'
      ? { kind: 'boolean', value: false }
      : { kind: 'missing', reason: 'unknown' }

const originalFor = (input: CancerFactInput): string => {
  const prefix = `${input.label}: `
  if (input.answer === 'no') return `${prefix}no cancer reported`
  if (input.answer === 'unknown') return `${prefix}cancer history unknown`
  return input.site === 'unknown'
    ? `${prefix}cancer reported, site unknown`
    : `${prefix}cancer reported at ${input.site}`
}

/** Every cancer answer is explicit evidence; changing it supersedes the old fact. */
function cancerFactCommands(input: CancerFactInput): readonly AssessmentCommand[] {
  const { assessment, personId, sequence } = input
  const previous = activeCancerAssertion(assessment, personId)
  const value: FactValue = {
    original: originalFor(input),
    normalized: normalizedFor(input),
  }
  if (
    previous !== undefined &&
    previous.value.original === value.original &&
    JSON.stringify(previous.value.normalized) === JSON.stringify(value.normalized)
  ) {
    return []
  }

  const suffix = `${safeToken(personId)}_${assessment.revision}_${sequence}`
  const sourceId = asSourceId(`src_intake_cancer_${suffix}`)
  const assertionId = asAssertionId(`assert_intake_cancer_${suffix}`)
  const source = makeSource({
    id: sourceId,
    assessmentId: assessment.id,
    text: value.original,
    language: assessment.interfaceLocale,
    recordedAt: fixtureTimestamp(400 + sequence),
    revision: assessment.revision,
  })
  const assertion = makeAssertion({
    id: assertionId,
    assessmentId: assessment.id,
    subjectId: personId,
    concept: FACT_CONCEPTS.CANCER_SITE,
    value,
    status: previous === undefined ? 'proposed' : 'confirmed',
    source: 'manual',
    confirmationTier: 'synthetic',
    spans: [{ sourceId, start: 0, end: value.original.length, quote: value.original }],
    recordedAt: fixtureTimestamp(401 + sequence),
    revision: assessment.revision,
    note:
      previous?.value.normalized?.kind === 'missing'
        ? 'Patient changed an earlier unknown answer.'
        : undefined,
  })

  const commands: AssessmentCommand[] = [
    { type: 'recordSource', expectedRevision: assessment.revision, assessmentId: assessment.id, source },
  ]
  if (previous === undefined) {
    commands.push({
      type: 'proposeFact',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      assertion,
    })
    commands.push({
      type: 'confirmFact',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      assertionId,
    })
  } else {
    commands.push({
      type: 'correctFact',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      supersedes: previous.id,
      correction: assertion,
    })
  }
  return commands
}

interface RelationshipShape {
  readonly fromPersonId: PersonId
  readonly toPersonId: PersonId
  readonly kind: FamilyRelationship['kind']
}

const relationshipShape = (
  personId: PersonId,
  anchorId: PersonId,
  relation: IntakeRelativeForm['relation'],
): RelationshipShape => {
  if (relation === 'parent') {
    return { fromPersonId: personId, toPersonId: anchorId, kind: 'biological_parent' }
  }
  if (relation === 'child') {
    return { fromPersonId: anchorId, toPersonId: personId, kind: 'biological_parent' }
  }
  if (relation === 'partner') {
    return { fromPersonId: anchorId, toPersonId: personId, kind: 'partner' }
  }
  return { fromPersonId: anchorId, toPersonId: personId, kind: 'other' }
}

const activeRelationship = (
  assessment: Assessment,
  personId: PersonId,
): FamilyRelationship | undefined =>
  Object.values(assessment.relationships)
    .filter(
      (relationship) =>
        relationship.status !== 'rejected' &&
        (relationship.fromPersonId === personId || relationship.toPersonId === personId),
    )
    .sort((a, b) => b.createdAtRevision - a.createdAtRevision)[0]

export interface RelativeCommandInput {
  readonly form: IntakeRelativeForm
  readonly assessment: Assessment
  /** Present when correcting a person already entered. */
  readonly editingPersonId?: PersonId
}

/**
 * Add one relative and one explicit cancer answer in bounded commands. When
 * correcting an existing entry, the person id is never replaced; only the
 * relationship edge and the relevant facts change.
 */
export function buildRelativeCommands({
  form,
  assessment,
  editingPersonId,
}: RelativeCommandInput): readonly AssessmentCommand[] {
  const proband = Object.values(assessment.persons).find((person) => person.isProband)
  if (
    proband === undefined ||
    form.relation === '' ||
    form.cancer === ''
  ) {
    return []
  }
  const label = form.name.trim() === '' ? 'unknown' : form.name.trim()
  const token = `${safeToken(label)}_${assessment.revision}`
  const anchorId = form.connectedTo === '' ? proband.id : (form.connectedTo as PersonId)
  if (assessment.persons[anchorId] === undefined) return []

  const existing = editingPersonId === undefined ? undefined : assessment.persons[editingPersonId]
  if (editingPersonId !== undefined && existing === undefined) return []
  const personId = existing?.id ?? asPersonId(`person_intake_${token}`)
  const person = makePerson({
    id: personId,
    assessmentId: assessment.id,
    displayName: label,
    isProband: false,
    ...(form.sex === '' ? {} : { sexAssignedAtBirth: form.sex }),
    vitalStatus: 'alive',
    createdAtRevision: existing?.createdAtRevision ?? assessment.revision,
  })

  const commands: AssessmentCommand[] = []
  if (existing === undefined) {
    const shape = relationshipShape(personId, anchorId, form.relation)
    commands.push({
      type: 'addRelative',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      person,
      relationship: makeRelationship({
        id: asRelationshipId(`rel_intake_${token}`),
        assessmentId: assessment.id,
        ...shape,
        status: 'confirmed',
        createdAtRevision: assessment.revision,
      }),
    })
  } else {
    commands.push({
      type: 'updatePerson',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      person,
    })
    const shape = relationshipShape(personId, anchorId, form.relation)
    const edge = activeRelationship(assessment, personId)
    if (edge === undefined) {
      commands.push({
        type: 'addRelationship',
        expectedRevision: assessment.revision,
        assessmentId: assessment.id,
        relationship: makeRelationship({
          id: asRelationshipId(`rel_intake_added_${safeToken(personId)}_${assessment.revision}`),
          assessmentId: assessment.id,
          ...shape,
          status: 'confirmed',
          createdAtRevision: assessment.revision,
        }),
      })
    } else {
      const endpointsChanged =
        edge.fromPersonId !== shape.fromPersonId || edge.toPersonId !== shape.toPersonId
      if (endpointsChanged) {
        commands.push({
          type: 'updateRelationship',
          expectedRevision: assessment.revision,
          assessmentId: assessment.id,
          relationship: { ...edge, status: 'rejected' },
        })
        commands.push({
          type: 'addRelationship',
          expectedRevision: assessment.revision,
          assessmentId: assessment.id,
          relationship: makeRelationship({
            id: asRelationshipId(`rel_intake_corrected_${safeToken(personId)}_${assessment.revision}`),
            assessmentId: assessment.id,
            ...shape,
            status: 'confirmed',
            createdAtRevision: assessment.revision,
          }),
        })
      } else if (edge.kind !== shape.kind) {
        commands.push({
          type: 'updateRelationship',
          expectedRevision: assessment.revision,
          assessmentId: assessment.id,
          relationship: { ...edge, kind: shape.kind },
        })
      }
    }
  }

  const event = Object.values(assessment.cancerEvents).find(
    (entry) => entry.personId === personId && entry.status !== 'rejected',
  )
  const age = wholeNumber(form.diagnosisAge)
  const diagnosisAge = isNumber(age) ? { years: age } : undefined
  const site: CancerSite = form.site === '' ? 'unknown' : form.site

  if (form.cancer === 'yes') {
    if (event === undefined) {
      commands.push({
        type: 'addCancerEvent',
        expectedRevision: assessment.revision,
        assessmentId: assessment.id,
        event: makeCancerEvent({
          id: asCancerEventId(`ca_intake_${token}`),
          assessmentId: assessment.id,
          personId,
          site,
          ...(diagnosisAge === undefined ? {} : { diagnosisAge }),
          confirmation: 'reported',
          status: 'confirmed',
          createdAtRevision: assessment.revision,
        }),
      })
    } else {
      commands.push({
        type: 'updateCancerEvent',
        expectedRevision: assessment.revision,
        assessmentId: assessment.id,
        event: {
          ...event,
          site,
          ...(diagnosisAge === undefined ? {} : { diagnosisAge }),
        },
      })
    }
  } else if (event !== undefined) {
    commands.push({
      type: 'updateCancerEvent',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      event: { ...event, status: 'rejected' },
    })
  }

  commands.push(
    ...cancerFactCommands({
      assessment,
      personId,
      label,
      answer: form.cancer,
      site,
      sequence: commands.length + 1,
    }),
  )
  return commands
}

/** Unknown and no are discovered from confirmed evidence, not form state. */
export function hasUnknownCancerHistory(assessment: Assessment, personId: PersonId): boolean {
  return Object.values(assessment.assertions).some(
    (assertion) =>
      assertion.subjectId === personId &&
      assertion.concept === FACT_CONCEPTS.CANCER_SITE &&
      assertion.status === 'confirmed' &&
      assertion.value.normalized?.kind === 'missing' &&
      assertion.value.normalized.reason === 'unknown',
  )
}

export function hasNoCancerHistory(assessment: Assessment, personId: PersonId): boolean {
  return Object.values(assessment.assertions).some(
    (assertion) =>
      assertion.subjectId === personId &&
      assertion.concept === FACT_CONCEPTS.CANCER_SITE &&
      assertion.status === 'confirmed' &&
      assertion.value.normalized?.kind === 'boolean' &&
      assertion.value.normalized.value === false,
  )
}
