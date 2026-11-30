/**
 * Server-only BCRAT evaluation.
 *
 * Parameters are injected by the host, never read from a request, query,
 * draft, persisted assessment or self-declared approval field. With no
 * injected bundle the evaluator is unavailable and records only mapping status;
 * no probability is produced or formatted anywhere in this module.
 *
 * ADR-008 remains the release gate: report and clinician wire types never
 * expose a probability, and this service keeps full-precision results only in
 * the authoritative derived-run payload for qualified private verification.
 */

import {
  BCRAT_CORE_VERSION,
  BCRAT_REFERENCE_VERSION,
  BcratCoreError,
  calculateBcratHorizons,
} from '../../domain/instruments/bcrat-core'
import type {
  BcratParameterBundle,
  BcratReferencePopulation,
} from '../../domain/instruments/bcrat-core'
import {
  BCRAT_INSTRUMENT,
  BCRAT_MAPPING_VERSION,
  mapAssessmentToBcrat,
} from '../../domain/instruments'
import {
  runFreshness,
  type Assessment,
  type DerivedRun,
  type RunFreshness,
} from '../../domain/assessment'

/** Host-supplied dependency. There is deliberately no request-side producer. */
export interface BcratServerDependencies {
  readonly bundle?: BcratParameterBundle
  /** Test-only opt-in. Never set from a request, config file or client draft. */
  readonly allowTestOnlyParameters?: boolean
}

export const UNAVAILABLE_BCRAT_DEPENDENCIES: BcratServerDependencies = {}

export interface BcratHorizonPayload {
  readonly probability: number
  readonly rawPercentagePoints: number
  readonly horizonEndAgeYears: number
  readonly recodingPatternNumber: number
}

export interface BcratRunPayload {
  readonly status: string
  readonly reasonCodes: readonly string[]
  readonly mappingVersion: string
  readonly engineVersion: string
  readonly modelVersion: string | undefined
  readonly parameterVersion: string | undefined
  readonly referenceVersion: string | undefined
  readonly referencePopulation: BcratReferencePopulation | undefined
  readonly referenceGroup: number | undefined
  readonly exactAgeYears: number | undefined
  readonly parameterSourceId: string | undefined
  readonly parameterSha256: string | undefined
  readonly redistributionReview: string | undefined
  readonly horizons:
    | { readonly fiveYear: BcratHorizonPayload; readonly throughAge90: BcratHorizonPayload }
    | undefined
}

function horizonPayload(result: {
  readonly probability: number
  readonly rawPercentagePoints: number
  readonly horizonEndAgeYears: number
  readonly recoding: { readonly patternNumber: number }
}): BcratHorizonPayload {
  return {
    probability: result.probability,
    rawPercentagePoints: result.rawPercentagePoints,
    horizonEndAgeYears: result.horizonEndAgeYears,
    recodingPatternNumber: result.recoding.patternNumber,
  }
}

/** Evaluate one authoritative revision. Full-precision values stay server-side. */
export function evaluateBcrat(
  assessment: Assessment,
  dependencies: BcratServerDependencies = UNAVAILABLE_BCRAT_DEPENDENCIES,
): BcratRunPayload {
  const mapped = mapAssessmentToBcrat(assessment)
  const base: BcratRunPayload = {
    status: mapped.status,
    reasonCodes: [...mapped.reasonCodes],
    mappingVersion: BCRAT_MAPPING_VERSION,
    engineVersion: BCRAT_CORE_VERSION,
    modelVersion: undefined,
    parameterVersion: undefined,
    referenceVersion: undefined,
    referencePopulation: mapped.input?.referencePopulation,
    referenceGroup: mapped.referenceGroup,
    exactAgeYears: mapped.exactAgeYears,
    parameterSourceId: undefined,
    parameterSha256: undefined,
    redistributionReview: undefined,
    horizons: undefined,
  }
  if (mapped.status !== 'eligible' || mapped.input === undefined) return base

  const bundle = dependencies.bundle
  if (bundle === undefined) {
    return { ...base, reasonCodes: [...base.reasonCodes, 'parameters.unavailable'] }
  }
  if (bundle.referenceVersion !== BCRAT_REFERENCE_VERSION) {
    return { ...base, reasonCodes: [...base.reasonCodes, 'parameters.referenceVersionMismatch'] }
  }

  try {
    const horizons = calculateBcratHorizons(mapped.input, bundle, {
      allowTestOnlyParameters: dependencies.allowTestOnlyParameters === true,
    })
    return {
      ...base,
      modelVersion: horizons.fiveYear.modelVersion,
      parameterVersion: horizons.fiveYear.parameterVersion,
      referenceVersion: horizons.fiveYear.referenceVersion,
      parameterSourceId: bundle.source.id,
      parameterSha256: bundle.source.artifactSha256,
      redistributionReview: bundle.source.redistributionReview,
      horizons: {
        fiveYear: horizonPayload(horizons.fiveYear),
        throughAge90: horizonPayload(horizons.throughAge90),
      },
    }
  } catch (error: unknown) {
    const code = error instanceof BcratCoreError ? error.code : 'calculation.failed'
    return { ...base, reasonCodes: [...base.reasonCodes, `parameters.${code}`] }
  }
}

export function latestBcratRun(assessment: Assessment): DerivedRun | undefined {
  return Object.values(assessment.derivedRuns)
    .filter((run) => run.instrument === BCRAT_INSTRUMENT)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))[0]
}

export interface BcratReportState {
  readonly available: false
  readonly state: RunFreshness | 'not_recorded'
  readonly status: string
  readonly reasonCodes: readonly string[]
  readonly stateCode: 'report.bcratUnavailable'
  readonly instrument: string | undefined
  readonly version: string | undefined
  readonly inputIdentity: string | undefined
  readonly runId: string | undefined
  readonly createdAt: string | undefined
  readonly referenceGroup: number | undefined
  readonly modelVersion: string | undefined
  readonly parameterVersion: string | undefined
  readonly referenceVersion: string | undefined
}

/**
 * Number-free report projection. Even a qualified run exposes only status,
 * provenance and versions here; probability values are never formatted.
 */
export function bcratReportStateOf(assessment: Assessment): BcratReportState {
  const run = latestBcratRun(assessment)
  const payload = (run?.payload ?? {}) as Partial<BcratRunPayload>
  return {
    available: false,
    state: run === undefined ? 'not_recorded' : runFreshness(run, assessment),
    status: payload.status ?? 'unmapped',
    reasonCodes: [...(payload.reasonCodes ?? [])],
    stateCode: 'report.bcratUnavailable',
    instrument: run?.instrument,
    version: run?.version,
    inputIdentity: run?.inputIdentity,
    runId: run?.id,
    createdAt: run?.createdAt,
    referenceGroup: payload.referenceGroup,
    modelVersion: payload.modelVersion,
    parameterVersion: payload.parameterVersion,
    referenceVersion: payload.referenceVersion,
  }
}

/** Mapping status used by the case summary; never derived from locale or age band alone. */
export function bcratStatusOf(assessment: Assessment): {
  readonly status: string
  readonly reasonCodes: readonly string[]
  readonly state: 'not_applicable' | 'eligible_unverified' | 'not_eligible'
} {
  const mapped = mapAssessmentToBcrat(assessment)
  const state =
    mapped.status === 'ineligible'
      ? 'not_eligible'
      : mapped.status === 'eligible'
        ? 'eligible_unverified'
        : 'not_applicable'
  return { status: mapped.status, reasonCodes: mapped.reasonCodes, state }
}
