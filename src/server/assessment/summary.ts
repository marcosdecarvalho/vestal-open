/**
 * Canonical case-summary derivation for patient submissions.
 *
 * Submitted summaries come from the stored assessment's confirmed read model
 * and recorded instrument runs. Deterministic seed summaries are separate
 * fixtures and are marked as such on the case record. No BCRAT number or raw
 * reference output is read here.
 */

import { buildReadModel, runFreshness, type Assessment } from '../../domain/assessment'
import {
  BCRAT_PUBLIC_AGE_MAX,
  BCRAT_PUBLIC_AGE_MIN,
  evaluateBcratEligibility,
  evaluateFhs7,
  evaluateGuidance,
  FHS7_INSTRUMENT,
  FHS7_VERSION,
} from '../../domain/instruments'
import { buildPatientReport } from './report'
import type { BcratState, EvidenceAvailability, Fhs7Outcome } from '../cases/types'
import type { SubmittedSnapshot } from '../cases/types'

export interface CaseSummaryFields {
  readonly fhs7Outcome: Fhs7Outcome
  readonly fhs7Indeterminate: boolean
  readonly fhs7Version: string
  readonly bcratState: BcratState
  readonly factCodes: readonly string[]
  readonly pedigreeCodes: readonly string[]
  readonly sourceIds: readonly string[]
  readonly proposalCodes: readonly string[]
  readonly snapshot: SubmittedSnapshot
}

function bcratStateOf(assessment: Assessment): BcratState {
  const eligibility = evaluateBcratEligibility({
    ageYears: assessment.guidanceContext?.ageYears,
    referencePopulation: assessment.modelReferencePopulation,
  })
  if (eligibility.status === 'ineligible') return 'not_eligible'
  if (eligibility.status === 'engine-unverified') return 'eligible_unverified'
  return 'not_applicable'
}

/** Derive one case summary from an authoritative assessment revision. */
export function deriveCaseSummary(
  assessment: Assessment,
  reportId: string | undefined,
  recordedAt: string,
): CaseSummaryFields {
  const model = buildReadModel(assessment)
  // Recompute from authoritative inputs; recorded payloads are provenance only.
  const evaluated = evaluateFhs7(assessment)
  evaluateGuidance({ assessment, fhs7: evaluated })
  const fhsRuns = Object.values(assessment.derivedRuns)
    .filter((run) => run.instrument === FHS7_INSTRUMENT)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))
  const latest = fhsRuns[0]
  const freshness = latest === undefined ? 'unavailable' : runFreshness(latest, assessment)
  const agrees =
    latest !== undefined &&
    latest.version === FHS7_VERSION &&
    latest.payload.outcome === evaluated.outcome
  const authoritative = freshness === 'current' && agrees
  const outcome: Fhs7Outcome = authoritative ? evaluated.outcome : 'indeterminate'

  return {
    fhs7Outcome: outcome,
    fhs7Indeterminate: !authoritative || outcome === 'indeterminate',
    fhs7Version: latest?.version ?? 'unavailable',
    bcratState: bcratStateOf(assessment),
    factCodes: [...new Set(model.facts.map((fact) => fact.concept))],
    pedigreeCodes: [
      ...model.persons.map((person) => (person.isProband ? 'pedigree.proband' : `pedigree.${person.id}`)),
      ...model.relationships.map((relationship) => `pedigree.${relationship.kind}`),
    ],
    sourceIds: [...new Set(model.sources.map((source) => source.id))],
    proposalCodes: model.reviewQueue.map((item) => `${item.status}:${item.concept}`),
    snapshot: {
      revision: assessment.revision,
      fhs7Outcome: outcome,
      fhs7Version: latest?.version ?? 'unavailable',
      bcratState: bcratStateOf(assessment),
      reportId,
      recordedAt,
      evidence: freezeSubmittedEvidence(assessment, reportId ?? 'report_unrecorded', recordedAt),
    },
  }
}

/**
 * Freeze one immutable evidence body for both presentation locales. The
 * assessment is never re-read when a locale is selected, so language cannot
 * change clinical results, jurisdiction or model reference population.
 */
export function freezeSubmittedEvidence(
  assessment: Assessment,
  reportId: string,
  recordedAt: string,
): EvidenceAvailability {
  return {
    state: 'available',
    reports: {
      'pt-BR': buildPatientReport(assessment, reportId, recordedAt, 'pt-BR', 'submitted'),
      'en-US': buildPatientReport(assessment, reportId, recordedAt, 'en-US', 'submitted'),
    },
  }
}

export const BCRAT_PUBLIC_APPLICABILITY = {
  min: BCRAT_PUBLIC_AGE_MIN,
  max: BCRAT_PUBLIC_AGE_MAX,
} as const
