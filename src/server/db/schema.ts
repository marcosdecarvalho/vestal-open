import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'

/**
 * Additive synthetic marker for Work's hosted write/read/cleanup check.
 * The matching migration is database/migrations/0001_vestal_smoke_marker.sql.
 */
export const vestalSmokeMarker = pgTable('vestal_smoke_marker', {
  id: uuid('id').primaryKey(),
  note: text('note').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
})
