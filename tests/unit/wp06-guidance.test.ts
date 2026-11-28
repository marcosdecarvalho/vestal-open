import { describe, expect, it } from 'vitest'
import {
  asActorId,
  asAssertionId,
  asAssessmentId,
  asPersonId,
  booleanValue,
  FACT_CONCEPTS,
  INITIAL_REVISION,
  makeAssertion,
} from '../../src/domain/assessment'
import type { Assessment, GuidanceJurisdiction, InterfaceLocale, NormalizedValue } from '../../src/domain/assessment'
import {
  evaluateFhs7,
  evaluateGuidance,
  guidanceCatalog,
  guidanceCatalogs,
  guidanceInstrumentId,
} from '../../src/domain/instruments'
import { attempt, expectOk } from './assessment-support'

const owner = asActorId('actor_wp06_guidance_owner')

function baseCase(jurisdiction: GuidanceJurisdiction = 'BR', locale: InterfaceLocale = 'pt-BR'): Assessment {
  return expectOk(
    attempt(undefined, {
      type: 'createAssessment',
      expectedRevision: INITIAL_REVISION,
      assessmentId: asAssessmentId(`asm_wp06_guidance_${jurisdiction}_${locale}`),
      ownerId: owner,
      interfaceLocale: locale,
      guidanceJurisdiction: jurisdiction,
      modelReferencePopulation: 'US_SEER_CANCER_STATISTICS',
    }),
  )
}

function withProband(assessment: Assessment): Assessment {
  return expectOk(
    attempt(assessment, {
      type: 'addPerson',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      person: {
        id: asPersonId(`person_proband_${assessment.id}`),
        assessmentId: assessment.id,
        isProband: true,
        vitalStatus: 'alive',
        status: 'confirmed',
        ambiguity: 'none',
        sourceAssertionIds: [],
        createdAtRevision: INITIAL_REVISION,
      },
    }),
  )
}

function withFact(assessment: Assessment, concept: keyof typeof FACT_CONCEPTS, value: boolean): Assessment {
  const subjectId = asPersonId(`person_proband_${assessment.id}`)
  const assertion = makeAssertion({
    id: asAssertionId(`assert_${concept}_${String(value)}`),
    assessmentId: assessment.id,
    subjectId,
    concept: FACT_CONCEPTS[concept],
    value: {
      original: concept,
      normalized: booleanValue(concept, value).normalized as NormalizedValue,
    },
  })
  const proposed = expectOk(
    attempt(assessment, {
      type: 'proposeFact',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      assertion,
    }),
  )
  return expectOk(
    attempt(proposed, {
      type: 'confirmFact',
      expectedRevision: proposed.revision,
      assessmentId: proposed.id,
      assertionId: assertion.id,
    }),
  )
}

describe('WP-06 versioned care-navigation guidance', () => {
  it('records authority, dates, applicability, exceptions and supersession', () => {
    const catalogs = guidanceCatalogs()
    expect(catalogs.map((catalog) => catalog.jurisdiction)).toEqual(['BR', 'US'])

    const br = guidanceCatalog('BR')
    const us = guidanceCatalog('US')
    expect(br?.id).toBe('BR-MS-INCA-2026-11')
    expect(br?.organizedBand).toEqual({ min: 50, max: 74, intervalYears: 2 })
    expect(br?.sources.map((source) => source.id)).toContain('BR-NT-626-2025')
    expect(br?.sources.map((source) => source.id)).toContain('BR-MS-ACCESS-2026-10')
    expect(
      br?.sources.find((source) => source.id === 'BR-INCA-50-69-SUPERSEDED')?.status,
    ).toBe('superseded')
    expect(br?.rules.find((rule) => rule.id === 'BR-ACCESS-BY-REQUEST')?.exceptions.length).toBeGreaterThan(0)
    expect(br?.rules.every((rule) => rule.sourceIds.length > 0)).toBe(true)

    expect(us?.id).toBe('US-USPSTF-2026-11')
    expect(us?.organizedBand).toEqual({ min: 40, max: 74, intervalYears: 2 })
    expect(us?.sources.find((source) => source.id === 'US-USPSTF-BREAST-2024')?.published).toBe(
      '2024-04-30',
    )
    expect(us?.sources.map((source) => source.id)).toContain('US-USPSTF-BRCA-2019')
    expect(us?.openQuestions).toContain('DCIS_LCIS_MAPPING')
    expect(guidanceCatalog('UNSPECIFIED')).toBeUndefined()
    expect(guidanceInstrumentId('BR')).toBe('GUIDANCE-BR-v1')
  })

  it('routes symptomatic contexts to evaluation before any routine age band', () => {
    const base = withProband(baseCase('BR'))
    const symptomatic = withFact(base, 'HISTORY_SYMPTOMS', true)
    for (const ageYears of [30, 55, 80]) {
      const outcome = evaluateGuidance({ assessment: symptomatic, ageYears })
      expect(outcome.path).toBe('symptomatic-evaluation')
      expect(outcome.ruleIds).toContain('BR-SYMPTOMATIC-DIAGNOSTIC')
      expect(outcome.reviewRequired).toBe(true)
    }
    const explicit = evaluateGuidance({ assessment: base, ageYears: 55, symptomatic: true })
    expect(explicit.path).toBe('symptomatic-evaluation')
  })

  it('keeps organized screening, request access and insufficient-evidence bands distinct', () => {
    const br = withProband(baseCase('BR'))
    const averageRisk = { symptomatic: false as const, knownHighRisk: false as const }
    expect(evaluateGuidance({ assessment: br, ageYears: 45, ...averageRisk }).reasonCodes).toContain(
      'screening.accessByRequestWithOrientation',
    )
    expect(evaluateGuidance({ assessment: br, ageYears: 45, ...averageRisk }).path).toBe('out-of-scope')
    const routine = evaluateGuidance({ assessment: br, ageYears: 55, ...averageRisk })
    expect(routine.path).toBe('routine-screening-information')
    expect(routine.ageBand).toEqual({ min: 50, max: 74, intervalYears: 2 })
    expect(routine.ruleIds).toEqual(['BR-ORGANIZED-50-74'])
    expect(evaluateGuidance({ assessment: br, ageYears: 76, ...averageRisk }).path).toBe('out-of-scope')

    const us = withProband(baseCase('US'))
    expect(evaluateGuidance({ assessment: us, ageYears: 39, ...averageRisk }).reasonCodes).toContain(
      'screening.belowRoutineBand',
    )
    expect(evaluateGuidance({ assessment: us, ageYears: 40, ...averageRisk }).ruleIds).toEqual([
      'US-BIENNIAL-40-74',
    ])
    expect(evaluateGuidance({ assessment: us, ageYears: 74, ...averageRisk }).path).toBe(
      'routine-screening-information',
    )
    expect(evaluateGuidance({ assessment: us, ageYears: 75, ...averageRisk }).reasonCodes).toContain(
      'screening.insufficientEvidenceAt75Plus',
    )
  })

  it('does not enter a routine pathway when symptoms or high risk are unknown', () => {
    const br = withProband(baseCase('BR'))
    for (const ageYears of [45, 55, 76]) {
      const unknown = evaluateGuidance({ assessment: br, ageYears })
      expect(unknown.path).toBe('incomplete-inputs')
      expect(unknown.reasonCodes).toContain('context.symptomsUnknown')
      expect(unknown.reviewRequired).toBe(true)
      expect(unknown.ruleIds).toEqual([])
    }
    const unknownRisk = evaluateGuidance({ assessment: br, ageYears: 55, symptomatic: false })
    expect(unknownRisk.path).toBe('incomplete-inputs')
    expect(unknownRisk.reasonCodes).toContain('context.highRiskUnknown')
    const unknownSymptom = evaluateGuidance({ assessment: br, ageYears: 55, knownHighRisk: false })
    expect(unknownSymptom.reasonCodes).toContain('context.symptomsUnknown')
    const explicitlyAsymptomatic = evaluateGuidance({
      assessment: br,
      ageYears: 55,
      symptomatic: false,
      knownHighRisk: false,
    })
    expect(explicitlyAsymptomatic.path).toBe('routine-screening-information')
    expect(explicitlyAsymptomatic.reviewRequired).toBe(false)
  })

  it('routes symptoms and known high risk before any age requirement', () => {
    const base = withProband(baseCase('BR'))
    const symptomaticWithoutAge = evaluateGuidance({ assessment: base, symptomatic: true })
    expect(symptomaticWithoutAge.path).toBe('symptomatic-evaluation')
    expect(symptomaticWithoutAge.reasonCodes).toContain('symptoms.confirmed')
    expect(symptomaticWithoutAge.ruleIds).toEqual(['BR-SYMPTOMATIC-DIAGNOSTIC'])

    const highRiskWithoutAge = evaluateGuidance({ assessment: base, knownHighRisk: true })
    expect(highRiskWithoutAge.path).toBe('familial-risk-review')
    expect(highRiskWithoutAge.reasonCodes).toContain('risk.highRiskExcludedFromRoutineScreening')

    const fhs = evaluateFhs7(base)
    const positiveFhs = { ...fhs, outcome: 'positive' as const }
    // FHS-7 referral is a confirmed-context route, unlike symptom and high-risk
    // routes: it still requires the recorded age that the review surface saves.
    const fhsWithoutAge = evaluateGuidance({ assessment: base, fhs7: positiveFhs })
    expect(fhsWithoutAge.path).toBe('incomplete-inputs')
    expect(fhsWithoutAge.reasonCodes).toContain('context.ageMissing')
    const referral = evaluateGuidance({ assessment: base, ageYears: 55, fhs7: positiveFhs })
    expect(referral.path).toBe('familial-risk-review')
    expect(referral.reasonCodes).toContain('risk.fhs7PositiveReferral')

    const openQuestions = evaluateGuidance({ assessment: base, ageYears: 55, symptomatic: false, knownHighRisk: false })
    expect(openQuestions.openQuestions).toContain('DCIS_LCIS_MAPPING')
    expect(openQuestions.bcrat).toEqual({ available: false, reasonCode: 'bcrat.unavailable' })
  })

  it('routes a positive FHS-7 or high-risk fact away from routine screening', () => {
    const assessment = baseCase('US')
    const highRisk = withFact(withProband(assessment), 'HISTORY_KNOWN_VARIANT', true)
    expect(evaluateGuidance({ assessment: highRisk, ageYears: 50 }).path).toBe('familial-risk-review')

    const fhs7 = evaluateFhs7(highRisk)
    expect(fhs7.outcome).toBe('indeterminate')
    const positiveFhs = { ...fhs7, outcome: 'positive' as const }
    const referral = evaluateGuidance({ assessment: withProband(assessment), ageYears: 50, fhs7: positiveFhs })
    expect(referral.path).toBe('familial-risk-review')
    expect(referral.ruleIds).toContain('US-FAMILIAL-RISK-REFERRAL')
  })

  it('keeps locale, jurisdiction and model population independent and BCRAT unavailable', () => {
    const br = withProband(baseCase('BR'))
    const averageRisk = { symptomatic: false as const, knownHighRisk: false as const }
    const baseline = evaluateGuidance({ assessment: br, ageYears: 55, ...averageRisk })
    const en = expectOk(
      attempt(br, {
        type: 'setAssessmentContext',
        expectedRevision: br.revision,
        assessmentId: br.id,
        interfaceLocale: 'en-US',
      }),
    )
    expect(evaluateGuidance({ assessment: en, ageYears: 55, ...averageRisk })).toEqual(baseline)
    expect(en.guidanceJurisdiction).toBe('BR')
    expect(en.modelReferencePopulation).toBe('US_SEER_CANCER_STATISTICS')

    const us = expectOk(
      attempt(en, {
        type: 'setAssessmentContext',
        expectedRevision: en.revision,
        assessmentId: en.id,
        guidanceJurisdiction: 'US',
      }),
    )
    expect(us.interfaceLocale).toBe('en-US')
    expect(evaluateGuidance({ assessment: us, ageYears: 55, ...averageRisk }).catalogId).toBe(
      'US-USPSTF-2026-11',
    )
    expect(baseline.bcrat).toEqual({ available: false, reasonCode: 'bcrat.unavailable' })
  })

  it('evaluates the canonical guidance context without presentation overrides', () => {
    const base = withProband(baseCase('BR'))
    const withContext = expectOk(
      attempt(base, {
        type: 'setGuidanceContext',
        expectedRevision: base.revision,
        assessmentId: base.id,
        ageYears: 55,
        symptomatic: true,
        knownHighRisk: 'unknown',
      }),
    )
    expect(withContext.guidanceContext?.ageYears).toBe(55)
    const outcome = evaluateGuidance({ assessment: withContext })
    expect(outcome.path).toBe('symptomatic-evaluation')
    expect(outcome.reasonCodes).toContain('symptoms.confirmed')

    const routine = expectOk(
      attempt(withContext, {
        type: 'setGuidanceContext',
        expectedRevision: withContext.revision,
        assessmentId: withContext.id,
        symptomatic: false,
        knownHighRisk: false,
      }),
    )
    expect(evaluateGuidance({ assessment: routine }).path).toBe('routine-screening-information')
  })

  it('stops on incomplete context rather than guessing an age or jurisdiction', () => {
    const unspecified = withProband(baseCase('UNSPECIFIED'))
    expect(evaluateGuidance({ assessment: unspecified, ageYears: 55 }).reasonCodes).toContain(
      'context.jurisdictionMissing',
    )
    const br = withProband(baseCase('BR'))
    expect(evaluateGuidance({ assessment: br }).reasonCodes).toContain('context.ageMissing')
    expect(evaluateGuidance({ assessment: br, ageYears: -1 }).path).toBe('incomplete-inputs')
  })
})
