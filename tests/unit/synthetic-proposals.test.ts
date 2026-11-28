import { describe, expect, it } from 'vitest'
import {
  buildSyntheticProposalFixture,
  fixtureToBatchCommand,
  PROPOSAL_FIXTURE_VERSION,
  SyntheticProposalAdapter,
  validateProposalFixture,
} from '../../src/features/pedigree-studio/proposals'
import { biologicalParentsOf, buildReadModel, buildThreeGenerationFixture } from '../../src/domain/assessment'
import { attempt, expectOk } from './assessment-support'

const fixture = () => buildThreeGenerationFixture()

describe('WP-05 synthetic proposal adapter', () => {
  it('builds a versioned fixture with exact spans and valid graph references', () => {
    const { assessment } = fixture()
    const proposal = buildSyntheticProposalFixture(assessment.id, 'pt-BR')

    expect(proposal.version).toBe(PROPOSAL_FIXTURE_VERSION)
    expect(proposal.items).toHaveLength(10)
    expect(validateProposalFixture(proposal, assessment)).toEqual([])
    for (const item of proposal.items) {
      expect(item.span.quote).toBe(
        proposal.source.text.slice(item.span.start, item.span.end),
      )
    }
  })

  it('offers deterministic success, unavailable and invalid-output paths', async () => {
    const { assessment } = fixture()
    const adapter = new SyntheticProposalAdapter()

    const success = await adapter.propose({ assessment, locale: 'en-US', mode: 'success' })
    expect(success.status).toBe('proposed')

    const unavailable = await adapter.propose({ assessment, locale: 'pt-BR', mode: 'unavailable' })
    expect(unavailable).toEqual({ status: 'unavailable', code: 'SYNTHETIC_ADAPTER_OFFLINE' })

    const invalid = await adapter.propose({ assessment, locale: 'pt-BR', mode: 'invalid-output' })
    expect(invalid.status).toBe('invalid-output')
    if (invalid.status === 'invalid-output') {
      expect(invalid.issues).toContain('schema.versionMismatch')
    }
  })

  it('rejects an inexact source span before it reaches the aggregate', () => {
    const { assessment } = fixture()
    const proposal = buildSyntheticProposalFixture(assessment.id, 'en-US')
    const tampered = {
      ...proposal,
      items: proposal.items.map((item, index) =>
        index === 0 ? { ...item, span: { ...item.span, quote: 'not the phrase' } } : item,
      ),
    }
    expect(validateProposalFixture(tampered, assessment)).toContain('span.quoteMismatch')
  })

  it('keeps proposed relatives outside confirmed ancestry after a batch commit', () => {
    const { assessment } = fixture()
    const proposal = buildSyntheticProposalFixture(assessment.id, 'pt-BR')
    const committed = expectOk(
      attempt(
        assessment,
        { ...fixtureToBatchCommand(proposal), expectedRevision: assessment.revision },
        'wp05-proposal-batch-test',
      ),
    )
    const applied = buildReadModel(committed)

    const cousin = proposal.persons.find((person) => person.displayName === 'Possible paternal cousin')
    expect(cousin).toBeDefined()
    if (cousin) {
      expect(biologicalParentsOf(assessment, cousin.id)).toEqual([])
      expect(applied.reviewQueue.map((item) => item.assertionId)).toEqual(
        expect.arrayContaining(proposal.assertions.map((assertion) => assertion.id)),
      )
    }
  })
})
