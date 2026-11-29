import { describe, expect, it } from 'vitest'
import { buildThreeGenerationFixture } from '../../src/domain/assessment'
import { workspaceEnUS, workspacePtBR } from '../../src/features/clinician-workspace/messages'
import { patientEnUS, patientPtBR } from '../../src/features/patient-workspace/messages'
import { layoutPedigree } from '../../src/features/pedigree-studio/layout'
import { studioT } from '../../src/features/pedigree-studio/messages'
import { personLabel } from '../../src/features/pedigree-studio/person-labels'
import { getMessages } from '../../src/i18n/messages'

describe('WP-12 bilingual UX presentation', () => {
  const { assessment, readModel } = buildThreeGenerationFixture()

  it('localizes authored demo people without changing identifiers, facts or quotations', () => {
    const ptLabels = readModel.persons.map((person) => personLabel(person, 'pt-BR'))
    expect(ptLabels).toContain('Probanda')
    expect(ptLabels).toContain('Mãe')
    expect(ptLabels).toContain('Avô materno')
    expect(ptLabels).toContain('Avó materna')
    for (const english of ['Mother', 'Maternal grandfather', 'Maternal grandmother', 'Proband']) {
      expect(ptLabels).not.toContain(english)
    }
    expect(readModel.persons.map((person) => person.id)).toContain('person_mother')
    expect(Object.values(assessment.persons).map((person) => person.displayName)).toContain('Mother')
    expect(Object.values(assessment.sources).map((source) => source.text)).toContain(
      'Mother: breast cancer, left side, diagnosed at 52. Maternal grandmother: ovarian cancer at 70. Father side unknown.',
    )
  })

  it('keeps user-entered names and unknown people unchanged in both locales', () => {
    const custom = { id: 'person_proband', displayName: 'Ana (synthetic)' }
    expect(personLabel(custom, 'pt-BR')).toBe('Ana (synthetic)')
    expect(personLabel(custom, 'en-US')).toBe('Ana (synthetic)')
    expect(personLabel({ id: 'person_custom', displayName: 'João' }, 'en-US')).toBe('João')
    expect(personLabel({ id: 'person_custom' }, 'pt-BR')).toBe('person_custom')
  })

  it('keeps every new patient and clinician state bilingual', () => {
    expect(Object.keys(patientEnUS).sort()).toEqual(Object.keys(patientPtBR).sort())
    expect(Object.keys(workspaceEnUS).sort()).toEqual(Object.keys(workspacePtBR).sort())
    for (const locale of ['pt-BR', 'en-US'] as const) {
      const patient = locale === 'pt-BR' ? patientPtBR : patientEnUS
      const workspace = locale === 'pt-BR' ? workspacePtBR : workspaceEnUS
      for (const key of [
        'patient.reportStatus.draft',
        'patient.reportStatus.submitted',
        'patient.loadFailure',
        'patient.reportRetry',
      ] as const) {
        expect(patient[key].trim()).not.toBe('')
        expect(patient[key]).not.toMatch(/^TODO/i)
      }
      for (const key of [
        'workspace.print.watermark',
        'workspace.export.source.submitted',
        'workspace.inboxError',
        'workspace.retryLoad',
      ] as const) {
        expect(workspace[key].trim()).not.toBe('')
        expect(workspace[key]).not.toMatch(/^TODO/i)
      }
    }
  })

  it('localizes the studio demo-control and chart affordances', () => {
    const keys = [
      'studio.devtools.title',
      'studio.devtools.body',
      'studio.adapter.running',
      'studio.adapter.pending',
      'studio.graph.zoomLevel',
      'studio.graph.listHint',
    ] as const
    for (const locale of ['pt-BR', 'en-US'] as const) {
      const translate = studioT(locale) as (key: string) => string
      for (const key of keys) {
        expect(translate(key).trim(), `${locale}:${key}`).not.toBe('')
      }
    }
  })

  it('provides localized names for synthetic proposal people', () => {
    const aunt = { id: 'person_wp05_maternal_aunt', displayName: 'Possible maternal aunt' }
    const cousin = { id: 'person_wp05_paternal_cousin', displayName: 'Possible paternal cousin' }
    expect(personLabel(aunt, 'pt-BR')).toBe('Tia materna possível')
    expect(personLabel(cousin, 'pt-BR')).toBe('Primo paterno possível')
    expect(personLabel(aunt, 'en-US')).toBe('Possible maternal aunt')
  })

  it('separates the demo display labels from the shared interface dictionary', () => {
    const pt = getMessages('pt-BR')
    const en = getMessages('en-US')
    expect(pt['nav.patient']).not.toBe(en['nav.patient'])
    expect(personLabel({ id: 'person_mother', displayName: 'Mother' }, 'pt-BR')).toBe('Mãe')
  })

  it('spaces same-generation pedigree nodes enough for their labels', () => {
    const layout = layoutPedigree(assessment)
    const byGeneration = new Map<number, readonly { x: number; person: { displayName?: string } }[]>()
    for (const node of layout.nodes) {
      byGeneration.set(node.generation, [...(byGeneration.get(node.generation) ?? []), node])
    }
    for (const nodes of byGeneration.values()) {
      const sorted = nodes.slice().sort((a, b) => a.x - b.x)
      for (let index = 1; index < sorted.length; index += 1) {
        const left = sorted[index - 1]!
        const right = sorted[index]!
        const required =
          ((left.person.displayName?.length ?? 8) + (right.person.displayName?.length ?? 8)) * 4 + 24
        expect(right.x - left.x).toBeGreaterThanOrEqual(Math.min(required, 150))
      }
    }
    expect(layout.width).toBeGreaterThanOrEqual(760)
    expect(layout.unions.length).toBeGreaterThan(0)
    expect(layout.descents.length).toBeGreaterThan(0)
  })
})
