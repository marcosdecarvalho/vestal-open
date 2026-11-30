import { horizonEndAge, integrateAbsoluteRisk } from './absolute-risk.ts'
import { BCRAT_CORE_VERSION } from './types.ts'
import type {
  BcratCalculationInput,
  BcratCalculationOptions,
  BcratHorizonResults,
  BcratParameterBundle,
  BcratRiskResult,
} from './types.ts'
import { requireApprovedBundle, requireGroupParameters } from './parameters.ts'
import { recodeBcratInput } from './recoding.ts'
import { calculateRelativeRisk } from './relative-risk.ts'

/** Calculate one explicitly supplied horizon. */
export function calculateBcratRisk(
  input: BcratCalculationInput,
  bundle: BcratParameterBundle,
  options: BcratCalculationOptions = {},
): BcratRiskResult {
  requireApprovedBundle(bundle, options)
  const groupParameters = requireGroupParameters(bundle, input.referenceGroup)
  const recoding = recodeBcratInput(input)
  const relativeRisk = calculateRelativeRisk(recoding, groupParameters)
  const { probability, rawPercentagePoints } = integrateAbsoluteRisk({
    assessmentAgeYears: input.assessmentAgeYears,
    horizonEndAgeYears: input.horizonEndAgeYears,
    groupParameters,
    relativeRisk,
  })

  return {
    engineVersion: BCRAT_CORE_VERSION,
    modelVersion: bundle.modelVersion,
    parameterVersion: bundle.parameterVersion,
    referenceVersion: bundle.referenceVersion,
    referenceGroup: input.referenceGroup,
    inputAgeYears: input.assessmentAgeYears,
    horizonEndAgeYears: input.horizonEndAgeYears,
    probability,
    rawPercentagePoints,
    units: 'probability_0_to_1',
    recoding,
    relativeRisk,
  }
}

/** Calculate both reference horizons from one typed profile. */
export function calculateBcratHorizons(
  input: Omit<BcratCalculationInput, 'horizonEndAgeYears'>,
  bundle: BcratParameterBundle,
  options: BcratCalculationOptions = {},
): BcratHorizonResults {
  const withHorizon = (horizon: 'five_year' | 'through_age_90'): BcratRiskResult =>
    calculateBcratRisk(
      { ...input, horizonEndAgeYears: horizonEndAge(input.assessmentAgeYears, horizon) },
      bundle,
      options,
    )
  return {
    fiveYear: withHorizon('five_year'),
    throughAge90: withHorizon('through_age_90'),
  }
}
