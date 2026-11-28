import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const evidenceUrl = (name: string): URL =>
  new URL(`verification/bcrat/${name}`, `file://${repoRoot}`)
const readEvidence = (name: string): string => readFileSync(evidenceUrl(name), 'utf8')

const parseCsv = (text: string): Record<string, string>[] => {
  const lines = text.trim().split(/\r?\n/)
  const headers = lines[0]!.split(',')
  return lines.slice(1).map((line) => {
    const cells = line.split(',')
    return Object.fromEntries(headers.map((header, index) => [header, cells[index]]))
  })
}

const generatedCsvs = ['reference-output.csv', 'reference-recoding.csv'] as const
const generatedCsvsAbsent = generatedCsvs.every((name) => !existsSync(evidenceUrl(name)))

interface ReferenceEvidence {
  readonly outputs: Record<string, string>[]
  readonly recoding: Record<string, string>[]
  readonly profiles: string[]
}

// Loading only when at least one generated CSV exists keeps a complete absence
// skippable while a partial fixture set still fails during test discovery.
const evidence: ReferenceEvidence | undefined = generatedCsvsAbsent
  ? undefined
  : {
      outputs: parseCsv(readEvidence('reference-output.csv')),
      recoding: parseCsv(readEvidence('reference-recoding.csv')),
      profiles: readEvidence('profiles.tsv')
        .trim()
        .split(/\r?\n/)
        .slice(1),
    }

const requireEvidence = (): ReferenceEvidence => {
  if (evidence === undefined) throw new Error('both generated reference CSVs are absent')
  return evidence
}

describe.skipIf(generatedCsvsAbsent)('WP-07 pinned reference evidence', () => {
  it('stores both horizons for every profile with explicit units', () => {
    const { outputs, profiles } = requireEvidence()
    const ids = profiles.map((line) => line.split('\t')[0]!)
    expect(ids.length).toBeGreaterThanOrEqual(25)
    expect(new Set(ids).size).toBe(ids.length)
    expect(outputs).toHaveLength(ids.length * 2)

    for (const id of ids) {
      const rows = outputs.filter((row) => row.profile_id === id)
      expect(rows.map((row) => row.horizon).sort()).toEqual(['five_year', 'through_age_90'])
      for (const row of rows) {
        expect(row.raw_units).toBe('percentage_points_0_to_100')
        expect(row.units).toBe('probability_0_to_1')
        expect(row.reference_version).toBe('2.1.2')
        expect(row.error_code).toBe('OK')
        expect(Number.isFinite(Number(row.raw_percent))).toBe(true)
        expect(Number(row.T2)).toBeLessThanOrEqual(90)
      }
      const fiveYear = rows.find((row) => row.horizon === 'five_year')!
      expect(Number(fiveYear.T2)).toBeLessThanOrEqual(90)
      const lifetime = rows.find((row) => row.horizon === 'through_age_90')!
      expect(Number(lifetime.T2)).toBe(90)
    }
  })

  it('keeps the percentage-to-probability conversion inside the parity tolerance', () => {
    const { outputs } = requireEvidence()
    for (const row of outputs) {
      const probability = Number(row.raw_percent) / 100
      expect(Math.abs(probability - Number(row.probability))).toBeLessThanOrEqual(1e-6)
    }
  })

  it('records a clean recoding trace for every profile', () => {
    const { recoding, profiles } = requireEvidence()
    expect(recoding).toHaveLength(profiles.length)
    for (const row of recoding) {
      expect(row.Error_Ind).toBe('0')
      expect(row.CharRace).not.toBe('??')
      expect(Number.isFinite(Number(row.RR_Star1))).toBe(true)
      expect(Number.isFinite(Number(row.RR_Star2))).toBe(true)
      expect(Number(row.PatternNumber)).toBeGreaterThanOrEqual(1)
      expect(Number(row.PatternNumber)).toBeLessThanOrEqual(108)
    }
  })
})
