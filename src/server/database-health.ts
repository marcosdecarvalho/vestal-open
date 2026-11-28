import { neon } from '@neondatabase/serverless'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/neon-http'
import type { HealthDependency } from './health'

/**
 * Server-only Neon HTTP adapter.
 *
 * A missing URL means the deployment is not configured. The caller maps that
 * to the same generic unavailable response as a failed query.
 */
export function createDatabaseHealthDependency(
  databaseUrl: string | undefined,
): HealthDependency | null {
  const url = databaseUrl?.trim()
  if (!url) {
    return null
  }

  const db = drizzle({ client: neon(url) })

  return {
    async ping() {
      await db.execute(sql`select 1`)
    },
  }
}
