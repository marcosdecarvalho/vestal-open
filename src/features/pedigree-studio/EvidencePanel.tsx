/** Source-linked review of every pending proposal and confirmed evidence. */

import { useMemo, useState } from 'react'
import {
  FACT_CONCEPTS,
  asAssertionId,
  asRevision,
  asSourceId,
  buildReadModel,
  makeAssertion,
  makeSource,
} from '../../domain/assessment'
import type {
  Assessment,
  AssessmentCommand,
  CancerEvent,
  CommandOutcome,
  FamilyRelationship,
  Person,
  PersonId,
  SourceAssertion,
} from '../../domain/assessment'
import type { StudioDraft } from './state'
import type { StudioMessageKey } from './messages'
import type { Locale } from '../../i18n/locale'
import {
  confirmationTierLabel,
  conceptLabel,
  lateralityLabel,
  personAttributesLabel,
  relationshipKindLabel,
  siteLabel,
  sourceKindLabel,
} from '../../i18n/domain-labels'
import { personLabel } from './person-labels'

interface Props {
  readonly assessment: Assessment
  readonly selectedId?: PersonId
  readonly draft: StudioDraft
  readonly updateDraft: (changes: Partial<StudioDraft>) => void
  readonly commit: (build: (current: Assessment) => AssessmentCommand) => CommandOutcome
  readonly locale: Locale
  readonly t: (key: StudioMessageKey) => string
}

type ReviewKind = 'assertion' | 'person' | 'relationship' | 'cancerEvent'

interface ReviewEntry {
  readonly id: string
  readonly kind: ReviewKind
  readonly title: string
  readonly phrase: string
  readonly value: string
  readonly status: string
  readonly ambiguity: string
  readonly ambiguous: boolean
  /** Stable domain code kept for traceability, never shown as a UI label. */
  readonly code?: string
  readonly sourceAssertion?: SourceAssertion
}

const statusKey = (status: string): StudioMessageKey =>
  status === 'rejected'
    ? 'studio.status.rejected'
    : status === 'contradicted'
      ? 'studio.status.contradicted'
      : status === 'superseded'
        ? 'studio.status.superseded'
        : status === 'confirmed'
          ? 'studio.status.confirmed'
          : 'studio.status.proposed'

const ambiguityKey = (ambiguity: string): StudioMessageKey =>
  ambiguity === 'relationship'
    ? 'studio.ambiguity.relationship'
    : ambiguity === 'diagnosis'
      ? 'studio.ambiguity.diagnosis'
      : ambiguity === 'unresolved'
        ? 'studio.ambiguity.unresolved'
        : 'studio.ambiguity.none'

function phraseOf(assessment: Assessment, assertion?: SourceAssertion): string {
  if (assertion === undefined) return '—'
  const quotes = assertion.spans
    .map((span) => {
      const source = assessment.sources[span.sourceId]
      return source?.text.slice(span.start, span.end)
    })
    .filter((quote): quote is string => quote !== undefined)
  return quotes.length > 0 ? quotes.join(' · ') : assertion.value.original
}

function normalizedFor(concept: string, text: string) {
  if (
    concept === FACT_CONCEPTS.CANCER_DIAGNOSIS_AGE ||
    concept === FACT_CONCEPTS.PERSON_BIRTH_YEAR ||
    concept === FACT_CONCEPTS.PERSON_AGE_AT_DEATH
  ) {
    const match = text.match(/\d+/)
    return match === null ? undefined : ({ kind: 'integer' as const, value: Number(match[0]) })
  }
  if (concept.startsWith('history.')) {
    const lower = text.toLowerCase()
    if (/no|without|negative|não|sem/.test(lower)) {
      return { kind: 'boolean' as const, value: false as const }
    }
    if (/yes|positive|confirmed|sim|confirmad/.test(lower)) {
      return { kind: 'boolean' as const, value: true as const }
    }
  }
  return undefined
}

function clarificationEvidence(
  assessment: Assessment,
  id: string,
  subjectId: PersonId,
  concept: string,
  text: string,
) {
  const source = makeSource({
    id: asSourceId(`src_wp05_clarification_${id}`),
    assessmentId: assessment.id,
    text,
    language: assessment.interfaceLocale,
    revision: asRevision(assessment.revision + 1),
  })
  const assertion = makeAssertion({
    id: asAssertionId(`assert_wp05_clarification_${id}`),
    assessmentId: assessment.id,
    subjectId,
    concept: concept as SourceAssertion['concept'],
    value: {
      original: text,
      ...(normalizedFor(concept, text) ? { normalized: normalizedFor(concept, text) } : {}),
    },
    status: 'confirmed',
    source: 'manual',
    confirmationTier: 'user',
    spans: [{ sourceId: source.id, start: 0, end: text.length, quote: text }],
    note: 'Explicit manual clarification recorded in the local studio.',
  })
  return { source, assertion }
}

const conceptForRelationship = (relationship: FamilyRelationship): string => {
  switch (relationship.kind) {
    case 'biological_parent':
      return FACT_CONCEPTS.RELATIONSHIP_BIOLOGICAL_PARENT
    case 'adoptive_parent':
      return FACT_CONCEPTS.RELATIONSHIP_ADOPTIVE_PARENT
    case 'partner':
      return FACT_CONCEPTS.RELATIONSHIP_PARTNER
    default:
      return FACT_CONCEPTS.RELATIONSHIP_BIOLOGICAL_PARENT
  }
}

function entriesOf(assessment: Assessment, locale: Locale): ReviewEntry[] {
  const model = buildReadModel(assessment)
  const assertions = model.reviewQueue.map<ReviewEntry>((item) => ({
    id: item.assertionId,
    kind: 'assertion',
    title: conceptLabel(item.concept, locale),
    phrase: item.spanQuotes.join(' · ') || item.value.original,
    value: item.value.original,
    status: item.status,
    ambiguity: item.ambiguity,
    ambiguous: item.ambiguity !== 'none',
    code: item.concept,
  }))

  const people = Object.values(assessment.persons)
    .filter((person) => person.status === 'proposed')
    .map<ReviewEntry>((person) => ({
      id: person.id,
      kind: 'person',
      title: personLabel(person, locale),
      phrase: phraseOf(assessment, person.sourceAssertionIds.map((id) => assessment.assertions[id])[0]),
      value: personAttributesLabel(person.sexAssignedAtBirth, person.vitalStatus, locale),
      status: person.status,
      ambiguity: person.ambiguity,
      ambiguous: person.ambiguity !== 'none',
    }))

  const relationships = Object.values(assessment.relationships)
    .filter((relationship) => relationship.status === 'proposed')
    .map<ReviewEntry>((relationship) => {
      const target = assessment.persons[relationship.toPersonId]
      const kind = relationshipKindLabel(relationship.kind, locale)
      return {
        id: relationship.id,
        kind: 'relationship',
        title: `${kind}: ${target === undefined ? relationship.toPersonId : personLabel(target, locale)}`,
        phrase: phraseOf(
          assessment,
          relationship.sourceAssertionIds.map((id) => assessment.assertions[id])[0],
        ),
        value: kind,
        status: relationship.status,
        ambiguity: relationship.ambiguity,
        ambiguous: relationship.ambiguity !== 'none',
        code: relationship.kind,
      }
    })

  const events = Object.values(assessment.cancerEvents)
    .filter((event) => event.status === 'proposed')
    .map<ReviewEntry>((event) => {
      const subject = assessment.persons[event.personId]
      const site = siteLabel(event.site, locale)
      return {
        id: event.id,
        kind: 'cancerEvent',
        title: `${site}: ${subject === undefined ? event.personId : personLabel(subject, locale)}`,
        phrase: phraseOf(assessment, event.sourceAssertionIds.map((id) => assessment.assertions[id])[0]),
        value: `${site}${event.diagnosisAge ? ` · ${event.diagnosisAge.years}` : ''}`,
        status: event.status,
        ambiguity: event.ambiguity,
        ambiguous: event.ambiguity !== 'none',
        code: event.site,
      }
    })

  return [...assertions, ...people, ...relationships, ...events].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  )
}

export function EvidencePanel({
  assessment,
  selectedId,
  draft,
  updateDraft,
  commit,
  locale,
  t,
}: Props) {
  const [correctingId, setCorrectingId] = useState<string | null>(null)
  const model = useMemo(() => buildReadModel(assessment), [assessment])
  const entries = useMemo(() => entriesOf(assessment, locale), [assessment, locale])
  const selected = selectedId === undefined ? undefined : assessment.persons[selectedId]
  const selectedFacts = model.facts.filter((fact) => fact.subjectId === selectedId)
  const selectedEvents = model.cancerEvents.filter((event) => event.personId === selectedId)
  const selectedRelations = model.relationships.filter(
    (relationship) =>
      relationship.fromPersonId === selectedId || relationship.toPersonId === selectedId,
  )

  const review = (entry: ReviewEntry, decision: 'confirm' | 'reject') => {
    commit((current) => {
      if (entry.kind === 'assertion') {
        const assertion = current.assertions[entry.id]
        if (assertion === undefined) {
          throw new Error('Proposal disappeared before review')
        }
        return {
          type: 'reviewProposal',
          expectedRevision: current.revision,
          assessmentId: current.id,
          kind: 'assertion',
          id: entry.id,
          decision,
          entity: { ...assertion, status: decision === 'confirm' ? 'confirmed' : 'rejected' },
        }
      }
      const entity =
        entry.kind === 'person'
          ? current.persons[entry.id]
          : entry.kind === 'relationship'
            ? current.relationships[entry.id]
            : current.cancerEvents[entry.id]
      if (entity === undefined) throw new Error('Proposal disappeared before review')
      return {
        type: 'reviewProposal',
        expectedRevision: current.revision,
        assessmentId: current.id,
        kind: entry.kind,
        id: entry.id,
        decision,
        entity: {
          ...entity,
          status: decision === 'confirm' ? 'confirmed' : 'rejected',
          ...(decision === 'confirm' ? { ambiguity: 'none' as const } : {}),
        },
      }
    })
    if (correctingId === entry.id) setCorrectingId(null)
  }

  const correct = (entry: ReviewEntry) => {
    const text = draft.clarification.trim()
    if (text.length === 0) return
    commit((current) => {
      if (entry.kind === 'assertion') {
        const previous = current.assertions[entry.id]
        if (previous === undefined) throw new Error('Proposal disappeared before correction')
        const { source, assertion } = clarificationEvidence(
          current,
          entry.id,
          previous.subjectId,
          previous.concept,
          text,
        )
        return {
          type: 'reviewProposal',
          expectedRevision: current.revision,
          assessmentId: current.id,
          kind: 'assertion',
          id: entry.id,
          decision: 'correct',
          entity: assertion,
          sources: [source],
        }
      }

      if (entry.kind === 'person') {
        const person = current.persons[entry.id]
        if (person === undefined) throw new Error('Proposal disappeared before correction')
        const { source, assertion } = clarificationEvidence(
          current,
          entry.id,
          person.id,
          FACT_CONCEPTS.PERSON_SEX_ASSIGNED_AT_BIRTH,
          text,
        )
        const reviewed: Person = {
          ...person,
          status: 'confirmed',
          ambiguity: 'none',
          sourceAssertionIds: [...person.sourceAssertionIds, assertion.id],
        }
        return {
          type: 'reviewProposal',
          expectedRevision: current.revision,
          assessmentId: current.id,
          kind: 'person',
          id: entry.id,
          decision: 'correct',
          entity: reviewed,
          sources: [source],
          assertions: [assertion],
        }
      }

      if (entry.kind === 'relationship') {
        const relationship = current.relationships[entry.id]
        if (relationship === undefined) throw new Error('Proposal disappeared before correction')
        const { source, assertion } = clarificationEvidence(
          current,
          entry.id,
          relationship.toPersonId,
          conceptForRelationship(relationship),
          text,
        )
        const reviewed: FamilyRelationship = {
          ...relationship,
          status: 'confirmed',
          ambiguity: 'none',
          sourceAssertionIds: [...relationship.sourceAssertionIds, assertion.id],
        }
        return {
          type: 'reviewProposal',
          expectedRevision: current.revision,
          assessmentId: current.id,
          kind: 'relationship',
          id: entry.id,
          decision: 'correct',
          entity: reviewed,
          sources: [source],
          assertions: [assertion],
        }
      }

      const event = current.cancerEvents[entry.id]
      if (event === undefined) throw new Error('Proposal disappeared before correction')
      const { source, assertion } = clarificationEvidence(
        current,
        entry.id,
        event.personId,
        FACT_CONCEPTS.CANCER_SITE,
        text,
      )
      const reviewed: CancerEvent = {
        ...event,
        status: 'confirmed',
        ambiguity: 'none',
        sourceAssertionIds: [...event.sourceAssertionIds, assertion.id],
      }
      return {
        type: 'reviewProposal',
        expectedRevision: current.revision,
        assessmentId: current.id,
        kind: 'cancerEvent',
        id: entry.id,
        decision: 'correct',
        entity: reviewed,
        sources: [source],
        assertions: [assertion],
      }
    })
    setCorrectingId(null)
    updateDraft({ clarification: '' })
  }

  return (
    <section className="studio-card studio-card--evidence" aria-labelledby="studio-evidence-title">
      <div className="studio-card__head">
        <div>
          <h2 id="studio-evidence-title">{t('studio.evidence.title')}</h2>
          <p>
            {selected === undefined
              ? t('studio.editor.noSelection')
              : personLabel(selected, locale)}
          </p>
        </div>
      </div>

      <div className="studio-evidence__queue">
        <h3>{t('studio.evidence.reviewQueue')}</h3>
        {entries.length === 0 ? <p>{t('studio.evidence.none')}</p> : null}
        {entries.map((entry) => (
          <article className="review-item" key={`${entry.kind}-${entry.id}`} data-code={entry.code}>
            <header>
              <strong>{entry.title}</strong>
              <span className={`status-pill status-pill--${entry.status}`}>
                {t(statusKey(entry.status))}
              </span>
            </header>
            <dl>
              <dt>{t('studio.evidence.source')}</dt>
              <dd><q>{entry.phrase}</q></dd>
              <dt>{t('studio.evidence.proposed')}</dt>
              <dd>{entry.value}</dd>
              <dt>{t('studio.evidence.status')}</dt>
              <dd>{t(ambiguityKey(entry.ambiguity))}</dd>
            </dl>
            {entry.ambiguous ? <p className="review-item__warning">{t('studio.evidence.requiresClarification')}</p> : null}
            {entry.status === 'rejected' ? (
              <p className="review-item__warning">{t('studio.evidence.rejectedLocked')}</p>
            ) : null}
            <div className="review-item__actions">
              <button
                type="button"
                onClick={() => review(entry, 'confirm')}
                disabled={entry.status !== 'proposed' || entry.ambiguous}
              >
                {t('studio.evidence.confirm')}
              </button>
              <button
                type="button"
                onClick={() => review(entry, 'reject')}
                disabled={entry.status !== 'proposed'}
              >
                {t('studio.evidence.reject')}
              </button>
              <button
                type="button"
                onClick={() => setCorrectingId(correctingId === entry.id ? null : entry.id)}
                disabled={entry.status !== 'proposed'}
                aria-expanded={correctingId === entry.id}
              >
                {t('studio.evidence.correct')}
              </button>
            </div>
            {correctingId === entry.id ? (
              <div className="review-item__correction">
                <label htmlFor={`correction-${entry.id}`}>
                  {t('studio.evidence.clarification')}
                </label>
                <textarea
                  id={`correction-${entry.id}`}
                  value={draft.clarification}
                  onChange={(event) => updateDraft({ clarification: event.target.value })}
                  rows={2}
                />
                <button
                  type="button"
                  onClick={() => correct(entry)}
                  disabled={draft.clarification.trim().length === 0}
                >
                  {t('studio.evidence.applyCorrection')}
                </button>
              </div>
            ) : null}
          </article>
        ))}
      </div>

      <div className="studio-evidence__selected">
        <h3>{t('studio.evidence.evidenceIds')}</h3>
        {selectedFacts.length === 0 && selectedEvents.length === 0 && selectedRelations.length === 0 ? (
          <p>{t('studio.evidence.noEvidence')}</p>
        ) : null}
        {selectedFacts.map((fact) => (
          <article key={fact.assertionId}>
            <strong>{conceptLabel(fact.concept, locale)}</strong>
            <span>{fact.value.original}</span>
            <small><q>{fact.spanQuotes.join(' · ')}</q></small>
            <small>
              {fact.assertionId} · {sourceKindLabel(fact.source, locale)} ·{' '}
              {confirmationTierLabel(fact.confirmationTier, locale)}
            </small>
          </article>
        ))}
        {selectedEvents.map((event) => (
          <article key={event.id}>
            <strong>
              {siteLabel(event.site, locale)}
              {event.laterality ? ` · ${lateralityLabel(event.laterality, locale)}` : ''}
            </strong>
            <span>{event.diagnosisAge ? `${event.diagnosisAge.years}` : '—'}</span>
            <small>{event.evidenceAssertionIds.join(' · ') || t('studio.evidence.noEvidence')}</small>
            {event.supersededEvidenceIds.length > 0 ? (
              <small>
                {t('studio.evidence.superseded')}: {event.supersededEvidenceIds.join(' · ')}
              </small>
            ) : null}
          </article>
        ))}
        {selectedRelations.map((relationship) => (
          <article key={relationship.id}>
            <strong>{relationshipKindLabel(relationship.kind, locale)}</strong>
            <small>{relationship.sourceAssertionIds.join(' · ') || t('studio.evidence.noEvidence')}</small>
          </article>
        ))}
      </div>
    </section>
  )
}
