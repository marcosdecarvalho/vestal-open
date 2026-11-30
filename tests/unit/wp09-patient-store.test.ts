import { describe, expect, it } from 'vitest'
import {
  asActorId,
  asAssessmentId,
  asDerivedRunId,
  asRevision,
  buildThreeGenerationFixture,
  confirmedInputIdentity,
} from '../../src/domain/assessment'
import type { AssessmentCommand } from '../../src/domain/assessment'
import { evaluateFhs7, FHS7_INSTRUMENT, FHS7_VERSION } from '../../src/domain/instruments'
import {
  OWNER_ACTOR_ID,
  PHYSICIAN_BR_ACTOR_ID,
  PHYSICIAN_US_ACTOR_ID,
} from '../../src/server/auth/credentials'
import {
  buildPatientShareMessage,
  buildPatientSubmitMessage,
} from '../../src/server/cases/requests'
import {
  createEmptyState,
  normalizeState,
  seedState,
} from '../../src/server/cases/seed'
import {
  applyOperation,
  patientCaseIdFor,
  patientReportIdFor,
  type StoreMessage,
} from '../../src/server/cases/state'
import type { CaseRecord, CaseState, MutationRequest, SavedAssessment } from '../../src/server/cases/types'

const NOW = '2026-11-27T10:00:00.000Z'
const PATIENT = 'actor_patient_aaaaaaaaaaaa'
const OTHER_PATIENT = 'actor_patient_bbbbbbbbbbbb'
const ASSESSMENT = 'asm_patient_aaaaaaaaaaaa'

function seeded(): CaseState {
  return seedState(createEmptyState())
}

function run(state: CaseState, message: StoreMessage) {
  const applied = applyOperation(state, message)
  return { ...applied.result, state: applied.state }
}

function patient(state: CaseState, actorId = PATIENT): CaseState {
  const result = run(state, {
    op: 'patientSession',
    actorId,
    alias: 'Paciente sintético',
    locale: 'pt-BR',
    now: NOW,
  })
  expect(result.status).toBe(200)
  return result.state
}

function adopted(state: CaseState, actorId = PATIENT): CaseState {
  const result = run(state, {
    op: 'patientAdopt',
    actorId,
    now: NOW,
    assessmentId: '',
    idempotencyKey: 'key_adopt_0001',
    payload: buildThreeGenerationFixture().assessment,
    locale: 'pt-BR',
  })
  expect(result.status).toBe(200)
  return result.state
}

function saved(state: CaseState, assessmentId = ASSESSMENT): SavedAssessment {
  const record = state.assessments[assessmentId]
  expect(record).toBeDefined()
  return record as SavedAssessment
}

function contextCommand(
  state: CaseState,
  interfaceLocale: 'pt-BR' | 'en-US',
  atRevision = saved(state).revision,
  assessmentId = ASSESSMENT,
): AssessmentCommand {
  return {
    type: 'setAssessmentContext',
    expectedRevision: asRevision(atRevision),
    assessmentId: asAssessmentId(assessmentId),
    interfaceLocale,
  }
}

function persistCommands(
  state: CaseState,
  commands: readonly AssessmentCommand[],
  key: string,
  actorId = PATIENT,
  expectedRevision = saved(state).revision,
) {
  return run(state, {
    op: 'patientSave',
    actorId,
    now: NOW,
    assessmentId: ASSESSMENT,
    expectedRevision,
    idempotencyKey: key,
    payload: commands,
  })
}

function submit(state: CaseState, key = 'key_submit_0001') {
  const record = saved(state)
  return run(
    state,
    buildPatientSubmitMessage(
      {
        assessmentId: record.assessmentId,
        expectedRevision: record.revision,
        jurisdiction: 'BR',
        idempotencyKey: key,
      },
      PATIENT,
      NOW,
    ),
  )
}

function share(
  state: CaseState,
  caseId: string,
  expectedCaseRevision: number,
  expectedAssessmentRevision: number,
  key = 'key_share_0001',
) {
  return run(
    state,
    buildPatientShareMessage(
      { caseId, expectedCaseRevision, expectedAssessmentRevision, idempotencyKey: key },
      PATIENT,
      NOW,
    ),
  )
}

function patientReport(
  state: CaseState,
  revision?: number,
  actorId = PATIENT,
  renderLocale: 'pt-BR' | 'en-US' = 'en-US',
) {
  return run(state, {
    op: 'patientReport',
    actorId,
    now: NOW,
    assessmentId: ASSESSMENT,
    renderLocale,
    reportId: 'report_probe',
    ...(revision === undefined ? {} : { revision }),
  })
}

function exportCase(
  state: CaseState,
  caseId: string,
  actorId: string,
  revision?: number,
  renderLocale: 'pt-BR' | 'en-US' = 'pt-BR',
) {
  return run(state, {
    op: 'export',
    actorId,
    now: NOW,
    caseId,
    renderLocale,
    ...(revision === undefined ? {} : { revision }),
  })
}

function mutate(state: CaseState, actorId: string, request: MutationRequest) {
  return run(state, { op: 'mutate', actorId, now: NOW, request })
}

describe('WP-09 patient identity and authoritative revision', () => {
  it('upgrades a persisted WP-08 schema-v1 snapshot without losing the cohort', () => {
    const legacy = { ...createEmptyState() } as unknown as Record<string, unknown>
    delete legacy.patients
    delete legacy.assessments
    legacy.schemaVersion = 1
    const normalized = normalizeState(legacy as unknown as CaseState)
    expect(normalized.schemaVersion).toBe(3)
    expect(normalized.patients).toEqual({})
    expect(normalized.assessments).toEqual({})
    expect(normalized.cases).toEqual((legacy as unknown as CaseState).cases)
  })

  it('rejects patient operations without an active patient session', () => {
    const state = seeded()
    expect(run(state, { op: 'patientLoad', actorId: PATIENT, now: NOW }).status).toBe(401)
    expect(
      run(state, {
        op: 'patientSession',
        actorId: 'actor_physician_br',
        alias: 'not a patient',
        locale: 'pt-BR',
        now: NOW,
      }).status,
    ).toBe(422)
  })

  it('adopts only a validated synthetic draft and derives authoritative results', () => {
    const first = patient(seeded())
    const fixture = buildThreeGenerationFixture().assessment
    const result = run(first, {
      op: 'patientAdopt',
      actorId: PATIENT,
      now: NOW,
      assessmentId: '',
      idempotencyKey: 'key_adopt_0001',
      payload: fixture,
      locale: 'pt-BR',
    })
    expect(result.status).toBe(200)
    const record = saved(result.state)
    expect(record.assessment.id).toBe(ASSESSMENT)
    expect(record.assessment.ownerId).toBe(PATIENT)
    // One adoption event plus server-computed FHS-7, care-navigation and BCRAT runs.
    expect(record.revision).toBe(fixture.revision + 4)
    expect(Object.values(record.assessment.derivedRuns).some((run) => run.version === 'planned-v0')).toBe(false)
    expect(record.assessment.derivedRuns[Object.keys(record.assessment.derivedRuns)[0]!]?.inputIdentity).toBeDefined()
    expect(record.assessment.audit.at(-1)?.actor).toMatchObject({ actorId: PATIENT, role: 'patient' })

    const replay = run(result.state, {
      op: 'patientAdopt',
      actorId: PATIENT,
      now: NOW,
      assessmentId: '',
      idempotencyKey: 'key_adopt_0001',
      payload: fixture,
      locale: 'pt-BR',
    })
    expect(replay.status).toBe(200)
    expect(replay.body).toEqual(result.body)

    expect(
      run(first, {
        op: 'patientAdopt',
        actorId: PATIENT,
        now: NOW,
        assessmentId: '',
        idempotencyKey: 'key_adopt_0002',
        payload: { ...fixture, persons: {} },
        locale: 'pt-BR',
      }).status,
    ).toBe(422)
    expect(
      run(first, {
        op: 'patientAdopt',
        actorId: PATIENT,
        now: NOW,
        assessmentId: '',
        idempotencyKey: 'key_adopt_0003',
        payload: { ...fixture, id: 'asm_not_a_fixture' },
        locale: 'pt-BR',
      }).body,
    ).toEqual({ code: 'invalid_assessment' })
  })

  it('replays canonical commands and re-attributes every appended audit event', () => {
    const state = adopted(patient(seeded()))
    const before = saved(state)
    const command = contextCommand(state, 'en-US')
    const stale = persistCommands(state, [command], 'key_save_stale', PATIENT, before.revision - 1)
    expect(stale.status).toBe(409)
    expect(stale.body).toEqual({ code: 'revision_conflict', currentRevision: before.revision })

    const accepted = persistCommands(state, [command], 'key_save_ok')
    expect(accepted.status).toBe(200)
    const after = saved(accepted.state)
    // One caller command plus three server-derived runs.
    expect(after.revision).toBe(before.revision + 4)
    expect(after.assessment.interfaceLocale).toBe('en-US')
    const appended = after.assessment.audit.slice(before.assessment.audit.length)
    expect(appended.every((event) => event.actor.actorId === PATIENT && event.actor.role === 'patient')).toBe(true)
    expect(appended.map((event) => event.expectedRevision)).toEqual([
      before.revision,
      before.revision + 1,
      before.revision + 2,
      before.revision + 3,
    ])

    const replay = persistCommands(accepted.state, [command], 'key_save_ok', PATIENT, before.revision)
    expect(replay.status).toBe(200)
    expect(replay.body).toEqual(accepted.body)
    expect(saved(replay.state).revision).toBe(after.revision)
  })

  it('rejects invalid commands, foreign assessment ids and other patients', () => {
    const state = adopted(patient(seeded()))
    expect(
      persistCommands(state, [{ type: 'not_a_command', assessmentId: ASSESSMENT } as unknown as AssessmentCommand], 'key_save_bad').body,
    ).toEqual({ code: 'invalid_command', currentRevision: saved(state).revision })
    expect(
      persistCommands(
        state,
        [{
          type: 'setAssessmentContext',
          expectedRevision: saved(state).revision,
          assessmentId: ASSESSMENT,
          interfaceLocale: 'xx',
        } as unknown as AssessmentCommand],
        'key_save_bad_locale',
      ).body,
    ).toEqual({ code: 'invalid_command', currentRevision: saved(state).revision })
    expect(
      persistCommands(state, [contextCommand(state, 'en-US', saved(state).revision, 'asm_patient_zzzzzzzzzzzz')], 'key_save_foreign_cmd').status,
    ).toBe(403)
    expect(persistCommands(state, [contextCommand(state, 'en-US')], 'key_save_other', OTHER_PATIENT).status).toBe(401)
  })

  it('accepts a contiguous local commit batch and strips client attribution', () => {
    const state = adopted(patient(seeded()))
    const before = saved(state)
    const first = {
      ...contextCommand(state, 'en-US'),
      actorId: asActorId(OTHER_PATIENT),
    } as unknown as AssessmentCommand
    const second = {
      ...contextCommand(state, 'pt-BR', before.revision + 1),
      actorId: asActorId(OTHER_PATIENT),
    } as unknown as AssessmentCommand

    const accepted = persistCommands(state, [first, second], 'key_save_batch')
    expect(accepted.status).toBe(200)
    const after = saved(accepted.state)
    expect(after.revision).toBe(before.revision + 5)
    expect(after.assessment.interfaceLocale).toBe('pt-BR')
    const appended = after.assessment.audit.slice(before.assessment.audit.length)
    expect(appended.every((event) => event.actor.actorId === PATIENT)).toBe(true)
    expect(appended.slice(0, 2).every((event) => event.commandType === 'setAssessmentContext')).toBe(true)
  })

  it('discards forged client instrument output and recomputes results server-side', () => {
    const state = adopted(patient(seeded()))
    const current = saved(state).assessment
    const identity = confirmedInputIdentity(current, FHS7_INSTRUMENT)
    const forged = {
      type: 'recordDerivedRun',
      expectedRevision: current.revision,
      assessmentId: ASSESSMENT,
      expectedInputIdentity: identity,
      run: {
        id: asDerivedRunId('run_forged_clinical_output'),
        assessmentId: asAssessmentId(ASSESSMENT),
        instrument: FHS7_INSTRUMENT,
        version: FHS7_VERSION,
        inputRevision: current.revision,
        inputIdentity: identity,
        createdAt: NOW,
        payload: { outcome: 'positive', items: [], evidence: [], coverage: {}, openQuestions: [] },
      },
    } as unknown as AssessmentCommand

    const accepted = persistCommands(state, [forged], 'key_save_forged_run')
    expect(accepted.status).toBe(200)
    const report = patientReport(accepted.state)
    expect(report.status).toBe(200)
    const body = report.body as { fhs7: { state: string; outcome: string; version: string } }
    expect(body.fhs7.state).toBe('current')
    expect(body.fhs7.version).toBe(FHS7_VERSION)
    expect(body.fhs7.outcome).toBe(evaluateFhs7(saved(accepted.state).assessment).outcome)
  })

  it('preserves a patient-submitted case when fixtures are provisioned later', () => {
    const empty = createEmptyState()
    const withOwner: CaseState = {
      ...empty,
      physicians: {
        [OWNER_ACTOR_ID]: {
          actorId: OWNER_ACTOR_ID,
          displayName: 'Owner (synthetic)',
          role: 'owner',
          active: true,
          jurisdictions: ['BR', 'US'],
        },
      },
    }
    const initial = adopted(patient(withOwner))
    const result = submit(initial)
    expect(result.status).toBe(200)
    const caseId = patientCaseIdFor('key_submit_0001')
    expect(result.state.cases[caseId]).toBeDefined()

    const provisioned = run(result.state, { op: 'seed', actorId: OWNER_ACTOR_ID, now: NOW })
    expect(provisioned.status).toBe(200)
    expect(provisioned.state.cases[caseId]).toBeDefined()
    expect(Object.keys(provisioned.state.cases).length).toBeGreaterThan(Object.keys(result.state.cases).length + 40)
  })

  it('isolates two browser-scoped patient identities', () => {
    const state = adopted(patient(seeded()))
    const other = run(state, {
      op: 'patientSession',
      actorId: OTHER_PATIENT,
      alias: 'Outro paciente',
      locale: 'en-US',
      now: NOW,
    })
    expect(other.status).toBe(200)
    expect(run(other.state, { op: 'patientLoad', actorId: OTHER_PATIENT, now: NOW }).body).toMatchObject({
      assessment: null,
    })
    expect(patientReport(other.state, undefined, OTHER_PATIENT).status).toBe(404)
    const submitted = submit(other.state)
    const caseId = patientCaseIdFor('key_submit_0001')
    expect(
      run(
        submitted.state,
        buildPatientShareMessage(
          {
            caseId,
            expectedCaseRevision: 1,
            expectedAssessmentRevision: saved(submitted.state).revision,
            idempotencyKey: 'key_share_other_patient',
          },
          OTHER_PATIENT,
          NOW,
        ),
      ).status,
    ).toBe(404)
  })
})

describe('WP-09 report and submission link', () => {
  it('builds one locale-neutral snapshot with BCRAT explicitly unavailable', () => {
    const state = adopted(patient(seeded()))
    const english = patientReport(state, undefined, PATIENT, 'en-US')
    const portuguese = patientReport(state, undefined, PATIENT, 'pt-BR')
    expect(english.status).toBe(200)
    expect(portuguese.status).toBe(200)
    const en = english.body as {
      guidanceJurisdiction: string
      modelReferencePopulation: string
      fhs7: { state: string; version: string }
      bcrat: { available: boolean }
    }
    const pt = portuguese.body as { guidanceJurisdiction: string; modelReferencePopulation: string }
    expect(en.guidanceJurisdiction).toBe('BR')
    expect(pt.guidanceJurisdiction).toBe('BR')
    expect(en.modelReferencePopulation).toBe(pt.modelReferencePopulation)
    expect(en.fhs7.state).toBe('current')
    expect(en.fhs7.version).toBe(FHS7_VERSION)
    expect(en.bcrat.available).toBe(false)
    expect(JSON.stringify(en).includes('probability')).toBe(false)
  })

  it('links a saved revision to a scoped case and freezes bilingual evidence', () => {
    const submitted = submit(adopted(patient(seeded())))
    expect(submitted.status).toBe(200)
    const caseId = patientCaseIdFor('key_submit_0001')
    expect(submitted.body).toMatchObject({ caseId, assessmentId: ASSESSMENT })
    const record = submitted.state.cases[caseId] as CaseRecord | undefined
    expect(record?.summarySource).toBe('patient_submission')
    expect(record?.patientLink).toMatchObject({
      patientId: PATIENT,
      assessmentId: ASSESSMENT,
      submittedRevision: saved(submitted.state).revision,
      currentRevision: saved(submitted.state).revision,
    })
    expect(record?.patientLink?.snapshots).toHaveLength(1)
    expect(record?.patientLink?.snapshots[0]?.evidence.state).toBe('available')
    expect(Object.keys(record?.patientLink?.snapshots[0]?.evidence.state === 'available' ? record.patientLink.snapshots[0].evidence.reports : {})).toEqual(['pt-BR', 'en-US'])
    expect(record?.audit[0]).toMatchObject({ actorId: PATIENT, actorRole: 'patient', type: 'patientSubmitted' })
    expect(saved(submitted.state).submittedCaseId).toBe(caseId)

    const replay = submit(submitted.state)
    expect(replay.status).toBe(200)
    expect(replay.body).toEqual(submitted.body)
    expect(Object.keys(replay.state.cases)).toEqual(Object.keys(submitted.state.cases))

    const changedKey = submit(submitted.state, 'key_submit_0002')
    expect(changedKey.body).toEqual({ code: 'already_submitted', caseId })

    const conflicting = run(
      submitted.state,
      buildPatientSubmitMessage(
        {
          assessmentId: ASSESSMENT,
          expectedRevision: saved(submitted.state).revision + 1,
          jurisdiction: 'BR',
          idempotencyKey: 'key_submit_0001',
        },
        PATIENT,
        NOW,
      ),
    )
    expect(conflicting.body).toEqual({ code: 'idempotency_conflict' })
  })

  it('enforces clinician scope on detail and frozen export', () => {
    const submitted = submit(adopted(patient(seeded())))
    const caseId = patientCaseIdFor('key_submit_0001')
    expect(run(submitted.state, { op: 'detail', actorId: PHYSICIAN_BR_ACTOR_ID, now: NOW, caseId }).status).toBe(200)
    expect(run(submitted.state, { op: 'detail', actorId: PHYSICIAN_US_ACTOR_ID, now: NOW, caseId }).status).toBe(404)
    expect(run(submitted.state, { op: 'detail', actorId: OWNER_ACTOR_ID, now: NOW, caseId }).status).toBe(200)
    expect(exportCase(submitted.state, caseId, PHYSICIAN_BR_ACTOR_ID).status).toBe(200)
    expect(exportCase(submitted.state, caseId, PHYSICIAN_US_ACTOR_ID).status).toBe(404)
  })

  it('delivers clinician contact and clarification to the patient inbox', () => {
    const submitted = submit(adopted(patient(seeded())))
    const caseId = patientCaseIdFor('key_submit_0001')
    const caseRecord = submitted.state.cases[caseId] as CaseRecord
    const claimed = mutate(submitted.state, PHYSICIAN_BR_ACTOR_ID, {
      type: 'claim',
      caseId,
      expectedRevision: caseRecord.revision,
      idempotencyKey: 'key_claim_0001',
    })
    expect(claimed.status).toBe(200)
    const base: MutationRequest = {
      type: 'contact',
      caseId,
      expectedRevision: caseRecord.revision + 1,
      idempotencyKey: 'key_contact_0001',
      body: 'Synthetic contact message.',
    }
    const contact = mutate(claimed.state, PHYSICIAN_BR_ACTOR_ID, base)
    expect(contact.status).toBe(200)
    const afterContact = mutate(contact.state, PHYSICIAN_BR_ACTOR_ID, {
      ...base,
      type: 'clarification',
      expectedRevision: caseRecord.revision + 2,
      idempotencyKey: 'key_clarify_0001',
      body: 'Which relative was diagnosed first?',
    })
    expect(afterContact.status).toBe(200)
    const inbox = run(afterContact.state, { op: 'patientInbox', actorId: PATIENT, now: NOW })
    const items = (inbox.body as { items: readonly { kind: string; caseId: string }[] }).items
    expect(items.map((item) => item.kind)).toEqual(['contact', 'clarification'])
    expect(items.every((item) => item.caseId === caseId)).toBe(true)

    const seedCase = mutate(submitted.state, OWNER_ACTOR_ID, {
      type: 'contact',
      caseId: 'case-001',
      expectedRevision: 1,
      idempotencyKey: 'key_contact_seed',
      body: 'Synthetic contact message.',
    })
    expect(seedCase.status).toBe(200)
    expect((seedCase.state.inbox[PATIENT] ?? []).length).toBe(0)
  })

  it('shares only the selected saved revision and keeps earlier evidence retrievable', () => {
    const submitted = submit(adopted(patient(seeded())))
    const caseId = patientCaseIdFor('key_submit_0001')
    const previousRevision = saved(submitted.state).revision
    const command = contextCommand(submitted.state, 'en-US')
    const savedNext = persistCommands(submitted.state, [command], 'key_save_next')
    expect(savedNext.status).toBe(200)
    const nextRevision = saved(savedNext.state).revision

    expect(share(savedNext.state, caseId, 1, previousRevision).body).toMatchObject({
      code: 'revision_conflict',
      currentAssessmentRevision: nextRevision,
    })
    expect(share(savedNext.state, caseId, 0, nextRevision).body).toMatchObject({
      code: 'revision_conflict',
      currentRevision: 1,
      currentCaseRevision: 1,
      currentAssessmentRevision: nextRevision,
    })

    const shared = share(savedNext.state, caseId, 1, nextRevision)
    expect(shared.status).toBe(200)
    const updated = shared.state.cases[caseId] as CaseRecord
    expect(updated.revision).toBe(2)
    expect(updated.patientLink?.currentRevision).toBe(nextRevision)
    expect(updated.patientLink?.submittedRevision).toBe(previousRevision)
    expect(updated.patientLink?.history).toHaveLength(1)
    expect(updated.patientLink?.snapshots).toHaveLength(2)
    expect(updated.patientLink?.snapshots[0]?.evidence.state).toBe('available')
    expect(updated.audit.at(-1)?.type).toBe('patientRevisionShared')
    const inbox = run(shared.state, { op: 'patientInbox', actorId: PATIENT, now: NOW })
    expect((inbox.body as { items: readonly { kind: string }[] }).items[0]?.kind).toBe('revision_shared')

    const replay = share(shared.state, caseId, 1, nextRevision)
    expect(replay.body).toEqual(shared.body)
    expect((replay.state.inbox[PATIENT] ?? []).length).toBe(1)
    expect(
      share(shared.state, caseId, 1, previousRevision).body,
    ).toEqual({ code: 'idempotency_conflict' })

    const oldReport = patientReport(shared.state, previousRevision)
    expect(oldReport.status).toBe(200)
    expect(oldReport.body).toMatchObject({
      revision: previousRevision,
      reportId: patientReportIdFor('submit', 'key_submit_0001'),
    })
    const oldExport = exportCase(shared.state, caseId, PHYSICIAN_BR_ACTOR_ID, previousRevision)
    expect(oldExport.status).toBe(200)
    const exportBody = oldExport.body as {
      case: CaseRecord
      snapshot: { probabilityAvailable: boolean }
      evidence: { state: string; report?: { revision: number; reportId: string; bcrat: { available: boolean } } }
    }
    expect(exportBody.evidence.state).toBe('available')
    expect(exportBody.evidence.report).toMatchObject({
      revision: previousRevision,
      reportId: patientReportIdFor('submit', 'key_submit_0001'),
    })
    expect(exportBody.evidence.report?.bcrat.available).toBe(false)
    expect(exportBody.snapshot.probabilityAvailable).toBe(false)
    expect(exportBody.case.bcratProbability).toBeNull()
  })

  it('marks unrecoverable legacy evidence explicitly unavailable', () => {
    const submitted = submit(adopted(patient(seeded())))
    const caseId = patientCaseIdFor('key_submit_0001')
    const record = submitted.state.cases[caseId] as CaseRecord
    const link = record.patientLink!
    const legacyLink = {
      ...link,
      snapshots: undefined,
      currentSnapshotRevision: undefined,
    } as unknown as typeof link
    const legacy = {
      ...submitted.state,
      schemaVersion: 2,
      cases: { ...submitted.state.cases, [caseId]: { ...record, patientLink: legacyLink } },
    } as unknown as CaseState
    const normalized = normalizeState(legacy)
    const exported = exportCase(normalized, caseId, PHYSICIAN_BR_ACTOR_ID, record.patientLink?.submittedRevision)
    const body = exported.body as { evidence: { state: string; reasonCode: string } }
    expect(body.evidence).toEqual({ state: 'unavailable', reasonCode: 'snapshot.unrecoverable' })
    expect(
      patientReport(normalized, record.patientLink?.submittedRevision).status,
    ).toBe(410)
  })

  it('ends the demo without deleting the submitted case', () => {
    const submitted = submit(adopted(patient(seeded())))
    const reset = run(submitted.state, {
      op: 'patientReset',
      actorId: PATIENT,
      now: NOW,
      assessmentId: ASSESSMENT,
      expectedRevision: saved(submitted.state).revision,
    })
    expect(reset.status).toBe(200)
    expect(run(reset.state, { op: 'patientLoad', actorId: PATIENT, now: NOW }).status).toBe(401)
    expect(Object.keys(reset.state.cases)).toContain(patientCaseIdFor('key_submit_0001'))
  })
})

describe('WP-10 revision pinning and report identity', () => {
  it('keeps a later saved draft distinct from a frozen submitted report across locales', () => {
    const adoptedState = adopted(patient(seeded()))
    const draftPt = patientReport(adoptedState, undefined, PATIENT, 'pt-BR')
    const draftEn = patientReport(adoptedState, undefined, PATIENT, 'en-US')
    expect(draftPt.body).toMatchObject({ source: 'draft', revision: saved(adoptedState).revision })
    expect(draftEn.body).toMatchObject({ source: 'draft', revision: saved(adoptedState).revision })

    const submitted = submit(adoptedState)
    const frozenRevision = saved(submitted.state).revision
    const frozenPt = patientReport(submitted.state, frozenRevision, PATIENT, 'pt-BR')
    const frozenEn = patientReport(submitted.state, frozenRevision, PATIENT, 'en-US')
    expect(frozenPt.body).toMatchObject({ source: 'submitted', revision: frozenRevision })
    expect(frozenEn.body).toMatchObject({ source: 'submitted', revision: frozenRevision })
    expect((frozenEn.body as { generatedAt: string }).generatedAt).toBe(
      (frozenPt.body as { generatedAt: string }).generatedAt,
    )

    const savedNext = persistCommands(submitted.state, [contextCommand(submitted.state, 'en-US')], 'key_save_wp10')
    expect(savedNext.status).toBe(200)
    const nextRevision = saved(savedNext.state).revision
    expect(nextRevision).toBeGreaterThan(frozenRevision)
    const laterDraft = patientReport(savedNext.state, undefined, PATIENT, 'en-US')
    expect(laterDraft.body).toMatchObject({ source: 'draft', revision: nextRevision })
    const stillFrozen = patientReport(savedNext.state, frozenRevision, PATIENT, 'en-US')
    expect(stillFrozen.body).toMatchObject({ source: 'submitted', revision: frozenRevision })
  })

  it('returns explicit unavailable revisions without substituting another revision', () => {
    const submitted = submit(adopted(patient(seeded())))
    const missing = patientReport(submitted.state, 999_999, PATIENT, 'en-US')
    expect(missing.status).toBe(410)
    expect(missing.body).toEqual({ code: 'revision_unavailable' })

    const record = submitted.state.cases[patientCaseIdFor('key_submit_0001')] as CaseRecord
    const snapshots = [
      {
        ...record.patientLink!.snapshots[0]!,
        evidence: { state: 'unavailable', reasonCode: 'snapshot.unrecoverable' },
      },
    ] as unknown as NonNullable<CaseRecord['patientLink']>['snapshots']
    const unavailable = {
      ...submitted.state,
      cases: {
        ...submitted.state.cases,
        [record.id]: {
          ...record,
          patientLink: { ...record.patientLink!, snapshots },
        },
      },
    } as unknown as CaseState
    const withheld = patientReport(unavailable, saved(unavailable).revision, PATIENT, 'pt-BR')
    expect(withheld.status).toBe(410)
    expect(withheld.body).toEqual({ code: 'snapshot_unavailable' })
  })

  it('restores the latest shared revision and case CAS from a saved summary', () => {
    const submitted = submit(adopted(patient(seeded())))
    const caseId = patientCaseIdFor('key_submit_0001')
    const firstRevision = saved(submitted.state).revision
    const savedNext = persistCommands(submitted.state, [contextCommand(submitted.state, 'en-US')], 'key_save_wp10_share')
    const shared = share(savedNext.state, caseId, 1, saved(savedNext.state).revision)
    expect(shared.status).toBe(200)

    const load = run(shared.state, { op: 'patientLoad', actorId: PATIENT, now: NOW })
    expect(load.body).toMatchObject({
      saved: {
        submittedCaseId: caseId,
        submittedRevision: firstRevision,
        submittedReportRevision: saved(savedNext.state).revision,
        submittedCaseRevision: 2,
      },
    })
  })
})
