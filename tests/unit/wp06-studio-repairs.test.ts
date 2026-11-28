import { describe, expect, it } from 'vitest'
import { buildReadModel, buildThreeGenerationFixture } from '../../src/domain/assessment'
import { adapterModeMessageKey, studioT } from '../../src/features/pedigree-studio/messages'
import { eventListRows } from '../../src/features/pedigree-studio/event-list'
import { layoutPedigree, NODE_HALF_HEIGHT } from '../../src/features/pedigree-studio/layout'
import { buildSyntheticProposalFixture } from '../../src/features/pedigree-studio/proposals'
import { getMessages } from '../../src/i18n/messages'

describe('WP-06 studio display repairs', () => {
  it('uses the effective event age while keeping proposed events visibly provisional', () => {
    const { assessment } = buildThreeGenerationFixture()
    const readModel = buildReadModel(assessment)
    const rawAge = assessment.cancerEvents['ca_mother_breast_left']?.diagnosisAge?.years
    const proposal = buildSyntheticProposalFixture(assessment.id, 'en-US')
    const withProposals = {
      ...assessment,
      cancerEvents: {
        ...assessment.cancerEvents,
        ...Object.fromEntries(proposal.cancerEvents.map((event) => [event.id, event])),
      },
    }
    const rows = eventListRows(withProposals, readModel)

    const maternal = rows.find((row) => row.event.id === 'ca_mother_breast_left')
    expect(rawAge).toBe(52)
    expect(maternal?.effective).toBe(true)
    expect(maternal?.event.diagnosisAge?.years).toBe(54)

    const proposed = proposal.cancerEvents[0]
    const proposedRow = rows.find((row) => row.event.id === proposed.id)
    expect(proposedRow?.effective).toBe(false)
    expect(proposedRow?.event.status).toBe('proposed')
  })

  it('gives every adapter radio an explicit typed message key in both locales', () => {
    const keys = (['success', 'unavailable', 'invalid-output'] as const).map(adapterModeMessageKey)

    expect(new Set(keys).size).toBe(3)
    expect(keys).toEqual([
      'studio.adapter.mode.success',
      'studio.adapter.mode.unavailable',
      'studio.adapter.mode.invalidOutput',
    ])
    for (const locale of ['pt-BR', 'en-US'] as const) {
      for (const key of keys) {
        expect(studioT(locale)(key).length).toBeGreaterThan(0)
      }
    }
  })

  it('states available results and the BCRAT limit in the shared scope notice', () => {
    const pt = getMessages('pt-BR')
    const en = getMessages('en-US')
    for (const notice of [pt, en]) {
      expect(notice['notice.resultsTitle'].toLowerCase()).not.toContain('no clinical result')
      expect(notice['notice.resultsBody'].toLowerCase()).not.toContain('nenhum resultado clínico')
      expect(notice['notice.resultsBody']).toMatch(/FHS-7/i)
      expect(notice['notice.resultsBody']).toMatch(/BCRAT/i)
      expect(notice['notice.resultsBody'].toLowerCase()).toMatch(/unavailable|indisponível/)
      expect(notice['notice.resultsBody'].toLowerCase()).not.toMatch(/not calculated|não fazem parte/)
    }
  })

  it('descends from each confirmed two-parent union to its children without editing the domain graph', () => {
    const { assessment, ids } = buildThreeGenerationFixture()
    const relationshipCount = Object.keys(assessment.relationships).length
    const layout = layoutPedigree(assessment)
    const childNode = layout.nodes.find((node) => node.person.id === ids.proband)
    const union = layout.unions.find((entry) => entry.childIds.includes(ids.proband))

    if (childNode === undefined || union === undefined) throw new Error('Missing proband union')

    expect(layout.descents.length).toBe(
      layout.unions.reduce((total, entry) => total + entry.childIds.length, 0),
    )
    const descent = layout.descents.find((entry) => entry.childId === ids.proband)
    expect(descent?.unionId).toBe(union.id)
    expect(descent?.path.endsWith(`L ${childNode.x} ${childNode.y - NODE_HALF_HEIGHT}`)).toBe(true)
    expect(Object.keys(assessment.relationships).length).toBe(relationshipCount)
  })
})
