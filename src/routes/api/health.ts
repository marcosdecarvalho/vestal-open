import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { createDatabaseHealthDependency } from '../../server/database-health'
import { createSafeHealthCheck } from '../../server/health'
import { createHealthResponse } from '../../server/health-http'

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: async () => {
        const check = createSafeHealthCheck(() =>
          createDatabaseHealthDependency(env.DATABASE_URL),
        )
        return createHealthResponse(await check())
      },
    },
  },
})
