import { describe, expect, it } from 'vitest'
import {
  canShareRevision,
  requestedSubmittedRevision,
  selectionMatchesAssessment,
} from '../../src/features/patient-workspace/session-state'

describe('WP-14B patient share eligibility and report pinning', () => {
  const submittedCase = { caseId: 'abc', caseRevision: 3, submittedRevision: 4 }

  it('offers share only for a newer saved revision of the same case', () => {
    expect(canShareRevision(submittedCase, 3)).toBe(false)
    expect(canShareRevision(submittedCase, 4)).toBe(false)
    expect(canShareRevision(submittedCase, 5)).toBe(true)
    expect(canShareRevision(undefined, 5)).toBe(false)
    expect(canShareRevision(submittedCase, undefined)).toBe(false)
  })

  it('keeps an explicit or restored revision pinned over a later share', () => {
    expect(requestedSubmittedRevision(2, 3, 5)).toBe(2)
    expect(requestedSubmittedRevision(undefined, 3, 5)).toBe(3)
    expect(requestedSubmittedRevision(undefined, undefined, 5)).toBe(5)
  })

  it('restores a selected revision only for its own assessment', () => {
    const selection = { source: 'submitted' as const, assessmentId: 'assessment-1', revision: 2 }
    expect(selectionMatchesAssessment(selection, 'assessment-1')).toBe(true)
    expect(selectionMatchesAssessment(selection, 'assessment-2')).toBe(false)
  })
})
