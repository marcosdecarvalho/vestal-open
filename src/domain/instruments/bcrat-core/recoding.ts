import { BCRAT_CHAR_RACE, BCRAT_MAX_NUMERIC_AGE, BCRAT_MIN_NUMERIC_AGE, BCRAT_REFERENCE_GROUPS } from './constants.ts'
import { fail } from './errors.ts'
import type { BcratCalculationInput, BcratRecoding } from './types.ts'

const isInteger = (value: number): boolean => Number.isFinite(value) && Number.isInteger(value)

const requireGroup = (value: number): BcratCalculationInput['referenceGroup'] => {
  if (!BCRAT_REFERENCE_GROUPS.includes(value as BcratCalculationInput['referenceGroup'])) {
    fail('input.invalid', `unsupported BCRAT reference group: ${String(value)}`)
  }
  return value as BcratCalculationInput['referenceGroup']
}

const rawBiopsyCount = (input: BcratCalculationInput): number =>
  input.biopsyCount.kind === 'unknown' ? 99 : input.biopsyCount.value

const rawAtypicalHyperplasia = (input: BcratCalculationInput): number => {
  switch (input.atypicalHyperplasia) {
    case 'absent':
      return 0
    case 'present':
      return 1
    case 'unknown':
      return 99
  }
}

const rawMenarche = (input: BcratCalculationInput): number =>
  input.ageAtMenarche.kind === 'unknown' ? 99 : input.ageAtMenarche.value

const rawFirstBirth = (input: BcratCalculationInput): number => {
  switch (input.ageAtFirstLiveBirth.kind) {
    case 'age':
      return input.ageAtFirstLiveBirth.ageYears
    case 'nulliparous':
      return 98
    case 'unknown':
      return 99
  }
}

const rawRelatives = (input: BcratCalculationInput): number =>
  input.firstDegreeBreastCancerCount.kind === 'unknown'
    ? 99
    : input.firstDegreeBreastCancerCount.value

/** Validate the typed request and apply only documented reference recodes. */
export function recodeBcratInput(input: BcratCalculationInput): BcratRecoding {
  if (input.referencePopulation !== 'US_SEER_CANCER_STATISTICS') {
    fail('input.unsupportedPopulation', 'BCRAT calculation requires an explicit US reference population')
  }
  if (!Number.isFinite(input.assessmentAgeYears) || !Number.isFinite(input.horizonEndAgeYears)) {
    fail('input.invalid', 'assessment age and horizon endpoint must be finite numbers')
  }
  if (
    input.assessmentAgeYears < BCRAT_MIN_NUMERIC_AGE ||
    input.assessmentAgeYears >= BCRAT_MAX_NUMERIC_AGE
  ) {
    fail('input.invalid', 'assessment age is outside the numerical reference domain [20, 90)')
  }
  if (
    input.horizonEndAgeYears > BCRAT_MAX_NUMERIC_AGE ||
    input.horizonEndAgeYears <= input.assessmentAgeYears
  ) {
    fail('input.invalid', 'horizon endpoint must be after the assessment age and at most 90')
  }

  const group = requireGroup(input.referenceGroup)
  const age = input.assessmentAgeYears
  const biopsy = rawBiopsyCount(input)
  const atypia = rawAtypicalHyperplasia(input)
  const menarche = rawMenarche(input)
  const firstBirth = rawFirstBirth(input)
  const relatives = rawRelatives(input)

  if (
    !isInteger(biopsy) ||
    biopsy < 0 ||
    biopsy > 99 ||
    !isInteger(relatives) ||
    relatives < 0 ||
    relatives > 99
  ) {
    fail(
      'input.invalid',
      'biopsy count and first-degree relative count must be integers from 0 to 98, or explicit unknown',
    )
  }
  if ((biopsy === 0 || biopsy === 99) && atypia !== 99) {
    fail('input.inconsistent', 'atypia must be unknown when there is no biopsy')
  }
  if (biopsy > 0 && biopsy < 99 && atypia !== 0 && atypia !== 1 && atypia !== 99) {
    fail('input.invalid', 'atypia must be absent, present or unknown')
  }

  if (menarche !== 99 && (!isInteger(menarche) || menarche <= 0)) {
    fail('input.invalid', 'age at menarche must be a positive integer or explicit unknown')
  }
  if (menarche !== 99 && menarche > age) {
    fail('input.inconsistent', 'age at menarche cannot be after the assessment age')
  }
  if (
    firstBirth !== 98 &&
    firstBirth !== 99 &&
    (!isInteger(firstBirth) || firstBirth <= 0)
  ) {
    fail('input.invalid', 'age at first live birth must be a positive integer, nulliparity or explicit unknown')
  }
  if (firstBirth !== 98 && firstBirth !== 99 && menarche !== 99 && firstBirth < menarche) {
    fail('input.inconsistent', 'age at first live birth cannot precede menarche')
  }
  if (firstBirth !== 98 && firstBirth !== 99 && firstBirth > age) {
    fail('input.inconsistent', 'age at first live birth cannot be after the assessment age')
  }

  let biopsyCategory: number
  if (biopsy === 0 || biopsy === 99) biopsyCategory = 0
  else if (biopsy === 1) biopsyCategory = 1
  else biopsyCategory = 2

  let menarcheCategory: number
  if (menarche === 99 || (menarche >= 14 && menarche <= age)) menarcheCategory = 0
  else if (menarche >= 12 && menarche < 14) menarcheCategory = 1
  else menarcheCategory = 2

  let firstBirthCategory: number
  if (firstBirth < 20 || firstBirth === 99) firstBirthCategory = 0
  else if (firstBirth >= 20 && firstBirth < 25) firstBirthCategory = 1
  else if ((firstBirth >= 25 && firstBirth < 30) || firstBirth === 98) firstBirthCategory = 2
  else firstBirthCategory = 3

  let relativeCategory: number
  if (relatives === 0 || relatives === 99) relativeCategory = 0
  else if (relatives === 1) relativeCategory = 1
  else relativeCategory = 2

  let hyperplasiaMultiplier: number
  if (biopsyCategory === 0) hyperplasiaMultiplier = 1
  else if (atypia === 0) hyperplasiaMultiplier = 0.93
  else if (atypia === 1) hyperplasiaMultiplier = 1.82
  else hyperplasiaMultiplier = 1

  if (group === 2) {
    if (menarcheCategory === 2) menarcheCategory = 1
    firstBirthCategory = 0
  }
  if (group === 3 || group === 5) {
    if (biopsyCategory === 2) biopsyCategory = 1
    if (group === 3) menarcheCategory = 0
    if (firstBirth !== 98 && firstBirthCategory === 2) firstBirthCategory = 1
    if (firstBirthCategory === 3) firstBirthCategory = 2
    if (relativeCategory === 2) relativeCategory = 1
  }
  if (group >= 6 && group <= 11 && relativeCategory === 2) relativeCategory = 1

  const patternNumber =
    biopsyCategory * 36 + menarcheCategory * 12 + firstBirthCategory * 3 + relativeCategory + 1

  return {
    referenceGroup: group,
    charRace: BCRAT_CHAR_RACE[group],
    biopsyCategory: biopsyCategory as BcratRecoding['biopsyCategory'],
    menarcheCategory: menarcheCategory as BcratRecoding['menarcheCategory'],
    firstBirthCategory: firstBirthCategory as BcratRecoding['firstBirthCategory'],
    relativeCategory: relativeCategory as BcratRecoding['relativeCategory'],
    hyperplasiaMultiplier,
    patternNumber,
    rawCodes: {
      ageYears: age,
      horizonEndAgeYears: input.horizonEndAgeYears,
      race: group,
      biopsyCount: biopsy,
      atypicalHyperplasia: atypia,
      ageAtMenarche: menarche,
      ageAtFirstLiveBirth: firstBirth,
      firstDegreeRelatives: relatives,
    },
  }
}
