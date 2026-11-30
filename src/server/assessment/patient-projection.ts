/**
 * Number-free patient assessment projection (ADR-008, ADR-019, ADR-020).
 *
 * Patient load, adopt and save return editable assessment data, revision and
 * audit metadata. Authoritative derived runs -- a bundle-enabled BCRAT run can
 * hold both full-precision horizons -- remain in server storage. The same
 * projection is applied defensively to stored idempotency responses so a
 * compatible older replay record cannot return an unprojected assessment.
 */

import type { Assessment, DerivedRun } from '../../domain/assessment'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Retain only number-free run status (identity, version, freshness inputs,
 * timestamps) and discard instrument payloads. New records are returned; the
 * authoritative assessment and its runs are never mutated.
 */
function projectDerivedRun(run: DerivedRun): DerivedRun {
  return { ...run, payload: {} }
}

/** Client-safe copy of one assessment for patient responses. */
export function projectPatientAssessment(assessment: Assessment): Assessment {
  const derivedRuns: Record<string, DerivedRun> = {}
  for (const [id, run] of Object.entries(assessment.derivedRuns)) {
    derivedRuns[id] = projectDerivedRun(run)
  }
  return { ...assessment, derivedRuns }
}

/**
 * Sanitize an opaque stored replay body without touching its fingerprint,
 * historical revision, conflict semantics or unrelated operation bodies.
 */
export function projectPatientResponse(response: unknown): unknown {
  if (!isRecord(response)) return response
  const assessment = response.assessment
  if (
    !isRecord(assessment) ||
    typeof assessment.id !== 'string' ||
    typeof assessment.revision !== 'number' ||
    !isRecord(assessment.derivedRuns)
  ) {
    return response
  }
  return { ...response, assessment: projectPatientAssessment(assessment as unknown as Assessment) }
}
