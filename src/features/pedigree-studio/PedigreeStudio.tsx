/** WP-05 interactive pedigree studio: local, bilingual, source-linked review. */

import { useEffect, useMemo, useState } from 'react'
import { useLocale } from '../../i18n/use-locale'
import {
  asCancerEventId,
  asPersonId,
  asRelationshipId,
  asRevision,
  buildReadModel,
  makePerson,
  makeRelationship,
} from '../../domain/assessment'
import type {
  Assessment,
  AssertionId,
  CancerEventId,
  CancerSite,
  PersonId,
  RelationshipId,
  VitalStatus,
} from '../../domain/assessment'
import type { EvidenceKind } from '../../domain/instruments'
import { eventListRows } from './event-list'
import { EvidencePanel } from './EvidencePanel'
import { PedigreeChart } from './PedigreeChart'
import { ReviewPanel } from './ReviewPanel'
import { adapterModeMessageKey, studioT, type StudioMessageKey } from './messages'
import { personLabel } from './person-labels'
import {
  SyntheticProposalAdapter,
  fixtureToBatchCommand,
  validateProposalFixture,
  type ProposalAdapterMode,
} from './proposals'
import { useStudioState, type StudioState } from './state'

const asKey = (key: string): StudioMessageKey => key as StudioMessageKey

const adapterModes: readonly ProposalAdapterMode[] = ['success', 'unavailable', 'invalid-output']

export interface GuidedStudioOptions {
  /** Suppress developer tooling, internal identifiers and duplicate headings. */
  readonly guided?: boolean
  /** Show the manual person/relationship/event editor. */
  readonly editing?: boolean
  /** Show source-linked confirmation and correction controls. */
  readonly reviewing?: boolean
}

/** A shared studio instance lets patient persistence and the editor see one aggregate. */
export function PedigreeStudio({
  state,
  guided = false,
  editing = true,
  reviewing = true,
}: { state?: StudioState } & GuidedStudioOptions = {}) {
  return state === undefined ? (
    <StudioWithOwnState guided={guided} editing={editing} reviewing={reviewing} />
  ) : (
    <StudioView state={state} guided={guided} editing={editing} reviewing={reviewing} />
  )
}

function StudioWithOwnState(options: GuidedStudioOptions) {
  return <StudioView state={useStudioState()} {...options} />
}

function StudioView({
  state,
  guided = false,
  editing = true,
  reviewing = true,
}: { state: StudioState } & GuidedStudioOptions) {
  const { locale } = useLocale()
  const t = studioT(locale)
  const {
    assessment,
    selectedId,
    setSelectedId,
    draft,
    updateDraft,
    adapterMode,
    setAdapterMode,
    proposalApplied,
    setProposalApplied,
    feedback,
    setFeedback,
    commit,
    recordRuns,
    reset,
  } = state
  const [selectedRelationId, setSelectedRelationId] = useState<RelationshipId | undefined>()
  const [view, setView] = useState<'studio' | 'review'>('studio')
  const [showDevTools, setShowDevTools] = useState(!guided && import.meta.env.DEV)
  useEffect(() => {
    if (!guided && new URLSearchParams(window.location.search).has('dev')) setShowDevTools(true)
  }, [guided])
  const [busy, setBusy] = useState(false)
  const model = useMemo(() => buildReadModel(assessment), [assessment])
  const selected = selectedId === undefined ? undefined : assessment.persons[selectedId]
  const selectedRelation =
    selectedRelationId === undefined ? undefined : assessment.relationships[selectedRelationId]
  const eventRows = useMemo(() => eventListRows(assessment, model), [assessment, model])

  const runProposal = async (): Promise<void> => {
    if (proposalApplied) {
      setFeedback({ kind: 'info', key: 'studio.adapter.applied' })
      return
    }
    setBusy(true)
    try {
      const adapter = new SyntheticProposalAdapter()
      const result = await adapter.propose({ assessment, locale, mode: adapterMode })
      if (result.status === 'unavailable') {
        setFeedback({ kind: 'error', key: 'studio.adapter.unavailableResult', detail: result.code })
        return
      }
      if (result.status === 'invalid-output') {
        setFeedback({
          kind: 'error',
          key: 'studio.adapter.invalidResult',
          issues: result.issues,
        })
        return
      }
      const issues = validateProposalFixture(result.fixture, assessment)
      if (issues.length > 0) {
        setFeedback({ kind: 'error', key: 'studio.adapter.invalidResult', issues })
        return
      }
      const outcome = commit((current) => ({
        ...fixtureToBatchCommand(result.fixture),
        expectedRevision: current.revision,
      }))
      if (outcome.ok) {
        setProposalApplied(true)
        setFeedback({ kind: 'success', key: 'studio.adapter.validated' })
      }
    } finally {
      setBusy(false)
    }
  }

  const savePerson = (): void => {
    if (selected === undefined) return
    const year = draft.birthYear.trim()
    const birthYear =
      year.length === 0
        ? undefined
        : /^\d{4}$/.test(year)
          ? { year: Number(year) }
          : undefined
    if (year.length > 0 && birthYear === undefined) return
    commit((current) => ({
      type: 'updatePerson',
      expectedRevision: current.revision,
      assessmentId: current.id,
      person: {
        ...selected,
        displayName: draft.personName.trim() || selected.displayName,
        sexAssignedAtBirth: draft.personSex,
        vitalStatus: draft.personVital,
        birthYear,
      },
    }))
  }

  const addRelative = (): void => {
    if (selected === undefined || draft.relativeName.trim().length === 0) return
    commit((current) => {
      const revision = current.revision + 1
      const personId = asPersonId(`person_wp05_manual_r${revision}`)
      const relationshipId = asRelationshipId(`rel_wp05_manual_r${revision}`)
      const person = makePerson({
        id: personId,
        assessmentId: current.id,
        displayName: draft.relativeName.trim(),
        sexAssignedAtBirth: draft.relativeSex,
        vitalStatus: 'alive',
      })
      const relationship =
        draft.relationKind === 'parent'
          ? makeRelationship({
              id: relationshipId,
              assessmentId: current.id,
              fromPersonId: personId,
              toPersonId: selected.id,
            })
          : draft.relationKind === 'child'
            ? makeRelationship({
                id: relationshipId,
                assessmentId: current.id,
                fromPersonId: selected.id,
                toPersonId: personId,
              })
            : makeRelationship({
                id: relationshipId,
                assessmentId: current.id,
                fromPersonId: selected.id,
                toPersonId: personId,
                kind: 'partner',
              })
      return {
        type: 'addRelative',
        expectedRevision: current.revision,
        assessmentId: current.id,
        person,
        relationship,
      }
    })
    updateDraft({ relativeName: '' })
  }

  const addEvent = (): void => {
    if (selected === undefined) return
    const age = draft.eventAge.trim()
    const diagnosisAge =
      age.length === 0
        ? undefined
        : /^\d+$/.test(age)
          ? { years: Number(age) }
          : undefined
    if (age.length > 0 && diagnosisAge === undefined) return
    commit((current) => ({
      type: 'addCancerEvent',
      expectedRevision: current.revision,
      assessmentId: current.id,
      event: {
        id: asCancerEventId(`ca_wp05_manual_r${current.revision + 1}`),
        assessmentId: current.id,
        personId: selected.id,
        site: draft.eventSite as CancerSite,
        confirmation: 'reported',
        status: 'confirmed',
        ambiguity: 'none',
        diagnosisAge,
        sourceAssertionIds: [],
        createdAtRevision: asRevision(current.revision + 1),
      },
    }))
    updateDraft({ eventAge: '' })
  }

  const saveRelationship = (): void => {
    if (selectedRelation === undefined) return
    if (selectedRelation.status !== 'confirmed' || selectedRelation.ambiguity !== 'none') return
    commit((current) => ({
      type: 'updateRelationship',
      expectedRevision: current.revision,
      assessmentId: current.id,
      relationship: {
        ...selectedRelation,
        kind: draft.relationEditKind,
      },
    }))
  }

  const simulateStale = (): void => {
    commit((current) => ({
      type: 'addPerson',
      expectedRevision: asRevision(Math.max(0, current.revision - 1)),
      assessmentId: current.id,
      person: makePerson({
        id: asPersonId('person_wp05_stale_attempt'),
        assessmentId: current.id,
      }),
    }))
  }

  const selectPerson = (id: PersonId): void => {
    setSelectedId(id)
    setSelectedRelationId(undefined)
    const person = assessment.persons[id]
    if (person !== undefined) {
      updateDraft({
        personName: person.displayName ?? '',
        personSex: person.sexAssignedAtBirth ?? 'unknown',
        personVital: person.vitalStatus as VitalStatus,
        birthYear: person.birthYear ? String(person.birthYear.year) : '',
        eventSite: 'breast',
        eventAge: '',
      })
    }
  }

  /** Evidence links return to the studio with the underlying entity selected. */
  const openReviewEvidence = (kind: EvidenceKind, id: string): void => {
    if (kind === 'coverage') return
    const personId =
      kind === 'person'
        ? asPersonId(id)
        : kind === 'event'
          ? assessment.cancerEvents[id as CancerEventId]?.personId
          : assessment.assertions[id as AssertionId]?.subjectId
    if (personId !== undefined) selectPerson(personId)
    setView('studio')
  }

  const relationLabel = (relationship: Assessment['relationships'][string]): string => {
    const fromPerson = assessment.persons[relationship.fromPersonId]
    const toPerson = assessment.persons[relationship.toPersonId]
    const from = fromPerson === undefined ? relationship.fromPersonId : personLabel(fromPerson, locale)
    const to = toPerson === undefined ? relationship.toPersonId : personLabel(toPerson, locale)
    const kind =
      relationship.kind === 'partner'
        ? t('studio.list.partnerOf')
        : relationship.kind === 'uncertain' || relationship.kind === 'other'
          ? t('studio.graph.uncertain')
          : t('studio.list.parentOf')
    return `${from} ${kind} ${to}`
  }

  if (view === 'review') {
    return (
      <ReviewPanel
        assessment={assessment}
        draft={draft}
        updateDraft={updateDraft}
        commit={commit}
        recordRuns={recordRuns}
        feedback={feedback}
        setFeedback={setFeedback}
        onBack={() => setView('studio')}
        onSelectEvidence={openReviewEvidence}
      />
    )
  }

  return (
    <div className="studio">
      {guided ? null : (
        <header className="studio__header">
          <div>
            <p className="studio__eyebrow">{t('studio.eyebrow')}</p>
            <h1>{t('studio.title')}</h1>
            <p>{t('studio.subtitle')}</p>
            <ul className="studio__badges">
              <li>{t('studio.scope')}</li>
              <li>{t('studio.aiDisabled')}</li>
              <li>{t('studio.revision')}: {assessment.revision}</li>
              <li>{t('studio.jurisdiction')}: {assessment.guidanceJurisdiction}</li>
            </ul>
          </div>
          <div className="studio__header-actions">
            <button type="button" onClick={() => setView('review')}>{t('studio.review')}</button>
            <button type="button" onClick={() => window.print()}>{t('studio.print')}</button>
            <button type="button" onClick={reset}>{t('studio.reset')}</button>
          </div>
        </header>
      )}
      {guided ? null : <p className="studio__print-note">{t('studio.printNote')}</p>}

      {showDevTools ? (
        <details className="studio-devtools">
          <summary>{t('studio.devtools.title')}</summary>
          <p>{t('studio.devtools.body')}</p>
          <section className="studio-card studio-card--adapter" aria-labelledby="studio-adapter-title">
            <div className="studio-card__head">
              <div>
                <h2 id="studio-adapter-title">{t('studio.adapter.title')}</h2>
                <p>{t('studio.adapter.body')}</p>
              </div>
            </div>
            <div className="studio-adapter__meta">
              <span>{t('studio.adapter.id')}: {assessment.id}</span>
              <span>
                {t('studio.fixture')}:{' '}
                {t(proposalApplied ? 'studio.adapter.applied' : 'studio.adapter.pending')}
              </span>
            </div>
            <div className="studio-adapter__controls">
              <fieldset>
                <legend>{t('studio.adapter.mode')}</legend>
                {adapterModes.map((mode) => (
                  <label key={mode}>
                    <input
                      type="radio"
                      name="proposal-adapter-mode"
                      value={mode}
                      checked={adapterMode === mode}
                      aria-label={t(adapterModeMessageKey(mode))}
                      onChange={() => setAdapterMode(mode)}
                    />
                    {t(adapterModeMessageKey(mode))}
                  </label>
                ))}
              </fieldset>
              <button type="button" onClick={() => void runProposal()} disabled={busy || proposalApplied}>
                {busy ? t('studio.adapter.running') : t('studio.adapter.run')}
              </button>
            </div>
          </section>
          <div className="studio-editor__footer">
            <button type="button" onClick={simulateStale}>{t('studio.editor.stale')}</button>
            <small>{t('studio.editor.staleNote')}</small>
          </div>
        </details>
      ) : null}

      <div
        className="studio-feedback"
        role="status"
        aria-live="polite"
        data-kind={feedback.kind}
      >
        <strong>{t(feedback.key)}</strong>
        {showDevTools && feedback.issues !== undefined ? (
          <span>{t('studio.feedback.issue')}: {feedback.issues.join(', ')}</span>
        ) : null}
        {showDevTools && feedback.detail !== undefined ? (
          <span>{t('studio.feedback.detail')}: {feedback.detail}</span>
        ) : null}
      </div>

      <div className="studio__grid">
        <PedigreeChart
          assessment={assessment}
          locale={locale}
          selectedId={selectedId}
          onSelect={selectPerson}
          t={t}
        />

        <section className="studio-card studio-card--list" aria-labelledby="studio-list-title">
          <div className="studio-card__head">
            <div>
              <h2 id="studio-list-title">{t('studio.list.title')}</h2>
              <p>{t('studio.list.hint')} {t('studio.graph.listHint')}</p>
            </div>
          </div>

          <h3>{t('studio.list.people')}</h3>
          <ul className="studio-person-list">
            {model.persons.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  onClick={() => selectPerson(person.id)}
                  aria-pressed={person.id === selectedId}
                  className={person.id === selectedId ? 'is-selected' : undefined}
                >
                  <span>{personLabel(person, locale)}</span>
                  <small>
                    {person.isProband ? t('studio.graph.proband') : t(statusLabel(person.status))}
                  </small>
                </button>
              </li>
            ))}
          </ul>

          <h3>{t('studio.list.relations')}</h3>
          <ul className="studio-relation-list">
            {Object.values(assessment.relationships).map((relationship) => (
              <li key={relationship.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRelationId(relationship.id)
                    updateDraft({ relationEditKind: relationship.kind })
                  }}
                  aria-pressed={relationship.id === selectedRelationId}
                >
                  {relationLabel(relationship)}
                  <small>{t(statusLabel(relationship.status))}</small>
                </button>
              </li>
            ))}
            {Object.keys(assessment.relationships).length === 0 ? (
              <li>{t('studio.list.noRelations')}</li>
            ) : null}
          </ul>

          <h3>{t('studio.list.events')}</h3>
          <ul className="studio-relation-list">
            {eventRows.map(({ event, effective }) => (
              <li key={event.id}>
                <button type="button" onClick={() => selectPerson(event.personId)}>
                  {t(asKey(`studio.editor.site.${event.site}`))}
                  <small>
                    {event.diagnosisAge?.years ?? '—'} ·{' '}
                    {effective ? t(statusLabel(event.status)) : t('studio.list.provisional')}
                  </small>
                </button>
              </li>
            ))}
            {eventRows.length === 0 ? <li>{t('studio.list.noEvents')}</li> : null}
          </ul>
        </section>

        {editing ? (
        <section className="studio-card studio-card--editor" aria-labelledby="studio-editor-title">
          <div className="studio-card__head">
            <div>
              <h2 id="studio-editor-title">{t('studio.editor.title')}</h2>
              <p>
                {selected === undefined
                  ? t('studio.editor.noSelection')
                  : personLabel(selected, locale)}
                {selectedRelation ? ` · ${relationLabel(selectedRelation)}` : ''}
              </p>
            </div>
          </div>

          <fieldset disabled={selected === undefined}>
            <legend>{t('studio.editor.selected')}</legend>
            <label>
              {t('studio.editor.name')}
              <input
                value={draft.personName}
                onChange={(event) => updateDraft({ personName: event.target.value })}
              />
            </label>
            <label>
              {t('studio.editor.sex')}
              <select
                value={draft.personSex}
                onChange={(event) => updateDraft({ personSex: event.target.value as typeof draft.personSex })}
              >
                {(['female', 'male', 'intersex', 'unknown'] as const).map((value) => (
                  <option key={value} value={value}>{t(asKey(`studio.editor.sex.${value}`))}</option>
                ))}
              </select>
            </label>
            <label>
              {t('studio.editor.vital')}
              <select
                value={draft.personVital}
                onChange={(event) => updateDraft({ personVital: event.target.value as VitalStatus })}
              >
                {(['alive', 'deceased', 'unknown'] as const).map((value) => (
                  <option key={value} value={value}>{t(asKey(`studio.editor.vital.${value}`))}</option>
                ))}
              </select>
            </label>
            <label>
              {t('studio.editor.birthYear')}
              <input
                inputMode="numeric"
                value={draft.birthYear}
                onChange={(event) => updateDraft({ birthYear: event.target.value })}
              />
            </label>
            <button type="button" onClick={savePerson}>{t('studio.editor.savePerson')}</button>
          </fieldset>

          <fieldset disabled={selected === undefined}>
            <legend>{t('studio.editor.addRelative')}</legend>
            <label>
              {t('studio.editor.relativeName')}
              <input
                value={draft.relativeName}
                onChange={(event) => updateDraft({ relativeName: event.target.value })}
              />
            </label>
            <label>
              {t('studio.editor.sex')}
              <select
                value={draft.relativeSex}
                onChange={(event) => updateDraft({ relativeSex: event.target.value as typeof draft.relativeSex })}
              >
                {(['female', 'male', 'intersex', 'unknown'] as const).map((value) => (
                  <option key={value} value={value}>{t(asKey(`studio.editor.sex.${value}`))}</option>
                ))}
              </select>
            </label>
            <label>
              {t('studio.editor.relationKind')}
              <select
                value={draft.relationKind}
                onChange={(event) => updateDraft({ relationKind: event.target.value as typeof draft.relationKind })}
              >
                {(['parent', 'child', 'partner'] as const).map((value) => (
                  <option key={value} value={value}>{t(asKey(`studio.editor.relation.${value}`))}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={addRelative}
              disabled={draft.relativeName.trim().length === 0}
            >
              {t('studio.editor.addRelativeAction')}
            </button>
          </fieldset>

          <fieldset disabled={selectedRelation === undefined}>
            <legend>{t('studio.list.relations')}</legend>
            <label>
              {t('studio.editor.relationKind')}
              <select
                value={draft.relationEditKind}
                onChange={(event) => updateDraft({ relationEditKind: event.target.value as typeof draft.relationEditKind })}
              >
                {(['biological_parent', 'adoptive_parent', 'partner', 'uncertain'] as const).map((value) => (
                  <option key={value} value={value}>
                    {value === 'adoptive_parent'
                      ? t('studio.editor.relation.adoptive')
                      : value === 'biological_parent'
                        ? t('studio.editor.relation.parent')
                        : value === 'partner'
                          ? t('studio.editor.relation.partner')
                          : t('studio.graph.uncertain')}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={saveRelationship}
              disabled={selectedRelation?.status !== 'confirmed' || selectedRelation.ambiguity !== 'none'}
            >
              {t('studio.editor.saveRelation')}
            </button>
          </fieldset>

          <fieldset disabled={selected === undefined}>
            <legend>{t('studio.editor.eventTitle')}</legend>
            <label>
              {t('studio.editor.site')}
              <select
                value={draft.eventSite}
                onChange={(event) => updateDraft({ eventSite: event.target.value as CancerSite })}
              >
                {(['breast', 'ovary', 'colorectal', 'other', 'unknown'] as const).map((site) => (
                  <option key={site} value={site}>{t(asKey(`studio.editor.site.${site}`))}</option>
                ))}
              </select>
            </label>
            <label>
              {t('studio.editor.age')}
              <input
                inputMode="numeric"
                value={draft.eventAge}
                onChange={(event) => updateDraft({ eventAge: event.target.value })}
              />
            </label>
            <button type="button" onClick={addEvent}>{t('studio.editor.addEvent')}</button>
          </fieldset>
        </section>
        ) : null}

        {reviewing ? (
          <EvidencePanel
            assessment={assessment}
            selectedId={selectedId}
            draft={draft}
            updateDraft={updateDraft}
            commit={commit}
            locale={locale}
            t={t}
          />
        ) : null}
      </div>
    </div>
  )
}

function statusLabel(status: string): StudioMessageKey {
  return status === 'rejected'
    ? 'studio.list.rejected'
    : status === 'confirmed'
      ? 'studio.list.confirmed'
      : 'studio.list.proposed'
}
