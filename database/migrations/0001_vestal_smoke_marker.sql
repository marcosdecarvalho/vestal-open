-- WP-02 additive synthetic marker.
--
-- Prepared for review. The coding agent must not apply this migration or
-- connect to Neon. Work applies it to the approved synthetic branch, performs
-- the write/read/cleanup check, and records the observed result.
--
-- The matching Drizzle definition is src/server/db/schema.ts.

CREATE TABLE IF NOT EXISTS vestal_smoke_marker (
  id uuid PRIMARY KEY,
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
