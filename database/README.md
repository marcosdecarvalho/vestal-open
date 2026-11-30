# Database

<!-- Define schema authority, migration execution/order, rollback/recovery,
seed-data classification, backup requirements before consequential transitions, and
consistency verification. Applied migrations are historical source and must not be
silently edited as if unexecuted. -->

## WP-02 smoke marker

- Schema definition: `src/server/db/schema.ts`.
- Migration: `database/migrations/0001_vestal_smoke_marker.sql`.
- Status: **prepared, not applied**. The coding agent did not connect to Neon.
- Purpose: give Work a minimal additive table for a hosted synthetic
  write/read/cleanup check.

Work applies the migration on the approved synthetic Neon branch, verifies the
result, and records the evidence in the parent runbook and activity log. Do not
edit an applied migration; add a new migration instead.

The health route itself runs only `select 1`. It does not require the smoke
marker table. The table exists solely for the later hosted round trip.

## Boundaries

- `DATABASE_URL` is a server-only Worker secret.
- No Neon credential, connection string, or `.neon` context belongs in this
  repository.
- Local tests inject synthetic adapters and do not start Postgres.
- Migrations are reviewed source, not an automatic startup side effect.
