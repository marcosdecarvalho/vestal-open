import { describe, expect, it } from 'vitest'
import {
  asAssertionId,
  asDerivedRunId,
  booleanValue,
  buildThreeGenerationFixture,
  confirmedInputIdentity,
  FACT_CONCEPTS,
  fixtureTimestamp,
  isRunFresh,
  makeAssertion,
  runFreshness,
  staleRuns,
  unavailableRuns,
  validateAssessment,
} from '../../src/domain/assessment'
import type { Assessment, DerivedRun, DerivedRunId } from '../../src/domain/assessment'
import { evaluateFhs7, evaluateGuidance, FHS7_VERSION } from '../../src/domain/instruments'
import { errorCode, expectOk, issueCodes, attempt } from './assessment-support'

const FHS = 'FHS-7-v1'
const GUIDANCE = 'GUIDANCE-BR-v1'

function record(
  assessment: Assessment,
  id: string,
  instrument: string,
  identity = confirmedInputIdentity(assessment, instrument),
) {
  return attempt(assessment, {
    type: 'recordDerivedRun',
    expectedRevision: assessment.revision,
    assessmentId: assessment.id,
    expectedInputIdentity: identity,
    run: {
      id: asDerivedRunId(id),
      assessmentId: assessment.id,
      instrument,
      version: instrument === FHS ? FHS7_VERSION : 'v1',
      inputRevision: assessment.revision,
      inputIdentity: identity,
      createdAt: fixtureTimestamp(80),
      payload: { status: 'placeholder' },
    },
  })
}

function runId(id: string): DerivedRunId {
  return asDerivedRunId(id)
}

function runOf(assessment: Assessment, id: string): DerivedRun {
  const run = assessment.derivedRuns[runId(id)]
  if (run === undefined) throw new Error(`Missing derived run ${id}`)
  return run
}

describe('WP-06 confirmed-input freshness (ADR-018 refinement)', () => {
  it('keeps two independent results current when the confirmed snapshot is unchanged', () => {
    const { assessment } = buildThreeGenerationFixture()
    const identity = confirmedInputIdentity(assessment, FHS)

    const first = expectOk(record(assessment, 'run_wp06_fhs7', FHS, identity))
    const second = expectOk(record(first, 'run_wp06_placeholder', FHS, identity))

    expect(second.derivedRuns[runId('run_wp06_fhs7')]?.inputRevision).toBe(assessment.revision + 1)
    expect(second.derivedRuns[runId('run_wp06_placeholder')]?.inputRevision).toBe(first.revision + 1)
    expect(isRunFresh(runOf(second, 'run_wp06_fhs7'), second)).toBe(true)
    expect(isRunFresh(runOf(second, 'run_wp06_placeholder'), second)).toBe(true)
    expect(staleRuns(second).map((run) => run.id)).toEqual(['run_fhs7_initial'])
  })

  it('keeps locale-only changes fresh but stales when a proposal enters evaluator inputs', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const withFhs = expectOk(record(assessment, 'run_wp06_fhs7', FHS))
    const withLocale = expectOk(
      attempt(withFhs, {
        type: 'setAssessmentContext',
        expectedRevision: withFhs.revision,
        assessmentId: withFhs.id,
        interfaceLocale: 'en-US',
      }),
    )
    expect(withLocale.interfaceLocale).toBe('en-US')
    expect(confirmedInputIdentity(withLocale, FHS)).toBe(confirmedInputIdentity(assessment, FHS))
    expect(isRunFresh(runOf(withLocale, 'run_wp06_fhs7'), withLocale)).toBe(true)

    // This pending denial is visible to FHS-7 as unresolved evidence, so it is
    // an evaluator input and must change the stored result's identity.
    const withProposal = expectOk(
      attempt(withLocale, {
        type: 'proposeFact',
        expectedRevision: withLocale.revision,
        assessmentId: withLocale.id,
        assertion: makeAssertion({
          id: asAssertionId('assert_wp06_proposal'),
          assessmentId: withLocale.id,
          subjectId: ids.mother,
          concept: 'history.priorBreastCancer',
          value: booleanValue('No breast cancer reported', false),
          note: 'Contradictory proposal retained for review only.',
        }),
      }),
    )
    expect(confirmedInputIdentity(withProposal, FHS)).not.toBe(confirmedInputIdentity(assessment, FHS))
    expect(runFreshness(runOf(withProposal, 'run_wp06_fhs7'), withProposal)).toBe('stale')
  })

  it('a proposed symptom changes guidance and its identity (ACT-0034)', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const withContext = expectOk(
      attempt(assessment, {
        type: 'setGuidanceContext',
        expectedRevision: assessment.revision,
        assessmentId: assessment.id,
        ageYears: 55,
        symptomatic: false,
        knownHighRisk: false,
      }),
    )
    const baseline = evaluateGuidance({ assessment: withContext })
    expect(baseline.path).toBe('routine-screening-information')
    const recorded = expectOk(record(withContext, 'run_wp06_guidance_symptom', GUIDANCE))
    expect(isRunFresh(runOf(recorded, 'run_wp06_guidance_symptom'), recorded)).toBe(true)

    const proposed = expectOk(
      attempt(recorded, {
        type: 'proposeFact',
        expectedRevision: recorded.revision,
        assessmentId: recorded.id,
        assertion: makeAssertion({
          id: asAssertionId('assert_wp06_proposed_symptom'),
          assessmentId: recorded.id,
          subjectId: ids.proband,
          concept: FACT_CONCEPTS.HISTORY_SYMPTOMS,
          value: booleanValue('Possible symptom reported', true),
        }),
      }),
    )
    expect(evaluateGuidance({ assessment: proposed }).path).toBe('symptomatic-evaluation')
    expect(confirmedInputIdentity(proposed, GUIDANCE)).not.toBe(confirmedInputIdentity(withContext, GUIDANCE))
    expect(runFreshness(runOf(proposed, 'run_wp06_guidance_symptom'), proposed)).toBe('stale')
  })

  it('a proposed laterality changes the FHS-7 payload and its identity (ACT-0034)', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const baseline = evaluateFhs7(assessment)
    const proposedAssertionId = 'assert_wp06_proposed_laterality'
    const hasLateralityProposal = (payload: typeof baseline): boolean =>
      payload.items.some((item) =>
        item.evidence.some((link) => link.kind === 'assertion' && link.id === proposedAssertionId),
      )
    expect(hasLateralityProposal(baseline)).toBe(false)
    const recorded = expectOk(record(assessment, 'run_wp06_fhs7_laterality', FHS))

    const proposed = expectOk(
      attempt(recorded, {
        type: 'proposeFact',
        expectedRevision: recorded.revision,
        assessmentId: recorded.id,
        assertion: makeAssertion({
          id: asAssertionId(proposedAssertionId),
          assessmentId: recorded.id,
          subjectId: ids.mother,
          concept: FACT_CONCEPTS.CANCER_LATERALITY,
          value: {
            original: 'bilateral breast reported',
            normalized: { kind: 'category', value: 'bilateral' },
          },
        }),
      }),
    )
    const changed = evaluateFhs7(proposed)
    expect(hasLateralityProposal(changed)).toBe(true)
    expect(confirmedInputIdentity(proposed, FHS)).not.toBe(confirmedInputIdentity(assessment, FHS))
    expect(runFreshness(runOf(proposed, 'run_wp06_fhs7_laterality'), proposed)).toBe('stale')
  })

  it('scopes jurisdiction and model population to the instruments that depend on them', () => {
    const { assessment } = buildThreeGenerationFixture()
    const withFhs = expectOk(record(assessment, 'run_wp06_fhs7', FHS))
    const withGuidance = expectOk(record(withFhs, 'run_wp06_guidance', GUIDANCE))
    const asUs = expectOk(
      attempt(withGuidance, {
        type: 'setAssessmentContext',
        expectedRevision: withGuidance.revision,
        assessmentId: withGuidance.id,
        guidanceJurisdiction: 'US',
        modelReferencePopulation: 'UNSPECIFIED',
      }),
    )

    expect(isRunFresh(runOf(asUs, 'run_wp06_fhs7'), asUs)).toBe(true)
    expect(runFreshness(runOf(asUs, 'run_wp06_guidance'), asUs)).toBe('stale')
  })

  it('stales only guidance when confirmed routing context changes', () => {
    const { assessment } = buildThreeGenerationFixture()
    const withFhs = expectOk(record(assessment, 'run_wp06_fhs7_context', FHS))
    const withGuidance = expectOk(record(withFhs, 'run_wp06_guidance_context', GUIDANCE))
    const withAge = expectOk(
      attempt(withGuidance, {
        type: 'setGuidanceContext',
        expectedRevision: withGuidance.revision,
        assessmentId: withGuidance.id,
        ageYears: 55,
        symptomatic: false,
        knownHighRisk: false,
      }),
    )
    expect(runFreshness(runOf(withAge, 'run_wp06_fhs7_context'), withAge)).toBe('current')
    expect(runFreshness(runOf(withAge, 'run_wp06_guidance_context'), withAge)).toBe('stale')
  })

  it('refuses a result whose inputs changed after evaluation began and stales accepted results', () => {
    const { assessment } = buildThreeGenerationFixture()
    const identityAtEvaluationStart = confirmedInputIdentity(assessment, FHS)
    const existing = assessment.cancerEvents['ca_mother_breast_left']
    if (existing === undefined) throw new Error('Missing maternal event')

    const edited = expectOk(
      attempt(assessment, {
        type: 'updateCancerEvent',
        expectedRevision: assessment.revision,
        assessmentId: assessment.id,
        event: { ...existing, siteDetail: 'invasive ductal carcinoma' },
      }),
    )
    expect(confirmedInputIdentity(edited, FHS)).not.toBe(identityAtEvaluationStart)

    const refused = record(edited, 'run_wp06_refused', FHS, identityAtEvaluationStart)
    expect(errorCode(refused)).toBe('INPUT_CHANGED')

    const accepted = expectOk(record(assessment, 'run_wp06_accepted', FHS))
    const afterEdit = expectOk(
      attempt(accepted, {
        type: 'updateCancerEvent',
        expectedRevision: accepted.revision,
        assessmentId: accepted.id,
        event: {
          ...accepted.cancerEvents['ca_mother_breast_left'],
          siteDetail: 'invasive ductal carcinoma',
        },
      }),
    )
    expect(runFreshness(runOf(afterEdit, 'run_wp06_accepted'), afterEdit)).toBe(
      'stale',
    )
  })

  it('requires an observed identity and marks legacy browser drafts unavailable', () => {
    const { assessment } = buildThreeGenerationFixture()
    const missingIdentity = attempt(assessment, {
      type: 'recordDerivedRun',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      run: {
        id: runId('run_wp06_no_identity'),
        assessmentId: assessment.id,
        instrument: FHS,
        version: 'v1',
        inputRevision: assessment.revision,
        inputIdentity: confirmedInputIdentity(assessment, FHS),
        createdAt: fixtureTimestamp(81),
        payload: {},
      },
    })
    expect(issueCodes(missingIdentity)).toContain('INPUT_IDENTITY_REQUIRED')

    // A WP-05 localStorage draft is plain JSON: its legacy run has no input
    // identity, survives validation, but cannot be presented as current.
    const draft = JSON.parse(JSON.stringify(assessment)) as Assessment
    expect(validateAssessment(draft)).toEqual([])
    expect(runFreshness(runOf(draft, 'run_fhs7_initial'), draft)).toBe(
      'unavailable',
    )
    expect(unavailableRuns(draft).map((run) => run.id)).toEqual(['run_fhs7_initial'])
  })
})
