/**
 * Compact, versioned browser state for the form-first patient intake.
 *
 * Only navigation and in-progress form answers live here. Clinical facts are
 * committed through canonical assessment commands and stored with the studio
 * aggregate, never duplicated as authoritative values in this record.
 */

import type { CancerSite, GuidanceJurisdiction, SexAssignedAtBirth } from '../../domain/assessment'

export const INTAKE_STEPS = ['about', 'family', 'review'] as const
export type IntakeStep = (typeof INTAKE_STEPS)[number]

export const INTAKE_RELATIONS = ['parent', 'child', 'partner', 'other'] as const
export type IntakeRelation = (typeof INTAKE_RELATIONS)[number]

export const INTAKE_ANSWERS = ['yes', 'no', 'unknown'] as const
export type IntakeAnswer = (typeof INTAKE_ANSWERS)[number]

export interface IntakeDetails {
  readonly displayName: string
  readonly sex: SexAssignedAtBirth | ''
  readonly birthYear: string
  readonly age: string
  readonly jurisdiction: GuidanceJurisdiction
  readonly symptoms: IntakeAnswer
  readonly highRisk: IntakeAnswer
}

export interface IntakeRelativeForm {
  readonly name: string
  /** Empty means the patient; otherwise the id of another entered relative. */
  readonly connectedTo: string
  /** Empty means the patient has not chosen a relationship yet. */
  readonly relation: IntakeRelation | ''
  readonly sex: SexAssignedAtBirth | ''
  /** Empty is unanswered; “unknown” is an explicit answer. */
  readonly cancer: IntakeAnswer | ''
  /** Empty is no site answer yet; “unknown” is an explicit unknown site. */
  readonly site: CancerSite | ''
  readonly diagnosisAge: string
}

export interface IntakeState {
  readonly version: 2
  readonly step: IntakeStep
  readonly profileSuffix: string
  readonly details: IntakeDetails
  readonly relative: IntakeRelativeForm
  /** Empty unless the form is correcting an already entered relative. */
  readonly editingPersonId: string
  readonly story: string
}

export const INTAKE_STORAGE_KEY = 'vestal.patient-intake.v2'

export const INITIAL_DETAILS: IntakeDetails = {
  displayName: '',
  sex: '',
  birthYear: '',
  age: '',
  jurisdiction: 'UNSPECIFIED',
  symptoms: 'unknown',
  highRisk: 'unknown',
}

export const INITIAL_RELATIVE: IntakeRelativeForm = {
  name: '',
  connectedTo: '',
  relation: '',
  sex: '',
  cancer: '',
  site: '',
  diagnosisAge: '',
}

export function initialIntakeState(profileSuffix: string): IntakeState {
  return {
    version: 2,
    step: 'about',
    profileSuffix,
    details: INITIAL_DETAILS,
    relative: INITIAL_RELATIVE,
    editingPersonId: '',
    story: '',
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function stringField(source: Record<string, unknown>, key: string): string {
  return typeof source[key] === 'string' ? (source[key] as string) : ''
}

/** Reject unknown or malformed pointers instead of resuming a broken flow. */
export function readIntakeState(raw: string | null): IntakeState | undefined {
  if (raw === null) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.version !== 2) return undefined
    if (!(INTAKE_STEPS as readonly string[]).includes(stringField(parsed, 'step'))) return undefined
    const suffix = stringField(parsed, 'profileSuffix')
    if (!/^[a-z0-9]{6,16}$/i.test(suffix)) return undefined
    const details = isRecord(parsed.details) ? parsed.details : {}
    const relative = isRecord(parsed.relative) ? parsed.relative : {}
    const detailSex = stringField(details, 'sex')
    const relativeSex = stringField(relative, 'sex')
    const relation = stringField(relative, 'relation')
    const cancer = stringField(relative, 'cancer')
    const jurisdiction = stringField(details, 'jurisdiction')
    const site = stringField(relative, 'site')
    const detailsState: IntakeDetails = {
      displayName: stringField(details, 'displayName'),
      sex: (['female', 'male', 'intersex', 'unknown'] as const).includes(
        detailSex as SexAssignedAtBirth,
      )
        ? (detailSex as SexAssignedAtBirth)
        : '',
      birthYear: stringField(details, 'birthYear'),
      age: stringField(details, 'age'),
      jurisdiction: (['UNSPECIFIED', 'BR', 'US'] as const).includes(
        jurisdiction as GuidanceJurisdiction,
      )
        ? (jurisdiction as GuidanceJurisdiction)
        : 'UNSPECIFIED',
      symptoms: (INTAKE_ANSWERS as readonly string[]).includes(stringField(details, 'symptoms'))
        ? (details.symptoms as IntakeAnswer)
        : 'unknown',
      highRisk: (INTAKE_ANSWERS as readonly string[]).includes(stringField(details, 'highRisk'))
        ? (details.highRisk as IntakeAnswer)
        : 'unknown',
    }
    const relativeState: IntakeRelativeForm = {
      name: stringField(relative, 'name'),
      connectedTo: stringField(relative, 'connectedTo'),
      relation: relation === '' || (INTAKE_RELATIONS as readonly string[]).includes(relation)
        ? (relation as IntakeRelation | '')
        : '',
      sex: (['female', 'male', 'intersex', 'unknown'] as const).includes(
        relativeSex as SexAssignedAtBirth,
      )
        ? (relativeSex as SexAssignedAtBirth)
        : '',
      cancer: cancer === '' || (INTAKE_ANSWERS as readonly string[]).includes(cancer)
        ? (cancer as IntakeAnswer | '')
        : '',
      site:
        site === '' || (['breast', 'ovary', 'colorectal', 'other', 'unknown'] as const).includes(
          site as CancerSite,
        )
          ? (site as CancerSite | '')
          : '',
      diagnosisAge: stringField(relative, 'diagnosisAge'),
    }
    return {
      version: 2,
      step: parsed.step as IntakeStep,
      profileSuffix: suffix,
      details: detailsState,
      relative: relativeState,
      editingPersonId: stringField(parsed, 'editingPersonId'),
      story: stringField(parsed, 'story'),
    }
  } catch {
    return undefined
  }
}

export function writeIntakeState(state: IntakeState): string {
  return JSON.stringify(state)
}

export function stepNumber(step: IntakeStep): number {
  return INTAKE_STEPS.indexOf(step) + 1
}

export function nextStep(step: IntakeStep): IntakeStep | undefined {
  return INTAKE_STEPS[stepNumber(step)]
}

export function previousStep(step: IntakeStep): IntakeStep | undefined {
  return INTAKE_STEPS[stepNumber(step) - 2]
}

export function withStep(state: IntakeState, step: IntakeStep): IntakeState {
  return { ...state, step }
}
