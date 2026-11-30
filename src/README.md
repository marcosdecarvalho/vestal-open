# Source Structure

<!-- Define actual module responsibilities, entry points, dependency directions,
public boundaries, and invariants. Scaffold directory names do not mandate an
architecture; update this README to match the accepted design. -->

## WP-02 layout

| Path | Responsibility |
|---|---|
| `src/routes/__root.tsx` | Localized document shell, stylesheet and inline SVG favicon. |
| `src/routes/index.tsx` | WP-03 landing page with synthetic demo flow and methodology links. |
| `src/routes/api/health.ts` | Server-only `GET /api/health` route. Reads the `DATABASE_URL` Worker binding. |
| `src/server/health.ts` | Pure injected-dependency health contract. Maps missing configuration and failures to `unavailable`. |
| `src/server/health-http.ts` | HTTP status and JSON body mapping. Keeps responses generic and uncached. |
| `src/server/database-health.ts` | Server-only Neon HTTP adapter through Drizzle. Never imported by client code. |
| `src/server/db/schema.ts` | Drizzle definition for the additive `vestal_smoke_marker` table. |
| `src/server/cloudflare-env.d.ts` | Server-only `DATABASE_URL` secret type. Contains no value. |
| `src/router.tsx` | TanStack Router construction. |
| `src/routeTree.gen.ts` | Generated route tree. Do not hand-edit. |
| `src/styles.css` | Small accessible baseline stylesheet. |

## WP-03 layout

| Path | Responsibility |
|---|---|
| `src/i18n/` | Typed locale primitives, dictionaries, request resolution and client hook. |
| `src/components/` | Shared shell, language control, scope notices, lineage motif and icons. |
| `src/routes/experience.tsx` | Patient entry with synthetic/prototype/no-results notices. |
| `src/routes/clinician.tsx` | Physician entry with the same boundary notices. |
| `src/styles.css` | Original design tokens, responsive layout and accessibility rules. |

## WP-04 layout

| Path | Responsibility |
|---|---|
| `src/domain/assessment/types.ts` | Branded identifiers, aggregate, commands and typed outcomes. |
| `src/domain/assessment/invariants.ts` | Pedigree validation and deterministic graph queries. |
| `src/domain/assessment/read-model.ts` | Confirmed-evidence view, effective values and run freshness. |
| `src/domain/assessment/commands.ts` | Pure, revision-safe command reducer. |
| `src/domain/assessment/adapter.ts` | Local synthetic adapter with atomic compare-and-swap. |
| `src/domain/assessment/fixture.ts` | Deterministic three-generation fixture and entity builders. |
| `src/domain/assessment/index.ts` | Public domain surface for WP-05 and adapters. |

The domain subtree must not import UI, Worker, database or AI modules. See the
[domain contract](../docs/domain/assessment.md). The scaffold directories
`src/app/`, `src/core/`, and `src/lib/` remain reserved and unused.
