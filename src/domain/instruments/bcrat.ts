/**
 * BCRAT eligibility screening — deliberately separate from calculation.
 *
 * The public NCI calculator applies to women aged 35–85 who do not have the
 * excluded clinical contexts documented on its limitations page. The pinned
 * R reference accepts a wider numerical domain, but that is not clinical
 * applicability. This module only classifies eligibility; it never computes,
 * stores or formats a probability. No engine here has passed provenance,
 * licensing and reference-parity review, so every clinically eligible case
 * ends in the explicit `engine-unverified` state.
 *
 * Published eligibility rules are independently authored here. No source code,
 * constant table or fixture from the NCI/DCEG or CRAN distributions is copied.
 */

import type { ModelReferencePopulation, TriState } from '../assessment'

/** Raw subgroup codes documented by the pinned BCRA reference distribution. */
export const BCRAT_REFERENCE_GROUPS = {
  1: 'non-hispanic-white-seer-1983-1987',
  2: 'african-american-care',
  3: 'us-born-hispanic-sfbcs',
  4: 'other-or-unknown-us',
  5: 'foreign-born-hispanic-sfbcs',
  6: 'chinese-seer18',
  7: 'japanese-seer18',
  8: 'filipino-seer18',
  9: 'hawaiian-seer18',
  10: 'other-pacific-islander-seer18',
  11: 'other-asian-seer18',
} as const

export type BcratReferenceGroup = keyof typeof BCRAT_REFERENCE_GROUPS

export type BcratEligibilityStatus =
  | 'incomplete'
  | 'ineligible'
  | 'unsupported-population'
  | 'engine-unverified'

export interface BcratEligibilityInput {
  readonly ageYears?: number
  /** Reference population declared by the assessment, never the interface locale. */
  readonly referencePopulation?: ModelReferencePopulation
  /** Explicit US reference subgroup; Vestal's pedigree does not infer race or ethnicity. */
  readonly referenceGroup?: BcratReferenceGroup
  readonly priorInvasiveBreastCancer?: TriState
  readonly dcisOrLcis?: TriState
  readonly chestRadiationForHodgkin?: TriState
  readonly brca1OrBrca2Mutation?: TriState
  readonly rareBreastCancerSyndrome?: TriState
}

export interface BcratEligibility {
  readonly status: BcratEligibilityStatus
  readonly reasonCodes: readonly string[]
  readonly referenceGroup: BcratReferenceGroup | undefined
  readonly engine: { readonly available: false; readonly reasonCode: 'engine-unverified' }
  readonly absoluteRisk: { readonly available: false; readonly reasonCode: 'bcrat.unavailable' }
}

const EXCLUSION_FIELDS = [
  'priorInvasiveBreastCancer',
  'dcisOrLcis',
  'chestRadiationForHodgkin',
  'brca1OrBrca2Mutation',
  'rareBreastCancerSyndrome',
] as const

/** Public calculator applicability, distinct from the R package's numeric domain. */
export const BCRAT_PUBLIC_AGE_MIN = 35
export const BCRAT_PUBLIC_AGE_MAX = 85

/**
 * Classify an explicitly supplied synthetic profile. Unknown clinical context
 * is never treated as a negative answer, and a numeric R-domain input outside
 * the public applicability range is reported as ineligible rather than being
 * silently projected.
 */
export function evaluateBcratEligibility(input: BcratEligibilityInput): BcratEligibility {
  const unavailable = {
    engine: { available: false as const, reasonCode: 'engine-unverified' as const },
    absoluteRisk: { available: false as const, reasonCode: 'bcrat.unavailable' as const },
  }
  const finish = (
    status: BcratEligibilityStatus,
    reasonCodes: readonly string[],
    referenceGroup?: BcratReferenceGroup,
  ): BcratEligibility => ({
    status,
    reasonCodes,
    referenceGroup,
    ...unavailable,
  })

  if (input.referencePopulation === undefined || input.referencePopulation === 'UNSPECIFIED') {
    return finish('unsupported-population', ['population.referenceUnspecified'])
  }
  if (input.referenceGroup === undefined || !(input.referenceGroup in BCRAT_REFERENCE_GROUPS)) {
    return finish('unsupported-population', ['population.groupUnmapped'])
  }
  const referenceGroup = input.referenceGroup

  const unknownExclusions = EXCLUSION_FIELDS.filter((field) => input[field] === undefined || input[field] === 'unknown')
  if (unknownExclusions.length > 0) {
    return finish(
      'incomplete',
      unknownExclusions.map((field) => `context.${field}.unknown`),
      referenceGroup,
    )
  }
  const excluded = EXCLUSION_FIELDS.filter((field) => input[field] === true)
  if (excluded.length > 0) {
    return finish('ineligible', excluded.map((field) => `context.${field}.excluded`), referenceGroup)
  }

  const age = input.ageYears
  if (age === undefined || !Number.isFinite(age)) {
    return finish('incomplete', ['context.ageMissing'], referenceGroup)
  }
  if (age < BCRAT_PUBLIC_AGE_MIN || age > BCRAT_PUBLIC_AGE_MAX) {
    return finish('ineligible', ['context.ageOutsidePublicApplicability'], referenceGroup)
  }

  return finish('engine-unverified', ['engine.provenanceAndParityPending'], referenceGroup)
}
