import {
  BCRAT_PARAMETER_SCHEMA_VERSION,
  BCRAT_REFERENCE_GROUPS,
  BCRAT_REFERENCE_VERSION,
} from '../../src/domain/instruments/bcrat-core/index.ts'
import type {
  BcratGroupParameters,
  BcratParameterApprovalState,
  BcratParameterBundle,
  BcratReferenceGroup,
} from '../../src/domain/instruments/bcrat-core/index.ts'

/**
 * Clearly artificial parameters for local unit tests only.
 * These numbers are not derived from any scientific source and must never be
 * used for clinical output or real reference parity.
 */
export function artificialGroupParameters(group: BcratReferenceGroup): BcratGroupParameters {
  const groupOffset = group / 1_000_000
  return {
    incidenceByFiveYearBand: Array.from(
      { length: 14 },
      (_, band) => 0.0001 + band * 0.00001 + groupOffset,
    ),
    mortalityByFiveYearBand: Array.from(
      { length: 14 },
      (_, band) => 0.0002 + band * 0.00002 + 2 * groupOffset,
    ),
    oneMinusAttributableRisk: [0.5, 0.6],
    relativeRiskBetas: [0.1, 0.02, 0.03, 0.04, -0.01, -0.005],
  }
}

export function artificialParameterBundle(
  approvalState: BcratParameterApprovalState = 'test-only',
): BcratParameterBundle {
  return {
    schemaVersion: BCRAT_PARAMETER_SCHEMA_VERSION,
    modelVersion: 'artificial-model-0.0.0',
    parameterVersion: 'artificial-parameters-0.0.0',
    referenceVersion: BCRAT_REFERENCE_VERSION,
    source: {
      id: 'synthetic-artificial-not-clinical',
      artifactSha256: 'test-only-placeholder-not-a-source-artifact',
      redistributionReview: 'not-required',
    },
    approval: {
      state: approvalState,
      note: 'Clearly artificial unit-test parameters; never use for clinical output.',
    },
    groups: Object.fromEntries(
      BCRAT_REFERENCE_GROUPS.map((group) => [group, artificialGroupParameters(group)]),
    ) as BcratParameterBundle['groups'],
  }
}

export function approvedArtificialBundle(): BcratParameterBundle {
  return {
    ...artificialParameterBundle('approved'),
    approval: {
      state: 'approved',
      note: 'Local test approval only; values remain clearly artificial.',
      approvedBy: 'wp13a-unit-test',
    },
  }
}
