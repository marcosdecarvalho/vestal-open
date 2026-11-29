import { describe, expect, it } from 'vitest'
import { buildThreeGenerationFixture } from '../../src/domain/assessment'
import {
  isActiveReportRequest,
  isReportResponseForTarget,
  requestedSubmittedRevision,
  type ActiveReportRequest,
} from '../../src/features/patient-workspace/session-state'
import { buildPatientReport } from '../../src/server/assessment/report'

const { assessment } = buildThreeGenerationFixture()

function submittedReport(locale: 'pt-BR' | 'en-US') {
  return buildPatientReport(
    assessment,
    'report_pinned_32',
    '2026-01-01T00:00:00Z',
    locale,
    'submitted',
  )
}

describe('ACT-0053 submitted report locale race', () => {
  it('rejects a delayed old-locale response and accepts the same revision in the new locale', () => {
    const portuguese = submittedReport('pt-BR')
    const english = submittedReport('en-US')
    const first: ActiveReportRequest = {
      id: 1,
      source: 'submitted',
      assessmentId: portuguese.assessmentId,
      revision: portuguese.revision,
      locale: 'pt-BR',
    }
    const retargeted: ActiveReportRequest = { ...first, id: 2, locale: 'en-US' }

    expect(isReportResponseForTarget(portuguese, first)).toBe(true)
    expect(isReportResponseForTarget(portuguese, retargeted)).toBe(false)
    expect(isReportResponseForTarget(english, retargeted)).toBe(true)
    expect(english.reportId).toBe(portuguese.reportId)
    expect(english.revision).toBe(portuguese.revision)
    expect(english.fhs7.evidence).toEqual(portuguese.fhs7.evidence)
    expect(english.guidance).toEqual(portuguese.guidance)
  })

  it('gives an obsolete success or failure no power over the newer loading state', () => {
    const oldRequest: ActiveReportRequest = {
      id: 7,
      source: 'submitted',
      assessmentId: 'assessment_a',
      revision: 32,
      locale: 'pt-BR',
    }
    const newerRequest: ActiveReportRequest = { ...oldRequest, id: 8, locale: 'en-US' }

    expect(isActiveReportRequest(newerRequest, oldRequest)).toBe(false)
    expect(isActiveReportRequest(undefined, oldRequest)).toBe(false)
    expect(isActiveReportRequest(newerRequest, newerRequest)).toBe(true)
  })

  it('lets a draft follow a later saved revision while still rejecting the old locale', () => {
    const englishDraft = buildPatientReport(
      assessment,
      'report_latest_draft',
      '2026-01-02T00:00:00Z',
      'en-US',
      'draft',
    )
    const portugueseDraft = buildPatientReport(
      assessment,
      'report_latest_draft',
      '2026-01-02T00:00:00Z',
      'pt-BR',
      'draft',
    )
    const target = {
      source: 'draft' as const,
      assessmentId: englishDraft.assessmentId,
      locale: 'en-US' as const,
    }

    expect(isReportResponseForTarget(portugueseDraft, target)).toBe(false)
    expect(
      isReportResponseForTarget({ ...englishDraft, revision: englishDraft.revision + 1 }, target),
    ).toBe(true)
  })

  it('keeps explicit open-latest separate from the pinned submitted revision', () => {
    expect(requestedSubmittedRevision(35, 32, 35)).toBe(35)
    expect(requestedSubmittedRevision(undefined, 32, 35)).toBe(32)
    expect(requestedSubmittedRevision(undefined, undefined, 35)).toBe(35)
  })
})
