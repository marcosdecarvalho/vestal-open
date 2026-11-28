/**
 * SQLite-backed Durable Object adapter for clinician and patient state.
 *
 * `blockConcurrencyWhile` serializes each read-modify-write cycle. An
 * operation and all of its case, audit, evidence, idempotency and inbox rows
 * are written in one synchronous SQLite transaction, so a transition cannot
 * be partially persisted.
 */

import { DurableObject } from 'cloudflare:workers'
import { applyOperation, type StoreMessage } from './state'
import {
  bootstrapCaseStore,
  caseStoreTableStats,
  initializeCaseStore,
  readCaseStoreState,
  writeCaseStoreState,
} from './sqlite-store'

export class CaseStore extends DurableObject {
  private readonly ready: Promise<void>

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.ready = ctx.blockConcurrencyWhile(async () => {
      ctx.storage.transactionSync(() => bootstrapCaseStore(ctx.storage.sql, ctx.storage.kv))
    })
  }

  async fetch(request: Request): Promise<Response> {
    let message: StoreMessage
    try {
      message = (await request.json()) as StoreMessage
    } catch {
      return Response.json({ code: 'invalid_message' }, { status: 400 })
    }

    await this.ready
    const result = await this.ctx.blockConcurrencyWhile(async () => {
      const current = readCaseStoreState(this.ctx.storage.sql)
      const outcome = applyOperation(current, message)
      if (outcome.state !== current) {
        this.ctx.storage.transactionSync(() => {
          writeCaseStoreState(this.ctx.storage.sql, current, outcome.state)
        })
      }
      return outcome.result
    })

    return Response.json(result.body, {
      status: result.status,
      headers: { 'Cache-Control': 'no-store' },
    })
  }

  /** Local diagnostic used by release verification; not exposed as a Worker route. */
  storageStats(): ReturnType<typeof caseStoreTableStats> {
    initializeCaseStore(this.ctx.storage.sql)
    return caseStoreTableStats(this.ctx.storage.sql)
  }
}
