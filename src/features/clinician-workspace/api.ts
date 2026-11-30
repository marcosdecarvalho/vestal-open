/** Client helpers for the server-enforced clinician perimeter. */

import type {
  Actor,
  CaseDetail,
  ExportSnapshot,
  InboxItem,
  MutationResult,
  MutationType,
  WorkspaceFilters,
  WorkspaceResponse,
} from './types'
import { filtersToQuery } from './types'

export type ApiResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly status: number; readonly code: string }

async function request<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  let response: Response
  try {
    response = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: {
        ...(init?.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...init?.headers,
      },
    })
  } catch {
    return { ok: false, status: 0, code: 'network_unavailable' }
  }
  if (!response.ok) {
    let code = `http_${response.status}`
    try {
      const body = (await response.json()) as { code?: unknown }
      if (typeof body.code === 'string') code = body.code
    } catch {
      // Keep the HTTP status when the denial body is empty.
    }
    return { ok: false, status: response.status, code }
  }
  if (response.status === 204) return { ok: true, data: undefined as T }
  try {
    return { ok: true, data: (await response.json()) as T }
  } catch {
    return { ok: false, status: response.status, code: 'invalid_response' }
  }
}

function post(body: unknown): RequestInit {
  return { method: 'POST', body: JSON.stringify(body) }
}

export function readSession(): Promise<ApiResult<Actor>> {
  return request<Actor>('/api/clinician/session')
}

export function readDemoCapability(): Promise<ApiResult<{ demo: boolean }>> {
  return request('/api/auth/signin')
}

export function enterDemo(): Promise<ApiResult<Actor>> {
  return request('/api/auth/signin', post({ demo: true }))
}

export function signIn(actorId: string, passphrase: string): Promise<ApiResult<Actor>> {
  return request<Actor>('/api/auth/signin', post({ actorId, passphrase }))
}

export function signOut(): Promise<ApiResult<undefined>> {
  return request<undefined>('/api/auth/signout', { method: 'POST' })
}

export function readWorkspace(filters: WorkspaceFilters): Promise<ApiResult<WorkspaceResponse>> {
  return request<WorkspaceResponse>(`/api/clinician/workspace${filtersToQuery(filters)}`)
}

export function readCase(caseId: string, revision?: number): Promise<ApiResult<CaseDetail>> {
  const params = new URLSearchParams({
    caseId,
    ...(revision === undefined ? {} : { revision: String(revision) }),
  })
  return request<CaseDetail>(`/api/cases/detail?${params.toString()}`)
}

export function readInbox(): Promise<ApiResult<{ items: readonly InboxItem[] }>> {
  return request<{ items: readonly InboxItem[] }>('/api/messages/inbox')
}

export function readExport(
  caseId: string,
  renderLocale: 'pt-BR' | 'en-US',
  revision: number | undefined,
  expectedCaseRevision: number,
): Promise<ApiResult<ExportSnapshot>> {
  const params = new URLSearchParams({
    caseId,
    renderLocale,
    expectedCaseRevision: String(expectedCaseRevision),
    ...(revision === undefined ? {} : { revision: String(revision) }),
  })
  return request<ExportSnapshot>(`/api/cases/export?${params.toString()}`)
}

export function provision(includeCredentials: boolean): Promise<
  ApiResult<{
    seeded: boolean
    caseCount: number
    physicians: readonly { actorId: string; role: string }[]
    credentials?: readonly { actorId: string; passphrase: string }[]
  }>
> {
  return request('/api/provision', post({ includeCredentials }))
}

export interface MutationPayload {
  readonly type: MutationType
  readonly caseId: string
  readonly expectedRevision: number
  readonly idempotencyKey: string
  readonly targetActorId?: string
  readonly body?: string
  readonly note?: string
  readonly dueDate?: string
  readonly reason?: string
  readonly itemCodes?: readonly string[]
  readonly expectedEvidenceRevision?: number
  readonly context?: string
}

export function mutate(payload: MutationPayload): Promise<ApiResult<MutationResult>> {
  return request<MutationResult>('/api/cases/mutate', post(payload))
}

/** One idempotency key per attempted action instance in this browser session. */
let keyCounter = 0
export function nextIdempotencyKey(type: MutationType, caseId: string): string {
  keyCounter += 1
  const random =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : `${Date.now()}-${keyCounter}`
  return `ui:${type}:${caseId}:${random}:${keyCounter}`
}
