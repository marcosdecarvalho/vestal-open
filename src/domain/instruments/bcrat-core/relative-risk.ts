import type {
  BcratGroupParameters,
  BcratRecoding,
  BcratRelativeRisk,
} from './types.ts'

/**
 * Linear-predictor relative risk for the two age intervals.
 *
 * Coefficients are injected through the approved parameter bundle. The age-50
 * biopsy interaction and the first-birth × relatives interaction follow the
 * documented recoding trace category layout.
 */
export function calculateRelativeRisk(
  recoding: BcratRecoding,
  params: BcratGroupParameters,
): BcratRelativeRisk {
  const [
    biopsyBeta,
    menarcheBeta,
    firstBirthBeta,
    relativesBeta,
    age50BiopsyBeta,
    birthRelativesBeta,
  ] = params.relativeRiskBetas

  const linearPredictor =
    recoding.biopsyCategory * biopsyBeta +
    recoding.menarcheCategory * menarcheBeta +
    recoding.firstBirthCategory * firstBirthBeta +
    recoding.relativeCategory * relativesBeta +
    recoding.firstBirthCategory * recoding.relativeCategory * birthRelativesBeta +
    Math.log(recoding.hyperplasiaMultiplier)

  const fromAge50 = linearPredictor + recoding.biopsyCategory * age50BiopsyBeta

  return {
    beforeAge50: Math.exp(linearPredictor),
    fromAge50: Math.exp(fromAge50),
    patternNumber: recoding.patternNumber,
  }
}
