import { BCRAT_ONE_YEAR_AGE_COUNT } from './constants.ts'
import { fail } from './errors.ts'
import type {
  BcratGroupParameters,
  BcratRelativeRisk,
} from './types.ts'

/** Expand five-year population rates to one observation per age from 20 through 89. */
export function expandFiveYearRates(rates: readonly number[]): readonly number[] {
  const expanded: number[] = []
  for (let band = 0; band < BCRAT_ONE_YEAR_AGE_COUNT; band += 1) {
    expanded.push(rates[Math.floor(band / 5)]!)
  }
  return expanded
}

/**
 * Integrate incidence with competing mortality in one-year steps.
 *
 * The returned percentage is calculated at full precision and converted to a
 * probability only at the end, matching the reference output scale.
 */
export function integrateAbsoluteRisk(params: {
  readonly assessmentAgeYears: number
  readonly horizonEndAgeYears: number
  readonly groupParameters: BcratGroupParameters
  readonly relativeRisk: BcratRelativeRisk
}): { readonly probability: number; readonly rawPercentagePoints: number } {
  const { assessmentAgeYears, horizonEndAgeYears, groupParameters, relativeRisk } = params
  const lambda1 = expandFiveYearRates(groupParameters.incidenceByFiveYearBand)
  const lambda2 = expandFiveYearRates(groupParameters.mortalityByFiveYearBand)
  const under50Factor =
    groupParameters.oneMinusAttributableRisk[0] * relativeRisk.beforeAge50
  const from50Factor = groupParameters.oneMinusAttributableRisk[1] * relativeRisk.fromAge50

  const startIndex = Math.floor(assessmentAgeYears) - 20
  const intervalCount = Math.ceil(horizonEndAgeYears) - Math.floor(assessmentAgeYears)
  if (startIndex < 0 || startIndex + intervalCount > BCRAT_ONE_YEAR_AGE_COUNT) {
    fail('calculation.invalid', 'integration interval falls outside ages 20 through 89')
  }

  let cumulativeHazard = 0
  let riskSum = 0
  for (let step = 0; step < intervalCount; step += 1) {
    const index = startIndex + step
    const yearLength =
      intervalCount === 1
        ? horizonEndAgeYears - assessmentAgeYears
        : step === 0
          ? 1 - (assessmentAgeYears - Math.floor(assessmentAgeYears))
          : step === intervalCount - 1
            ? horizonEndAgeYears - Math.floor(horizonEndAgeYears) || 1
            : 1
    const ageAtStartOfYear = 20 + index
    const rrFactor = ageAtStartOfYear < 50 ? under50Factor : from50Factor
    const totalHazard = lambda1[index]! * rrFactor + lambda2[index]!
    if (!Number.isFinite(totalHazard) || totalHazard <= 0) {
      fail('calculation.invalid', `non-positive total hazard at age ${ageAtStartOfYear}`)
    }

    const contribution =
      ((rrFactor * lambda1[index]!) / totalHazard) *
      Math.exp(-cumulativeHazard) *
      (1 - Math.exp(-totalHazard * yearLength))
    riskSum += contribution
    cumulativeHazard += totalHazard * yearLength
  }

  const rawPercentagePoints = 100 * riskSum
  const probability = rawPercentagePoints / 100
  if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
    fail('calculation.outOfRange', 'absolute risk is outside probability bounds [0, 1]')
  }
  return { probability, rawPercentagePoints }
}

/** Supplied for diagnostics and parity reports; not used as a calculation shortcut. */
export function horizonEndAge(assessmentAgeYears: number, horizon: 'five_year' | 'through_age_90'): number {
  return horizon === 'through_age_90' ? 90 : Math.min(assessmentAgeYears + 5, 90)
}
