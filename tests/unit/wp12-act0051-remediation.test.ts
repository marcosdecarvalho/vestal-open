import { describe, expect, it } from 'vitest'
import { buildThreeGenerationFixture } from '../../src/domain/assessment'
import {
  confirmationTierLabel,
  conceptLabel,
  fhsItemLabel,
  fhsOutcomeLabel,
  fhsStatusLabel,
  guidancePathLabel,
  guidanceReasonLabel,
  personAttributesLabel,
  rationaleLabel,
  relationshipKindLabel,
  sourceKindLabel,
} from '../../src/i18n/domain-labels'
import {
  isExactSubmittedSnapshot,
  isGuestLoadFailure,
  requestedSubmittedRevision,
  selectionMatchesAssessment,
} from '../../src/features/patient-workspace/session-state'
import {
  chartFit,
  containView,
  focusView,
} from '../../src/features/pedigree-studio/PedigreeChart'
import { layoutPedigree } from '../../src/features/pedigree-studio/layout'
import { buildPatientReport } from '../../src/server/assessment/report'

describe('ACT-0051 patient entry and report selection', () => {
  it('treats the unsigned patient load as guest mode, not a failure', () => {
    expect(isGuestLoadFailure({ status: 401, code: 'session_required' })).toBe(true)
    expect(isGuestLoadFailure({ status: 401, code: 'patient_session_required' })).toBe(true)
    expect(isGuestLoadFailure({ status: 500, code: 'case_store_unavailable' })).toBe(false)
    expect(isGuestLoadFailure({ status: 0, code: 'network_unavailable' })).toBe(false)
    expect(isGuestLoadFailure({ status: 403, code: 'session_role_mismatch' })).toBe(false)
  })

  it('pins the exact stored submitted revision even when a newer revision exists', () => {
    const { assessment } = buildThreeGenerationFixture()
    const submitted = buildPatientReport(
      assessment,
      'report_older',
      '2026-01-01T00:00:00Z',
      'pt-BR',
      'submitted',
    )
    const request = { assessmentId: submitted.assessmentId, revision: submitted.revision }
    expect(isExactSubmittedSnapshot(submitted, request)).toBe(true)
    expect(
      isExactSubmittedSnapshot(submitted, { ...request, revision: request.revision + 1 }),
    ).toBe(false)
    expect(
      isExactSubmittedSnapshot(submitted, { ...request, assessmentId: 'assessment_other' }),
    ).toBe(false)
    const draft = buildPatientReport(
      assessment,
      'report_draft',
      '2026-01-02T00:00:00Z',
      'pt-BR',
      'draft',
    )
    expect(isExactSubmittedSnapshot(draft, request)).toBe(false)
  })

  it('prefers an explicit action or pinned selection over the latest submitted revision', () => {
    expect(requestedSubmittedRevision(7, 4, 9)).toBe(7)
    expect(requestedSubmittedRevision(undefined, 4, 9)).toBe(4)
    expect(requestedSubmittedRevision(undefined, undefined, 9)).toBe(9)
    const selection = {
      source: 'submitted' as const,
      assessmentId: 'assessment_a',
      revision: 4,
    }
    expect(selectionMatchesAssessment(selection, 'assessment_a')).toBe(true)
    expect(selectionMatchesAssessment(selection, 'assessment_b')).toBe(false)
  })
})

describe('ACT-0051 presentation-only localization', () => {
  it('localizes generated evidence concepts, kinds and enum values in both locales', () => {
    for (const locale of ['pt-BR', 'en-US'] as const) {
      expect(conceptLabel('history.priorBreastCancer', locale)).not.toBe('history.priorBreastCancer')
      expect(relationshipKindLabel('biological_parent', locale)).not.toBe('biological_parent')
      expect(relationshipKindLabel('uncertain', locale)).not.toBe('uncertain')
      expect(personAttributesLabel('female', 'alive', locale)).not.toBe('female · alive')
      expect(sourceKindLabel('aiProposal', locale)).not.toBe('aiProposal')
      expect(confirmationTierLabel('physician', locale)).not.toBe('physician')
    }
    expect(conceptLabel('history.priorBreastCancer', 'pt-BR')).toBe('Câncer de mama prévio')
    expect(conceptLabel('history.priorBreastCancer', 'en-US')).toBe('Previous breast cancer')
    expect(personAttributesLabel('female', 'alive', 'pt-BR')).toBe('Feminino · Viva')
    expect(personAttributesLabel('female', 'alive', 'en-US')).toBe('Female · Living')
  })

  it('localizes comparable report fields without inventing values for unknown codes', () => {
    expect(fhsItemLabel('FHS7-01', 'pt-BR')).not.toBe('FHS7-01')
    expect(fhsStatusLabel('yes', 'en-US')).toBe('Yes')
    expect(fhsOutcomeLabel('positive', 'pt-BR')).not.toBe('positive')
    expect(rationaleLabel('positive.firstDegreeBreastOrOvarian', 'en-US')).not.toBe(
      'positive.firstDegreeBreastOrOvarian',
    )
    expect(guidancePathLabel('symptomatic-evaluation', 'pt-BR')).not.toBe('symptomatic-evaluation')
    expect(guidanceReasonLabel('symptoms.confirmed', 'en-US')).not.toBe('symptoms.confirmed')
    expect(conceptLabel('custom.unknownConcept', 'pt-BR')).toBe('custom.unknownConcept')
    expect(relationshipKindLabel('something_else', 'en-US')).toBe('something_else')
  })
})

describe('ACT-0051 narrow pedigree readability', () => {
  const { assessment } = buildThreeGenerationFixture()
  const layout = layoutPedigree(assessment)
  const narrow = { width: 390, height: 360 }

  it('focuses the selected person at a readable scale while containing the graph', () => {
    const fit = chartFit(layout, narrow)
    const focused = focusView(layout, narrow, 'person_proband')
    expect(focused.scale).toBeGreaterThan(1)
    expect(focused.scale).toBeLessThanOrEqual(4)
    expect(fit * focused.scale).toBeGreaterThanOrEqual(1)

    const limits = containView(layout, narrow, { scale: 8, x: 100000, y: -100000 })
    expect(Math.abs(limits.x)).toBeLessThanOrEqual(
      (layout.width * limits.scale - narrow.width / fit) / 2 + 28 / fit + 0.001,
    )
    expect(Math.abs(limits.y)).toBeLessThanOrEqual(
      (layout.height * limits.scale - narrow.height / fit) / 2 + 28 / fit + 0.001,
    )
  })

  it('moves focus to a newly selected person', () => {
    const proband = focusView(layout, narrow, 'person_proband')
    const mother = focusView(layout, narrow, 'person_mother')
    expect(mother.x).not.toBe(proband.x)
  })
})
