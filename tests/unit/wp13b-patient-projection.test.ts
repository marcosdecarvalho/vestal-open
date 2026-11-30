import { describe, expect, it } from 'vitest'
import { asRevision, buildThreeGenerationFixture } from '../../src/domain/assessment'
import type { Assessment } from '../../src/domain/assessment'
import { latestBcratRun } from '../../src/server/assessment/bcrat-service'
import { projectPatientAssessment } from '../../src/server/assessment/patient-projection'
import {
  buildPatientShareMessage,
  buildPatientSubmitMessage,
} from '../../src/server/cases/requests'
import { createEmptyState, seedState } from '../../src/server/cases/seed'
import { applyOperation, patientCaseIdFor } from '../../src/server/cases/state'
import type { CaseState } from '../../src/server/cases/types'
import { approvedArtificialBundle } from '../helpers/artificial-bcrat-parameters.ts'
import { addBcratFactsToGuestFixture } from '../helpers/eligible-bcrat-assessment.ts'

const NOW = '2026-11-29T12:00:00.000Z'
const PATIENT = 'actor_patient_dddddddddddd'
const ASSESSMENT = `asm_${PATIENT.slice('actor_'.length)}`
const IDOPT = 'key_projection_adopt'
const bundle = approvedArtificialBundle()

function run(state: CaseState, message: Parameters<typeof applyOperation>[1], deps = {}) {
  const applied = applyOperation(state, message, deps)
  return { ...applied.result, state: applied.state }
}

function seeded(): CaseState {
  return seedState(createEmptyState())
}

function withPatient(state: CaseState): CaseState {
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

function guest(): Assessment {
  return addBcratFactsToGuestFixture(buildThreeGenerationFixture().assessment)
}

function adoptMessage(payload: Assessment, key = IDOPT, locale: 'pt-BR' | 'en-US' = 'pt-BR') {
  return {
    op: 'patientAdopt' as const,
    actorId: PATIENT,
    now: NOW,
    assessmentId: '',
    idempotencyKey: key,
    payload,
    locale,
  }
}

function saveMessage(state: CaseState, key: string, locale: 'pt-BR' | 'en-US') {
  const current = state.assessments[ASSESSMENT]!
  return {
    op: 'patientSave' as const,
    actorId: PATIENT,
    now: NOW,
    assessmentId: ASSESSMENT,
    expectedRevision: current.revision,
    idempotencyKey: key,
    payload: [
      {
        type: 'setAssessmentContext' as const,
        expectedRevision: asRevision(current.revision),
        assessmentId: ASSESSMENT,
        interfaceLocale: locale,
      },
    ],
  }
}

function authoritative(state: CaseState): Assessment {
  const record = state.assessments[ASSESSMENT]
  expect(record).toBeDefined()
  return record!.assessment
}

function expectNoNumbers(value: unknown): void {
  const text = JSON.stringify(value)
  expect(text.includes('"probability"')).toBe(false)
  expect(text.includes('incidenceByFiveYearBand')).toBe(false)
  expect(text.includes('rawPercentagePoints')).toBe(false)
}

function expectBothHorizons(assessment: Assessment): void {
  const payload = latestBcratRun(assessment)?.payload as
    | { horizons?: Record<string, { probability: number }> }
    | undefined
  expect(payload?.horizons?.fiveYear?.probability).toBeGreaterThan(0)
  expect(payload?.horizons?.throughAge90?.probability).toBeGreaterThan(
    payload!.horizons!.fiveYear!.probability,
  )
}

describe('WP-13B number-free patient response projection', () => {
  it('never mutates the authoritative assessment while projecting a client copy', () => {
    const authoritativeAssessment = authoritative(
      run(withPatient(seeded()), adoptMessage(guest()), { bundle }).state,
    )
    const originalRun = latestBcratRun(authoritativeAssessment)!
    const projected = projectPatientAssessment(authoritativeAssessment)
    expect(projected).not.toBe(authoritativeAssessment)
    expect(projected.derivedRuns).not.toBe(authoritativeAssessment.derivedRuns)
    expect(projected.persons).toBe(authoritativeAssessment.persons)
    expect(Object.values(projected.derivedRuns)[0]?.payload).toEqual({})
    expect(originalRun.payload).toBe(authoritativeAssessment.derivedRuns[originalRun.id]?.payload)
    expectBothHorizons(authoritativeAssessment)
  })

  it('projects adopt responses and stored replay bodies while server runs keep both horizons', () => {
    const result = run(withPatient(seeded()), adoptMessage(guest()), { bundle })
    expect(result.status).toBe(200)
    expectBothHorizons(authoritative(result.state))
    expectNoNumbers(result.body)
    const response = result.body as { assessment: Assessment }
    for (const derived of Object.values(response.assessment.derivedRuns)) {
      expect(derived.payload).toEqual({})
    }
    const recorded = result.state.idempotency[IDOPT]
    expect(recorded).toBeDefined()
    expectNoNumbers(recorded!.response)

    const replay = run(result.state, adoptMessage(guest()), { bundle })
    expect(replay.status).toBe(200)
    expect(replay.body).toEqual(result.body)
    expectNoNumbers(replay.body)
    expect(replay.state).toBe(result.state)

    const conflict = run(result.state, adoptMessage(guest(), IDOPT, 'en-US'), { bundle })
    expect(conflict.status).toBe(409)
    expect(conflict.body).toMatchObject({ code: 'idempotency_conflict' })
  })

  it('projects load after adopt without changing the authoritative run', () => {
    const adopted = run(withPatient(seeded()), adoptMessage(guest()), { bundle })
    const loaded = run(adopted.state, {
      op: 'patientLoad',
      actorId: PATIENT,
      now: NOW,
    })
    expect(loaded.status).toBe(200)
    expectNoNumbers(loaded.body)
    const body = loaded.body as { assessment: Assessment }
    expect(body.assessment.revision).toBe(adopted.state.assessments[ASSESSMENT]!.revision)
    expect(body.assessment.persons).toEqual(authoritative(adopted.state).persons)
    expectBothHorizons(authoritative(adopted.state))
  })

  it('projects save responses and replay bodies while canonical commands still replay', () => {
    const adopted = run(withPatient(seeded()), adoptMessage(guest()), { bundle })
    const key = 'key_projection_save'
    const message = saveMessage(adopted.state, key, 'en-US')
    const saved = run(adopted.state, message, { bundle })
    expect(saved.status).toBe(200)
    expectNoNumbers(saved.body)
    expectBothHorizons(authoritative(saved.state))
    expect(authoritative(saved.state).interfaceLocale).toBe('en-US')
    expectNoNumbers(saved.state.idempotency[key]!.response)

    const replay = run(saved.state, message, { bundle })
    expect(replay.status).toBe(200)
    expect(replay.body).toEqual(saved.body)
    expectNoNumbers(replay.body)

    const stale = run(saved.state, {
      ...saveMessage(saved.state, 'key_projection_stale', 'pt-BR'),
      expectedRevision: asRevision(authoritative(saved.state).revision - 1),
    }, { bundle })
    expect(stale.status).toBe(409)
    expect(stale.body).toMatchObject({ code: 'revision_conflict' })
  })

  it('projects compatible older replay records that stored an unprojected assessment', () => {
    const adopted = run(withPatient(seeded()), adoptMessage(guest()), { bundle })
    const full = authoritative(adopted.state)
    expectBothHorizons(full)
    const legacy = {
      ...adopted.state,
      idempotency: {
        ...adopted.state.idempotency,
        [IDOPT]: {
          ...adopted.state.idempotency[IDOPT]!,
          response: {
            ...(adopted.body as { actor: unknown; saved: unknown }),
            assessment: full,
          },
        },
      },
    }
    // Simulate a compatible older record that stored the unprojected body.
    expect(JSON.stringify(legacy.idempotency[IDOPT]!.response).includes('"probability"')).toBe(true)

    const replay = run(legacy, adoptMessage(guest()), { bundle })
    expect(replay.status).toBe(200)
    expectNoNumbers(replay.body)
    const response = replay.body as { assessment: Assessment }
    expect(response.assessment.revision).toBe(full.revision)
    for (const derived of Object.values(response.assessment.derivedRuns)) {
      expect(derived.payload).toEqual({})
    }
    expectBothHorizons(authoritative(legacy))
  })

  it('keeps earlier frozen submitted revisions number-free alongside server-side horizons', () => {
    let state = run(withPatient(seeded()), adoptMessage(guest()), { bundle }).state
    const firstRevision = authoritative(state).revision
    const submit = run(
      state,
      buildPatientSubmitMessage(
        {
          assessmentId: ASSESSMENT,
          expectedRevision: firstRevision,
          jurisdiction: 'BR',
          idempotencyKey: 'key_projection_submit',
        },
        PATIENT,
        NOW,
      ),
      { bundle },
    )
    expect(submit.status).toBe(200)
    state = submit.state
    const caseId = patientCaseIdFor('key_projection_submit')

    state = run(state, saveMessage(state, 'key_projection_newer', 'pt-BR'), { bundle }).state
    const shared = run(
      state,
      buildPatientShareMessage(
        {
          caseId,
          expectedCaseRevision: 1,
          expectedAssessmentRevision: authoritative(state).revision,
          idempotencyKey: 'key_projection_share',
        },
        PATIENT,
        NOW,
      ),
      { bundle },
    )
    expect(shared.status).toBe(200)

    const earlier = run(shared.state, {
      op: 'patientReport',
      actorId: PATIENT,
      now: NOW,
      assessmentId: ASSESSMENT,
      renderLocale: 'en-US',
      reportId: `report_projection_${firstRevision}`,
      revision: firstRevision,
    })
    expect(earlier.status).toBe(200)
    expectNoNumbers(earlier.body)
    expect((earlier.body as { source: string }).source).toBe('submitted')
    expectBothHorizons(authoritative(shared.state))
  })
})
