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
  MutationRequest,
  SavedAssessment,
} from '../../src/server/cases/types'

const NOW = '2026-11-29T10:00:00.000Z'
const PATIENT = 'actor_patient_cccccccccccc'
const ASSESSMENT = 'asm_patient_cccccccccccc'
const SUBMIT_KEY = 'wp14_submit_000000000001'

function seeded(): CaseState {
  return seedState(createEmptyState())
}

function run(state: CaseState, message: StoreMessage) {
  const applied = applyOperation(state, message)
  return { ...applied.result, state: applied.state }
}

function submitPatient(state: CaseState): CaseState {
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
    idempotencyKey: 'wp14_adopt_000000000001',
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
  return submitted.state
}

function mutate(state: CaseState, actorId: string, request: MutationRequest) {
  return run(state, { op: 'mutate', actorId, now: NOW, request })
}

function base(type: MutationRequest['type'], caseId: string, revision: number, key: string): MutationRequest {
  return { type, caseId, expectedRevision: revision, idempotencyKey: key }
}

function detail(state: CaseState, actorId: string, caseId: string) {
  return run(state, { op: 'detail', actorId, now: NOW, caseId })
}

function patientInbox(state: CaseState) {
  const result = run(state, { op: 'patientInbox', actorId: PATIENT, now: NOW })
  return (result.body as { items: readonly Record<string, unknown>[] }).items
}

describe('WP-14B clinician workflow and patient handoff', () => {
  it('persists clarification, delivery, later evidence and a fresh clinician decision', () => {
    const submitted = submitPatient(seeded())
    const caseId = patientCaseIdFor(SUBMIT_KEY)
    const previousRevision = (submitted.assessments[ASSESSMENT] as SavedAssessment).revision

    const claimed = mutate(submitted, PHYSICIAN_BR_ACTOR_ID, base('claim', caseId, 1, 'wp14_claim_1'))
    expect(claimed.status).toBe(200)
    const contacted = mutate(
      claimed.state,
      PHYSICIAN_BR_ACTOR_ID,
      { ...base('contact', caseId, 2, 'wp14_contact_1'), body: 'Synthetic contact message.' },
    )
    expect(contacted.status).toBe(200)
    expect(contacted.body).toMatchObject({ inboxDelivered: true })

    const choiceDetail = detail(contacted.state, PHYSICIAN_BR_ACTOR_ID, caseId)
    expect(choiceDetail.status).toBe(200)
    const choices = (choiceDetail.body as { clarificationChoices: readonly { code: string; sourceText: string }[] }).clarificationChoices
    expect(choices.length).toBeGreaterThan(0)
    const choice = choices[0]!
    const clarification = {
      ...base('clarification', caseId, 3, 'wp14_clarify_1'),
      body: 'Which relative was diagnosed first?',
      itemCodes: [choice.code],
      expectedEvidenceRevision: previousRevision,
    }
    const clarified = mutate(contacted.state, PHYSICIAN_BR_ACTOR_ID, clarification)
    expect(clarified.status).toBe(200)
    const record = clarified.state.cases[caseId] as CaseRecord
    expect(record.status).toBe('awaiting_info')
    expect(record.messages.map((message) => message.kind)).toEqual(['contact', 'clarification'])
    expect(record.messages[1]).toMatchObject({
      body: 'Which relative was diagnosed first?',
      targetCodes: [choice.code],
      evidence: [{ code: choice.code, sourceText: choice.sourceText }],
    })
    expect(record.audit.at(-1)).toMatchObject({ type: 'clarification' })
    expect(record.audit.at(-1)?.detailText).toContain('Which relative was diagnosed first?')
    expect(record.audit.at(-1)?.detailText).toContain(choice.sourceText)
    expect(new Set(record.audit.map((event) => event.id)).size).toBe(record.audit.length)

    const inbox = patientInbox(clarified.state)
    expect(inbox.map((item) => item.kind)).toEqual(['contact', 'clarification'])
    expect(inbox[1]).toMatchObject({
      detailText: 'Which relative was diagnosed first?',
      targetCodes: [choice.code],
      evidence: [{ code: choice.code, sourceText: choice.sourceText }],
      assessmentRevision: previousRevision,
    })

    const replay = mutate(clarified.state, PHYSICIAN_BR_ACTOR_ID, clarification)
    expect(replay.body).toEqual(clarified.body)
    expect(replay.state).toBe(clarified.state)
    const stale = mutate(clarified.state, PHYSICIAN_BR_ACTOR_ID, {
      ...clarification,
      idempotencyKey: 'wp14_clarify_stale',
    })
    expect(stale.status).toBe(409)
    expect(stale.body).toMatchObject({ code: 'revision_conflict', currentRevision: 4 })
    expect(stale.state).toBe(clarified.state)

    const saved = run(clarified.state, {
      op: 'patientSave',
      actorId: PATIENT,
      now: NOW,
      assessmentId: ASSESSMENT,
      expectedRevision: previousRevision,
      idempotencyKey: 'wp14_save_1',
      payload: [{
        type: 'setAssessmentContext',
        expectedRevision: asRevision(previousRevision),
        assessmentId: asAssessmentId(ASSESSMENT),
        interfaceLocale: 'en-US',
      }],
    })
    expect(saved.status).toBe(200)
    const nextRevision = (saved.state.assessments[ASSESSMENT] as SavedAssessment).revision

    const shared = run(
      saved.state,
      buildPatientShareMessage(
        {
          caseId,
          expectedCaseRevision: 4,
          expectedAssessmentRevision: nextRevision,
          idempotencyKey: 'wp14_share_1',
        },
        PATIENT,
        NOW,
      ),
    )
    expect(shared.status).toBe(200)
    const afterShare = shared.state.cases[caseId] as CaseRecord
    expect(afterShare.status).toBe('claimed')
    expect(afterShare.reviewPending).toBe(true)
    expect(afterShare.patientLink?.submittedRevision).toBe(previousRevision)
    expect(afterShare.patientLink?.currentRevision).toBe(nextRevision)

    const detailResult = detail(shared.state, PHYSICIAN_BR_ACTOR_ID, caseId)
    expect(detailResult.status).toBe(200)
    expect(detailResult.body).toMatchObject({
      status: 'claimed',
      reviewPending: true,
      submittedRevisions: [
        { revision: previousRevision, reportId: patientReportIdFor('submit', SUBMIT_KEY) },
        { revision: nextRevision },
      ],
      evidenceSummary: { bcratAvailable: false },
    })
    const olderExport = run(shared.state, {
      op: 'export',
      actorId: PHYSICIAN_BR_ACTOR_ID,
      now: NOW,
      caseId,
      renderLocale: 'en-US',
      revision: previousRevision,
    })
    expect(olderExport.status).toBe(200)
    expect(olderExport.body).toMatchObject({
      evidence: {
        state: 'available',
        reportId: patientReportIdFor('submit', SUBMIT_KEY),
        report: { revision: previousRevision, bcrat: { available: false } },
      },
      snapshot: { probabilityAvailable: false },
    })

    const laterInbox = patientInbox(shared.state)
    expect(laterInbox.map((item) => item.kind)).toEqual([
      'contact',
      'clarification',
      'revision_shared',
    ])
    expect(laterInbox[1]).toMatchObject({ detailText: 'Which relative was diagnosed first?' })

    const reviewed = mutate(shared.state, PHYSICIAN_BR_ACTOR_ID, {
      ...base('review', caseId, 5, 'wp14_review_1'),
      expectedEvidenceRevision: nextRevision,
      reason: 'Revisions compared; no numeric BCRAT used.',
    })
    expect(reviewed.status).toBe(200)
    const finalRecord = reviewed.state.cases[caseId] as CaseRecord
    expect(finalRecord.status).toBe('reviewed')
    expect(finalRecord.reviewPending).toBe(false)
    expect(finalRecord.reviewNote).toBe('Revisions compared; no numeric BCRAT used.')
    expect(new Set(finalRecord.audit.map((event) => event.id)).size).toBe(finalRecord.audit.length)
  })

  it('transfers responsibility on forward and keeps the recipient queue authorized', () => {
    const submitted = submitPatient(seeded())
    const caseId = patientCaseIdFor(SUBMIT_KEY)
    const evidenceRevision = (submitted.assessments[ASSESSMENT] as SavedAssessment).revision
    const claimed = mutate(submitted, PHYSICIAN_BR_ACTOR_ID, base('claim', caseId, 1, 'wp14_claim_2'))
    expect(claimed.status).toBe(200)
    const workspace = run(claimed.state, {
      op: 'workspace',
      actorId: PHYSICIAN_BR_ACTOR_ID,
      now: NOW,
      filters: { search: 'PT-' },
    })
    const candidates = (workspace.body as {
      forwardCandidates: Record<string, readonly { actorId: string; displayName: string }[]>
    }).forwardCandidates[caseId]
    expect(candidates?.some((candidate) => candidate.actorId === PHYSICIAN_BR2_ACTOR_ID)).toBe(true)
    expect(candidates?.every((candidate) => !candidate.displayName.startsWith('actor_'))).toBe(true)

    const forwarded = mutate(claimed.state, PHYSICIAN_BR_ACTOR_ID, {
      ...base('forward', caseId, 2, 'wp14_forward_2'),
      targetActorId: PHYSICIAN_BR2_ACTOR_ID,
      context: 'Please review the submitted family history.',
    })
    expect(forwarded.status).toBe(200)
    const record = forwarded.state.cases[caseId] as CaseRecord
    expect(record.status).toBe('forwarded')
    expect(record.assigneeId).toBe(PHYSICIAN_BR2_ACTOR_ID)
    expect(forwarded.state.inbox[PHYSICIAN_BR2_ACTOR_ID]?.[0]).toMatchObject({
      caseId,
      kind: 'forwarded',
      context: 'Please review the submitted family history.',
    })
    expect(detail(forwarded.state, PHYSICIAN_BR_ACTOR_ID, caseId).status).toBe(404)
    expect(detail(forwarded.state, PHYSICIAN_BR2_ACTOR_ID, caseId).status).toBe(200)

    const formerAssignee = mutate(forwarded.state, PHYSICIAN_BR_ACTOR_ID, base('review', caseId, 3, 'wp14_review_blocked'))
    expect(formerAssignee.status).toBe(404)
    expect(formerAssignee.state).toBe(forwarded.state)

    const staleReview = mutate(forwarded.state, PHYSICIAN_BR2_ACTOR_ID, {
      ...base('review', caseId, 3, 'wp14_review_stale_evidence'),
      expectedEvidenceRevision: evidenceRevision + 10,
    })
    expect(staleReview.status).toBe(409)
    expect(staleReview.body).toMatchObject({ code: 'evidence_revision_conflict' })

    const reviewed = mutate(forwarded.state, PHYSICIAN_BR2_ACTOR_ID, {
      ...base('review', caseId, 3, 'wp14_review_2'),
      expectedEvidenceRevision: evidenceRevision,
    })
    expect(reviewed.status).toBe(200)
    const afterReview = reviewed.state.cases[caseId] as CaseRecord
    expect(afterReview.status).toBe('reviewed')
    expect(afterReview.reviewEvidenceRevision).toBe(evidenceRevision)
    expect(afterReview.audit.at(-1)).toMatchObject({
      type: 'review',
      evidenceRevision: evidenceRevision,
    })
    expect(detail(reviewed.state, PHYSICIAN_BR2_ACTOR_ID, caseId).body).toMatchObject({
      reviewEvidenceRevision: evidenceRevision,
    })

    const wrongRecipient = mutate(claimed.state, PHYSICIAN_BR_ACTOR_ID, {
      ...base('forward', caseId, 2, 'wp14_forward_unavailable'),
      targetActorId: PATIENT,
    })
    expect(wrongRecipient.status).toBe(422)
    expect(wrongRecipient.state).toBe(claimed.state)
  })

  it('persists follow-up task details and updates the authorized open-task count', () => {
    const state = seeded()
    const claimed = mutate(state, PHYSICIAN_BR_ACTOR_ID, base('claim', 'case-001', 1, 'wp14_claim_3'))
    expect(claimed.status).toBe(200)
    const before = run(claimed.state, {
      op: 'workspace',
      actorId: PHYSICIAN_BR_ACTOR_ID,
      now: NOW,
      filters: { assignedOnly: true },
    })
    expect((before.body as { metrics: { openTaskCount: number } }).metrics.openTaskCount).toBe(0)

    const tasked = mutate(claimed.state, PHYSICIAN_BR_ACTOR_ID, {
      ...base('addTask', 'case-001', 2, 'wp14_task_3'),
      note: 'Confirm the second primary in the frozen report.',
      dueDate: '2026-12-20',
    })
    expect(tasked.status).toBe(200)
    expect(tasked.body).toMatchObject({ inboxDelivered: true })
    expect(tasked.state.inbox[PHYSICIAN_BR_ACTOR_ID]?.[0]).toMatchObject({
      caseId: 'case-001',
      kind: 'task',
      detailText: 'Confirm the second primary in the frozen report.',
    })
    const record = tasked.state.cases['case-001'] as CaseRecord
    expect(record.tasks).toMatchObject([
      {
        kind: 'follow_up',
        note: 'Confirm the second primary in the frozen report.',
        dueDate: '2026-12-20',
        createdBy: PHYSICIAN_BR_ACTOR_ID,
        done: false,
      },
    ])
    const after = run(tasked.state, {
      op: 'workspace',
      actorId: PHYSICIAN_BR_ACTOR_ID,
      now: NOW,
      filters: { assignedOnly: true },
    })
    expect((after.body as { metrics: { openTaskCount: number } }).metrics.openTaskCount).toBe(1)

    const badDate = mutate(claimed.state, PHYSICIAN_BR_ACTOR_ID, {
      ...base('addTask', 'case-001', 2, 'wp14_task_bad_date'),
      dueDate: 'next week',
    })
    expect(badDate.status).toBe(422)
    expect(badDate.state).toBe(claimed.state)
  })
})
