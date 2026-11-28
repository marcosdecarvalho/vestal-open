import { describe, expect, it } from 'vitest'
import {
  PLACEHOLDER_NAV_INSTRUMENT,
  type EvidenceKind,
  type Fhs7ItemId,
  type Fhs7Outcome,
  type Fhs7RationaleCode,
  type Fhs7Status,
  type GuidancePath,
} from '../../src/domain/instruments'
import type { RunFreshness } from '../../src/domain/assessment'
import {
  evidenceKey,
  fhsItemKey,
  fhsOutcomeKey,
  fhsStatusKey,
  freshnessKey,
  guidancePathKey,
  guidanceReasonKey,
  jurisdictionKey,
  rationaleKey,
  reviewT,
} from '../../src/features/pedigree-studio/review-messages'

const itemIds: readonly Fhs7ItemId[] = [
  'FHS7-01',
  'FHS7-02',
  'FHS7-03',
  'FHS7-04',
  'FHS7-05',
  'FHS7-06',
  'FHS7-07',
]

const statuses: readonly Fhs7Status[] = ['yes', 'no', 'unknown', 'conflicting']
const outcomes: readonly Fhs7Outcome[] = ['positive', 'negative', 'indeterminate']
const evidenceKinds: readonly EvidenceKind[] = ['person', 'event', 'assertion', 'coverage']
const paths: readonly GuidancePath[] = [
  'symptomatic-evaluation',
  'routine-screening-information',
  'familial-risk-review',
  'incomplete-inputs',
  'out-of-scope',
]
const freshnessValues: readonly RunFreshness[] = ['current', 'stale', 'unavailable']

const rationaleCodes: readonly Fhs7RationaleCode[] = [
  'positive.firstDegreeBreastOrOvarian',
  'positive.bilateralBreast',
  'positive.maleBreast',
  'positive.sameWomanBoth',
  'positive.breastBefore50',
  'positive.twoRelativesBreastOrOvarian',
  'positive.twoRelativesBreastOrBowel',
  'negative.explicitCoverage',
  'unknown.noFirstDegreeRecorded',
  'unknown.noCandidates',
  'unknown.ageNotPrecise',
  'unknown.ageCrossesCutoff',
  'unknown.missingSexOrSite',
  'unknown.unsupportedNegative',
  'unknown.noProband',
  'conflicting.unresolvedEvidence',
  'conflicting.uncertainKinship',
  'conflicting.noProband',
  'coverage.firstDegreeRelatives',
  'coverage.halfSibling',
  'coverage.siblingDegreeUnresolved',
  'coverage.familyBranches',
  'coverage.missingParent',
  'coverage.bowelSite',
  'coverage.uncertainRelationship',
  'evidence.person',
  'evidence.event',
  'evidence.assertion',
]

const reasonCodes: readonly string[] = [
  'context.jurisdictionMissing',
  'context.ageMissing',
  'context.symptomsUnknown',
  'context.highRiskUnknown',
  'symptoms.confirmed',
  'symptoms.reported',
  'symptoms.beforeAgeBand',
  'risk.highRiskExcludedFromRoutineScreening',
  'risk.fhs7PositiveReferral',
  'screening.inOrganizedBand',
  'screening.interval.2years',
  'screening.outsideOrganizedBand',
  'screening.accessByRequestWithOrientation',
  'screening.insufficientEvidenceAt75Plus',
  'screening.belowRoutineBand',
  'bcrat.unavailable',
]

describe('WP-06 review localization contract', () => {
  it.each(['pt-BR', 'en-US'] as const)(
    'provides non-placeholder text for every clinical code in %s',
    (locale) => {
      const t = reviewT(locale)
      const keys = [
        ...itemIds.map(fhsItemKey),
        ...statuses.map(fhsStatusKey),
        ...outcomes.map(fhsOutcomeKey),
        ...evidenceKinds.map(evidenceKey),
        ...rationaleCodes.map(rationaleKey),
        ...paths.map(guidancePathKey),
        ...reasonCodes.map(guidanceReasonKey),
        ...freshnessValues.map(freshnessKey),
        ...(['BR', 'US', 'UNSPECIFIED'] as const).map(jurisdictionKey),
        'review.context.save' as const,
        'review.context.recordAgain' as const,
        'review.runs.placeholder' as const,
      ] as const
      for (const key of keys) {
        const text = t(key)
        expect(text.length).toBeGreaterThan(0)
        expect(text).not.toBe(key)
        expect(text).not.toMatch(/[\u3400-\u9fff]/)
      }
      expect(PLACEHOLDER_NAV_INSTRUMENT).toBe('PLACEHOLDER-NAV-v1')
    },
  )
})
