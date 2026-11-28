import { describe, expect, it } from 'vitest'
import { createDatabaseHealthDependency } from '../../src/server/database-health'

describe('database health dependency', () => {
  it('returns null when DATABASE_URL is absent or blank', () => {
    expect(createDatabaseHealthDependency(undefined)).toBeNull()
    expect(createDatabaseHealthDependency('')).toBeNull()
    expect(createDatabaseHealthDependency('   ')).toBeNull()
  })
})
