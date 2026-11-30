/** Five-step guided replacement for the stacked /experience surfaces. */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { buildReadModel } from '../../domain/assessment'
import { evaluateFhs7, evaluateGuidance } from '../../domain/instruments'
import { useLocale } from '../../i18n/use-locale'
import { PedigreeStudio } from '../pedigree-studio/PedigreeStudio'
import { PatientWorkspace } from '../patient-workspace/PatientWorkspace'
import type { PatientWorkspaceHandle } from '../patient-workspace/PatientWorkspace'
import { newPatientKey } from '../patient-workspace/api'
import { patientT } from '../patient-workspace/messages'
import { useStudioState } from '../pedigree-studio/state'
import { fhsOutcomeKey, guidancePathKey, reviewT } from '../pedigree-studio/review-messages'
import { HealthQuestions } from './HealthQuestions'
import { StoryCanvas } from './StoryCanvas'
import { createNewProfileAssessment } from './new-profile'
import { journeyT, stepPrimaryKey, stepPurposeKey, stepTitleKey } from './messages'
import type { JourneyMessageKey } from './messages'
import {
  JOURNEY_STORAGE_KEY,
  JOURNEY_STEPS,
  advance,
  canAdvance,
  initialJourneyState,
  nextStep,
  previousStep,
  readJourneyState,
  resumedJourneyState,
  stepNumber,
  withStep,
  writeJourneyState,
} from './steps'
import type { JourneyPath, JourneyState, JourneyStep, StoryMode } from './steps'

type Snapshot = ReturnType<PatientWorkspaceHandle['snapshot']>

const modeKeys: Record<StoryMode, { title: JourneyMessageKey; body: JourneyMessageKey }> = {
  narrative: { title: 'journey.story.narrativeTitle', body: 'journey.story.narrativeBody' },
  visual: { title: 'journey.story.visualTitle', body: 'journey.story.visualBody' },
  hybrid: { title: 'journey.story.hybridTitle', body: 'journey.story.hybridBody' },
}

export function GuidedExperience() {
  const studio = useStudioState()
  const { locale } = useLocale()
  const t = journeyT(locale)
  const p = patientT(locale)
  const r = reviewT(locale)
  const [journey, setJourney] = useState<JourneyState>(initialJourneyState)
  const [hydrated, setHydrated] = useState(false)
  const [snapshot, setSnapshot] = useState<Snapshot | undefined>()
  const handleRef = useRef<PatientWorkspaceHandle>(null)

  useEffect(() => {
    const stored = readJourneyState(window.localStorage.getItem(JOURNEY_STORAGE_KEY))
    setJourney(stored === undefined ? initialJourneyState() : resumedJourneyState(stored))
    setHydrated(true)
  }, [])

  useEffect(() => {
    // Never persist the server-rendered initial step before hydration has had
    // a chance to restore the browser's stored step.
    if (!hydrated) return
    window.localStorage.setItem(JOURNEY_STORAGE_KEY, writeJourneyState(journey))
  }, [journey, hydrated])

  useEffect(() => {
    const sync = (): void => {
      const next = handleRef.current?.snapshot()
      setSnapshot((current) =>
        JSON.stringify(current) === JSON.stringify(next) ? current : next,
      )
    }
    sync()
    const timer = window.setInterval(sync, 400)
    return () => window.clearInterval(timer)
  }, [])

  const readModel = useMemo(() => buildReadModel(studio.assessment), [studio.assessment])
  const fhs = useMemo(() => evaluateFhs7(studio.assessment), [studio.assessment])
  const guidance = useMemo(
    () => evaluateGuidance({ assessment: studio.assessment, fhs7: fhs }),
    [studio.assessment, fhs],
  )

  const goTo = (step: JourneyStep): void => setJourney((current) => withStep(current, step))
  const goNext = (): void => {
    setJourney((current) => advance(current) ?? current)
  }
  const goBack = (): void => {
    setJourney((current) => {
      const target = previousStep(current.step)
      return target === undefined ? current : withStep(current, target)
    })
  }

  const choosePath = async (path: JourneyPath): Promise<void> => {
    // A new choice starts a new local draft. Ending an existing synthetic
    // session prevents a later save from replaying commands onto the old case;
    // already submitted cases stay frozen on the service.
    if (snapshot?.session != null || snapshot?.saved != null) {
      await handleRef.current?.reset()
    }
    if (path === 'prepared') {
      studio.replaceAssessment(studio.fixture.assessment)
      setJourney({ version: 1, step: 'story', path })
    } else {
      const suffix = newPatientKey().slice(0, 12)
      studio.replaceAssessment(
        createNewProfileAssessment({
          locale,
          suffix,
          displayName: locale === 'pt-BR' ? 'Paciente fictício' : 'Fictional patient',
        }),
      )
      setJourney({ version: 1, step: 'story', path, profileSuffix: suffix })
    }
    studio.updateDraft({ narrativeText: '' })
  }

  const selectMode = (storyMode: StoryMode): void =>
    setJourney((current) => ({ ...current, storyMode } as JourneyState))

  const openEvidence = async (): Promise<void> => {
    await handleRef.current?.showReport()
    goTo('finish')
  }

  const submit = async (): Promise<void> => {
    await handleRef.current?.submit()
  }

  const currentIndex = stepNumber(journey.step)
  const canResume = journey.path !== undefined && journey.step !== 'start'

  return (
    <div className="journey" data-step={journey.step} data-hydrated={hydrated ? 'true' : 'false'}>
      <header className="journey__header">
        <p className="eyebrow">{t('journey.eyebrow')}</p>
        <h1>{t(stepTitleKey(journey.step))}</h1>
        <p className="lede">{t(stepPurposeKey(journey.step))}</p>
        <p className="journey__scope">{t('journey.scope')}</p>
      </header>

      <nav className="journey__steps" aria-label={t('journey.eyebrow')}>
        <ol>
          {JOURNEY_STEPS.map((step) => (
            <li
              key={step}
              data-state={step === journey.step ? 'current' : stepNumber(step) < currentIndex ? 'done' : 'upcoming'}
              aria-current={step === journey.step ? 'step' : undefined}
            >
              <span>{stepNumber(step)}</span>
              {t(stepTitleKey(step))}
            </li>
          ))}
        </ol>
      </nav>

      <div className="journey__body">
        {journey.step === 'start' ? (
          <section className="journey__stage" aria-label={t('journey.start.title')}>
            {canResume ? (
              <article className="journey-card journey-card--featured">
                <h2>{t('journey.start.resumeTitle')}</h2>
                <p>{t('journey.start.resumeBody')}</p>
                <div className="journey__actions">
                  <button type="button" className="button button--primary" onClick={() => goTo(journey.step)}>
                    {t('journey.start.resumeTitle')}
                  </button>
                </div>
              </article>
            ) : null}
            <div className="journey__cards">
              <article className="journey-card journey-card--featured">
                <h2>{t('journey.start.preparedTitle')}</h2>
                <p>{t('journey.start.preparedBody')}</p>
                <div className="journey__actions">
                  <button
                    type="button"
                    className="button button--primary"
                    data-action="start-prepared"
                    onClick={() => void choosePath('prepared')}
                  >
                    {t('journey.start.primary')}
                  </button>
                </div>
              </article>
              <article className="journey-card">
                <h2>{t('journey.start.newTitle')}</h2>
                <p>{t('journey.start.newBody')}</p>
                <p className="patient-note">{t('journey.start.replaceBody')}</p>
                <div className="journey__actions">
                  <button
                    type="button"
                    className="button button--secondary"
                    data-action="start-new"
                    onClick={() => void choosePath('new')}
                  >
                    {t('journey.start.newTitle')}
                  </button>
                </div>
              </article>
            </div>
          </section>
        ) : null}

        {journey.step === 'story' ? (
          <section className="journey__stage" aria-label={t('journey.story.title')}>
            <div className="journey__cards journey__cards--modes">
              {(['narrative', 'visual', 'hybrid'] as const).map((mode) => (
                <article
                  key={mode}
                  className="journey-card"
                  data-mode={mode}
                  data-selected={journey.storyMode === mode ? 'true' : 'false'}
                >
                  <h2>{t(modeKeys[mode].title)}</h2>
                  <p>{t(modeKeys[mode].body)}</p>
                  <button type="button" className="button button--secondary" data-action={`story-mode-${mode}`} onClick={() => selectMode(mode)}>
                    {t(modeKeys[mode].title)}
                  </button>
                </article>
              ))}
            </div>
            {journey.storyMode === 'narrative' || journey.storyMode === 'hybrid' ? (
              <StoryCanvas studio={studio} />
            ) : null}
            {journey.storyMode === 'visual' || journey.storyMode === 'hybrid' ? (
              <PedigreeStudio state={studio} guided editing reviewing={false} />
            ) : null}
            {journey.storyMode === undefined ? (
              <p className="journey__hint">{t('journey.story.noAi')}</p>
            ) : null}
            <div className="journey__footer">
              <button
                type="button"
                className="button button--primary"
                data-action="story-next"
                disabled={!canAdvance(journey)}
                onClick={goNext}
              >
                {t(stepPrimaryKey('story'))}
              </button>
            </div>
          </section>
        ) : null}

        {journey.step === 'family' ? (
          <section className="journey__stage" aria-label={t('journey.family.title')}>
            <div className="journey__cards journey__cards--summary">
              <article className="journey-card">
                <h2>{t('journey.family.people')}</h2>
                <p>{readModel.persons.length}</p>
              </article>
              <article className="journey-card">
                <h2>{t('journey.family.relations')}</h2>
                <p>{Object.keys(studio.assessment.relationships).length}</p>
              </article>
              <article className="journey-card">
                <h2>{t('journey.family.events')}</h2>
                <p>{Object.keys(studio.assessment.cancerEvents).length}</p>
              </article>
              <article className="journey-card">
                <h2>{t('journey.family.questions')}</h2>
                <p>{readModel.reviewQueue.length}</p>
              </article>
            </div>
            <p className="journey__hint">{t('journey.family.reviewHint')}</p>
            <PedigreeStudio state={studio} guided editing reviewing />
            <HealthQuestions studio={studio} />
            <div className="journey__footer">
              <button type="button" className="button button--primary" data-action="family-next" onClick={goNext}>
                {t(stepPrimaryKey('family'))}
              </button>
            </div>
          </section>
        ) : null}

        {journey.step === 'results' ? (
          <section className="journey__stage" aria-label={t('journey.results.title')}>
            <div className="journey__cards">
              <article className="journey-card journey-card--result">
                <h2>{t('journey.results.fhsTitle')}</h2>
                <p>{t('journey.results.fhsBody')}</p>
                <p className="journey-card__outcome">{r(fhsOutcomeKey(fhs.outcome))}</p>
                <p>{r(guidancePathKey(guidance.path))}</p>
              </article>
              <article className="journey-card journey-card--result" data-availability="unavailable">
                <h2>{t('journey.results.bcratTitle')}</h2>
                <p>{t('journey.results.bcratBody')}</p>
              </article>
              <article className="journey-card journey-card--result">
                <h2>{t('journey.results.guidanceTitle')}</h2>
                <p>{t('journey.results.guidanceBody')}</p>
                <p className="journey-card__outcome">{r(guidancePathKey(guidance.path))}</p>
                {guidance.reviewRequired ? <p>{p('patient.reviewRequired')}</p> : null}
              </article>
            </div>
            <article className="journey-card">
              <h2>{t('journey.results.evidenceTitle')}</h2>
              <p>{t('journey.results.evidenceBody')}</p>
              <p className="patient-note">{p('patient.bcratUnavailable')}</p>
            </article>
            <div className="journey__footer">
              <button
                type="button"
                className="button button--secondary"
                data-action="open-evidence"
                disabled={snapshot?.saved == null}
                onClick={() => void openEvidence()}
              >
                {t('journey.results.openReport')}
              </button>
              <button type="button" className="button button--primary" data-action="results-next" onClick={goNext}>
                {t(stepPrimaryKey('results'))}
              </button>
            </div>
          </section>
        ) : null}

        {journey.step === 'finish' ? (
          <section className="journey__stage" aria-label={t('journey.finish.title')}>
            <div className="journey__cards">
              <article className="journey-card journey-card--featured">
                <h2>{t('journey.finish.identityTitle')}</h2>
                <p>{t('journey.finish.identityBody')}</p>
                <div className="journey__actions">
                  {snapshot?.session == null ? (
                    <button
                      type="button"
                      className="button button--primary"
                      data-action="create-identity"
                      disabled={snapshot?.busy !== undefined}
                      onClick={() => void handleRef.current?.ensureSession()}
                    >
                      {t('journey.finish.createIdentity')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="button button--primary"
                      data-action="save-revision"
                      disabled={snapshot.busy !== undefined || snapshot.saved?.revision === studio.assessment.revision}
                      onClick={() => void handleRef.current?.save()}
                    >
                      {t('journey.finish.save')}
                    </button>
                  )}
                </div>
                {snapshot?.saved != null ? <p className="patient-note">{t('journey.finish.saved')}</p> : null}
              </article>
              <article className="journey-card">
                <h2>{t('journey.finish.title')}</h2>
                <p>{t('journey.finish.purpose')}</p>
                <p className="patient-note">{t('journey.finish.submitNote')}</p>
                <div className="journey__actions">
                  <button type="button" className="button button--secondary" onClick={() => window.print()}>
                    {t('journey.finish.print')}
                  </button>
                  <button
                    type="button"
                    className="button button--primary"
                    data-action="submit-revision"
                    disabled={
                      snapshot?.saved == null ||
                      snapshot.busy !== undefined ||
                      studio.assessment.guidanceJurisdiction === 'UNSPECIFIED'
                    }
                    onClick={() => void submit()}
                  >
                    {t('journey.finish.submit')}
                  </button>
                </div>
                {studio.assessment.guidanceJurisdiction === 'UNSPECIFIED' ? (
                  <p className="patient-note">{p('patient.jurisdictionRequired')}</p>
                ) : null}
              </article>
            </div>

            <article className="journey-card journey-card--revisions" data-action="revision-summary">
              <dl className="patient-facts">
                <dt>{t('journey.finish.currentDraft')}</dt>
                <dd>#{studio.assessment.revision}</dd>
                <dt>{t('journey.finish.savedRevision')}</dt>
                <dd>{snapshot?.savedRevision === undefined ? '—' : `#${snapshot.savedRevision}`}</dd>
                <dt>
                  {snapshot?.previousSubmittedRevision === undefined
                    ? t('journey.finish.submittedRevision')
                    : t('journey.finish.sharedRevision')}
                </dt>
                <dd>
                  {snapshot?.caseState === undefined
                    ? t('journey.finish.submittedRevisionNone')
                    : `#${snapshot.caseState.submittedRevision}`}
                </dd>
                {snapshot?.previousSubmittedRevision !== undefined ? (
                  <>
                    <dt>{t('journey.finish.submittedRevision')}</dt>
                    <dd>#{snapshot.previousSubmittedRevision}</dd>
                  </>
                ) : null}
              </dl>
            </article>

            {snapshot?.caseState !== undefined && snapshot.canShare ? (
              <article className="journey-card journey-card--share" data-action="share-panel">
                <h2>{t('journey.finish.shareTitle')}</h2>
                <p>{t('journey.finish.shareBody')}</p>
                <div className="journey__actions">
                  <button
                    type="button"
                    className="button button--secondary"
                    data-action="share-revision"
                    disabled={snapshot.busy !== undefined}
                    onClick={() => void handleRef.current?.share()}
                  >
                    {t('journey.finish.share')} #{snapshot.savedRevision}
                  </button>
                </div>
              </article>
            ) : null}

            {snapshot?.caseState !== undefined && snapshot.shareConflict !== undefined ? (
              <article className="journey-card journey-card--conflict" role="alert" data-conflict="share">
                <h2>{p('patient.shareConflictTitle')}</h2>
                <p>
                  {p('patient.shareConflictBody')}
                  {snapshot.shareConflict.caseRevision === undefined
                    ? ''
                    : ` ${p('patient.shareConflictCase')} #${snapshot.shareConflict.caseRevision}`}
                  {snapshot.shareConflict.assessmentRevision === undefined
                    ? ''
                    : ` ${p('patient.shareConflictAssessment')} #${snapshot.shareConflict.assessmentRevision}`}
                </p>
                <div className="journey__actions">
                  <button
                    type="button"
                    className="button button--primary"
                    data-action="refresh-case"
                    disabled={snapshot.busy !== undefined}
                    onClick={() => void handleRef.current?.refreshShareContext()}
                  >
                    {p('patient.refreshCase')}
                  </button>
                  <button
                    type="button"
                    className="button button--ghost"
                    data-action="keep-local"
                    onClick={() => handleRef.current?.dismissShareConflict()}
                  >
                    {p('patient.keepLocal')}
                  </button>
                </div>
              </article>
            ) : null}

            {snapshot?.caseState !== undefined ? (
              <article className="journey-card journey-card--confirmation" role="status">
                <h2>{t('journey.finish.confirmTitle')}</h2>
                <p>{t('journey.finish.confirmBody')}</p>
                <dl className="patient-facts">
                  <dt>{t('journey.finish.caseReference')}</dt>
                  <dd>{`PT-${snapshot.caseState.caseId.slice(-8).toUpperCase()}`}</dd>
                  <dt>
                    {snapshot.previousSubmittedRevision === undefined
                      ? t('journey.finish.submittedRevision')
                      : t('journey.finish.sharedRevision')}
                  </dt>
                  <dd>#{snapshot.caseState.submittedRevision}</dd>
                </dl>
                <div className="journey__actions">
                  <button type="button" className="button button--secondary" data-action="view-submitted" onClick={() => void handleRef.current?.showSubmitted()}>
                    {t('journey.finish.viewCase')}
                  </button>
                  {snapshot.previousSubmittedRevision !== undefined ? (
                    <>
                      <button
                        type="button"
                        className="button button--ghost"
                        data-action="view-shared"
                        onClick={() => void handleRef.current?.showSubmitted(snapshot.caseState?.submittedRevision)}
                      >
                        {t('journey.finish.viewShared')}
                      </button>
                      <button
                        type="button"
                        className="button button--ghost"
                        data-action="view-previous"
                        onClick={() => void handleRef.current?.showSubmitted(snapshot.previousSubmittedRevision)}
                      >
                        {t('journey.finish.viewPrevious')}
                      </button>
                    </>
                  ) : null}
                  <button type="button" className="button button--primary" data-action="finish-done" onClick={goToFinishDone}>
                    {t('journey.finish.primary')}
                  </button>
                </div>
              </article>
            ) : null}

            <PatientWorkspace
              studio={studio}
              handleRef={handleRef}
              sections={{ header: false, session: false, inbox: true, report: true, reset: false }}
            />
            <div className="journey__footer">
              <button type="button" className="button button--secondary" onClick={goBack}>
                {t('journey.nav.back')}
              </button>
            </div>
          </section>
        ) : null}
      </div>

      {journey.step !== 'finish' ? (
        <div className="journey__footer journey__footer--global">
          <button
            type="button"
            className="button button--secondary"
            data-action="global-back"
            onClick={goBack}
            disabled={journey.step === 'start'}
          >
            {t('journey.nav.back')}
          </button>
          <button
            type="button"
            className="button button--primary"
            data-action="global-next"
            onClick={goNext}
            disabled={nextStep(journey.step) === undefined || !canAdvance(journey)}
          >
            {t('journey.nav.next')}
          </button>
        </div>
      ) : null}

      <footer className="journey__return">
        <Link to="/" className="button button--ghost">
          {t('journey.finish.done')}
        </Link>
      </footer>
    </div>
  )

  function goToFinishDone(): void {
    void handleRef.current?.showSubmitted()
    void handleRef.current?.refreshInbox()
  }
}
