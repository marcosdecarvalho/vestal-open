import { describe, expect, it } from 'vitest'
import {
  evaluateBcratEligibility,
  type BcratEligibilityInput,
  type BcratReferenceGroup,
} from '../../src/domain/instruments'

const eligible: BcratEligibilityInput = {
  ageYears: 55,
  referencePopulation: 'US_SEER_CANCER_STATISTICS',
  referenceGroup: 1,
  priorInvasiveBreastCancer: false,
  dcisOrLcis: false,
  chestRadiationForHodgkin: false,
  brca1OrBrca2Mutation: false,
  rareBreastCancerSyndrome: false,
}

describe('WP-07 BCRAT eligibility is separate from calculation', () => {
  it('classifies an eligible profile as engine-unverified without a number', () => {
    const result = evaluateBcratEligibility(eligible)
    expect(result.status).toBe('engine-unverified')
    expect(result.reasonCodes).toContain('engine.provenanceAndParityPending')
    expect(result.referenceGroup).toBe(1)
    expect(result.engine).toEqual({ available: false, reasonCode: 'engine-unverified' })
    expect(result.absoluteRisk).toEqual({ available: false, reasonCode: 'bcrat.unavailable' })
    expect(JSON.stringify(result)).not.toMatch(/\b[0-9]+\.[0-9]{2,}\b/)
  })

  it('keeps unknown clinical context incomplete instead of assuming a negative', () => {
    for (const field of [
      'priorInvasiveBreastCancer',
      'dcisOrLcis',
      'chestRadiationForHodgkin',
      'brca1OrBrca2Mutation',
      'rareBreastCancerSyndrome',
    ] as const) {
      const result = evaluateBcratEligibility({ ...eligible, [field]: 'unknown' })
      expect(result.status).toBe('incomplete')
      expect(result.reasonCodes).toContain(`context.${field}.unknown`)
    }
    const missingAge = evaluateBcratEligibility({ ...eligible, ageYears: undefined })
    expect(missingAge.status).toBe('incomplete')
    expect(missingAge.reasonCodes).toContain('context.ageMissing')
  })

  it('treats each documented exclusion and the public age limits as ineligible', () => {
    for (const field of [
      'priorInvasiveBreastCancer',
      'dcisOrLcis',
      'chestRadiationForHodgkin',
      'brca1OrBrca2Mutation',
      'rareBreastCancerSyndrome',
    ] as const) {
      const result = evaluateBcratEligibility({ ...eligible, [field]: true })
      expect(result.status).toBe('ineligible')
      expect(result.reasonCodes).toContain(`context.${field}.excluded`)
    }
    for (const ageYears of [20, 34, 86, 89]) {
      const result = evaluateBcratEligibility({ ...eligible, ageYears })
      expect(result.status).toBe('ineligible')
      expect(result.reasonCodes).toContain('context.ageOutsidePublicApplicability')
    }
    expect(evaluateBcratEligibility({ ...eligible, ageYears: 35 }).status).toBe('engine-unverified')
    expect(evaluateBcratEligibility({ ...eligible, ageYears: 85 }).status).toBe('engine-unverified')
  })

  it('refuses unsupported populations and unmapped reference groups', () => {
    const unspecified = evaluateBcratEligibility({
      ...eligible,
      referencePopulation: 'UNSPECIFIED',
    })
    expect(unspecified.status).toBe('unsupported-population')
    expect(unspecified.reasonCodes).toContain('population.referenceUnspecified')

    const unmapped = evaluateBcratEligibility({ ...eligible, referenceGroup: undefined })
    expect(unmapped.status).toBe('unsupported-population')
    expect(unmapped.reasonCodes).toContain('population.groupUnmapped')

    const invalid = evaluateBcratEligibility({ ...eligible, referenceGroup: 99 as BcratReferenceGroup })
    expect(invalid.status).toBe('unsupported-population')
  })

  it('is independent of interface locale, guidance jurisdiction and FHS-7 context', () => {
    const baseline = evaluateBcratEligibility(eligible)
    expect(evaluateBcratEligibility({ ...eligible })).toEqual(baseline)
    expect(baseline.reasonCodes).not.toContain('jurisdiction.BR')
    expect(JSON.stringify(baseline)).not.toContain('pt-BR')
    expect(JSON.stringify(baseline)).not.toContain('en-US')
  })
})
