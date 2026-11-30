import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  BCRAT_BOUNDARY_PROFILE_IDS,
  BcratCoreError,
  BcratParityFixtureError,
  calculateBcratRisk,
  calculateRelativeRisk,
  parseBcratParityFixtures,
  parseBcratProfiles,
  parseBcratRecoding,
  profileToBcratInput,
  recodeBcratInput,
  requireGroupParameters,
  verifyBcratParity,
} from '../../src/domain/instruments/bcrat-core/index.ts'
import {
  approvedArtificialBundle,
  artificialParameterBundle,
} from '../helpers/artificial-bcrat-parameters.ts'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const readEvidence = (name: string): string =>
  readFileSync(new URL(`verification/bcrat/${name}`, `file://${repoRoot}`), 'utf8')

const profilesText = readEvidence('profiles.tsv')
const outputsPresent = existsSync(new URL('verification/bcrat/reference-output.csv', `file://${repoRoot}`))
const recodingPresent = existsSync(new URL('verification/bcrat/reference-recoding.csv', `file://${repoRoot}`))
if (outputsPresent !== recodingPresent) throw new Error('Incomplete BCRAT reference fixture pair')
const outputsText = outputsPresent ? readEvidence('reference-output.csv') : ''
const recodingText = recodingPresent ? readEvidence('reference-recoding.csv') : ''

const linesOf = (text: string): readonly string[] => text.trim().split(/\r?\n/)
const headerOf = (text: string): string => linesOf(text)[0]!
const joinLines = (...lines: readonly string[]): string => `${lines.join('\n')}\n`

const singleProfile = {
  profiles: joinLines(headerOf(profilesText), linesOf(profilesText)[1]!),
  outputs: joinLines(headerOf(outputsText), ...linesOf(outputsText).filter((line) => line.startsWith('P01,'))),
  recoding: joinLines(headerOf(recodingText), ...linesOf(recodingText).filter((line) => line.startsWith('P01,'))),
}

const singleFixtures = () =>
  parseBcratParityFixtures(singleProfile.profiles, singleProfile.outputs, singleProfile.recoding, {
    expectedProfiles: 1,
  })

/** Build a self-consistent one-profile fixture from the artificial bundle. */
const generatedSingleFixture = (): {
  profiles: string
  outputs: string
  recoding: string
} => {
  const bundle = approvedArtificialBundle()
  const parsed = parseBcratParityFixtures(
    singleProfile.profiles,
    singleProfile.outputs,
    singleProfile.recoding,
    { expectedProfiles: 1 },
  )
  const profile = parsed.profiles[0]!
  const recoding = recodeBcratInput(profileToBcratInput(profile, 90))
  const relativeRisk = calculateRelativeRisk(recoding, requireGroupParameters(bundle, profile.referenceGroup))
  const fiveYear = calculateBcratRisk(profileToBcratInput(profile, 40), bundle)
  const throughAge90 = calculateBcratRisk(profileToBcratInput(profile, 90), bundle)
  const outputLine = (result: typeof fiveYear, horizon: string): string =>
    [
      profile.profileId,
      horizon,
      result.inputAgeYears,
      result.horizonEndAgeYears,
      result.rawPercentagePoints,
      'percentage_points_0_to_100',
      result.probability,
      'probability_0_to_1',
      '2.1.2',
      'OK',
    ].join(',')
  const recodingLine = [
    profile.profileId,
    profile.assessmentAgeYears,
    profile.referenceGroup,
    0,
    recoding.biopsyCategory,
    recoding.menarcheCategory,
    recoding.firstBirthCategory,
    recoding.relativeCategory,
    recoding.hyperplasiaMultiplier,
    recoding.charRace,
    relativeRisk.beforeAge50,
    relativeRisk.fromAge50,
    recoding.patternNumber,
  ].join(',')
  return {
    profiles: singleProfile.profiles,
    outputs: joinLines(headerOf(outputsText), outputLine(fiveYear, 'five_year'), outputLine(throughAge90, 'through_age_90')),
    recoding: joinLines(headerOf(recodingText), recodingLine),
  }
}

describe.skipIf(!outputsPresent)('WP-13A BCRAT parity harness', () => {
  it('parses the committed 33-profile, 66-output evidence set', () => {
    const fixtures = parseBcratParityFixtures(profilesText, outputsText, recodingText)
    expect(fixtures.profiles).toHaveLength(33)
    expect(fixtures.outputs).toHaveLength(66)
    expect(fixtures.recoding).toHaveLength(33)
    expect(new Set(fixtures.profiles.map((profile) => profile.profileId)).size).toBe(33)
    expect(
      new Set(fixtures.outputs.map((row) => `${row.profileId}:${row.horizon}`)).size,
    ).toBe(66)
    const profileIds = fixtures.profiles.map((profile) => profile.profileId)
    for (const boundaryId of BCRAT_BOUNDARY_PROFILE_IDS) {
      expect(profileIds).toContain(boundaryId)
    }
  })

  it('compares every profile and horizon and reports every probability mismatch', () => {
    const fixtures = parseBcratParityFixtures(profilesText, outputsText, recodingText)
    const report = verifyBcratParity(approvedArtificialBundle(), fixtures)
    expect(report.profileCount).toBe(33)
    expect(report.outputCount).toBe(66)
    expect(report.comparedCount).toBe(66)
    expect(report.ok).toBe(false)
    expect(report.tolerance).toBe(1e-6)
    expect(report.probabilityMismatches).toHaveLength(66)
    expect(
      new Set(report.probabilityMismatches.map((mismatch) => `${mismatch.profileId}:${mismatch.horizon}`)).size,
    ).toBe(66)
    expect(report.probabilityMismatches.every((mismatch) => (mismatch.absoluteError ?? 0) > 1e-6)).toBe(true)
    expect(report.worstAbsoluteProbabilityError).toBeGreaterThan(1e-6)
    expect(report.boundaryProfileIds).toEqual(['D01', 'D02', 'D03'])
  })

  it('can report a clean comparison when the injected parameters agree with the fixture', () => {
    const generated = generatedSingleFixture()
    const fixtures = parseBcratParityFixtures(generated.profiles, generated.outputs, generated.recoding, {
      expectedProfiles: 1,
    })
    const report = verifyBcratParity(approvedArtificialBundle(), fixtures)
    expect(report.ok).toBe(true)
    expect(report.comparedCount).toBe(2)
    expect(report.worstAbsoluteProbabilityError).toBeLessThanOrEqual(1e-6)
    expect(report.probabilityMismatches).toEqual([])
    expect(report.recodingMismatches).toEqual([])
  })

  it('requires explicit opt-in for clearly artificial test parameters', () => {
    const fixtures = parseBcratParityFixtures(profilesText, outputsText, recodingText)
    const testOnly = artificialParameterBundle('test-only')
    try {
      verifyBcratParity(testOnly, fixtures)
      throw new Error('expected test-only rejection')
    } catch (error) {
      expect(error).toBeInstanceOf(BcratCoreError)
      expect((error as BcratCoreError).code).toBe('parameter.testOnly')
    }
    const report = verifyBcratParity(testOnly, fixtures, { allowTestOnlyParameters: true })
    expect(report.comparedCount).toBe(66)
    expect(report.ok).toBe(false)
  })

  it('rejects missing, duplicate and invalid fixture rows', () => {
    const outputRows = linesOf(singleProfile.outputs)
    const expectFixtureError = (action: () => unknown, code: string): void => {
      try {
        action()
        throw new Error(`expected fixture error ${code}`)
      } catch (error) {
        expect(error).toBeInstanceOf(BcratParityFixtureError)
        expect((error as BcratParityFixtureError).code).toBe(code)
      }
    }

    expectFixtureError(
      () =>
        parseBcratParityFixtures(
          singleProfile.profiles,
          joinLines(headerOf(outputsText), outputRows[1]!),
          singleProfile.recoding,
          { expectedProfiles: 1 },
        ),
      'fixture.count',
    )
    expectFixtureError(
      () =>
        parseBcratParityFixtures(
          singleProfile.profiles,
          joinLines(headerOf(outputsText), outputRows[1]!, outputRows[1]!),
          singleProfile.recoding,
          { expectedProfiles: 1 },
        ),
      'fixture.duplicate',
    )

    const invalidCells = outputRows[1]!.split(',')
    invalidCells[6] = '-1'
    expectFixtureError(
      () =>
        parseBcratParityFixtures(
          singleProfile.profiles,
          joinLines(headerOf(outputsText), invalidCells.join(','), outputRows[2]!),
          singleProfile.recoding,
          { expectedProfiles: 1 },
        ),
      'fixture.value',
    )

    expectFixtureError(
      () =>
        parseBcratProfiles(
          joinLines(headerOf(profilesText), linesOf(profilesText)[1]!, linesOf(profilesText)[1]!),
          2,
        ),
      'fixture.duplicate',
    )
    expectFixtureError(
      () =>
        parseBcratRecoding(
          joinLines(headerOf(recodingText), linesOf(recodingText)[1]!, linesOf(recodingText)[1]!),
          singleFixtures().profiles,
          2,
        ),
      'fixture.duplicate',
    )
    expectFixtureError(
      () => parseBcratParityFixtures(singleProfile.profiles.replace('profile_id', 'profile'), outputsText, recodingText),
      'fixture.header',
    )
  })

  it('reports mismatches above the caller tolerance and keeps smaller differences out', () => {
    const generated = generatedSingleFixture()
    const fixtures = parseBcratParityFixtures(generated.profiles, generated.outputs, generated.recoding, {
      expectedProfiles: 1,
    })
    const withDriftedOutput = {
      ...fixtures,
      outputs: fixtures.outputs.map((row, index) =>
        index === 0 ? { ...row, probability: row.probability + 5e-7 } : row,
      ),
    }
    const within = verifyBcratParity(approvedArtificialBundle(), withDriftedOutput, { tolerance: 1e-6 })
    expect(within.ok).toBe(true)
    expect(within.probabilityMismatches).toEqual([])
    expect(within.worstAbsoluteProbabilityError).toBeLessThanOrEqual(1e-6)

    const beyond = verifyBcratParity(approvedArtificialBundle(), withDriftedOutput, { tolerance: 1e-8 })
    expect(beyond.ok).toBe(false)
    expect(beyond.probabilityMismatches).toHaveLength(1)
    expect(beyond.probabilityMismatches[0]).toMatchObject({ profileId: 'P01', horizon: 'five_year' })
    expect(beyond.probabilityMismatches[0]!.absoluteError).toBeGreaterThan(1e-8)
  })

  it('parses the committed fixture set without mutating its inputs', () => {
    const snapshot = [profilesText, outputsText, recodingText]
    parseBcratParityFixtures(profilesText, outputsText, recodingText)
    expect([profilesText, outputsText, recodingText]).toEqual(snapshot)
    expect(singleFixtures().profiles).toHaveLength(1)
  })
})
