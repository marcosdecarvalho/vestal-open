# Tests and Verification

<!--
Define test levels, exact commands, prerequisites, fixtures, external dependencies,
input boundaries, expected outcomes, and known gaps. Fixtures must have appropriate
classification/provenance. Documentation-only repositories may use link/contract
checks rather than fabricated software tests.
-->

## Commands

```bash
npm test          # Vitest unit tests
npm run typecheck # TypeScript
npm run build     # production client and SSR Worker
npm run check     # typecheck, tests, build
```

## WP-02 coverage

`tests/unit/health.test.ts` exercises the injected health contract and the HTTP
mapping:

- dependency success -> `{"status":"ok"}`, HTTP 200;
- missing configuration -> `{"status":"unavailable"}`, HTTP 503;
- dependency failure -> `{"status":"unavailable"}`, HTTP 503;
- dependency construction failure -> `{"status":"unavailable"}`, HTTP 503;
- generic response body does not contain synthetic connection details;
- `Cache-Control: no-store`.

`tests/unit/database-health.test.ts` verifies that an absent or blank
`DATABASE_URL` produces no adapter.

Tests use only local synthetic values and injected adapters. They do not connect
to Neon, Cloudflare, or any AI provider.

## Local Worker preview

`npm run preview` starts the Cloudflare Vite preview. Without a binding,
`GET /api/health` returns 503. An ignored `.dev.vars` with an unreachable
synthetic connection string exercises the failing-adapter path. See
[development.md](../docs/development.md).

## WP-04 coverage

`tests/unit/assessment-fixture.test.ts` checks fixture determinism, one proband,
both parental branches, independence of locale/jurisdiction/population, unknown
lineage, confirmed-only read model, distinct primaries and stale derived runs.

`tests/unit/assessment-invariants.test.ts` covers self-links, duplicate links,
biological-parent cycles, cross-assessment references, undirected partner
duplicates, non-biological ancestry, ambiguous reports, age bounds, source
spans, duplicate cancer events and a second proband.

`tests/unit/assessment-commands.test.ts` covers owner isolation, stale revisions,
two competing writes through the local CAS adapter, rejected commands leaving
state and audit intact, idempotency, attributed corrections with derived
invalidation, proposals that cannot change confirmed facts, all missingness
values, partial assessments and creation rules.

All WP-04 tests use local synthetic fixtures and injected contexts. No database,
Worker binding or provider is contacted.

## Gaps

- No hosted HTTPS, Neon write/read/cleanup, or deployed Worker check is run from
  this repository. Work owns those checks.
- No end-to-end browser test exists in WP-02.
- No clinical engine or AI fixture exists in this slice; FHS-7 and BCRAT consume
  the domain contract in their own packages.
