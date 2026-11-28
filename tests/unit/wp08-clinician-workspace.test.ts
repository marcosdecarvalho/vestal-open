import { describe, expect, it } from 'vitest'
import { nextIdempotencyKey } from '../../src/features/clinician-workspace/api'
import {
  workspaceEnUS,
  workspacePtBR,
  workspaceT,
  type WorkspaceMessageKey,
} from '../../src/features/clinician-workspace/messages'
import {
  EMPTY_FILTERS,
  filtersToQuery,
  restoreFilters,
} from '../../src/features/clinician-workspace/types'

describe('WP-08 clinician workspace interface contract', () => {
  it('keeps complete bilingual workspace dictionaries', () => {
    const ptKeys = Object.keys(workspacePtBR).sort()
    const enKeys = Object.keys(workspaceEnUS).sort()
    expect(enKeys).toEqual(ptKeys)
    for (const key of ptKeys) {
      expect((workspacePtBR as Record<string, string>)[key]?.trim().length).toBeGreaterThan(0)
      expect((workspaceEnUS as Record<string, string>)[key]?.trim().length).toBeGreaterThan(0)
    }
    expect(workspaceT('pt-BR')('workspace.title')).toBe('Espaço de trabalho clínico sintético')
    expect(workspaceT('en-US')('workspace.title')).toBe('Synthetic clinical workspace')
  })

  it('restores filters defensively from persisted browser data', () => {
    expect(restoreFilters(null)).toEqual(EMPTY_FILTERS)
    expect(restoreFilters('not json')).toEqual(EMPTY_FILTERS)
    expect(restoreFilters('[]')).toEqual(EMPTY_FILTERS)
    expect(
      restoreFilters(
        JSON.stringify({
          search: 'VTL-2026-001',
          status: 'forwarded',
          jurisdiction: 'BR',
          fhs7: 'indeterminate',
          bcrat: 'eligible_unverified',
          assignedOnly: true,
        }),
      ),
    ).toEqual({
      search: 'VTL-2026-001',
      status: 'forwarded',
      jurisdiction: 'BR',
      fhs7: 'indeterminate',
      bcrat: 'eligible_unverified',
      assignedOnly: true,
    })
    expect(
      restoreFilters(
        JSON.stringify({
          status: 'unknown',
          jurisdiction: '<script>',
          fhs7: 1,
          bcrat: null,
          assignedOnly: 'yes',
          search: 'x'.repeat(200),
        }),
      ),
    ).toEqual({ ...EMPTY_FILTERS, search: 'x'.repeat(80) })
  })

  it('serializes only allowed filter values into the query string', () => {
    expect(filtersToQuery(EMPTY_FILTERS)).toBe('')
    const query = filtersToQuery({
      search: '  VTL  ',
      status: 'claimed',
      jurisdiction: 'US',
      fhs7: 'negative',
      bcrat: 'not_eligible',
      assignedOnly: true,
    })
    const params = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query)
    expect(Object.fromEntries(params.entries())).toEqual({
      search: 'VTL',
      status: 'claimed',
      jurisdiction: 'US',
      fhs7: 'negative',
      bcrat: 'not_eligible',
      assignedOnly: 'true',
    })
  })

  it('generates distinct idempotency keys for repeated interface actions', () => {
    const first = nextIdempotencyKey('claim', 'case-001')
    const second = nextIdempotencyKey('claim', 'case-001')
    expect(first).not.toBe(second)
    expect(first.startsWith('ui:claim:case-001:')).toBe(true)
  })

  it('localizes every status, FHS-7 and BCRAT state in both languages', () => {
    const keys: readonly WorkspaceMessageKey[] = [
      'status.new',
      'status.claimed',
      'status.in_review',
      'status.forwarded',
      'fhs7.positive',
      'fhs7.indeterminate',
      'fhs7.negative',
      'bcrat.not_applicable',
      'bcrat.eligible_unverified',
      'bcrat.not_eligible',
      'jurisdiction.BR',
      'jurisdiction.US',
    ]
    for (const key of keys) {
      expect(workspaceT('pt-BR')(key)).not.toBe(workspaceT('en-US')(key))
    }
  })
})
