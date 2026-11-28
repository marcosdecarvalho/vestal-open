/**
 * SQLite projections for the singleton case store.
 *
 * The previous adapter kept the whole `CaseState` under one Durable Object KV
 * key, which does not scale to the seeded cohort plus patient submissions.
 * Each record class now owns rows in the Durable Object's SQLite database;
 * `writeCaseStoreState` runs inside one synchronous transaction so case data,
 * audit events, frozen evidence, idempotency and inbox items still commit as a
 * single unit.
 */

import { createEmptyState, normalizeState } from './seed'
import type {
  CaseState,
  IdempotencyRecord,
  InboxItem,
  PhysicianRecord,
  PatientRecord,
  SavedAssessment,
} from './types'

export interface CaseStoreKv {
  get<T>(key: string): T | undefined
  delete(key: string): boolean
}

const LEGACY_STATE_KEY = 'state'

const TABLES = [
  'physicians',
  'patients',
  'assessments',
  'cases',
  'inbox',
  'idempotency',
] as const

interface Row {
  readonly body: string
}

interface KeyValueRow {
  readonly key: string
  readonly value: string
}

function parseBody<T>(row: Row): T {
  return JSON.parse(String(row.body)) as T
}

function rows(sql: SqlStorage, query: string, ...bindings: unknown[]): Row[] {
  return sql.exec(query, ...bindings).toArray() as unknown as Row[]
}

function metaRows(sql: SqlStorage): KeyValueRow[] {
  return sql.exec('SELECT key, value FROM store_meta').toArray() as unknown as KeyValueRow[]
}

function flattenInbox(state: CaseState): Map<string, InboxItem> {
  const items = new Map<string, InboxItem>()
  for (const [actorId, entries] of Object.entries(state.inbox)) {
    for (const item of entries) items.set(`${actorId}\u0000${item.id}`, item)
  }
  return items
}

function groupInbox(items: readonly InboxItem[]): CaseState['inbox'] {
  const grouped: Record<string, InboxItem[]> = {}
  for (const item of items) {
    const entries = grouped[item.actorId] ?? []
    entries.push(item)
    grouped[item.actorId] = entries
  }
  return grouped
}

/** Create the SQLite schema. Called once before any state read or write. */
export function initializeCaseStore(sql: SqlStorage): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS store_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS physicians (
      id TEXT PRIMARY KEY,
      body TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS patients (
      id TEXT PRIMARY KEY,
      body TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS assessments (
      id TEXT PRIMARY KEY,
      body TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cases (
      id TEXT PRIMARY KEY,
      body TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS inbox (
      actor_id TEXT NOT NULL,
      id TEXT NOT NULL,
      body TEXT NOT NULL,
      PRIMARY KEY (actor_id, id)
    );
    CREATE TABLE IF NOT EXISTS idempotency (
      id TEXT PRIMARY KEY,
      body TEXT NOT NULL
    );
  `)
}

/** Rebuild the authoritative state from independent SQLite rows. */
export function readCaseStoreState(sql: SqlStorage): CaseState {
  const empty = createEmptyState()
  const meta = new Map(metaRows(sql).map((row) => [String(row.key), JSON.parse(String(row.value))]))
  const physicians: Record<string, PhysicianRecord> = {}
  for (const row of rows(sql, 'SELECT body FROM physicians')) {
    const record = parseBody<PhysicianRecord>(row)
    physicians[record.actorId] = record
  }
  const patients: Record<string, PatientRecord> = {}
  for (const row of rows(sql, 'SELECT body FROM patients')) {
    const record = parseBody<PatientRecord>(row)
    patients[record.actorId] = record
  }
  const assessments: Record<string, SavedAssessment> = {}
  for (const row of rows(sql, 'SELECT body FROM assessments')) {
    const record = parseBody<SavedAssessment>(row)
    assessments[record.assessmentId] = record
  }
  const cases: Record<string, CaseState['cases'][string]> = {}
  for (const row of rows(sql, 'SELECT body FROM cases')) {
    const record = parseBody<CaseState['cases'][string]>(row)
    cases[record.id] = record
  }
  const idempotency: Record<string, IdempotencyRecord> = {}
  for (const row of rows(sql, 'SELECT body FROM idempotency')) {
    const record = parseBody<IdempotencyRecord>(row)
    idempotency[record.key] = record
  }

  const state: CaseState = {
    schemaVersion: typeof meta.get('schemaVersion') === 'number' ? meta.get('schemaVersion') : empty.schemaVersion,
    ownerId: typeof meta.get('ownerId') === 'string' ? meta.get('ownerId') : empty.ownerId,
    physicians,
    patients,
    assessments,
    cases,
    inbox: groupInbox(
      rows(sql, 'SELECT body FROM inbox ORDER BY rowid').map((row) => parseBody<InboxItem>(row)),
    ),
    idempotency,
    seededAt: typeof meta.get('seededAt') === 'string' ? meta.get('seededAt') : null,
  }
  return normalizeState(state)
}

function syncMeta(
  sql: SqlStorage,
  previous: CaseState | undefined,
  next: CaseState,
): void {
  const values: readonly [string, unknown][] = [
    ['schemaVersion', next.schemaVersion],
    ['ownerId', next.ownerId],
    ['seededAt', next.seededAt],
  ]
  for (const [key, value] of values) {
    const prior =
      previous === undefined
        ? undefined
        : key === 'schemaVersion'
          ? previous.schemaVersion
          : key === 'ownerId'
            ? previous.ownerId
            : previous.seededAt
    if (prior !== value) {
      sql.exec(
        'INSERT INTO store_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        key,
        JSON.stringify(value),
      )
    }
  }
}

function syncTable<T>(
  sql: SqlStorage,
  table: 'physicians' | 'patients' | 'assessments' | 'cases' | 'idempotency',
  previous: Readonly<Record<string, T>> | undefined,
  next: Readonly<Record<string, T>>,
  keyOf: (record: T) => string,
): void {
  for (const [key, record] of Object.entries(next)) {
    if (previous === undefined || previous[key] !== record) {
      sql.exec(
        `INSERT INTO ${table} (id, body) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body`,
        keyOf(record),
        JSON.stringify(record),
      )
    }
  }
  if (previous !== undefined) {
    for (const key of Object.keys(previous)) {
      if (!(key in next)) sql.exec(`DELETE FROM ${table} WHERE id = ?`, key)
    }
  }
}

function syncInbox(
  sql: SqlStorage,
  previous: CaseState | undefined,
  next: CaseState,
): void {
  const before = previous === undefined ? undefined : flattenInbox(previous)
  const after = flattenInbox(next)
  for (const [key, item] of after) {
    if (before === undefined || before.get(key) !== item) {
      sql.exec(
        'INSERT INTO inbox (actor_id, id, body) VALUES (?, ?, ?) ON CONFLICT(actor_id, id) DO UPDATE SET body = excluded.body',
        item.actorId,
        item.id,
        JSON.stringify(item),
      )
    }
  }
  if (before !== undefined) {
    for (const key of before.keys()) {
      if (!after.has(key)) {
        const [actorId, id] = key.split('\u0000')
        sql.exec('DELETE FROM inbox WHERE actor_id = ? AND id = ?', actorId, id)
      }
    }
  }
}

/**
 * Persist only changed rows. The caller must invoke this inside one
 * `transactionSync` so all effects of an operation commit together.
 */
export function writeCaseStoreState(
  sql: SqlStorage,
  previous: CaseState | undefined,
  next: CaseState,
): void {
  syncMeta(sql, previous, next)
  syncTable(
    sql,
    'physicians',
    previous?.physicians,
    next.physicians,
    (record) => record.actorId,
  )
  syncTable(sql, 'patients', previous?.patients, next.patients, (record) => record.actorId)
  syncTable(
    sql,
    'assessments',
    previous?.assessments,
    next.assessments,
    (record) => record.assessmentId,
  )
  syncTable(sql, 'cases', previous?.cases, next.cases, (record) => record.id)
  syncTable(
    sql,
    'idempotency',
    previous?.idempotency,
    next.idempotency,
    (record) => record.key,
  )
  syncInbox(sql, previous, next)
}

/**
 * Move an older single-key durable snapshot into SQLite rows. Returns true
 * when a legacy key was migrated. Call inside `transactionSync`.
 */
export function migrateCaseStoreState(sql: SqlStorage, kv: CaseStoreKv): boolean {
  const legacy = kv.get<CaseState>(LEGACY_STATE_KEY)
  if (legacy === undefined) return false
  writeCaseStoreState(sql, undefined, normalizeState(legacy))
  kv.delete(LEGACY_STATE_KEY)
  return true
}

/** Initialize the store and persist its synthetic bootstrap owner once. */
export function bootstrapCaseStore(sql: SqlStorage, kv: CaseStoreKv): void {
  initializeCaseStore(sql)
  migrateCaseStoreState(sql, kv)

  const defaults = createEmptyState()
  const persistedOwner = metaRows(sql).find((row) => row.key === 'ownerId')
  if (persistedOwner !== undefined && JSON.parse(persistedOwner.value) !== defaults.ownerId) return

  const owner = defaults.physicians[defaults.ownerId]
  sql.exec(
    'INSERT INTO physicians (id, body) VALUES (?, ?) ON CONFLICT(id) DO NOTHING',
    owner.actorId,
    JSON.stringify(owner),
  )
}

/** Row counts and serialized body bytes for local capacity evidence. */
export function caseStoreTableStats(sql: SqlStorage): {
  readonly tables: Readonly<Record<(typeof TABLES)[number], number>>
  readonly bodyBytes: number
  readonly largestBodyBytes: number
} {
  const tables: Record<(typeof TABLES)[number], number> = {
    physicians: 0,
    patients: 0,
    assessments: 0,
    cases: 0,
    inbox: 0,
    idempotency: 0,
  }
  let bodyBytes = 0
  let largestBodyBytes = 0
  for (const table of TABLES) {
    const result = sql.exec(`SELECT COUNT(*) AS count, COALESCE(SUM(LENGTH(body)), 0) AS bytes, COALESCE(MAX(LENGTH(body)), 0) AS largest FROM ${table}`).one()
    tables[table] = Number(result.count)
    bodyBytes += Number(result.bytes)
    largestBodyBytes = Math.max(largestBodyBytes, Number(result.largest))
  }
  return { tables, bodyBytes, largestBodyBytes }
}
