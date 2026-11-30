/** Pure, versioned scientific adapters over confirmed assessment records. */

export * from './bcrat'
export * from './bcrat-mapping'
export * from './fhs7'
export * from './guidance'

import type { GuidanceJurisdiction } from '../assessment'

/**
 * A second, deliberately non-clinical instrument used to prove that two
 * independent results can share one confirmed-input snapshot.
 */
export const PLACEHOLDER_NAV_INSTRUMENT = 'PLACEHOLDER-NAV-v1'

/** Instrument identity used by confirmed-input freshness and derived runs. */
export function guidanceInstrumentId(jurisdiction: GuidanceJurisdiction): string {
  return jurisdiction === 'UNSPECIFIED' ? 'GUIDANCE-UNSPECIFIED-v1' : `GUIDANCE-${jurisdiction}-v1`
}
