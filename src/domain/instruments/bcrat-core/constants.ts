import type { BcratCharRace, BcratReferenceGroup } from './types.ts'

export const BCRAT_REFERENCE_GROUPS: readonly BcratReferenceGroup[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
]

export const BCRAT_CHAR_RACE: Readonly<Record<BcratReferenceGroup, BcratCharRace>> = {
  1: 'Wh',
  2: 'AA',
  3: 'HU',
  4: 'NA',
  5: 'HF',
  6: 'Ch',
  7: 'Ja',
  8: 'Fi',
  9: 'Hw',
  10: 'oP',
  11: 'oA',
}

export const BCRAT_RATE_BAND_COUNT = 14
export const BCRAT_ONE_YEAR_AGE_COUNT = BCRAT_RATE_BAND_COUNT * 5
export const BCRAT_MIN_NUMERIC_AGE = 20
export const BCRAT_MAX_NUMERIC_AGE = 90
/** Version of the pinned numerical reference used by the WP-07 evidence files. */
export const BCRAT_REFERENCE_VERSION = '2.1.2'
