import {
  BCRAT_CHAR_RACE,
  BCRAT_REFERENCE_GROUPS,
  BCRAT_REFERENCE_VERSION,
} from './constants.ts'
import { calculateBcratRisk } from './calculation.ts'
import { requireAllGroupParameters, requireApprovedBundle, requireGroupParameters } from './parameters.ts'
import { recodeBcratInput } from './recoding.ts'
import { calculateRelativeRisk } from './relative-risk.ts'
import type {
  BcratCalculationInput,
  BcratCalculationOptions,
  BcratParameterBundle,
  BcratReferenceGroup,
  BcratValue,
} from './types.ts'
import { horizonEndAge } from './absolute-risk.ts'

export type BcratHorizon = 'five_year' | 'through_age_90'
export const BCRAT_HORIZONS: readonly BcratHorizon[] = ['five_year', 'through_age_90']
export const DEFAULT_PARITY_TOLERANCE = 1e-6
export const EXPECTED_PROFILE_COUNT = 33
export const EXPECTED_OUTPUT_COUNT = EXPECTED_PROFILE_COUNT * 2
/** R-domain numerical probes retained as evidence, not clinical applicability examples. */
export const BCRAT_BOUNDARY_PROFILE_IDS: readonly string[] = ['D01', 'D02', 'D03']

export type BcratParityFixtureErrorCode =
  | 'fixture.empty'
  | 'fixture.header'
  | 'fixture.row'
  | 'fixture.duplicate'
  | 'fixture.value'
  | 'fixture.count'
  | 'fixture.reference'

export class BcratParityFixtureError extends Error {
  readonly code: BcratParityFixtureErrorCode

  constructor(code: BcratParityFixtureErrorCode, message: string) {
    super(message)
    this.name = 'BcratParityFixtureError'
    this.code = code
  }
}

export interface BcratProfileFixture {
  readonly profileId: string
  readonly assessmentAgeYears: number
  readonly referenceGroup: BcratReferenceGroup
  readonly biopsyCount: number
  readonly atypicalHyperplasia: number
  readonly ageAtMenarche: number
  readonly ageAtFirstLiveBirth: number
  readonly firstDegreeRelatives: number
  readonly coverageNote: string
}

export interface BcratOutputFixture {
  readonly profileId: string
  readonly horizon: BcratHorizon
  readonly assessmentAgeYears: number
  readonly horizonEndAgeYears: number
  readonly rawPercentagePoints: number
  readonly probability: number
  readonly referenceVersion: string
}

export interface BcratRecodingFixture {
  readonly profileId: string
  readonly assessmentAgeYears: number
  readonly referenceGroup: BcratReferenceGroup
  readonly errorIndicator: number
  readonly biopsyCategory: number
  readonly menarcheCategory: number
  readonly firstBirthCategory: number
  readonly relativeCategory: number
  readonly hyperplasiaMultiplier: number
  readonly charRace: string
  readonly beforeAge50RelativeRisk: number
  readonly fromAge50RelativeRisk: number
  readonly patternNumber: number
}

export interface BcratParityFixtures {
  readonly profiles: readonly BcratProfileFixture[]
  readonly outputs: readonly BcratOutputFixture[]
  readonly recoding: readonly BcratRecodingFixture[]
}

export interface BcratParityMismatch {
  readonly kind: 'probability' | 'recoding'
  readonly profileId: string
  readonly horizon?: BcratHorizon
  readonly field: string
  readonly expected: number | string
  readonly actual: number | string
  readonly absoluteError?: number
}

export interface BcratParityReport {
  readonly ok: boolean
  readonly profileCount: number
  readonly outputCount: number
  readonly comparedCount: number
  readonly tolerance: number
  readonly worstAbsoluteProbabilityError: number
  readonly probabilityMismatches: readonly BcratParityMismatch[]
  readonly recodingMismatches: readonly BcratParityMismatch[]
  readonly boundaryProfileIds: readonly string[]
  readonly referenceVersion: string
  readonly modelVersion: string
  readonly parameterVersion: string
}

export interface ParseParityFixturesOptions {
  readonly expectedProfiles?: number
}

export interface VerifyParityOptions extends BcratCalculationOptions {
  readonly tolerance?: number
}

function fail(code: BcratParityFixtureErrorCode, message: string): never {
  throw new BcratParityFixtureError(code, message)
}

const parseDelimited = (
  text: string,
  delimiter: string,
  expectedHeaders: readonly string[],
  label: string,
): Record<string, string>[] => {
  const trimmed = text.trim()
  if (trimmed.length === 0) fail('fixture.empty', `${label} is empty`)
  const lines = trimmed.split(/\r?\n/)
  const headers = lines[0]!.split(delimiter)
  if (
    headers.length !== expectedHeaders.length ||
    headers.some((header, index) => header !== expectedHeaders[index]) ||
    new Set(headers).size !== headers.length
  ) {
    fail('fixture.header', `${label} header does not match the expected columns`)
  }
  return lines.slice(1).map((line, index) => {
    const cells = line.split(delimiter)
    if (cells.length !== headers.length) {
      fail('fixture.row', `${label} row ${index + 2} has ${cells.length} cells; expected ${headers.length}`)
    }
    return Object.fromEntries(headers.map((header, column) => [header, cells[column]!]))
  })
}

const field = (row: Record<string, string>, name: string, label: string): string => {
  const value = row[name]
  if (value === undefined || value.length === 0) {
    fail('fixture.value', `${label} is missing ${name}`)
  }
  return value
}

const finite = (raw: string, label: string): number => {
  const value = Number(raw)
  if (!Number.isFinite(value)) fail('fixture.value', `${label} must be finite; got ${raw}`)
  return value
}

const integer = (raw: string, label: string): number => {
  const value = finite(raw, label)
  if (!Number.isInteger(value)) fail('fixture.value', `${label} must be an integer; got ${raw}`)
  return value
}

const inRange = (value: number, min: number, max: number, label: string): number => {
  if (value < min || value > max) fail('fixture.value', `${label} is outside [${min}, ${max}]`)
  return value
}

const assertUnique = (seen: Set<string>, key: string, label: string): void => {
  if (seen.has(key)) fail('fixture.duplicate', `duplicate ${label}: ${key}`)
  seen.add(key)
}

const PROFILE_HEADERS = [
  'profile_id', 'T1', 'Race', 'N_Biop', 'HypPlas', 'AgeMen', 'Age1st', 'N_Rels', 'coverage_note',
] as const
const OUTPUT_HEADERS = [
  'profile_id', 'horizon', 'T1', 'T2', 'raw_percent', 'raw_units', 'probability',
  'units', 'reference_version', 'error_code',
] as const
const RECODING_HEADERS = [
  'profile_id', 'T1', 'Race', 'Error_Ind', 'NB_Cat', 'AM_Cat', 'AF_Cat', 'NR_Cat',
  'R_Hyp', 'CharRace', 'RR_Star1', 'RR_Star2', 'PatternNumber',
] as const

export function parseBcratProfiles(
  text: string,
  expectedProfiles: number = EXPECTED_PROFILE_COUNT,
): readonly BcratProfileFixture[] {
  const rows = parseDelimited(text, '\t', PROFILE_HEADERS, 'profiles.tsv')
  if (rows.length !== expectedProfiles) {
    fail('fixture.count', `expected ${expectedProfiles} profiles; found ${rows.length}`)
  }
  const ids = new Set<string>()
  return rows.map((row, index) => {
    const profileId = field(row, 'profile_id', `profiles row ${index + 2} profile_id`)
    assertUnique(ids, profileId, 'profile_id')
    const group = integer(field(row, 'Race', `${profileId} Race`), `${profileId} Race`)
    if (!BCRAT_REFERENCE_GROUPS.includes(group as BcratReferenceGroup)) {
      fail('fixture.value', `${profileId} Race is not a documented subgroup`)
    }
    const assessmentAgeYears = integer(field(row, 'T1', `${profileId} T1`), `${profileId} T1`)
    if (assessmentAgeYears < 20 || assessmentAgeYears >= 90) {
      fail('fixture.value', `${profileId} T1 is outside the reference numeric domain`)
    }
    return {
      profileId,
      assessmentAgeYears,
      referenceGroup: group as BcratReferenceGroup,
      biopsyCount: inRange(
        integer(field(row, 'N_Biop', `${profileId} N_Biop`), `${profileId} N_Biop`),
        0,
        99,
        `${profileId} N_Biop`,
      ),
      atypicalHyperplasia: inRange(
        integer(field(row, 'HypPlas', `${profileId} HypPlas`), `${profileId} HypPlas`),
        0,
        99,
        `${profileId} HypPlas`,
      ),
      ageAtMenarche: inRange(
        integer(field(row, 'AgeMen', `${profileId} AgeMen`), `${profileId} AgeMen`),
        1,
        99,
        `${profileId} AgeMen`,
      ),
      ageAtFirstLiveBirth: inRange(
        integer(field(row, 'Age1st', `${profileId} Age1st`), `${profileId} Age1st`),
        1,
        99,
        `${profileId} Age1st`,
      ),
      firstDegreeRelatives: inRange(
        integer(field(row, 'N_Rels', `${profileId} N_Rels`), `${profileId} N_Rels`),
        0,
        99,
        `${profileId} N_Rels`,
      ),
      coverageNote: field(row, 'coverage_note', `${profileId} coverage_note`),
    }
  })
}

export function parseBcratOutputs(
  text: string,
  profiles: readonly BcratProfileFixture[],
  expectedOutputs: number = profiles.length * 2,
): readonly BcratOutputFixture[] {
  const profileById = new Map(profiles.map((profile) => [profile.profileId, profile]))
  const rows = parseDelimited(text, ',', OUTPUT_HEADERS, 'reference-output.csv')
  if (rows.length !== expectedOutputs) {
    fail('fixture.count', `expected ${expectedOutputs} outputs; found ${rows.length}`)
  }
  const seen = new Set<string>()
  return rows.map((row, index) => {
    const label = `reference-output row ${index + 2}`
    const profileId = field(row, 'profile_id', `${label} profile_id`)
    const profile = profileById.get(profileId)
    if (profile === undefined) fail('fixture.reference', `${label} references unknown profile ${profileId}`)
    const rawHorizon = field(row, 'horizon', `${label} horizon`)
    if (!BCRAT_HORIZONS.includes(rawHorizon as BcratHorizon)) {
      fail('fixture.value', `${label} has invalid horizon ${rawHorizon}`)
    }
    const horizon = rawHorizon as BcratHorizon
    assertUnique(seen, `${profileId}:${horizon}`, 'profile/horizon output')
    const assessmentAgeYears = finite(field(row, 'T1', `${label} T1`), `${label} T1`)
    const horizonEndAgeYears = finite(field(row, 'T2', `${label} T2`), `${label} T2`)
    if (assessmentAgeYears !== profile.assessmentAgeYears) {
      fail('fixture.reference', `${label} T1 disagrees with profile ${profileId}`)
    }
    if (horizonEndAgeYears !== horizonEndAge(assessmentAgeYears, horizon)) {
      fail('fixture.reference', `${label} T2 disagrees with horizon ${horizon}`)
    }
    if (field(row, 'raw_units', `${label} raw_units`) !== 'percentage_points_0_to_100') {
      fail('fixture.reference', `${label} has invalid raw_units`)
    }
    if (field(row, 'units', `${label} units`) !== 'probability_0_to_1') {
      fail('fixture.reference', `${label} has invalid units`)
    }
    if (field(row, 'error_code', `${label} error_code`) !== 'OK') {
      fail('fixture.reference', `${label} is not an OK reference row`)
    }
    const referenceVersion = field(row, 'reference_version', `${label} reference_version`)
    if (referenceVersion !== BCRAT_REFERENCE_VERSION) {
      fail('fixture.reference', `${label} has reference_version ${referenceVersion}`)
    }
    const rawPercentagePoints = finite(field(row, 'raw_percent', `${label} raw_percent`), `${label} raw_percent`)
    const probability = finite(field(row, 'probability', `${label} probability`), `${label} probability`)
    if (rawPercentagePoints < 0 || rawPercentagePoints > 100 || probability < 0 || probability > 1) {
      fail('fixture.value', `${label} probability is outside [0, 1]`)
    }
    if (Math.abs(rawPercentagePoints / 100 - probability) > 1e-12) {
      fail('fixture.reference', `${label} probability disagrees with raw_percent`)
    }
    return {
      profileId,
      horizon,
      assessmentAgeYears,
      horizonEndAgeYears,
      rawPercentagePoints,
      probability,
      referenceVersion,
    }
  })
}

export function parseBcratRecoding(
  text: string,
  profiles: readonly BcratProfileFixture[],
  expectedRows: number = profiles.length,
): readonly BcratRecodingFixture[] {
  const profileById = new Map(profiles.map((profile) => [profile.profileId, profile]))
  const rows = parseDelimited(text, ',', RECODING_HEADERS, 'reference-recoding.csv')
  if (rows.length !== expectedRows) {
    fail('fixture.count', `expected ${expectedRows} recoding rows; found ${rows.length}`)
  }
  const seen = new Set<string>()
  return rows.map((row, index) => {
    const label = `reference-recoding row ${index + 2}`
    const profileId = field(row, 'profile_id', `${label} profile_id`)
    const profile = profileById.get(profileId)
    if (profile === undefined) fail('fixture.reference', `${label} references unknown profile ${profileId}`)
    assertUnique(seen, profileId, 'recoding profile_id')
    const assessmentAgeYears = finite(field(row, 'T1', `${label} T1`), `${label} T1`)
    const referenceGroup = integer(field(row, 'Race', `${label} Race`), `${label} Race`)
    if (
      assessmentAgeYears !== profile.assessmentAgeYears ||
      referenceGroup !== profile.referenceGroup
    ) {
      fail('fixture.reference', `${label} disagrees with profile ${profileId}`)
    }
    if (field(row, 'Error_Ind', `${label} Error_Ind`) !== '0') {
      fail('fixture.reference', `${label} has a reference error`)
    }
    const charRace = field(row, 'CharRace', `${label} CharRace`)
    if (charRace !== BCRAT_CHAR_RACE[profile.referenceGroup]) {
      fail('fixture.reference', `${label} CharRace disagrees with subgroup ${referenceGroup}`)
    }
    const patternNumber = integer(field(row, 'PatternNumber', `${label} PatternNumber`), `${label} PatternNumber`)
    if (patternNumber < 1 || patternNumber > 108) {
      fail('fixture.value', `${label} PatternNumber is outside [1, 108]`)
    }
    return {
      profileId,
      assessmentAgeYears,
      referenceGroup: profile.referenceGroup,
      errorIndicator: 0,
      biopsyCategory: integer(field(row, 'NB_Cat', `${label} NB_Cat`), `${label} NB_Cat`),
      menarcheCategory: integer(field(row, 'AM_Cat', `${label} AM_Cat`), `${label} AM_Cat`),
      firstBirthCategory: integer(field(row, 'AF_Cat', `${label} AF_Cat`), `${label} AF_Cat`),
      relativeCategory: integer(field(row, 'NR_Cat', `${label} NR_Cat`), `${label} NR_Cat`),
      hyperplasiaMultiplier: finite(field(row, 'R_Hyp', `${label} R_Hyp`), `${label} R_Hyp`),
      charRace,
      beforeAge50RelativeRisk: finite(field(row, 'RR_Star1', `${label} RR_Star1`), `${label} RR_Star1`),
      fromAge50RelativeRisk: finite(field(row, 'RR_Star2', `${label} RR_Star2`), `${label} RR_Star2`),
      patternNumber,
    }
  })
}

export function parseBcratParityFixtures(
  profilesText: string,
  outputsText: string,
  recodingText: string,
  options: ParseParityFixturesOptions = {},
): BcratParityFixtures {
  const expectedProfiles = options.expectedProfiles ?? EXPECTED_PROFILE_COUNT
  const profiles = parseBcratProfiles(profilesText, expectedProfiles)
  return {
    profiles,
    outputs: parseBcratOutputs(outputsText, profiles, expectedProfiles * 2),
    recoding: parseBcratRecoding(recodingText, profiles, expectedProfiles),
  }
}

const knownValue = <T>(value: number, sentinel: number): BcratValue<T> =>
  value === sentinel ? { kind: 'unknown' } : { kind: 'value', value: value as T }

export function profileToBcratInput(
  profile: BcratProfileFixture,
  horizonEndAgeYears: number,
): BcratCalculationInput {
  const firstLiveBirth =
    profile.ageAtFirstLiveBirth === 98
      ? ({ kind: 'nulliparous' } as const)
      : profile.ageAtFirstLiveBirth === 99
        ? ({ kind: 'unknown' } as const)
        : ({ kind: 'age', ageYears: profile.ageAtFirstLiveBirth } as const)
  const atypia =
    profile.atypicalHyperplasia === 0
      ? 'absent'
      : profile.atypicalHyperplasia === 1
        ? 'present'
        : 'unknown'

  return {
    referencePopulation: 'US_SEER_CANCER_STATISTICS',
    referenceGroup: profile.referenceGroup,
    assessmentAgeYears: profile.assessmentAgeYears,
    horizonEndAgeYears,
    ageAtMenarche: knownValue<number>(profile.ageAtMenarche, 99),
    ageAtFirstLiveBirth: firstLiveBirth,
    biopsyCount: knownValue<number>(profile.biopsyCount, 99),
    atypicalHyperplasia: atypia,
    firstDegreeBreastCancerCount: knownValue<number>(profile.firstDegreeRelatives, 99),
  }
}

const close = (actual: number, expected: number, tolerance: number): boolean =>
  Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected))

const sortMismatches = (mismatches: BcratParityMismatch[]): BcratParityMismatch[] =>
  mismatches.sort((left, right) =>
    left.profileId.localeCompare(right.profileId) ||
    (left.horizon ?? '').localeCompare(right.horizon ?? '') ||
    left.field.localeCompare(right.field),
  )

/**
 * Compare every fixture row against the injected engine and report all failures.
 * Boundary profiles stay in the comparison; they are numerical evidence only.
 */
export function verifyBcratParity(
  bundle: BcratParameterBundle,
  fixtures: BcratParityFixtures,
  options: VerifyParityOptions = {},
): BcratParityReport {
  const tolerance = options.tolerance ?? DEFAULT_PARITY_TOLERANCE
  if (!Number.isFinite(tolerance) || tolerance < 0) {
    fail('fixture.value', `invalid parity tolerance ${String(tolerance)}`)
  }
  requireApprovedBundle(bundle, { allowTestOnlyParameters: options.allowTestOnlyParameters })
  requireAllGroupParameters(bundle)
  if (bundle.referenceVersion !== BCRAT_REFERENCE_VERSION) {
    fail('fixture.reference', `bundle referenceVersion ${bundle.referenceVersion} is not pinned ${BCRAT_REFERENCE_VERSION}`)
  }

  const outputs = new Map(
    fixtures.outputs.map((row) => [`${row.profileId}:${row.horizon}`, row] as const),
  )
  const recoding = new Map(fixtures.recoding.map((row) => [row.profileId, row] as const))
  const probabilityMismatches: BcratParityMismatch[] = []
  const recodingMismatches: BcratParityMismatch[] = []
  let worstAbsoluteProbabilityError = 0

  for (const profile of fixtures.profiles) {
    const expectedRecoding = recoding.get(profile.profileId)
    if (expectedRecoding === undefined) {
      fail('fixture.count', `missing recoding row for profile ${profile.profileId}`)
    }
    const actualRecoding = recodeBcratInput(
      profileToBcratInput(profile, horizonEndAge(profile.assessmentAgeYears, 'through_age_90')),
    )
    const compareRecodingField = (
      fieldName: string,
      expected: number | string,
      actual: number | string,
    ): void => {
      if (expected !== actual) {
        recodingMismatches.push({
          kind: 'recoding',
          profileId: profile.profileId,
          field: fieldName,
          expected,
          actual,
        })
      }
    }
    compareRecodingField('NB_Cat', expectedRecoding.biopsyCategory, actualRecoding.biopsyCategory)
    compareRecodingField('AM_Cat', expectedRecoding.menarcheCategory, actualRecoding.menarcheCategory)
    compareRecodingField('AF_Cat', expectedRecoding.firstBirthCategory, actualRecoding.firstBirthCategory)
    compareRecodingField('NR_Cat', expectedRecoding.relativeCategory, actualRecoding.relativeCategory)
    compareRecodingField('CharRace', expectedRecoding.charRace, actualRecoding.charRace)
    compareRecodingField('PatternNumber', expectedRecoding.patternNumber, actualRecoding.patternNumber)
    if (!close(actualRecoding.hyperplasiaMultiplier, expectedRecoding.hyperplasiaMultiplier, 1e-9)) {
      recodingMismatches.push({
        kind: 'recoding',
        profileId: profile.profileId,
        field: 'R_Hyp',
        expected: expectedRecoding.hyperplasiaMultiplier,
        actual: actualRecoding.hyperplasiaMultiplier,
        absoluteError: Math.abs(actualRecoding.hyperplasiaMultiplier - expectedRecoding.hyperplasiaMultiplier),
      })
    }
    const actualRelativeRisk = calculateRelativeRisk(
      actualRecoding,
      requireGroupParameters(bundle, profile.referenceGroup),
    )
    if (!close(actualRelativeRisk.beforeAge50, expectedRecoding.beforeAge50RelativeRisk, 1e-9)) {
      recodingMismatches.push({
        kind: 'recoding',
        profileId: profile.profileId,
        field: 'RR_Star1',
        expected: expectedRecoding.beforeAge50RelativeRisk,
        actual: actualRelativeRisk.beforeAge50,
        absoluteError: Math.abs(actualRelativeRisk.beforeAge50 - expectedRecoding.beforeAge50RelativeRisk),
      })
    }
    if (!close(actualRelativeRisk.fromAge50, expectedRecoding.fromAge50RelativeRisk, 1e-9)) {
      recodingMismatches.push({
        kind: 'recoding',
        profileId: profile.profileId,
        field: 'RR_Star2',
        expected: expectedRecoding.fromAge50RelativeRisk,
        actual: actualRelativeRisk.fromAge50,
        absoluteError: Math.abs(actualRelativeRisk.fromAge50 - expectedRecoding.fromAge50RelativeRisk),
      })
    }

    for (const horizon of BCRAT_HORIZONS) {
      const expectedRow = outputs.get(`${profile.profileId}:${horizon}`)
      if (expectedRow === undefined) {
        fail('fixture.count', `missing output row for ${profile.profileId}:${horizon}`)
      }
      const actual = calculateBcratRisk(
        profileToBcratInput(profile, expectedRow.horizonEndAgeYears),
        bundle,
        { allowTestOnlyParameters: options.allowTestOnlyParameters },
      )
      const absoluteError = Math.abs(actual.probability - expectedRow.probability)
      worstAbsoluteProbabilityError = Math.max(worstAbsoluteProbabilityError, absoluteError)
      if (absoluteError > tolerance) {
        probabilityMismatches.push({
          kind: 'probability',
          profileId: profile.profileId,
          horizon,
          field: 'probability',
          expected: expectedRow.probability,
          actual: actual.probability,
          absoluteError,
        })
      }
    }
  }

  const sortedProbabilityMismatches = sortMismatches(probabilityMismatches)
  const sortedRecodingMismatches = sortMismatches(recodingMismatches)
  return {
    ok: sortedProbabilityMismatches.length === 0 && sortedRecodingMismatches.length === 0,
    profileCount: fixtures.profiles.length,
    outputCount: fixtures.outputs.length,
    comparedCount: fixtures.outputs.length,
    tolerance,
    worstAbsoluteProbabilityError,
    probabilityMismatches: sortedProbabilityMismatches,
    recodingMismatches: sortedRecodingMismatches,
    boundaryProfileIds: fixtures.profiles
      .filter((profile) => BCRAT_BOUNDARY_PROFILE_IDS.includes(profile.profileId))
      .map((profile) => profile.profileId),
    referenceVersion: bundle.referenceVersion,
    modelVersion: bundle.modelVersion,
    parameterVersion: bundle.parameterVersion,
  }
}
