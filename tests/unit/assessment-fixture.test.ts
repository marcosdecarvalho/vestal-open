import { describe, expect, it } from 'vitest'
import {
  ancestorsOf,
  biologicalChildrenOf,
  biologicalParentsOf,
  buildThreeGenerationFixture,
  descendantsOf,
  effectiveNormalized,
  findDistinctPrimaries,
  lineageStatus,
  staleRuns,
  validateAssessment,
} from '../../src/domain/assessment'

describe('WP-04 three-generation fixture', () => {
  it('is deterministic and internally valid', () => {
    const first = buildThreeGenerationFixture()
    const second = buildThreeGenerationFixture()
    expect(JSON.stringify(first.assessment)).toBe(JSON.stringify(second.assessment))
    expect(JSON.stringify(first.readModel)).toBe(JSON.stringify(second.readModel))
    expect(validateAssessment(first.assessment)).toEqual([])
    expect(first.assessment.revision).toBe(29)
    expect(first.assessment.audit).toHaveLength(29)
    expect(first.history.every((step) => step.ok)).toBe(true)
  })

  it('has exactly one proband and both parental branches', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const probands = Object.values(assessment.persons).filter((person) => person.isProband)
    expect(probands).toHaveLength(1)
    expect(probands[0]?.id).toBe(ids.proband)

    const ancestors = ancestorsOf(assessment, ids.proband)
    expect(ancestors.map((person) => person.id).sort()).toEqual(
      [
        ids.mother,
        ids.father,
        ids.maternalGrandfather,
        ids.maternalGrandmother,
        ids.paternalGrandfather,
        ids.paternalGrandmother,
      ].sort(),
    )
    expect(biologicalParentsOf(assessment, ids.proband).map((p) => p.id).sort()).toEqual(
      [ids.mother, ids.father].sort(),
    )
    expect(biologicalChildrenOf(assessment, ids.mother).map((p) => p.id)).toEqual([ids.proband])
    expect(descendantsOf(assessment, ids.maternalGrandfather).map((p) => p.id).sort()).toEqual(
      [ids.mother, ids.proband].sort(),
    )
  })

  it('keeps interface locale, guidance jurisdiction and model population independent', () => {
    const { assessment, readModel } = buildThreeGenerationFixture()
    expect(assessment.interfaceLocale).toBe('pt-BR')
    expect(assessment.guidanceJurisdiction).toBe('BR')
    expect(assessment.modelReferencePopulation).toBe('US_SEER_CANCER_STATISTICS')
    expect(readModel.interfaceLocale).toBe(assessment.interfaceLocale)
    expect(readModel.guidanceJurisdiction).toBe(assessment.guidanceJurisdiction)
    expect(readModel.modelReferencePopulation).toBe(assessment.modelReferencePopulation)
  })

  it('preserves unknown and partial lineage without creating confirmed ancestry', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    expect(lineageStatus(assessment, ids.maternalGrandfather, ids.mother)).toBe('confirmed')
    expect(lineageStatus(assessment, ids.maternalGrandfather, ids.possibleAunt)).toBe('uncertain')
    expect(lineageStatus(assessment, ids.mother, ids.possibleAunt)).toBe('absent')
    expect(ancestorsOf(assessment, ids.proband).map((p) => p.id)).not.toContain(ids.possibleAunt)
    expect(assessment.relationships['rel_possible_aunt']?.status).toBe('proposed')
  })

  it('exposes only confirmed, unambiguous evidence in the read model', () => {
    const { readModel, ids } = buildThreeGenerationFixture()
    expect(readModel.facts.map((fact) => fact.assertionId).sort()).toEqual(
      [ids.breastProposal, ids.correctedAgeAssertion, ids.ovarianAssertion].sort(),
    )
    expect(readModel.reviewQueue.map((item) => item.assertionId)).toEqual([ids.ambiguousProposal])
    expect(effectiveNormalized(readModel, ids.father, 'history.priorBreastCancer')).toBeUndefined()
    expect(effectiveNormalized(readModel, ids.mother, 'history.priorBreastCancer')).toEqual({
      kind: 'boolean',
      value: true,
    })
    expect(effectiveNormalized(readModel, ids.mother, 'cancer.diagnosisAge')).toEqual({
      kind: 'integer',
      value: 54,
    })
    expect(readModel.facts.find((fact) => fact.assertionId === ids.correctedAgeAssertion)?.spanQuotes).toEqual(
      ['age at diagnosis 54'],
    )
  })

  it('models laterality and distinct primaries independently', () => {
    const { assessment, ids, readModel } = buildThreeGenerationFixture()
    const primaries = findDistinctPrimaries(assessment, ids.mother)
    expect(primaries).toHaveLength(1)
    expect(primaries[0]?.laterality).toBe('left')

    const effective = readModel.cancerEvents.find((event) => event.id === 'ca_mother_breast_left')
    expect(effective?.site).toBe('breast')
    expect(effective?.laterality).toBe('left')
    expect(effective?.diagnosisAge).toEqual({ years: 54 })
    expect(assessment.assertions[ids.ageAssertion]?.value.normalized).toEqual({
      kind: 'integer',
      value: 52,
    })
  })

  it('marks derived runs stale after the corrected fact advances the revision', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const run = assessment.derivedRuns[ids.initialRunId]
    expect(run).toBeDefined()
    expect(run?.inputRevision).toBe(28)
    expect(assessment.revision).toBe(29)
    expect(staleRuns(assessment).map((item) => item.id)).toEqual([ids.initialRunId])
  })
})
