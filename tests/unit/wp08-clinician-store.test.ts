import { describe, expect, it } from 'vitest'
import {
  OWNER_ACTOR_ID,
  PHYSICIAN_BR_ACTOR_ID,
  PHYSICIAN_BR2_ACTOR_ID,
  PHYSICIAN_INACTIVE_ACTOR_ID,
  PHYSICIAN_US_ACTOR_ID,
  demoPassphrase,
} from '../../src/server/auth/credentials'
import { verifyToken, issueToken } from '../../src/server/perimeter/tokens'
import { createEmptyState, seedState, SEEDED_CASE_COUNT } from '../../src/server/cases/seed'
import {
  actorRecord,
  applyOperation,
  computeMetrics,
  listVisibleCases,
  stableStringify,
  type StoreMessage,
} from '../../src/server/cases/state'
import type { CaseRecord, CaseState, MutationRequest } from '../../src/server/cases/types'

const NOW = '2026-11-26T10:00:00.000Z'

function seeded(): CaseState {
  return seedState(createEmptyState())
}

function run(state: CaseState, message: StoreMessage) {
  return applyOperation(state, message)
}

function mutate(
  state: CaseState,
  actorId: string,
  request: MutationRequest,
): { state: CaseState; status: number; body: Record<string, unknown> } {
  const outcome = run(state, { op: 'mutate', actorId, now: NOW, request })
  return {
    state: outcome.state,
    status: outcome.result.status,
    body: outcome.result.body as Record<string, unknown>,
  }
}

function detail(state: CaseState, actorId: string, caseId: string) {
  return run(state, { op: 'detail', actorId, now: NOW, caseId })
}

const baseRequest = (type: MutationRequest['type'], caseId: string): MutationRequest => ({
  type,
  caseId,
  expectedRevision: 1,
  idempotencyKey: `key-${type}-${caseId}`,
})

describe('WP-08 clinician workspace store', () => {
  it('seeds deterministic synthetic cases only through the owner', () => {
    const empty = createEmptyState()
    expect(Object.keys(empty.cases)).toHaveLength(0)
    expect(actorRecord(empty, OWNER_ACTOR_ID)?.role).toBe('owner')

    const physicianAttempt = run(empty, { op: 'seed', actorId: PHYSICIAN_BR_ACTOR_ID, now: NOW })
    expect(physicianAttempt.result.status).toBe(403)
    expect(physicianAttempt.state).toBe(empty)

    const result = run(empty, { op: 'seed', actorId: OWNER_ACTOR_ID, now: NOW })
    expect(result.result.status).toBe(200)
    expect(Object.keys(result.state.cases)).toHaveLength(SEEDED_CASE_COUNT)
    expect(actorRecord(result.state, PHYSICIAN_BR_ACTOR_ID)?.jurisdictions).toEqual(['BR'])
    expect(actorRecord(result.state, PHYSICIAN_US_ACTOR_ID)?.jurisdictions).toEqual(['US'])
    expect(actorRecord(result.state, PHYSICIAN_INACTIVE_ACTOR_ID)).toBeUndefined()
    expect(
      run(result.state, { op: 'seed', actorId: OWNER_ACTOR_ID, now: NOW }).result.body,
    ).toMatchObject({ seeded: false })

    const repeat = seedState(result.state)
    expect(repeat).toBe(result.state)
  })

  it('scopes worklist and detail visibility by assignment and jurisdiction', () => {
    const state = seeded()
    const brCases = listVisibleCases(state, PHYSICIAN_BR_ACTOR_ID, {})
    const usCases = listVisibleCases(state, PHYSICIAN_US_ACTOR_ID, {})
    expect(brCases).toHaveLength(21)
    expect(usCases).toHaveLength(21)
    expect(brCases.every((record) => record.jurisdiction === 'BR')).toBe(true)
    expect(usCases.every((record) => record.jurisdiction === 'US')).toBe(true)
    expect(listVisibleCases(state, OWNER_ACTOR_ID, {})).toHaveLength(42)

    expect(detail(state, PHYSICIAN_BR_ACTOR_ID, 'case-001').result.status).toBe(200)
    expect(detail(state, PHYSICIAN_BR_ACTOR_ID, 'case-002').result.status).toBe(404)
    expect(detail(state, PHYSICIAN_BR_ACTOR_ID, 'case-002').result.body).toEqual({
      code: 'case_not_found',
    })
    expect(actorRecord(state, PHYSICIAN_INACTIVE_ACTOR_ID)).toBeUndefined()
  })

  it('computes authorized filtered-cohort metrics with denominator and scope', () => {
    const state = seeded()
    const filters = { jurisdiction: 'BR' as const, fhs7: 'indeterminate' as const }
    const cases = listVisibleCases(state, OWNER_ACTOR_ID, filters)
    const outcome = run(state, {
      op: 'workspace',
      actorId: OWNER_ACTOR_ID,
      now: NOW,
      filters,
    })
    expect(outcome.result.status).toBe(200)
    const body = outcome.result.body as { metrics: ReturnType<typeof computeMetrics> }
    expect(body.metrics.denominator).toBe(cases.length)
    expect(body.metrics.generatedAt).toBe(NOW)
    expect(body.metrics.scopeCode).toBe('metrics.authorizedFilteredCohort')
    expect(body.metrics.indeterminateCount).toBe(cases.length)
    expect(body.metrics.probabilityValues).toEqual([])
    expect(body.metrics.bcratCounts.eligible_unverified).toBeGreaterThan(0)
  })

  it('requires matching revisions and keeps repeated writes idempotent', () => {
    const initial = seeded()
    const request = baseRequest('claim', 'case-001')
    const first = mutate(initial, PHYSICIAN_BR_ACTOR_ID, request)
    expect(first.status).toBe(200)
    expect(first.body).toMatchObject({ revision: 2, status: 'claimed', type: 'claim' })
    const claimed = first.state.cases['case-001'] as CaseRecord
    expect(claimed.assigneeId).toBe(PHYSICIAN_BR_ACTOR_ID)
    expect(claimed.audit).toHaveLength(2)

    const stale = mutate(first.state, PHYSICIAN_BR_ACTOR_ID, {
      ...request,
      idempotencyKey: 'stale',
      expectedRevision: 1,
    })
    expect(stale.status).toBe(409)
    expect(stale.body).toMatchObject({ code: 'revision_conflict', currentRevision: 2 })
    expect(stale.state).toBe(first.state)

    const repeat = mutate(first.state, PHYSICIAN_BR_ACTOR_ID, request)
    expect(repeat.status).toBe(200)
    expect(repeat.body).toEqual(first.body)
    expect(repeat.state).toBe(first.state)

    const conflict = mutate(first.state, PHYSICIAN_BR_ACTOR_ID, {
      ...request,
      expectedRevision: 2,
      body: 'different',
    })
    expect(conflict.status).toBe(409)
    expect(conflict.body).toEqual({ code: 'idempotency_conflict' })
    expect(conflict.state).toBe(first.state)
  })

  it('forwards only to an active in-scope physician and transfers visibility', () => {
    const claimed = mutate(seeded(), PHYSICIAN_BR_ACTOR_ID, baseRequest('claim', 'case-001')).state

    const inactive = mutate(claimed, PHYSICIAN_BR_ACTOR_ID, {
      ...baseRequest('forward', 'case-001'),
      idempotencyKey: 'forward-inactive',
      expectedRevision: 2,
      targetActorId: PHYSICIAN_INACTIVE_ACTOR_ID,
    })
    expect(inactive.status).toBe(422)
    expect(inactive.body).toEqual({ code: 'recipient_unavailable' })

    const outOfScope = mutate(claimed, PHYSICIAN_BR_ACTOR_ID, {
      ...baseRequest('forward', 'case-001'),
      idempotencyKey: 'forward-us',
      expectedRevision: 2,
      targetActorId: PHYSICIAN_US_ACTOR_ID,
    })
    expect(outOfScope.status).toBe(422)
    expect(outOfScope.body).toEqual({ code: 'recipient_out_of_scope' })

    const forwarded = mutate(claimed, PHYSICIAN_BR_ACTOR_ID, {
      ...baseRequest('forward', 'case-001'),
      idempotencyKey: 'forward-br2',
      targetActorId: PHYSICIAN_BR2_ACTOR_ID,
      expectedRevision: 2,
      context: 'Please review the family cancer history.',
    })
    expect(forwarded.status).toBe(200)
    const record = forwarded.state.cases['case-001'] as CaseRecord
    expect(record.assigneeId).toBe(PHYSICIAN_BR2_ACTOR_ID)
    expect(record.status).toBe('forwarded')
    expect(record.audit).toHaveLength(3)
    expect(forwarded.state.inbox[PHYSICIAN_BR2_ACTOR_ID]?.[0]).toMatchObject({
      caseId: 'case-001',
      kind: 'forwarded',
      context: 'Please review the family cancer history.',
      recipientActorId: PHYSICIAN_BR2_ACTOR_ID,
      read: false,
    })
    expect(record.forwardContext).toBe('Please review the family cancer history.')
    expect(record.audit.at(-1)).toMatchObject({
      type: 'forward',
      context: 'Please review the family cancer history.',
    })

    expect(detail(forwarded.state, PHYSICIAN_BR_ACTOR_ID, 'case-001').result.status).toBe(404)
    expect(detail(forwarded.state, PHYSICIAN_BR2_ACTOR_ID, 'case-001').result.status).toBe(200)
    expect(detail(forwarded.state, OWNER_ACTOR_ID, 'case-001').result.status).toBe(200)

    const formerAssignee = mutate(forwarded.state, PHYSICIAN_BR_ACTOR_ID, {
      ...baseRequest('review', 'case-001'),
      idempotencyKey: 'review-after-forward',
      expectedRevision: 3,
    })
    expect(formerAssignee.status).toBe(404)
    expect(formerAssignee.state).toBe(forwarded.state)
  })

  it('records tasks, messages, contact, clarification and review with audit effects', () => {
    let state = mutate(seeded(), PHYSICIAN_BR_ACTOR_ID, baseRequest('claim', 'case-001')).state
    const actions: readonly MutationRequest[] = [
      {
        ...baseRequest('contact', 'case-001'),
        idempotencyKey: 'contact-1',
        expectedRevision: 2,
        body: 'Synthetic contact message.',
      },
      {
        ...baseRequest('clarification', 'case-001'),
        idempotencyKey: 'clarify-1',
        expectedRevision: 3,
        body: 'Which relative was diagnosed first?',
      },
      {
        ...baseRequest('review', 'case-001'),
        idempotencyKey: 'review-1',
        expectedRevision: 4,
        reason: 'Evidence checked against the frozen snapshot.',
      },
      {
        ...baseRequest('addTask', 'case-001'),
        idempotencyKey: 'task-1',
        expectedRevision: 5,
        note: 'Ask about the second primary.',
        dueDate: '2026-12-15',
      },
      {
        ...baseRequest('message', 'case-001'),
        idempotencyKey: 'message-1',
        expectedRevision: 6,
        targetActorId: PHYSICIAN_BR2_ACTOR_ID,
        body: 'Synthetic clarification question.',
      },
    ]
    for (const action of actions) {
      const outcome = mutate(state, PHYSICIAN_BR_ACTOR_ID, action)
      expect(outcome.status).toBe(200)
      state = outcome.state
    }
    const record = state.cases['case-001'] as CaseRecord
    expect(record.revision).toBe(7)
    expect(record.status).toBe('reviewed')
    expect(record.reviewNote).toBe('Evidence checked against the frozen snapshot.')
    expect(record.audit).toHaveLength(7)
    expect(record.tasks).toMatchObject([
      { kind: 'follow_up', note: 'Ask about the second primary.', dueDate: '2026-12-15', done: false },
    ])
    expect(record.messages).toHaveLength(3)
    expect(record.messages[0]).toMatchObject({
      kind: 'contact',
      body: 'Synthetic contact message.',
    })
    expect(record.messages[1]).toMatchObject({
      kind: 'clarification',
      body: 'Which relative was diagnosed first?',
      targetCodes: undefined,
    })
    expect(record.messages[2]).toMatchObject({
      kind: 'message',
      body: 'Synthetic clarification question.',
    })
    expect(record.audit.at(-1)?.detailText).toBe('Synthetic clarification question.')
    expect(state.inbox[PHYSICIAN_BR2_ACTOR_ID]?.some((item) => item.kind === 'message')).toBe(true)

    const inbox = run(state, { op: 'inbox', actorId: PHYSICIAN_BR2_ACTOR_ID, now: NOW })
    expect(inbox.result.status).toBe(200)
    expect(inbox.result.body).toMatchObject({ actorId: PHYSICIAN_BR2_ACTOR_ID })
  })

  it('exports an authorized snapshot without BCRAT numbers', () => {
    const state = seeded()
    const exportResult = run(state, {
      op: 'export',
      actorId: PHYSICIAN_BR_ACTOR_ID,
      now: NOW,
      caseId: 'case-001',
    })
    expect(exportResult.result.status).toBe(200)
    const body = exportResult.result.body as {
      case: CaseRecord
      snapshot: { watermarkCode: string; probabilityAvailable: boolean }
    }
    expect(body.case.bcratProbability).toBeNull()
    expect(body.case.bcratDistribution).toBeNull()
    expect(['not_applicable', 'eligible_unverified', 'not_eligible']).toContain(body.case.bcratState)
    expect(body.snapshot).toMatchObject({
      watermarkCode: 'export.watermark',
      probabilityAvailable: false,
    })
    expect(stableStringify({ b: 1, a: 2 })).toBe('{"a":2,"b":1}')
  })

  it('derives session credentials from the server key and validates signed claims', async () => {
    const key = 'synthetic-local-hmac-key'
    const passphrase = await demoPassphrase(PHYSICIAN_BR_ACTOR_ID, key)
    expect(passphrase).toHaveLength(16)
    expect(passphrase).not.toBe(await demoPassphrase(PHYSICIAN_BR_ACTOR_ID, 'other-key'))
    const token = await issueToken(
      {
        kind: 'session',
        actorId: PHYSICIAN_BR_ACTOR_ID,
        role: 'physician',
        expiresAt: 2_000_000_000,
      },
      key,
    )
    expect(await verifyToken(token, key, 'session', 1_900_000_000)).toMatchObject({
      actorId: PHYSICIAN_BR_ACTOR_ID,
      role: 'physician',
    })
    expect(await verifyToken(token, key, 'session', 2_000_000_001)).toBeUndefined()
  })
})
