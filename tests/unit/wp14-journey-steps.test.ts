import { describe, expect, it } from 'vitest'
import { validateAssessment } from '../../src/domain/assessment'
import type { JourneyState } from '../../src/features/patient-journey/steps'
import {
  JOURNEY_STEPS,
  advance,
  canAdvance,
  initialJourneyState,
  nextStep,
  previousStep,
  readJourneyState,
  resumedJourneyState,
  resumedStep,
  stepNumber,
  withPath,
  withStep,
  withStoryMode,
  writeJourneyState,
} from '../../src/features/patient-journey/steps'
import { createNewProfileAssessment } from '../../src/features/patient-journey/new-profile'
import { pendingHealthQuestions } from '../../src/features/patient-journey/health'
import { journeyEnUS, journeyPtBR } from '../../src/features/patient-journey/messages'
import { buildThreeGenerationFixture } from '../../src/domain/assessment'

describe('WP-14A guided journey navigation', () => {
  it('walks the five steps in order and never invents a step', () => {
    expect(JOURNEY_STEPS).toEqual(['start', 'story', 'family', 'results', 'finish'])
    expect(JOURNEY_STEPS.map(stepNumber)).toEqual([1, 2, 3, 4, 5])
    expect(nextStep('start')).toBe('story')
    expect(nextStep('finish')).toBeUndefined()
    expect(previousStep('start')).toBeUndefined()
    expect(previousStep('results')).toBe('family')
  })

  it('restores only valid, versioned browser state', () => {
    const state = withStoryMode(withPath(withStep(initialJourneyState(), 'family'), 'new'), 'visual')
    expect(readJourneyState(writeJourneyState(state))).toEqual(state)
    expect(readJourneyState('{')).toBeUndefined()
    expect(readJourneyState('[]')).toBeUndefined()
    expect(readJourneyState(null)).toBeUndefined()
    expect(readJourneyState(JSON.stringify({ version: 2, step: 'start' }))).toBeUndefined()
    expect(readJourneyState(JSON.stringify({ version: 1, step: 'unknown' }))).toBeUndefined()
    expect(readJourneyState(JSON.stringify({ version: 1, step: 'story', path: 'guess' }))).toEqual({
      version: 1,
      step: 'story',
    })
  })

  it('never resumes past the choice step without a recorded path', () => {
    expect(resumedStep({ version: 1, step: 'results' })).toBe('start')
    expect(resumedStep(withPath(initialJourneyState(), 'prepared'))).toBe('start')
    expect(resumedStep(withPath(withStep(initialJourneyState(), 'results'), 'prepared'))).toBe('story')
  })

  it('requires an explicit path and story mode before any forward action', () => {
    expect(canAdvance(initialJourneyState())).toBe(false)
    expect(advance(initialJourneyState())).toBeUndefined()
    const chosenPath = withPath(initialJourneyState(), 'new')
    expect(canAdvance(chosenPath)).toBe(true)
    const storyWithoutMode = withStep(chosenPath, 'story')
    expect(canAdvance(storyWithoutMode)).toBe(false)
    expect(advance(storyWithoutMode)).toBeUndefined()
    const chosenMode = withStoryMode(storyWithoutMode, 'hybrid')
    expect(canAdvance(chosenMode)).toBe(true)
    expect(advance(chosenMode)?.step).toBe('family')
    expect(advance(withStep(chosenMode, 'finish'))).toBeUndefined()
  })

  it('walks an incomplete saved state back to the step that owns the missing choice', () => {
    expect(resumedJourneyState({ version: 1, step: 'results' })).toEqual(initialJourneyState())
    expect(
      resumedJourneyState(withPath(withStep(initialJourneyState(), 'finish'), 'prepared')),
    ).toEqual({ version: 1, step: 'story', path: 'prepared' })
    const complete = withStoryMode(
      withPath(withStep(initialJourneyState(), 'results'), 'new'),
      'visual',
    )
    expect(resumedJourneyState(complete)).toEqual(complete)
  })

  it('restores a local profile alias but rejects malformed aliases', () => {
    const state: JourneyState = {
      version: 1,
      step: 'family',
      path: 'new',
      profileSuffix: 'abc123def456',
    }
    expect(readJourneyState(writeJourneyState(state))).toEqual(state)
    expect(readJourneyState(JSON.stringify({ version: 1, step: 'story', profileSuffix: '<script>' }))).toEqual({
      version: 1,
      step: 'story',
    })
  })

  it('keeps both locale dictionaries complete and non-empty', () => {
    const ptKeys = Object.keys(journeyPtBR).sort()
    expect(Object.keys(journeyEnUS).sort()).toEqual(ptKeys)
    for (const key of ptKeys) {
      expect(journeyPtBR[key as keyof typeof journeyPtBR].length).toBeGreaterThan(0)
      expect(journeyEnUS[key as keyof typeof journeyEnUS].length).toBeGreaterThan(0)
    }
  })
})

describe('WP-14A new fictional profile', () => {
  it('contains one fictional patient and no fabricated family facts', () => {
    const assessment = createNewProfileAssessment({
      locale: 'pt-BR',
      suffix: 'test',
      displayName: 'Perfil fictício',
    })
    expect(validateAssessment(assessment)).toEqual([])
    expect(Object.values(assessment.persons)).toHaveLength(1)
    expect(Object.values(assessment.persons)[0]?.isProband).toBe(true)
    expect(assessment.relationships).toEqual({})
    expect(assessment.cancerEvents).toEqual({})
    expect(assessment.assertions).toEqual({})
    expect(assessment.sources).toEqual({})
    expect(assessment.guidanceJurisdiction).toBe('UNSPECIFIED')
    expect(assessment.modelReferencePopulation).toBe('UNSPECIFIED')
  })

  it('uses the documented synthetic envelope but distinct local identities', () => {
    const first = createNewProfileAssessment({ locale: 'en-US', suffix: 'one', displayName: 'A' })
    const second = createNewProfileAssessment({ locale: 'en-US', suffix: 'two', displayName: 'B' })
    expect(first.id).toBe(second.id)
    expect(Object.keys(first.persons)[0]).not.toBe(Object.keys(second.persons)[0])
  })
})

describe('WP-14A health questions', () => {
  it('asks every question for an empty fictional profile', () => {
    const profile = createNewProfileAssessment({ locale: 'pt-BR', suffix: 'health', displayName: 'P' })
    expect(pendingHealthQuestions(profile)).toEqual(['age', 'jurisdiction', 'symptoms', 'highRisk'])
  })

  it('does not assume answers for the prepared case', () => {
    const prepared = buildThreeGenerationFixture()
    expect(pendingHealthQuestions(prepared.assessment)).toEqual([
      'age',
      'jurisdiction',
      'symptoms',
      'highRisk',
    ])
  })
})
