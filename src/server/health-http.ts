import type { HealthCheck, HealthResult } from './health'

export const HEALTH_OK_STATUS = 200
export const HEALTH_UNAVAILABLE_STATUS = 503

export function createHealthResponse(result: HealthResult): Response {
  return Response.json(result, {
    status:
      result.status === 'ok' ? HEALTH_OK_STATUS : HEALTH_UNAVAILABLE_STATUS,
    headers: {
      'Cache-Control': 'no-store',
    },
  })
}

export type HealthHandler = () => Promise<Response>

export function createHealthHandler(check: HealthCheck): HealthHandler {
  return async () => createHealthResponse(await check())
}
