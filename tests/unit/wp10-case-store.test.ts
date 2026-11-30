import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, describe, expect, it } from 'vitest'
import {
  asAssessmentId,
  asRevision,
  buildThreeGenerationFixture,
} from '../../src/domain/assessment'
import type { AssessmentCommand } from '../../src/domain/assessment'
import { OWNER_ACTOR_ID } from '../../src/server/auth/credentials'
import { buildPatientShareMessage, buildPatientSubmitMessage } from '../../src/server/cases/requests'
import { createEmptyState, seedState, SEEDED_CASE_COUNT } from '../../src/server/cases/seed'
import {
  bootstrapCaseStore,
  caseStoreTableStats,
  initializeCaseStore,
  migrateCaseStoreState,
  readCaseStoreState,
  writeCaseStoreState,
  type CaseStoreKv,
} from '../../src/server/cases/sqlite-store'
import {
  applyOperation,
  patientCaseIdFor,
  type StoreMessage,
} from '../../src/server/cases/state'
import type { CaseState, SavedAssessment } from '../../src/server/cases/types'

const NOW = '2026-11-28T12:00:00.000Z'
// All generated test artifacts stay inside one OS-provided temporary directory.
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vestal-wp10-sqlite-'))
const EVIDENCE_FILE = path.join(TEMP, 'growth-evidence.json')

afterAll(() => {
  fs.rmSync(TEMP, { recursive: true, force: true })
})

type Row = Record<string, SqlStorageValue>

function cursor(rows: readonly Row[]): SqlStorageCursor<Row> {
  const values = rows.map((row) => ({ ...row }))
  let index = 0
  return {
    toArray: () => values.map((row) => ({ ...row })),
    one: () => {
      if (values.length !== 1) throw new Error(`expected one row, received ${values.length}`)
      return { ...values[0]! }
    },
    raw: () => values.map((row) => Object.values(row))[Symbol.iterator](),
    next: () =>
      index < values.length
        ? { done: false as const, value: { ...values[index++]! } }
        : { done: true as const, value: undefined },
    [Symbol.iterator]: () => values[Symbol.iterator](),
    columnNames: Object.keys(values[0] ?? {}),
    rowsRead: values.length,
    rowsWritten: 0,
  } as unknown as SqlStorageCursor<Row>
}

/**
 * Test-only SqlStorage facade over Node's built-in SQLite. It mirrors the
 * synchronous exec/transactionSync shape used by the Durable Object adapter so
 * the same projection code can be verified outside workerd.
 */
class SqliteHarness {
  private readonly database: DatabaseSync
  readonly sql: SqlStorage
  readonly kvStore = new Map<string, unknown>()
  readonly kv: CaseStoreKv = {
    get: <T>(key: string) => this.kvStore.get(key) as T | undefined,
    delete: (key: string) => this.kvStore.delete(key),
  }

  constructor(file: string) {
    this.database = new DatabaseSync(file)
    const database = this.database
    this.sql = {
      exec(query: string, ...bindings: unknown[]) {
        const statementText = query.trim()
        if (bindings.length === 0 && /;\s*$/.test(statementText)) {
          database.exec(statementText)
          return cursor([])
        }
        const statement = database.prepare(statementText)
        if (/^(select|pragma|with)\b/i.test(statementText)) {
          const rows = statement.all(...(bindings as never[])) as unknown as Row[]
          return cursor(rows)
        }
        statement.run(...(bindings as never[]))
        return cursor([])
      },
      get databaseSize() {
        return fs.existsSync(file) ? fs.statSync(file).size : 0
      },
    } as unknown as SqlStorage
  }

  initialize(): void {
    this.transactionSync(() => initializeCaseStore(this.sql))
  }

  transactionSync<T>(callback: () => T): T {
    this.database.exec('BEGIN IMMEDIATE')
    try {
      const value = callback()
      this.database.exec('COMMIT')
      return value
    } catch (error) {
      this.database.exec('ROLLBACK')
      throw error
    }
  }

  close(): void {
    this.database.close()
  }
}

function commit(harness: SqliteHarness, state: CaseState, message: StoreMessage): CaseState {
  const outcome = applyOperation(state, message)
  expect(outcome.result.status).toBe(200)
  if (outcome.state !== state) {
    harness.transactionSync(() => writeCaseStoreState(harness.sql, state, outcome.state))
  }
  return outcome.state
}

function assessmentOf(state: CaseState, assessmentId: string): SavedAssessment {
  const record = state.assessments[assessmentId]
  expect(record).toBeDefined()
  return record as SavedAssessment
}

describe('WP-10 SQLite-backed case store', () => {

  it('persists the bootstrap owner on a fresh database before provisioning', () => {
    const harness = new SqliteHarness(path.join(TEMP, 'bootstrap.sqlite'))
    try {
      harness.transactionSync(() => bootstrapCaseStore(harness.sql, harness.kv))
      const state = readCaseStoreState(harness.sql)
      expect(applyOperation(state, { op: 'session', actorId: OWNER_ACTOR_ID, now: NOW }).result.status)
        .toBe(200)
      const provisioned = commit(harness, state, { op: 'seed', actorId: OWNER_ACTOR_ID, now: NOW })
      expect(Object.keys(provisioned.cases)).toHaveLength(SEEDED_CASE_COUNT)
    } finally {
      harness.close()
    }
  })

  it('repairs missing owner rows without overwriting existing deactivation', () => {
    const file = path.join(TEMP, 'bootstrap-repair.sqlite')
    const harness = new SqliteHarness(file)
    try {
      harness.initialize()
      const ownerless = readCaseStoreState(harness.sql)
      const patientId = 'actor_patient_000000000001'
      const stateWithPatient = commit(harness, ownerless, {
        op: 'patientSession', actorId: patientId, alias: 'Synthetic test', locale: 'pt-BR', now: NOW,
      })
      harness.transactionSync(() => bootstrapCaseStore(harness.sql, harness.kv))
      const repaired = readCaseStoreState(harness.sql)
      expect(repaired.patients[patientId]).toEqual(stateWithPatient.patients[patientId])
      const owner = repaired.physicians[OWNER_ACTOR_ID]
      expect(owner.active).toBe(true)
      harness.transactionSync(() => writeCaseStoreState(harness.sql, repaired, {
        ...repaired,
        physicians: { ...repaired.physicians, [OWNER_ACTOR_ID]: { ...owner, active: false } },
      }))
      harness.transactionSync(() => bootstrapCaseStore(harness.sql, harness.kv))
      expect(readCaseStoreState(harness.sql).physicians[OWNER_ACTOR_ID].active).toBe(false)
    } finally {
      harness.close()
    }
  })

  it('persists seeded cases across a store restart', () => {
    const file = path.join(TEMP, 'restart.sqlite')
    const first = new SqliteHarness(file)
    first.initialize()
    const seeded = seedState(createEmptyState())
    first.transactionSync(() => writeCaseStoreState(first.sql, undefined, seeded))
    expect(Object.keys(readCaseStoreState(first.sql).cases)).toHaveLength(SEEDED_CASE_COUNT)
    first.close()

    const restarted = new SqliteHarness(file)
    restarted.initialize()
    const restored = readCaseStoreState(restarted.sql)
    expect(restored.schemaVersion).toBe(3)
    expect(restored.seededAt).toBe(seeded.seededAt)
    expect(restored.cases).toEqual(seeded.cases)
    restarted.close()
  })

  it('migrates the old single-record snapshot into rows and removes its key', () => {
    const file = path.join(TEMP, 'legacy.sqlite')
    const harness = new SqliteHarness(file)
    harness.initialize()
    const legacy = {
      ...seedState(createEmptyState()),
      schemaVersion: 1,
      patients: undefined,
      assessments: undefined,
    } as unknown as CaseState
    harness.kvStore.set('state', legacy)
    harness.transactionSync(() => expect(migrateCaseStoreState(harness.sql, harness.kv)).toBe(true))

    expect(harness.kvStore.has('state')).toBe(false)
    const restored = readCaseStoreState(harness.sql)
    expect(restored.schemaVersion).toBe(3)
    expect(Object.keys(restored.cases)).toHaveLength(SEEDED_CASE_COUNT)
    expect(Object.keys(restored.patients)).toEqual([])
    expect(Object.keys(restored.assessments)).toEqual([])
    harness.close()
  })

  it('grows beyond the old single-record boundary with 42 seeds and 100 submissions', () => {
    const file = path.join(TEMP, 'growth.sqlite')
    const harness = new SqliteHarness(file)
    harness.initialize()
    let state = commit(harness, createEmptyState(), {
      op: 'seed',
      actorId: OWNER_ACTOR_ID,
      now: NOW,
    })

    for (let index = 0; index < 100; index += 1) {
      const suffix = String(index).padStart(12, '0')
      const actorId = `actor_patient_${suffix}`
      const assessmentId = `asm_patient_${suffix}`
      const submitKey = `wp10_submit_${suffix}`
      const saveKey = `wp10_save_${suffix}`
      const shareKey = `wp10_share_${suffix}`

      state = commit(harness, state, {
        op: 'patientSession',
        actorId,
        alias: `Paciente ${index}`,
        locale: 'pt-BR',
        now: NOW,
      })
      state = commit(harness, state, {
        op: 'patientAdopt',
        actorId,
        now: NOW,
        assessmentId: '',
        idempotencyKey: `wp10_adopt_${suffix}`,
        payload: buildThreeGenerationFixture().assessment,
        locale: 'pt-BR',
      })
      const submittedRevision = assessmentOf(state, assessmentId).revision
      state = commit(
        harness,
        state,
        buildPatientSubmitMessage(
          {
            assessmentId,
            expectedRevision: submittedRevision,
            jurisdiction: 'BR',
            idempotencyKey: submitKey,
          },
          actorId,
          NOW,
        ),
      )
      const command: AssessmentCommand = {
        type: 'setAssessmentContext',
        expectedRevision: asRevision(submittedRevision),
        assessmentId: asAssessmentId(assessmentId),
        interfaceLocale: 'en-US',
      }
      state = commit(harness, state, {
        op: 'patientSave',
        actorId,
        now: NOW,
        assessmentId,
        expectedRevision: submittedRevision,
        idempotencyKey: saveKey,
        payload: [command],
      })
      state = commit(
        harness,
        state,
        buildPatientShareMessage(
          {
            caseId: patientCaseIdFor(submitKey),
            expectedCaseRevision: 1,
            expectedAssessmentRevision: assessmentOf(state, assessmentId).revision,
            idempotencyKey: shareKey,
          },
          actorId,
          NOW,
        ),
      )
    }

    const firstCase = patientCaseIdFor('wp10_submit_000000000000')
    state = commit(harness, state, {
      op: 'mutate',
      actorId: OWNER_ACTOR_ID,
      now: NOW,
      request: {
        type: 'claim',
        caseId: firstCase,
        expectedRevision: 2,
        idempotencyKey: 'wp10_claim_000000000000',
      },
    })
    for (const [type, key] of [
      ['contact', 'wp10_contact_000000000000'],
      ['clarification', 'wp10_clarify_000000000000'],
    ] as const) {
      state = commit(harness, state, {
        op: 'mutate',
        actorId: OWNER_ACTOR_ID,
        now: NOW,
        request: {
          type,
          caseId: firstCase,
          expectedRevision: type === 'contact' ? 3 : 4,
          idempotencyKey: key,
          body: type === 'contact' ? 'Synthetic contact message.' : 'Which relative was diagnosed first?',
        },
      })
    }
    harness.close()

    const reopened = new SqliteHarness(file)
    reopened.initialize()
    const restored = readCaseStoreState(reopened.sql)
    expect(Object.keys(restored.cases)).toHaveLength(SEEDED_CASE_COUNT + 100)
    expect(Object.keys(restored.assessments)).toHaveLength(100)
    expect(Object.values(restored.cases).filter((record) => record.patientLink !== undefined)).toHaveLength(100)
    expect(restored.inbox['actor_patient_000000000000']?.map((item) => item.kind)).toEqual([
      'revision_shared',
      'contact',
      'clarification',
    ])

    const stats = caseStoreTableStats(reopened.sql)
    const evidence = {
      cases: stats.tables.cases,
      assessments: stats.tables.assessments,
      idempotency: stats.tables.idempotency,
      inbox: stats.tables.inbox,
      bodyBytes: stats.bodyBytes,
      largestBodyBytes: stats.largestBodyBytes,
      databaseSize: reopened.sql.databaseSize,
    }
    fs.writeFileSync(EVIDENCE_FILE, JSON.stringify(evidence, null, 2))
    expect(stats.tables.cases).toBe(SEEDED_CASE_COUNT + 100)
    expect(stats.bodyBytes).toBeGreaterThan(9_509_342)
    // SQLite-backed rows allow 8 MB each; the old single KV value capped at 128 KiB.
    expect(stats.largestBodyBytes).toBeLessThan(8 * 1024 * 1024)
    reopened.close()
  })
})
