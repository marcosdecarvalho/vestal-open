/**
 * Types for the WP-13A BCRAT numerical core.
 *
 * This module is deliberately independent of assessment presentation, routes,
 * reports and eligibility. A parameter bundle is injected from outside the
 * application tree; no incidence, mortality, attributable-risk or relative-risk
 * constant is embedded here. Unknown clinical answers remain explicit values,
 * and the caller must supply an exact age rather than an age band.
 */

export const BCRAT_CORE_VERSION = '0.1.0'
export const BCRAT_PARAMETER_SCHEMA_VERSION = 1 as const

/** Raw subgroup codes used by the pinned numerical reference domain. */
export type BcratReferenceGroup = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11

export type BcratReferencePopulation = 'US_SEER_CANCER_STATISTICS'

export type BcratAtypicalHyperplasia = 'absent' | 'present' | 'unknown'

export type BcratValue<T> =
  | { readonly kind: 'value'; readonly value: T }
  | { readonly kind: 'unknown' }

export interface BcratFirstLiveBirthValue {
  readonly kind: 'age'
  readonly ageYears: number
}

export interface BcratNulliparousValue {
  readonly kind: 'nulliparous'
}

export type BcratFirstLiveBirth =
  | BcratFirstLiveBirthValue
  | BcratNulliparousValue
  | { readonly kind: 'unknown' }

export interface BcratCalculationInput {
  /** Clinical applicability and reference population are explicit, never inferred from locale. */
  readonly referencePopulation: BcratReferencePopulation
  readonly referenceGroup: BcratReferenceGroup
  /** Exact assessment age in years; fractional values are preserved through calculation. */
  readonly assessmentAgeYears: number
  /** Explicit horizon endpoint in years. Five-year and through-90 endpoints are caller-owned. */
  readonly horizonEndAgeYears: number
  readonly ageAtMenarche: BcratValue<number>
  readonly ageAtFirstLiveBirth: BcratFirstLiveBirth
  readonly biopsyCount: BcratValue<number>
  readonly atypicalHyperplasia: BcratAtypicalHyperplasia
  /** Affected mother, sisters and daughters only, as specified by NCI. */
  readonly firstDegreeBreastCancerCount: BcratValue<number>
}

export type BcratParameterApprovalState = 'approved' | 'pending' | 'rejected' | 'test-only'

export interface BcratGroupParameters {
  /** Population incidence for one-year ages 20–89, supplied as five-year rates repeated per year. */
  readonly incidenceByFiveYearBand: readonly number[]
  /** Competing mortality for one-year ages 20–89, in the same band layout. */
  readonly mortalityByFiveYearBand: readonly number[]
  /** Ordered [under 50, 50 and older] one-minus-attributable-risk factors. */
  readonly oneMinusAttributableRisk: readonly [number, number]
  /** Ordered ln-relative-risk coefficients: biopsy, menarche, first birth, relatives, age-50 biopsy interaction, birth×relatives interaction. */
  readonly relativeRiskBetas: readonly [number, number, number, number, number, number]
}

export interface BcratParameterBundle {
  readonly schemaVersion: typeof BCRAT_PARAMETER_SCHEMA_VERSION
  readonly modelVersion: string
  readonly parameterVersion: string
  readonly referenceVersion: string
  readonly source: {
    readonly id: string
    readonly artifactSha256: string
    readonly redistributionReview: 'approved' | 'pending' | 'not-required'
  }
  readonly approval: {
    readonly state: BcratParameterApprovalState
    readonly approvedBy?: string
    readonly note?: string
  }
  readonly groups: Readonly<Record<BcratReferenceGroup, BcratGroupParameters>>
}

export interface BcratCalculationOptions {
  /**
   * Explicit local-only escape hatch for clearly artificial test bundles.
   * Production code paths must never set this.
   */
  readonly allowTestOnlyParameters?: boolean
}

export type BcratCharRace =
  | 'Wh'
  | 'AA'
  | 'HU'
  | 'NA'
  | 'HF'
  | 'Ch'
  | 'Ja'
  | 'Fi'
  | 'Hw'
  | 'oP'
  | 'oA'

export interface BcratRecoding {
  readonly referenceGroup: BcratReferenceGroup
  readonly charRace: BcratCharRace
  readonly biopsyCategory: 0 | 1 | 2
  readonly menarcheCategory: 0 | 1 | 2
  readonly firstBirthCategory: 0 | 1 | 2 | 3
  readonly relativeCategory: 0 | 1 | 2
  readonly hyperplasiaMultiplier: number
  readonly patternNumber: number
  /** Explicit raw codes retained so the caller can see what was recoded. */
  readonly rawCodes: {
    readonly ageYears: number
    readonly horizonEndAgeYears: number
    readonly race: BcratReferenceGroup
    readonly biopsyCount: number
    readonly atypicalHyperplasia: number
    readonly ageAtMenarche: number
    readonly ageAtFirstLiveBirth: number
    readonly firstDegreeRelatives: number
  }
}

export interface BcratRelativeRisk {
  /** Relative risk applied to ages below 50. */
  readonly beforeAge50: number
  /** Relative risk applied to ages 50 and older. */
  readonly fromAge50: number
  readonly patternNumber: number
}

export interface BcratRiskResult {
  readonly engineVersion: typeof BCRAT_CORE_VERSION
  readonly modelVersion: string
  readonly parameterVersion: string
  readonly referenceVersion: string
  readonly referenceGroup: BcratReferenceGroup
  readonly inputAgeYears: number
  readonly horizonEndAgeYears: number
  /** Probability in [0, 1]. Full precision is retained; display rounding is outside the core. */
  readonly probability: number
  readonly rawPercentagePoints: number
  readonly units: 'probability_0_to_1'
  readonly recoding: BcratRecoding
  readonly relativeRisk: BcratRelativeRisk
}

export interface BcratHorizonResults {
  readonly fiveYear: BcratRiskResult
  readonly throughAge90: BcratRiskResult
}
