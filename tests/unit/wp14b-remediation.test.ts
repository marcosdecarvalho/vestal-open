import { describe, expect, it } from 'vitest'
import {
  asAssessmentId,
  asRevision,
  buildThreeGenerationFixture,
} from '../../src/domain/assessment'
import {
  PHYSICIAN_BR_ACTOR_ID,
  PHYSICIAN_BR2_ACTOR_ID,
} from '../../src/server/auth/credentials'
import {
  buildPatientShareMessage,
  buildPatientSubmitMessage,
} from '../../src/server/cases/requests'
import { createEmptyState, seedState } from '../../src/server/cases/seed'
import {
  applyOperation,
  patientCaseIdFor,
  patientReportIdFor,
  type StoreMessage,
} from '../../src/server/cases/state'
import type {
  CaseRecord,
  CaseState,
  ClarificationChoice,
  MutationRequest,
  SavedAssessment,
} from '../../src/server/cases/types'

const NOW = '2026-11-29T12:00:00.000Z'
const PATIENT = 'actor_patient_cccccccccccc'
const ASSESSMENT = 'asm_patient_cccccccccccc'
const SUBMIT_KEY = 'wp14b_submit_000000000001'
const FORWARD_NOTE = 'Please confirm the second primary site.'

function seeded(): CaseState {
  return seedState(createEmptyState())
}

function run(state: CaseState, message: StoreMessage) {
  const applied = applyOperation(state, message)
  return { ...applied.result, state: applied.state }
}

function submitPatient(state: CaseState): { readonly state: CaseState; readonly revision: number } {
  const session = run(state, {
    op: 'patientSession',
    actorId: PATIENT,
    alias: 'Paciente sintético',
    locale: 'pt-BR',
    now: NOW,
  })
  expect(session.status).toBe(200)
  const adopted = run(session.state, {
    op: 'patientAdopt',
    actorId: PATIENT,
    now: NOW,
    assessmentId: '',
    idempotencyKey: 'wp14b_adopt_000000000001',
    payload: buildThreeGenerationFixture().assessment,
    locale: 'pt-BR',
  })
  expect(adopted.status).toBe(200)
  const record = adopted.state.assessments[ASSESSMENT] as SavedAssessment
  const submitted = run(
    adopted.state,
    buildPatientSubmitMessage(
      {
        assessmentId: record.assessmentId,
        expectedRevision: record.revision,
        jurisdiction: 'BR',
        idempotencyKey: SUBMIT_KEY,
      },
      PATIENT,
      NOW,
    ),
  )
  expect(submitted.status).toBe(200)
  return { state: submitted.state, revision: record.revision }
}

function savePatient(state: CaseState, expectedRevision: number, key: string) {
  return run(state, {
    op: 'patientSave',
    actorId: PATIENT,
    now: NOW,
    assessmentId: ASSESSMENT,
    expectedRevision,
    idempotencyKey: key,
    payload: [
      {
        type: 'setAssessmentContext',
        expectedRevision: asRevision(expectedRevision),
        assessmentId: asAssessmentId(ASSESSMENT),
        interfaceLocale: 'en-US',
      },
    ],
  })
}

function sharePatient(
  state: CaseState,
  caseId: string,
  expectedCaseRevision: number,
  expectedAssessmentRevision: number,
  key: string,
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

function mutate(state: CaseState, actorId: string, request: MutationRequest) {
  return run(state, { op: 'mutate', actorId, now: NOW, request })
}

function base(
  type: MutationRequest['type'],
  caseId: string,
  revision: number,
  key: string,
): MutationRequest {
  return { type, caseId, expectedRevision: revision, idempotencyKey: key }
}

function detail(state: CaseState, actorId: string, caseId: string, revision?: number) {
  return run(state, { op: 'detail', actorId, now: NOW, caseId, ...(revision === undefined ? {} : { revision }) })
}

function exportCase(
  state: CaseState,
  caseId: string,
  revision: number | undefined,
  expectedCaseRevision: number | undefined,
) {
  return run(state, {
    op: 'export',
    actorId: PHYSICIAN_BR_ACTOR_ID,
    now: NOW,
    caseId,
    renderLocale: 'pt-BR',
    ...(revision === undefined ? {} : { revision }),
    ...(expectedCaseRevision === undefined ? {} : { expectedCaseRevision }),
  })
}

function choices(state: CaseState, caseId: string): readonly ClarificationChoice[] {
  const result = detail(state, PHYSICIAN_BR_ACTOR_ID, caseId)
  expect(result.status).toBe(200)
  return (result.body as { clarificationChoices: readonly ClarificationChoice[] }).clarificationChoices
}

function patientInbox(state: CaseState) {
  const result = run(state, { op: 'patientInbox', actorId: PATIENT, now: NOW })
  return (result.body as { items: readonly Record<string, unknown>[] }).items
}

describe('WP-14B remediation of the clinician-to-patient handoff', () => {
  it('returns server case/report metadata on save and preserves drafts on a stale share', () => {
    const submitted = submitPatient(seeded())
    const caseId = patientCaseIdFor(SUBMIT_KEY)
    const saved = savePatient(submitted.state, submitted.revision, 'wp14b_save_000000000001')
    expect(saved.status).toBe(200)
    expect(saved.body).toMatchObject({
      submittedCaseRevision: 1,
      submittedReportRevision: submitted.revision,
      saved: {
        submittedCaseId: caseId,
        submittedCaseRevision: 1,
        submittedReportRevision: submitted.revision,
      },
    })

    const savedRevision = (saved.state.assessments[ASSESSMENT] as SavedAssessment).revision
    const clinicianChange = mutate(
      saved.state,
      PHYSICIAN_BR_ACTOR_ID,
      base('claim', caseId, 1, 'wp14b_claim_000000000001'),
    )
    expect(clinicianChange.status).toBe(200)
    const staleShare = sharePatient(clinicianChange.state, caseId, 1, savedRevision, 'wp14b_share_stale')
    expect(staleShare.status).toBe(409)
    expect(staleShare.body).toMatchObject({
      code: 'revision_conflict',
      currentCaseRevision: 2,
      currentAssessmentRevision: savedRevision,
    })
    expect(staleShare.state).toBe(clinicianChange.state)
    expect((staleShare.state.assessments[ASSESSMENT] as SavedAssessment).revision).toBe(savedRevision)
    expect(
      (staleShare.state.cases[caseId] as CaseRecord).patientLink?.snapshots.map((entry) => entry.revision),
    ).toEqual([submitted.revision])

    const recovered = sharePatient(clinicianChange.state, caseId, 2, savedRevision, 'wp14b_share_new')
    expect(recovered.status).toBe(200)
    expect(recovered.body).toMatchObject({
      submittedCaseRevision: 3,
      submittedReportRevision: savedRevision,
    })
  })

  it('binds detail and export to a selected revision and audits the reviewed evidence revision', () => {
    const submitted = submitPatient(seeded())
    const caseId = patientCaseIdFor(SUBMIT_KEY)
    const claimed = mutate(
      submitted.state,
      PHYSICIAN_BR_ACTOR_ID,
      base('claim', caseId, 1, 'wp14b_claim_000000000004'),
    )
    expect(claimed.status).toBe(200)
    const saved = savePatient(claimed.state, submitted.revision, 'wp14b_save_000000000002')
    expect(saved.status).toBe(200)
    const savedRevision = (saved.state.assessments[ASSESSMENT] as SavedAssessment).revision
    const shared = sharePatient(saved.state, caseId, 2, savedRevision, 'wp14b_share_000000000001')
    expect(shared.status).toBe(200)
    const currentCaseRevision = (shared.state.cases[caseId] as CaseRecord).revision

    const latestDetail = detail(shared.state, PHYSICIAN_BR_ACTOR_ID, caseId)
    expect(latestDetail.body).toMatchObject({
      evidenceSummary: {
        revision: savedRevision,
        latestRevision: savedRevision,
        historical: false,
        reportId: patientReportIdFor('share', 'wp14b_share_000000000001'),
      },
    })
    const olderDetail = detail(shared.state, PHYSICIAN_BR_ACTOR_ID, caseId, submitted.revision)
    expect(olderDetail.body).toMatchObject({
      evidenceSummary: {
        revision: submitted.revision,
        latestRevision: savedRevision,
        historical: true,
        reportId: patientReportIdFor('submit', SUBMIT_KEY),
      },
    })

    const olderExport = exportCase(shared.state, caseId, submitted.revision, currentCaseRevision)
    expect(olderExport.body).toMatchObject({
      evidence: {
        reportId: patientReportIdFor('submit', SUBMIT_KEY),
        report: { revision: submitted.revision },
      },
    })
    const staleCaseExport = exportCase(shared.state, caseId, submitted.revision, currentCaseRevision - 1)
    expect(staleCaseExport.status).toBe(409)
    expect(staleCaseExport.body).toMatchObject({ code: 'revision_conflict' })

    const historicalReview = mutate(shared.state, PHYSICIAN_BR_ACTOR_ID, {
      ...base('review', caseId, currentCaseRevision, 'wp14b_review_historical'),
      expectedEvidenceRevision: submitted.revision,
    })
    expect(historicalReview.status).toBe(409)
    expect(historicalReview.body).toMatchObject({ code: 'evidence_revision_conflict' })

    const reviewed = mutate(shared.state, PHYSICIAN_BR_ACTOR_ID, {
      ...base('review', caseId, currentCaseRevision, 'wp14b_review_current'),
      expectedEvidenceRevision: savedRevision,
      reason: 'Current submitted evidence checked.',
    })
    expect(reviewed.status).toBe(200)
    const record = reviewed.state.cases[caseId] as CaseRecord
    expect(record.reviewEvidenceRevision).toBe(savedRevision)
    expect(record.audit.at(-1)).toMatchObject({
      type: 'review',
      evidenceRevision: savedRevision,
      detailCode: `audit.caseReviewed:${savedRevision}`,
    })
    const reviewedDetail = detail(reviewed.state, PHYSICIAN_BR_ACTOR_ID, caseId)
    expect(reviewedDetail.body).toMatchObject({ reviewEvidenceRevision: savedRevision })
  })

  it('validates localized clarification choices and preserves the question, source and inbox evidence', () => {
    const submitted = submitPatient(seeded())
    const caseId = patientCaseIdFor(SUBMIT_KEY)
    const claimed = mutate(
      submitted.state,
      PHYSICIAN_BR_ACTOR_ID,
      base('claim', caseId, 1, 'wp14b_claim_000000000002'),
    )
    expect(claimed.status).toBe(200)
    const available = choices(claimed.state, caseId)
    expect(available.length).toBeGreaterThan(0)
    const selected = available.find((choice) => choice.sourceText.length > 0) ?? available[0]!
    const question = 'Which relative was diagnosed first?'

    const invalid = mutate(claimed.state, PHYSICIAN_BR_ACTOR_ID, {
      ...base('clarification', caseId, 2, 'wp14b_clarify_invalid'),
      body: question,
      itemCodes: ['raw_internal_code'],
      expectedEvidenceRevision: submitted.revision,
    })
    expect(invalid.status).toBe(422)
    expect(invalid.body).toEqual({ code: 'invalid_evidence_selection' })
    expect(invalid.state).toBe(claimed.state)

    const wrongRevision = mutate(claimed.state, PHYSICIAN_BR_ACTOR_ID, {
      ...base('clarification', caseId, 2, 'wp14b_clarify_stale_evidence'),
      body: question,
      itemCodes: [selected.code],
      expectedEvidenceRevision: submitted.revision + 10,
    })
    expect(wrongRevision.status).toBe(409)
    expect(wrongRevision.body).toMatchObject({ code: 'evidence_revision_conflict' })

    const clarified = mutate(claimed.state, PHYSICIAN_BR_ACTOR_ID, {
      ...base('clarification', caseId, 2, 'wp14b_clarify_valid'),
      body: question,
      itemCodes: [selected.code],
      expectedEvidenceRevision: submitted.revision,
    })
    expect(clarified.status).toBe(200)
    const record = clarified.state.cases[caseId] as CaseRecord
    expect(record.messages.at(-1)).toMatchObject({
      kind: 'clarification',
      body: question,
      targetCodes: [selected.code],
      evidence: [
        {
          code: selected.code,
          labelCode: selected.labelCode,
          sourceText: selected.sourceText,
          subjectId: selected.subjectId,
        },
      ],
    })
    expect(record.audit.at(-1)?.detailText).toContain(question)
    expect(record.audit.at(-1)?.detailText).toContain(selected.sourceText)
    expect(patientInbox(clarified.state).at(-1)).toMatchObject({
      kind: 'clarification',
      detailText: question,
      evidence: [{ code: selected.code, sourceText: selected.sourceText }],
    })

    const general = mutate(clarified.state, PHYSICIAN_BR_ACTOR_ID, {
      ...base('clarification', caseId, 3, 'wp14b_clarify_general'),
      body: 'Is there any additional diagnosis to record?',
    })
    expect(general.status).toBe(200)
    const generalRecord = general.state.cases[caseId] as CaseRecord
    expect(generalRecord.messages.at(-1)).toMatchObject({
      body: 'Is there any additional diagnosis to record?',
      targetCodes: undefined,
      evidence: undefined,
    })
  })

  it('requires a forward note and preserves it in the recipient inbox and case history', () => {
    const submitted = submitPatient(seeded())
    const caseId = patientCaseIdFor(SUBMIT_KEY)
    const claimed = mutate(
      submitted.state,
      PHYSICIAN_BR_ACTOR_ID,
      base('claim', caseId, 1, 'wp14b_claim_000000000003'),
    )
    expect(claimed.status).toBe(200)

    const missingNote = mutate(claimed.state, PHYSICIAN_BR_ACTOR_ID, {
      ...base('forward', caseId, 2, 'wp14b_forward_missing'),
      targetActorId: PHYSICIAN_BR2_ACTOR_ID,
    })
    expect(missingNote.status).toBe(422)
    expect(missingNote.body).toEqual({ code: 'context_required' })
    expect(missingNote.state).toBe(claimed.state)

    const request: MutationRequest = {
      ...base('forward', caseId, 2, 'wp14b_forward_valid'),
      targetActorId: PHYSICIAN_BR2_ACTOR_ID,
      context: FORWARD_NOTE,
    }
    const forwarded = mutate(claimed.state, PHYSICIAN_BR_ACTOR_ID, request)
    expect(forwarded.status).toBe(200)
    const record = forwarded.state.cases[caseId] as CaseRecord
    expect(record).toMatchObject({
      status: 'forwarded',
      assigneeId: PHYSICIAN_BR2_ACTOR_ID,
      forwardContext: FORWARD_NOTE,
    })
    expect(forwarded.state.inbox[PHYSICIAN_BR2_ACTOR_ID]?.[0]).toMatchObject({
      caseId,
      kind: 'forwarded',
      context: FORWARD_NOTE,
      recipientActorId: PHYSICIAN_BR2_ACTOR_ID,
    })
    expect(record.audit.at(-1)).toMatchObject({
      type: 'forward',
      context: FORWARD_NOTE,
    })
    expect(record.audit.at(-1)?.detailText).toBeTruthy()
    expect(detail(forwarded.state, PHYSICIAN_BR2_ACTOR_ID, caseId).body).toMatchObject({
      forwardContext: FORWARD_NOTE,
    })

    const replay = mutate(forwarded.state, PHYSICIAN_BR_ACTOR_ID, request)
    expect(replay.body).toEqual(forwarded.body)
    expect(replay.state).toBe(forwarded.state)
    const changedNote = mutate(forwarded.state, PHYSICIAN_BR_ACTOR_ID, {
      ...request,
      context: 'A different note.',
    })
    expect(changedNote.status).toBe(409)
    expect(changedNote.body).toEqual({ code: 'idempotency_conflict' })
  })
})
