import { juryScope } from './jury-scope'
/** Server-only client for the singleton Durable Object case adapter. */

import type { OperationResult } from './types'
import type { StoreMessage } from './state'

interface CaseStoreEnv {
  readonly CASE_STORE: DurableObjectNamespace
}

export async function callCaseStore(
  env: CaseStoreEnv,
  message: StoreMessage,
): Promise<OperationResult> {
  const visitor = juryScope()
  const id = env.CASE_STORE.idFromName(visitor === undefined ? 'vestal-cases' : `jury:${visitor}`)
  const stub = env.CASE_STORE.get(id)
  const response = await stub.fetch(
    new Request('http://case-store/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
    }),
  )
  const body = (await response.json()) as unknown
  return { status: response.status, body }
}

export function jsonResponse(result: OperationResult): Response {
  return Response.json(result.body, {
    status: result.status,
    headers: { 'Cache-Control': 'no-store' },
  })
}
