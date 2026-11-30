import { describe, expect, it } from 'vitest'
import {
  BcratCoreError,
  calculateBcratHorizons,
  calculateBcratRisk,
  calculateRelativeRisk,
  expandFiveYearRates,
  recodeBcratInput,
  requireGroupParameters,
} from '../../src/domain/instruments/bcrat-core/index.ts'
import type {
  BcratCalculationInput,
  BcratGroupParameters,
  BcratParameterBundle,
  BcratReferenceGroup,
} from '../../src/domain/instruments/bcrat-core/index.ts'
import { approvedArtificialBundle, artificialParameterBundle } from '../helpers/artificial-bcrat-parameters.ts'

type BcratBaseInput = Omit<BcratCalculationInput, 'horizonEndAgeYears'>

const withHorizon = (input: BcratBaseInput, horizonEndAgeYears: number): BcratCalculationInput => ({
  ...input,
  horizonEndAgeYears,
})

const p04Like: BcratBaseInput = {
  referencePopulation: 'US_SEER_CANCER_STATISTICS',
  referenceGroup: 1,
  assessmentAgeYears: 50,
  ageAtMenarche: { kind: 'value', value: 13 },
  ageAtFirstLiveBirth: { kind: 'age', ageYears: 22 },
  biopsyCount: { kind: 'value', value: 1 },
  atypicalHyperplasia: 'present',
  firstDegreeBreastCancerCount: { kind: 'value', value: 2 },
}

/** Independent step integration used only to pin the age-50 interval boundary. */
const manualProbability = (input: BcratCalculationInput, bundle: BcratParameterBundle): number => {
  const group = requireGroupParameters(bundle, input.referenceGroup)
  const recoding = recodeBcratInput(input)
  const relativeRisk = calculateRelativeRisk(recoding, group)
  const incidence = expandFiveYearRates(group.incidenceByFiveYearBand)
  const mortality = expandFiveYearRates(group.mortalityByFiveYearBand)
  const start = Math.floor(input.assessmentAgeYears) - 20
  const count = Math.ceil(input.horizonEndAgeYears) - Math.floor(input.assessmentAgeYears)
  let cumulative = 0
  let sum = 0
  for (let step = 0; step < count; step += 1) {
    const index = start + step
    const length =
      count === 1
        ? input.horizonEndAgeYears - input.assessmentAgeYears
        : step === 0
          ? 1 - (input.assessmentAgeYears - Math.floor(input.assessmentAgeYears))
          : step === count - 1
            ? input.horizonEndAgeYears - Math.floor(input.horizonEndAgeYears) || 1
            : 1
    const factor =
      20 + index < 50
        ? group.oneMinusAttributableRisk[0] * relativeRisk.beforeAge50
        : group.oneMinusAttributableRisk[1] * relativeRisk.fromAge50
    const total = incidence[index]! * factor + mortality[index]!
    sum += (factor * incidence[index]! / total) * Math.exp(-cumulative) * (1 - Math.exp(-total * length))
    cumulative += total * length
  }
  return (100 * sum) / 100
}

describe('WP-13A BCRAT numerical core', () => {
  it('rejects missing, invalid and unapproved parameter bundles explicitly', () => {
    const input = withHorizon(p04Like, 55)
    const testOnly = artificialParameterBundle('test-only')
    expect(() => calculateBcratRisk(input, testOnly)).toThrowError(BcratCoreError)
    try {
      calculateBcratRisk(input, testOnly)
    } catch (error) {
      expect((error as BcratCoreError).code).toBe('parameter.testOnly')
    }

    const pending = artificialParameterBundle('pending')
    expect(() => calculateBcratRisk(input, pending)).toThrowError(
      expect.objectContaining({ code: 'parameter.unapproved' }),
    )

    const approved = approvedArtificialBundle()
    const groups: Partial<Record<BcratReferenceGroup, BcratGroupParameters>> = { ...approved.groups }
    delete groups[1]
    expect(() =>
      calculateBcratRisk(input, { ...approved, groups } as BcratParameterBundle),
    ).toThrowError(expect.objectContaining({ code: 'parameter.missing' }))

    const badGroup: BcratGroupParameters = {
      ...approved.groups[1],
      incidenceByFiveYearBand: [0.001, 0.002],
    }
    expect(() =>
      calculateBcratRisk(input, { ...approved, groups: { ...approved.groups, 1: badGroup } }),
    ).toThrowError(expect.objectContaining({ code: 'parameter.invalid' }))

    expect(() =>
      calculateBcratRisk(input, {
        ...approved,
        source: { ...approved.source, redistributionReview: 'pending' },
      }),
    ).toThrowError(expect.objectContaining({ code: 'parameter.unapproved' }))
  })

  it('applies documented subgroup recodes and keeps raw unknowns explicit', () => {
    const baseline = recodeBcratInput(withHorizon(p04Like, 55))
    expect(baseline).toMatchObject({
      biopsyCategory: 1,
      menarcheCategory: 1,
      firstBirthCategory: 1,
      relativeCategory: 2,
      hyperplasiaMultiplier: 1.82,
      patternNumber: 54,
      charRace: 'Wh',
    })
    expect(baseline.rawCodes).toMatchObject({ ageAtFirstLiveBirth: 22, firstDegreeRelatives: 2 })

    const africanAmerican = recodeBcratInput(
      withHorizon(
        {
          ...p04Like,
          referenceGroup: 2,
          assessmentAgeYears: 55,
          ageAtMenarche: { kind: 'value', value: 11 },
          ageAtFirstLiveBirth: { kind: 'age', ageYears: 27 },
          atypicalHyperplasia: 'absent',
        },
        60,
      ),
    )
    expect(africanAmerican).toMatchObject({
      biopsyCategory: 1,
      menarcheCategory: 1,
      firstBirthCategory: 0,
      relativeCategory: 2,
      hyperplasiaMultiplier: 0.93,
      patternNumber: 51,
    })

    const usBornHispanic = recodeBcratInput(
      withHorizon(
        {
          ...p04Like,
          referenceGroup: 3,
          assessmentAgeYears: 45,
          ageAtMenarche: { kind: 'value', value: 11 },
          ageAtFirstLiveBirth: { kind: 'age', ageYears: 25 },
        },
        50,
      ),
    )
    expect(usBornHispanic).toMatchObject({
      biopsyCategory: 1,
      menarcheCategory: 0,
      firstBirthCategory: 1,
      relativeCategory: 1,
      patternNumber: 41,
    })

    const asian = recodeBcratInput(
      withHorizon({ ...p04Like, referenceGroup: 6, assessmentAgeYears: 52 }, 57),
    )
    expect(asian).toMatchObject({ relativeCategory: 1, patternNumber: 53 })

    const unknownProfile = recodeBcratInput(
      withHorizon(
        {
          ...p04Like,
          assessmentAgeYears: 35,
          ageAtMenarche: { kind: 'unknown' },
          ageAtFirstLiveBirth: { kind: 'nulliparous' },
          biopsyCount: { kind: 'unknown' },
          atypicalHyperplasia: 'unknown',
          firstDegreeBreastCancerCount: { kind: 'unknown' },
        },
        40,
      ),
    )
    expect(unknownProfile).toMatchObject({
      biopsyCategory: 0,
      menarcheCategory: 0,
      firstBirthCategory: 2,
      relativeCategory: 0,
      hyperplasiaMultiplier: 1,
      patternNumber: 7,
    })
    expect(unknownProfile.rawCodes).toMatchObject({
      biopsyCount: 99,
      ageAtMenarche: 99,
      ageAtFirstLiveBirth: 98,
      firstDegreeRelatives: 99,
    })
  })

  it('rejects inconsistent or unsupported typed inputs', () => {
    const cases: readonly [BcratCalculationInput, string][] = [
      [
        withHorizon({ ...p04Like, biopsyCount: { kind: 'value', value: 0 } }, 55),
        'input.inconsistent',
      ],
      [
        withHorizon({ ...p04Like, ageAtMenarche: { kind: 'value', value: 51 } }, 55),
        'input.inconsistent',
      ],
      [
        withHorizon(
          { ...p04Like, ageAtFirstLiveBirth: { kind: 'age', ageYears: 10 } },
          55,
        ),
        'input.inconsistent',
      ],
      [
        withHorizon({ ...p04Like, referencePopulation: 'UNSPECIFIED' } as unknown as BcratBaseInput, 55),
        'input.unsupportedPopulation',
      ],
      [withHorizon({ ...p04Like, referenceGroup: 99 as BcratReferenceGroup }, 55), 'input.invalid'],
      [withHorizon(p04Like, 49), 'input.invalid'],
      [withHorizon({ ...p04Like, assessmentAgeYears: 90 }, 95), 'input.invalid'],
    ]
    for (const [input, code] of cases) {
      expect(() => recodeBcratInput(input)).toThrowError(expect.objectContaining({ code }))
    }
  })

  it('returns bounded probability results with both horizon endpoints preserved', () => {
    const approved = approvedArtificialBundle()
    const horizons = calculateBcratHorizons(p04Like, approved)
    expect(horizons.fiveYear.horizonEndAgeYears).toBe(55)
    expect(horizons.throughAge90.horizonEndAgeYears).toBe(90)
    expect(horizons.fiveYear.inputAgeYears).toBe(50)
    expect(horizons.fiveYear.units).toBe('probability_0_to_1')
    for (const result of [horizons.fiveYear, horizons.throughAge90]) {
      expect(result.probability).toBeGreaterThan(0)
      expect(result.probability).toBeLessThanOrEqual(1)
      expect(result.rawPercentagePoints / 100).toBe(result.probability)
      expect(result.modelVersion).toBe(approved.modelVersion)
      expect(result.parameterVersion).toBe(approved.parameterVersion)
    }
    expect(horizons.throughAge90.probability).toBeGreaterThan(horizons.fiveYear.probability)

    const upperBound = calculateBcratHorizons({ ...p04Like, assessmentAgeYears: 85 }, approved)
    expect(upperBound.fiveYear.horizonEndAgeYears).toBe(90)
    expect(upperBound.fiveYear.probability).toBe(upperBound.throughAge90.probability)

    const fractional = calculateBcratRisk(withHorizon({ ...p04Like, assessmentAgeYears: 49.5 }, 54.5), approved)
    expect(fractional.inputAgeYears).toBe(49.5)
    expect(fractional.horizonEndAgeYears).toBe(54.5)
    expect(fractional.probability).toBeGreaterThan(0)
  })

  it('integrates the age-50 relative-risk interaction at the interval boundary', () => {
    const approved = approvedArtificialBundle()
    for (const age of [49.5, 50.5]) {
      const input = withHorizon({ ...p04Like, assessmentAgeYears: age }, age + 5)
      const result = calculateBcratRisk(input, approved)
      expect(result.relativeRisk.fromAge50).toBeLessThan(result.relativeRisk.beforeAge50)
      expect(result.probability).toBeCloseTo(manualProbability(input, approved), 15)
    }
  })

  it('is deterministic and does not mutate its inputs or bundle', () => {
    const approved = approvedArtificialBundle()
    const input = withHorizon(p04Like, 55)
    const inputSnapshot = JSON.stringify(input)
    const bundleSnapshot = JSON.stringify(approved)
    const first = calculateBcratRisk(input, approved)
    const second = calculateBcratRisk(input, approved)
    expect(first).toEqual(second)
    expect(JSON.stringify(input)).toBe(inputSnapshot)
    expect(JSON.stringify(approved)).toBe(bundleSnapshot)
  })
})
