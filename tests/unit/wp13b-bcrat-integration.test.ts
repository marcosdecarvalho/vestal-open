import { describe, expect, it } from 'vitest'
import {
  applyCommand,
  asAssertionId,
  asAssessmentId,
  asDerivedRunId,
  asPersonId,
  asRevision,
  buildReadModel,
  buildThreeGenerationFixture,
  confirmedInputIdentity,
  FACT_CONCEPTS,
  fixtureTimestamp,
  integerValue,
  isRunFresh,
  makeAssertion,
  makeContext,
  makePerson,
  runFreshness,
} from '../../src/domain/assessment'
import type { Assessment, AssessmentCommand } from '../../src/domain/assessment'
import {
  BCRAT_INSTRUMENT,
  BCRAT_MAPPING_VERSION,
  mapAssessmentToBcrat,
} from '../../src/domain/instruments'
import {
  BCRAT_CORE_VERSION,
  BCRAT_REFERENCE_VERSION,
} from '../../src/domain/instruments/bcrat-core/index.ts'
import {
  bcratReportStateOf,
  evaluateBcrat,
  latestBcratRun,
} from '../../src/server/assessment/bcrat-service'
import { buildPatientReport } from '../../src/server/assessment/report'
import { parseSyntheticGuestDraft } from '../../src/server/assessment/saved'
import {
  buildPatientShareMessage,
  buildPatientSubmitMessage,
} from '../../src/server/cases/requests'
import { createEmptyState, seedState } from '../../src/server/cases/seed'
import { applyOperation, patientCaseIdFor, patientReportIdFor } from '../../src/server/cases/state'
import type { CaseState, SavedAssessment } from '../../src/server/cases/types'
import {
  OWNER_ACTOR_ID,
  PHYSICIAN_BR_ACTOR_ID,
} from '../../src/server/auth/credentials'
import { approvedArtificialBundle, artificialParameterBundle } from '../helpers/artificial-bcrat-parameters.ts'
import {
  addBcratFactsToGuestFixture,
  buildEligibleBcratAssessment,
  unknownValue,
} from '../helpers/eligible-bcrat-assessment.ts'

const NOW = '2026-11-27T10:00:00.000Z'
const PATIENT = 'actor_patient_cccccccccccc'
const ASSESSMENT = asAssessmentId('asm_patient_cccccccccccc')

const bundle = approvedArtificialBundle()

function mapFixture(overrides: Parameters<typeof buildEligibleBcratAssessment>[0] = {}) {
  return buildEligibleBcratAssessment(overrides).assessment
}

function guestWithBcratFacts(
  options: Parameters<typeof addBcratFactsToGuestFixture>[1] = {},
): Assessment {
  return addBcratFactsToGuestFixture(buildThreeGenerationFixture().assessment, options)
}

function run(state: CaseState, message: Parameters<typeof applyOperation>[1], deps = {}) {
  const applied = applyOperation(state, message, deps)
  return { ...applied.result, state: applied.state }
}

function seeded(): CaseState {
  return seedState(createEmptyState())
}

function patient(state: CaseState): CaseState {
  const result = run(state, {
    op: 'patientSession',
    actorId: PATIENT,
    alias: 'Paciente sintético',
    locale: 'pt-BR',
    now: NOW,
  })
  expect(result.status).toBe(200)
  return result.state
}

function adopted(state: CaseState, payload: Assessment, deps = {}): CaseState {
  const result = run(
    patient(state),
    {
      op: 'patientAdopt',
      actorId: PATIENT,
      now: NOW,
      assessmentId: '',
      idempotencyKey: 'key_adopt_wp13b',
      payload,
      locale: 'pt-BR',
    },
    deps,
  )
  expect(result.status).toBe(200)
  return result.state
}

const saved = (state: CaseState): SavedAssessment => {
  const record = state.assessments[ASSESSMENT]
  expect(record).toBeDefined()
  return record as SavedAssessment
}

describe('WP-13B confirmed-fact mapping', () => {
  it('maps an eligible assessment to all required typed inputs', () => {
    const mapped = mapAssessmentToBcrat(mapFixture())
    expect(mapped.status).toBe('eligible')
    expect(mapped.reasonCodes).toEqual([])
    expect(mapped.exactAgeYears).toBe(50)
    expect(mapped.referenceGroup).toBe(1)
    expect(mapped.family).toMatchObject({ state: 'value', count: 1, source: 'pedigree-and-direct' })
    expect(mapped.input).toMatchObject({
      referencePopulation: 'US_SEER_CANCER_STATISTICS',
      referenceGroup: 1,
      assessmentAgeYears: 50,
      ageAtMenarche: { kind: 'value', value: 13 },
      ageAtFirstLiveBirth: { kind: 'age', ageYears: 25 },
      biopsyCount: { kind: 'value', value: 1 },
      atypicalHyperplasia: 'absent',
      firstDegreeBreastCancerCount: { kind: 'value', value: 1 },
    })
  })

  it('counts each affected mother, sister and daughter once and ignores ineligible relations', () => {
    const mapped = mapAssessmentToBcrat(
      mapFixture({
        includeDaughter: true,
        includeFullSister: true,
        includeHalfSister: true,
        includePartner: true,
        duplicateMotherCancerEvent: true,
        secondCancerOnMother: true,
        directCount: 1,
      }),
    )
    expect(mapped.status).toBe('eligible')
    expect(mapped.family.count).toBe(1)
    expect(mapped.input?.firstDegreeBreastCancerCount).toEqual({ kind: 'value', value: 1 })
  })

  it('rejects a direct count that conflicts with confirmed pedigree evidence', () => {
    const mapped = mapAssessmentToBcrat(mapFixture({ directCount: 2 }))
    expect(mapped.status).toBe('conflict')
    expect(mapped.reasonCodes).toContain('family.countConflict')
    expect(mapped.input).toBeUndefined()
  })

  it('refuses unsupported population, missing exact age and absent coverage', () => {
    expect(
      mapAssessmentToBcrat(
        mapFixture({ facts: { [FACT_CONCEPTS.MODEL_US_REFERENCE_SUBGROUP]: unknownValue() } }),
      ).status,
    ).toBe('unsupported-population')
    expect(
      mapAssessmentToBcrat(
        mapFixture({ facts: { [FACT_CONCEPTS.ASSESSMENT_EXACT_AGE_YEARS]: unknownValue() } }),
      ).status,
    ).toBe('incomplete')
    const uncovered = mapAssessmentToBcrat(
      mapFixture({ omit: [FACT_CONCEPTS.BCRAT_FAMILY_COVERAGE_COMPLETE] }),
    )
    expect(uncovered.status).toBe('incomplete')
    expect(uncovered.family.count).toBeUndefined()
    expect(uncovered.reasonCodes).toContain('family.coverageIncomplete')
  })

  it('maps explicit unknowns to engine sentinels without turning them into zero', () => {
    const unknownBiopsy = mapAssessmentToBcrat(
      mapFixture({
        facts: {
          [FACT_CONCEPTS.REPRODUCTIVE_BIOPSY_COUNT]: unknownValue('biopsy not documented'),
        },
      }),
    )
    expect(unknownBiopsy.status).toBe('eligible')
    expect(unknownBiopsy.input?.biopsyCount).toEqual({ kind: 'unknown' })
    expect(unknownBiopsy.input?.atypicalHyperplasia).toBe('unknown')
    expect(unknownBiopsy.reasonCodes).toContain('reproductive.atypiaHeldUnknownWithoutBiopsy')

    const zeroBiopsy = mapAssessmentToBcrat(
      mapFixture({
        facts: {
          [FACT_CONCEPTS.REPRODUCTIVE_BIOPSY_COUNT]: integerValue('no biopsies', 0),
          [FACT_CONCEPTS.REPRODUCTIVE_ATYPIA]: {
            original: 'atypia present',
            normalized: { kind: 'category', value: 'present' },
          },
        },
      }),
    )
    expect(zeroBiopsy.status).toBe('eligible')
    expect(zeroBiopsy.input?.biopsyCount).toEqual({ kind: 'value', value: 0 })
    expect(zeroBiopsy.input?.atypicalHyperplasia).toBe('unknown')
  })

  it('exposes a conflicting fact instead of silently using the confirmed value', () => {
    const base = mapFixture()
    const probandId = buildReadModel(base).proband!.id
    const outcome = applyCommand(
      base,
      {
        type: 'proposeFact',
        expectedRevision: base.revision,
        assessmentId: base.id,
        assertion: makeAssertion({
          id: asAssertionId('assert_wp13b_conflict'),
          assessmentId: base.id,
          subjectId: probandId,
          concept: FACT_CONCEPTS.REPRODUCTIVE_MENARCHE_AGE,
          value: integerValue('conflicting menarche', 15),
          source: 'manual',
        }),
      },
      makeContext({ actorId: base.ownerId, role: 'owner' }, 'wp13b_conflict', fixtureTimestamp(9_000)),
    )
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    const mapped = mapAssessmentToBcrat(outcome.assessment)
    expect(mapped.status).toBe('conflict')
    expect(mapped.reasonCodes).toContain('reproductive.menarcheAge.conflicting')
    expect(mapped.input).toBeUndefined()
  })
})

describe('WP-13B server-only calculation', () => {
  it('calculates both horizons from injected parameters and preserves unrounded values', () => {
    const result = evaluateBcrat(mapFixture(), { bundle })
    expect(result.status).toBe('eligible')
    expect(result.horizons).toBeDefined()
    const { fiveYear, throughAge90 } = result.horizons!
    expect(fiveYear.horizonEndAgeYears).toBe(55)
    expect(throughAge90.horizonEndAgeYears).toBe(90)
    for (const horizon of [fiveYear, throughAge90]) {
      expect(horizon.probability).toBeGreaterThanOrEqual(0)
      expect(horizon.probability).toBeLessThanOrEqual(1)
      expect(horizon.rawPercentagePoints).toBeCloseTo(horizon.probability * 100, 12)
      expect(horizon.probability).toBe(horizon.rawPercentagePoints / 100)
    }
    expect(result.engineVersion).toBe(BCRAT_CORE_VERSION)
    expect(result.referenceVersion).toBe(BCRAT_REFERENCE_VERSION)
    expect(result.modelVersion).toBe('artificial-model-0.0.0')
    expect(result.parameterVersion).toBe('artificial-parameters-0.0.0')
    expect(result.parameterSha256).toBeDefined()
  })

  it('stays unavailable without injected parameters and rejects unapproved or test-only bundles', () => {
    const assessment = mapFixture()
    const missing = evaluateBcrat(assessment)
    expect(missing.horizons).toBeUndefined()
    expect(missing.reasonCodes).toContain('parameters.unavailable')

    const unapproved = evaluateBcrat(assessment, { bundle: artificialParameterBundle('pending') })
    expect(unapproved.horizons).toBeUndefined()
    expect(unapproved.reasonCodes.some((code) => code.startsWith('parameters.parameter.'))).toBe(true)

    const testOnly = evaluateBcrat(assessment, {
      bundle: artificialParameterBundle('test-only'),
      allowTestOnlyParameters: false,
    })
    expect(testOnly.horizons).toBeUndefined()
    expect(testOnly.reasonCodes).toContain('parameters.parameter.testOnly')
  })

  it('stores the server result on the authoritative revision and discards client results', () => {
    const state = adopted(seeded(), guestWithBcratFacts(), { bundle })
    const assessment = saved(state).assessment
    const bcratRun = latestBcratRun(assessment)
    expect(bcratRun?.version).toBe(BCRAT_MAPPING_VERSION)
    expect(bcratRun?.inputIdentity).toBe(confirmedInputIdentity(assessment, BCRAT_INSTRUMENT))
    const payload = bcratRun?.payload as { horizons?: Record<string, { probability: number }> }
    expect(payload.horizons?.fiveYear?.probability).toBeGreaterThan(0)
    expect(payload.horizons?.throughAge90?.probability).toBeGreaterThan(
      payload.horizons!.fiveYear!.probability,
    )

    const forged = run(state, {
      op: 'patientSave',
      actorId: PATIENT,
      now: NOW,
      assessmentId: ASSESSMENT,
      expectedRevision: asRevision(saved(state).revision),
      idempotencyKey: 'key_forged_result',
      payload: [
        {
          type: 'recordDerivedRun',
          expectedRevision: asRevision(saved(state).revision),
          assessmentId: ASSESSMENT,
          expectedInputIdentity: confirmedInputIdentity(assessment, BCRAT_INSTRUMENT),
          run: {
            id: asDerivedRunId('run_forged_bcrat'),
            assessmentId: ASSESSMENT,
            instrument: BCRAT_INSTRUMENT,
            version: BCRAT_MAPPING_VERSION,
            inputRevision: assessment.revision,
            inputIdentity: confirmedInputIdentity(assessment, BCRAT_INSTRUMENT),
            createdAt: NOW,
            payload: { status: 'eligible', horizons: { fiveYear: { probability: 0.999999 } } },
          },
        },
      ] as AssessmentCommand[],
    })
    expect(forged.status).toBe(200)
    const forgedRuns = Object.values(saved(forged.state).assessment.derivedRuns).filter(
      (derived) => derived.instrument === BCRAT_INSTRUMENT,
    )
    expect(forgedRuns.some((derived) => derived.id === 'run_forged_bcrat')).toBe(false)
    expect(forgedRuns.length).toBeGreaterThan(0)
    for (const derived of forgedRuns) {
      expect(derived.id).toMatch(/^derive_/)
      expect(JSON.stringify(derived.payload).includes('0.999999')).toBe(false)
    }
    expect(saved(forged.state).assessment.derivedRuns[bcratRun!.id]).toEqual(bcratRun)
  })

  it('rejects a client draft that declares its own BCRAT result', () => {
    const base = guestWithBcratFacts()
    const forged = {
      ...base,
      derivedRuns: {
        run_forged: {
          id: 'run_forged',
          assessmentId: base.id,
          instrument: BCRAT_INSTRUMENT,
          version: BCRAT_MAPPING_VERSION,
          inputRevision: base.revision,
          inputIdentity: confirmedInputIdentity(base, BCRAT_INSTRUMENT),
          createdAt: NOW,
          payload: { probability: 0.42 },
        },
      },
    }
    expect(parseSyntheticGuestDraft(forged)).toBeUndefined()
    expect(parseSyntheticGuestDraft(base)).toBeDefined()
  })

  it('stales on a mapped-fact change but not on a locale-only change', () => {
    const state = adopted(seeded(), guestWithBcratFacts(), { bundle })
    const before = saved(state).assessment
    const initialBcratRun = latestBcratRun(before)!
    expect(runFreshness(initialBcratRun, before)).toBe('current')

    const localeChange = run(state, {
      op: 'patientSave',
      actorId: PATIENT,
      now: NOW,
      assessmentId: ASSESSMENT,
      expectedRevision: before.revision,
      idempotencyKey: 'key_locale_only',
      payload: [
        {
          type: 'setAssessmentContext',
          expectedRevision: before.revision,
          assessmentId: ASSESSMENT,
          interfaceLocale: 'en-US',
        },
      ] as AssessmentCommand[],
    })
    expect(localeChange.status).toBe(200)
    const localized = saved(localeChange.state).assessment
    expect(isRunFresh(latestBcratRun(localized)!, localized)).toBe(true)

    const probandId = buildReadModel(localized).proband!.id
    const factChange = run(localeChange.state, {
      op: 'patientSave',
      actorId: PATIENT,
      now: NOW,
      assessmentId: ASSESSMENT,
      expectedRevision: localized.revision,
      idempotencyKey: 'key_fact_change',
      payload: [
        {
          type: 'proposeFact',
          expectedRevision: localized.revision,
          assessmentId: ASSESSMENT,
          assertion: makeAssertion({
            id: asAssertionId('assert_wp13b_age_change'),
            assessmentId: ASSESSMENT,
            subjectId: probandId,
            concept: FACT_CONCEPTS.ASSESSMENT_EXACT_AGE_YEARS,
            value: integerValue('age 55 at assessment', 55),
            source: 'manual',
          }),
        },
        {
          type: 'confirmFact',
          expectedRevision: asRevision(localized.revision + 1),
          assessmentId: ASSESSMENT,
          assertionId: asAssertionId('assert_wp13b_age_change'),
        },
      ] as AssessmentCommand[],
    })
    expect(factChange.status).toBe(200)
    const changed = saved(factChange.state).assessment
    expect(runFreshness(latestBcratRun(changed)!, changed)).toBe('stale')
  })

  it('does not stale on an unrelated pedigree edit', () => {
    const state = adopted(seeded(), guestWithBcratFacts(), { bundle })
    const before = saved(state).assessment
    const unrelated = run(state, {
      op: 'patientSave',
      actorId: PATIENT,
      now: NOW,
      assessmentId: ASSESSMENT,
      expectedRevision: before.revision,
      idempotencyKey: 'key_unrelated_person',
      payload: [
        {
          type: 'addPerson',
          expectedRevision: before.revision,
          assessmentId: ASSESSMENT,
          person: makePerson({
            id: asPersonId('person_unrelated_second_degree'),
            assessmentId: ASSESSMENT,
            displayName: 'Unrelated second-degree relative',
            sexAssignedAtBirth: 'female',
          }),
        },
      ] as AssessmentCommand[],
    })
    expect(unrelated.status).toBe(200)
    const after = saved(unrelated.state).assessment
    expect(runFreshness(latestBcratRun(after)!, after)).toBe('current')
  })
})

describe('WP-13B number-free report, frozen evidence and clinician views', () => {
  it('publishes status and provenance without probabilities in either locale', () => {
    const state = adopted(seeded(), guestWithBcratFacts(), { bundle })
    const pt = buildPatientReport(saved(state).assessment, 'report_pt', NOW, 'pt-BR')
    const en = buildPatientReport(saved(state).assessment, 'report_en', NOW, 'en-US')
    for (const report of [pt, en]) {
      expect(report.bcrat.available).toBe(false)
      expect(report.bcrat.status).toBe('eligible')
      expect(report.bcrat.state).toBe('current')
      expect(report.bcrat.inputIdentity).toBeDefined()
      expect(JSON.stringify(report).includes('"probability"')).toBe(false)
      expect(JSON.stringify(report).includes('incidenceByFiveYearBand')).toBe(false)
    }
    expect(pt.bcrat).toEqual(en.bcrat)
    expect(bcratReportStateOf(saved(state).assessment).reasonCodes).toEqual([])
  })

  it('freezes both submitted revisions and keeps the earlier snapshot after a later share', () => {
    let state = adopted(seeded(), guestWithBcratFacts(), { bundle })
    state = run(state, {
      op: 'patientSave',
      actorId: PATIENT,
      now: NOW,
      assessmentId: ASSESSMENT,
      expectedRevision: saved(state).revision,
      idempotencyKey: 'key_wp13b_locale',
      payload: [
        {
          type: 'setAssessmentContext',
          expectedRevision: asRevision(saved(state).revision),
          assessmentId: ASSESSMENT,
          interfaceLocale: 'en-US',
        },
      ] as AssessmentCommand[],
    }).state
    const submit = run(
      state,
      buildPatientSubmitMessage(
        {
          assessmentId: ASSESSMENT,
          expectedRevision: saved(state).revision,
          jurisdiction: 'BR',
          idempotencyKey: 'key_wp13b_submit',
        },
        PATIENT,
        NOW,
      ),
      { bundle },
    )
    expect(submit.status).toBe(200)
    const caseId = patientCaseIdFor('key_wp13b_submit')
    const firstRevision = saved(submit.state).revision

    const shareResult = run(
      submit.state,
      buildPatientShareMessage(
        {
          caseId,
          expectedCaseRevision: 1,
          expectedAssessmentRevision: firstRevision,
          idempotencyKey: 'key_wp13b_share',
        },
        PATIENT,
        NOW,
      ),
      { bundle },
    )
    // A share requires a newer saved revision; save one before sharing.
    expect(shareResult.body).toMatchObject({ code: 'no_newer_revision' })
    const newer = run(shareResult.state, {
      op: 'patientSave',
      actorId: PATIENT,
      now: NOW,
      assessmentId: ASSESSMENT,
      expectedRevision: firstRevision,
      idempotencyKey: 'key_wp13b_newer',
      payload: [
        {
          type: 'setAssessmentContext',
          expectedRevision: asRevision(firstRevision),
          assessmentId: ASSESSMENT,
          interfaceLocale: 'pt-BR',
        },
      ] as AssessmentCommand[],
    })
    expect(newer.status).toBe(200)
    const shared = run(
      newer.state,
      buildPatientShareMessage(
        {
          caseId,
          expectedCaseRevision: 1,
          expectedAssessmentRevision: saved(newer.state).revision,
          idempotencyKey: 'key_wp13b_share',
        },
        PATIENT,
        NOW,
      ),
      { bundle },
    )
    expect(shared.status).toBe(200)

    const record = shared.state.cases[caseId]!
    expect(record.bcratProbability).toBeNull()
    expect(record.bcratDistribution).toBeNull()
    expect(record.bcratStatus).toBe('eligible')
    expect(record.patientLink?.snapshots).toHaveLength(2)

    for (const revision of [firstRevision, saved(newer.state).revision]) {
      const detail = run(shared.state, {
        op: 'detail',
        actorId: PHYSICIAN_BR_ACTOR_ID,
        now: NOW,
        caseId,
      })
      expect(detail.status).toBe(200)
      expect((detail.body as { bcratStatus?: string }).bcratStatus).toBe('eligible')
      for (const renderLocale of ['pt-BR', 'en-US'] as const) {
        const exported = run(shared.state, {
          op: 'export',
          actorId: OWNER_ACTOR_ID,
          now: NOW,
          caseId,
          revision,
          renderLocale,
        })
        expect(exported.status).toBe(200)
        const body = exported.body as {
          snapshot: { probabilityAvailable: boolean; reportId?: string }
          evidence: {
            state: string
            report?: {
              bcrat: { available: boolean; status: string }
              interfaceLocale: string
            }
          }
        }
        expect(body.snapshot.probabilityAvailable).toBe(false)
        expect(body.evidence.state).toBe('available')
        expect(body.evidence.report?.bcrat.available).toBe(false)
        expect(body.evidence.report?.bcrat.status).toBe('eligible')
        expect(body.evidence.report?.interfaceLocale).toBe(renderLocale)
        expect(JSON.stringify(body).includes('"probability"')).toBe(false)
      }
    }

    const oldReport = run(shared.state, {
      op: 'patientReport',
      actorId: PATIENT,
      now: NOW,
      assessmentId: ASSESSMENT,
      renderLocale: 'pt-BR',
      reportId: 'report_probe',
      revision: firstRevision,
    })
    expect(oldReport.status).toBe(200)
    expect((oldReport.body as { reportId: string }).reportId).toBe(
      patientReportIdFor('submit', 'key_wp13b_submit'),
    )
  })
})
