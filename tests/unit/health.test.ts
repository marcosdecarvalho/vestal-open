import { describe, expect, it } from 'vitest'
import { createHealthCheck, createSafeHealthCheck } from '../../src/server/health'
import {
  createHealthHandler,
  createHealthResponse,
  HEALTH_OK_STATUS,
  HEALTH_UNAVAILABLE_STATUS,
} from '../../src/server/health-http'

describe('health check contract', () => {
  it('reports ok when the injected dependency succeeds', async () => {
    let calls = 0
    const check = createHealthCheck({
      async ping() {
        calls += 1
      },
    })

    await expect(check()).resolves.toEqual({ status: 'ok' })
    expect(calls).toBe(1)
  })

  it('reports unavailable when configuration is absent', async () => {
    const check = createHealthCheck(null)

    await expect(check()).resolves.toEqual({ status: 'unavailable' })
  })

  it('reports unavailable and hides dependency errors', async () => {
    const vendorDetail =
      'postgresql://synthetic-user:synthetic-pass@db.invalid/vestal refused'
    const check = createHealthCheck({
      async ping() {
        throw new Error(vendorDetail)
      },
    })

    const result = await check()

    expect(result).toEqual({ status: 'unavailable' })
    expect(JSON.stringify(result)).not.toContain(vendorDetail)
    expect(JSON.stringify(result)).not.toContain('synthetic-user')
  })

  it('reports unavailable when dependency construction throws', async () => {
    const check = createSafeHealthCheck(() => {
      throw new Error('invalid synthetic connection string')
    })

    await expect(check()).resolves.toEqual({ status: 'unavailable' })
  })
})

describe('health HTTP contract', () => {
  it('returns 200 and a generic JSON body on success', async () => {
    const response = createHealthResponse({ status: 'ok' })

    expect(response.status).toBe(HEALTH_OK_STATUS)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(response.headers.get('cache-control')).toBe('no-store')
    await expect(response.json()).resolves.toEqual({ status: 'ok' })
  })

  it('returns 503 for missing configuration without calling a dependency', async () => {
    const handler = createHealthHandler(createHealthCheck(null))
    const response = await handler()

    expect(response.status).toBe(HEALTH_UNAVAILABLE_STATUS)
    await expect(response.json()).resolves.toEqual({ status: 'unavailable' })
  })

  it('returns 503 and a generic body when the dependency fails', async () => {
    const vendorDetail =
      'postgresql://synthetic-user:synthetic-pass@db.invalid/vestal refused'
    const handler = createHealthHandler(
      createHealthCheck({
        async ping() {
          throw new Error(vendorDetail)
        },
      }),
    )

    const response = await handler()
    const body = await response.text()

    expect(response.status).toBe(HEALTH_UNAVAILABLE_STATUS)
    expect(body).toBe('{"status":"unavailable"}')
    expect(body).not.toContain('postgresql')
    expect(body).not.toContain('synthetic-user')
    expect(body).not.toContain('db.invalid')
    expect(body).not.toContain('refused')
  })

  it('returns 503 when dependency construction throws', async () => {
    const handler = createHealthHandler(
      createSafeHealthCheck(() => {
        throw new Error('invalid synthetic connection string')
      }),
    )

    const response = await handler()

    expect(response.status).toBe(HEALTH_UNAVAILABLE_STATUS)
    await expect(response.json()).resolves.toEqual({ status: 'unavailable' })
  })
})
