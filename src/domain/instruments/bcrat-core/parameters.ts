import { BCRAT_PARAMETER_SCHEMA_VERSION } from './types.ts'
import type {
  BcratCalculationOptions,
  BcratGroupParameters,
  BcratParameterBundle,
  BcratReferenceGroup,
} from './types.ts'
import { BCRAT_RATE_BAND_COUNT, BCRAT_REFERENCE_GROUPS } from './constants.ts'
import { fail } from './errors.ts'

const nonEmpty = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0

const finiteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

/** Check the bundle's provenance and approval before any numerical work. */
export function requireApprovedBundle(
  bundle: BcratParameterBundle,
  options: BcratCalculationOptions = {},
): void {
  if (bundle === null || typeof bundle !== 'object') {
    fail('parameter.missing', 'parameter bundle is missing')
  }
  if (bundle.schemaVersion !== BCRAT_PARAMETER_SCHEMA_VERSION) {
    fail(
      'parameter.invalid',
      `unsupported parameter schemaVersion: ${String(bundle.schemaVersion)}`,
    )
  }
  if (!nonEmpty(bundle.modelVersion) || !nonEmpty(bundle.parameterVersion)) {
    fail('parameter.invalid', 'modelVersion and parameterVersion must be supplied')
  }
  if (!nonEmpty(bundle.referenceVersion)) {
    fail('parameter.invalid', 'referenceVersion must be supplied')
  }
  if (
    bundle.source === undefined ||
    !nonEmpty(bundle.source.id) ||
    !nonEmpty(bundle.source.artifactSha256)
  ) {
    fail('parameter.missing', 'parameter source id and artifact sha256 must be supplied')
  }
  if (bundle.source.redistributionReview === 'pending') {
    fail('parameter.unapproved', 'parameter redistribution review is pending')
  }
  if (
    bundle.source.redistributionReview !== 'approved' &&
    bundle.source.redistributionReview !== 'not-required'
  ) {
    fail('parameter.invalid', 'parameter redistributionReview is invalid')
  }

  const state = bundle.approval?.state
  if (state === 'pending' || state === 'rejected' || state === undefined) {
    fail('parameter.unapproved', `parameter approval state is ${String(state)}`)
  }
  if (state !== 'approved' && state !== 'test-only') {
    fail('parameter.invalid', `unknown parameter approval state: ${String(state)}`)
  }
  if (state === 'test-only' && options.allowTestOnlyParameters !== true) {
    fail('parameter.testOnly', 'test-only parameter bundle rejected without explicit local opt-in')
  }
}

const requireRates = (values: readonly number[] | undefined, label: string): readonly number[] => {
  if (values === undefined || values.length !== BCRAT_RATE_BAND_COUNT) {
    fail('parameter.invalid', `${label} must contain ${BCRAT_RATE_BAND_COUNT} rates`)
  }
  for (let index = 0; index < values.length; index += 1) {
    const rate = values[index]
    if (!finiteNumber(rate) || rate < 0) {
      fail('parameter.invalid', `${label}[${index}] must be a finite, non-negative number`)
    }
  }
  return values
}

export function requireGroupParameters(
  bundle: BcratParameterBundle,
  group: BcratReferenceGroup,
): BcratGroupParameters {
  const params = bundle.groups?.[group]
  if (params === null || params === undefined) {
    fail('parameter.missing', `parameter bundle has no subgroup ${group}`)
  }
  requireRates(params.incidenceByFiveYearBand, `subgroup ${group} incidenceByFiveYearBand`)
  requireRates(params.mortalityByFiveYearBand, `subgroup ${group} mortalityByFiveYearBand`)

  const attributable = params.oneMinusAttributableRisk
  if (
    attributable === undefined ||
    attributable.length !== 2 ||
    attributable.some((value) => !finiteNumber(value) || value <= 0 || value > 1)
  ) {
    fail('parameter.invalid', `subgroup ${group} oneMinusAttributableRisk is invalid`)
  }

  const betas = params.relativeRiskBetas
  if (betas === undefined || betas.length !== 6 || betas.some((value) => !finiteNumber(value))) {
    fail('parameter.invalid', `subgroup ${group} relativeRiskBetas is invalid`)
  }
  return params
}

/** Validate every subgroup before a full parity run. */
export function requireAllGroupParameters(bundle: BcratParameterBundle): void {
  for (const group of BCRAT_REFERENCE_GROUPS) requireGroupParameters(bundle, group)
}
