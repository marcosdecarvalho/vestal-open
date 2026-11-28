/** Server-backed patient continuation of the browser-local pedigree studio. */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocale } from '../../i18n/use-locale'
import { newPatientKey, patientApi } from './api'
import {
  patientT,
  type PatientMessageKey,
} from './messages'
import type { StudioState } from '../pedigree-studio/state'
import type {
  PatientInboxEntry,
  PatientLoad,
  PatientReportSnapshot,
  PatientSession,
} from './types'

interface Feedback {
  readonly kind: 'success' | 'error' | 'info'
  readonly key: PatientMessageKey
  readonly detail?: string
}

function codeLabel(
  translate: (key: PatientMessageKey) => string,
  prefix: string,
  code: string,
): string {
  const candidate = translate(`${prefix}.${code}` as PatientMessageKey)
  return candidate == null || candidate.length === 0 ? code : candidate
}

export function PatientWorkspace({ studio }: { studio: StudioState }) {
  const { locale, setLocale } = useLocale()
  const t = patientT(locale)
  const [session, setSession] = useState<PatientSession | undefined>()
  const [load, setLoad] = useState<PatientLoad | undefined>()
  const [inbox, setInbox] = useState<readonly PatientInboxEntry[]>([])
  const [report, setReport] = useState<PatientReportSnapshot | undefined>()
  const [reportUnavailable, setReportUnavailable] = useState(false)
  const [busy, setBusy] = useState<string | undefined>()
  const [feedback, setFeedback] = useState<Feedback>({ kind: 'info', key: 'patient.feedbackReady' })
  const [staleRevision, setStaleRevision] = useState<number | undefined>()
  const [caseState, setCaseState] = useState<
    { caseId: string; caseRevision: number; submittedRevision: number } | undefined
  >()
  const loadRef = useRef<PatientLoad | undefined>(undefined)
  const reportRef = useRef<PatientReportSnapshot | undefined>(undefined)
  const reportSourceRef = useRef<'draft' | 'submitted'>('draft')
  const reportRequestRef = useRef(0)

  const applyLoad = useCallback((next: PatientLoad | undefined) => {
    loadRef.current = next
    setLoad(next)
    const saved = next?.saved
    if (
      saved != null &&
      saved.submittedCaseId != null &&
      saved.submittedRevision != null &&
      saved.submittedCaseRevision != null
    ) {
      setCaseState({
        caseId: saved.submittedCaseId,
        caseRevision: saved.submittedCaseRevision,
        submittedRevision: saved.submittedReportRevision ?? saved.submittedRevision,
      })
    } else if (next === undefined) {
      setCaseState(undefined)
    }
  }, [])

  const applyReport = useCallback((next: PatientReportSnapshot, source: 'draft' | 'submitted') => {
    reportRef.current = next
    reportSourceRef.current = source
    setReport(next)
    setReportUnavailable(false)
  }, [])

  const refreshInbox = useCallback(async () => {
    const result = await patientApi.inbox()
    if (result.ok) setInbox(result.data.items)
    else setFeedback({ kind: 'error', key: 'patient.inboxError', detail: result.code })
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      const restored = await patientApi.load()
      if (!active || !restored.ok) return
      applyLoad(restored.data)
      setSession(restored.data.actor)
      if (restored.data.assessment !== null) studio.replaceAssessment(restored.data.assessment)
      await refreshInbox()
    })()
    return () => {
      active = false
    }
  }, [applyLoad, refreshInbox, studio.replaceAssessment])

  // Language is presentation-only. A frozen submitted report keeps its exact
  // revision; a draft continues to name the latest saved revision.
  useEffect(() => {
    const current = loadRef.current?.saved
    const displayed = reportRef.current
    if (current == null || displayed == null) return
    const request = ++reportRequestRef.current
    void (async () => {
      const result = await patientApi.report(
        current.assessmentId,
        locale,
        reportSourceRef.current === 'submitted' ? displayed.revision : undefined,
      )
      if (request !== reportRequestRef.current) return
      if (result.ok) {
        applyReport(result.data, result.data.source)
        return
      }
      if (result.code === 'snapshot_unavailable' || result.code === 'revision_unavailable') {
        reportRef.current = undefined
        setReport(undefined)
        setReportUnavailable(true)
        setFeedback({ kind: 'error', key: 'patient.reportUnavailable', detail: result.code })
      }
    })()
  }, [applyReport, locale])

  const ensureSession = useCallback(async (): Promise<boolean> => {
    if (session !== undefined) return true
    const started = await patientApi.session()
    if (!started.ok) {
      setFeedback({ kind: 'error', key: 'patient.saveError', detail: started.code })
      return false
    }
    setSession(started.data)
    const restored = await patientApi.load()
    if (restored.ok) {
      applyLoad(restored.data)
      if (restored.data.assessment !== null) studio.replaceAssessment(restored.data.assessment)
      await refreshInbox()
    }
    return true
  }, [applyLoad, refreshInbox, session, studio])

  const save = useCallback(async (): Promise<void> => {
    if (!(await ensureSession())) {
      setFeedback({ kind: 'error', key: 'patient.saveRequiresSession' })
      return
    }
    setBusy('save')
    try {
      const saved = loadRef.current?.saved
      const result =
        saved == null
          ? await patientApi.adopt(studio.assessment, newPatientKey(), locale)
          : await patientApi.save(
              saved.assessmentId,
              saved.revision,
              studio.commands,
              newPatientKey(),
            )
      if (!result.ok) {
        if (result.code === 'revision_conflict' || result.code === 'history_mismatch') {
          setStaleRevision(result.currentRevision)
        }
        setFeedback({ kind: 'error', key: 'patient.saveError', detail: result.code })
        return
      }
      const data = result.data
      const adopted = 'actor' in data
      const assessment = data.assessment
      if (assessment !== null) studio.replaceAssessment(assessment)
      applyLoad({
        actor: adopted ? data.actor : session!,
        assessment,
        saved: data.saved,
      })
      setStaleRevision(undefined)
      setFeedback({ kind: 'success', key: 'patient.saved' })
    } finally {
      setBusy(undefined)
    }
  }, [applyLoad, ensureSession, locale, studio])

  const loadServerVersion = useCallback(async (): Promise<void> => {
    const result = await patientApi.load()
    if (!result.ok) {
      setFeedback({ kind: 'error', key: 'patient.saveError', detail: result.code })
      return
    }
    applyLoad(result.data)
    if (result.data.assessment !== null) studio.replaceAssessment(result.data.assessment)
    setStaleRevision(undefined)
    setFeedback({ kind: 'info', key: 'patient.staleBody' })
  }, [applyLoad, studio])

  const showReport = useCallback(async (): Promise<void> => {
    const saved = loadRef.current?.saved
    if (saved == null) {
      setFeedback({ kind: 'error', key: 'patient.saveRequiresSession' })
      return
    }
    const request = ++reportRequestRef.current
    setBusy('report')
    try {
      const result = await patientApi.report(saved.assessmentId, locale)
      if (!result.ok) {
        setFeedback({ kind: 'error', key: 'patient.saveError', detail: result.code })
        return
      }
      if (request === reportRequestRef.current) applyReport(result.data, 'draft')
    } finally {
      setBusy(undefined)
    }
  }, [applyReport, locale])

  const showSubmitted = useCallback(async (): Promise<void> => {
    const saved = loadRef.current?.saved
    if (saved == null || caseState == null) return
    const request = ++reportRequestRef.current
    setBusy('submittedReport')
    try {
      const result = await patientApi.report(
        saved.assessmentId,
        locale,
        caseState.submittedRevision,
      )
      if (!result.ok) {
        if (request === reportRequestRef.current) {
          reportRef.current = undefined
          setReport(undefined)
          setReportUnavailable(true)
          setFeedback({ kind: 'error', key: 'patient.reportUnavailable', detail: result.code })
        }
        return
      }
      if (request === reportRequestRef.current) applyReport(result.data, 'submitted')
    } finally {
      setBusy(undefined)
    }
  }, [applyReport, caseState?.submittedRevision, locale])

  const submit = useCallback(async (): Promise<void> => {
    const saved = loadRef.current?.saved
    if (saved == null) {
      setFeedback({ kind: 'error', key: 'patient.saveRequiresSession' })
      return
    }
    const jurisdiction = studio.assessment.guidanceJurisdiction
    if (jurisdiction === 'UNSPECIFIED') {
      setFeedback({ kind: 'error', key: 'patient.jurisdictionRequired' })
      return
    }
    setBusy('submit')
    try {
      const result = await patientApi.submit(
        saved.assessmentId,
        saved.revision,
        jurisdiction,
        newPatientKey(),
      )
      if (!result.ok) {
        setFeedback({ kind: 'error', key: 'patient.submitError', detail: result.code })
        return
      }
      setCaseState({
        caseId: result.data.caseId,
        caseRevision: result.data.caseRevision,
        submittedRevision: result.data.assessmentRevision,
      })
      setFeedback({ kind: 'success', key: 'patient.submitted', detail: result.data.caseId })
      await refreshInbox()
    } finally {
      setBusy(undefined)
    }
  }, [refreshInbox, studio.assessment.guidanceJurisdiction])

  const share = useCallback(async (): Promise<void> => {
    const saved = loadRef.current?.saved
    if (saved == null || caseState == null) return
    setBusy('share')
    try {
      const result = await patientApi.share(
        caseState.caseId,
        caseState.caseRevision,
        saved.revision,
        newPatientKey(),
      )
      if (!result.ok) {
        setFeedback({ kind: 'error', key: 'patient.submitError', detail: result.code })
        return
      }
      setCaseState({
        caseId: result.data.caseId,
        caseRevision: result.data.caseRevision,
        submittedRevision: result.data.assessmentRevision,
      })
      setFeedback({ kind: 'success', key: 'patient.shared' })
      await refreshInbox()
    } finally {
      setBusy(undefined)
    }
  }, [caseState, refreshInbox])

  const reset = useCallback(async (): Promise<void> => {
    const saved = loadRef.current?.saved
    setBusy('reset')
    try {
      const result =
        saved == null
          ? { ok: true as const, data: { submittedCaseId: null } }
          : await patientApi.reset(saved.assessmentId, saved.revision)
      if ('code' in result && !result.ok) {
        setFeedback({ kind: 'error', key: 'patient.submitError', detail: result.code })
        return
      }
      setSession(undefined)
      applyLoad(undefined)
      reportRef.current = undefined
      reportSourceRef.current = 'draft'
      reportRequestRef.current += 1
      setReport(undefined)
      setReportUnavailable(false)
      setCaseState(undefined)
      setInbox([])
      studio.reset()
      setFeedback({
        kind: 'success',
        key: 'patient.resetDone',
        ...(result.data.submittedCaseId === null ? {} : { detail: result.data.submittedCaseId }),
      })
    } finally {
      setBusy(undefined)
    }
  }, [applyLoad, studio])

  const saved = load?.saved
  const canShare =
    caseState !== undefined && saved != null && saved.revision > caseState.submittedRevision

  return (
    <section className="patient-workspace" aria-labelledby="patient-title">
      <header className="patient-workspace__header">
        <div>
          <p className="studio__eyebrow">{t('patient.eyebrow')}</p>
          <h1 id="patient-title">{t('patient.title')}</h1>
          <p>{t('patient.subtitle')}</p>
          <ul className="studio__badges">
            <li>{t('patient.scope')}</li>
          </ul>
        </div>
      </header>

      <div className="studio-feedback" role="status" aria-live="polite" data-kind={feedback.kind}>
        <strong>{t(feedback.key)}</strong>
        {feedback.detail !== undefined ? <span>{feedback.detail}</span> : null}
      </div>

      <div className="patient-grid">
        <section className="review-card" aria-labelledby="patient-session-title">
          <h2 id="patient-session-title">{t('patient.sessionActive')}</h2>
          {session == null ? (
            <>
              <p className="studio__eyebrow">{t('patient.guest')}</p>
              <p>{t('patient.guestBody')}</p>
              <button type="button" disabled={busy !== undefined} onClick={() => void ensureSession()}>
                {t('patient.start')}
              </button>
            </>
          ) : (
            <dl className="patient-facts">
              <dt>{t('patient.sessionAlias')}</dt>
              <dd>{session.alias}</dd>
              <dt>{t('patient.revision')}</dt>
              <dd>{saved == null ? t('patient.notSaved') : `#${saved.revision}`}</dd>
              <dt>{t('patient.caseId')}</dt>
              <dd>{caseState?.caseId ?? '—'}</dd>
            </dl>
          )}
          <div className="patient-actions">
            <button type="button" disabled={busy !== undefined || session == null} onClick={() => void save()}>
              {busy === 'save' ? t('patient.saving') : t('patient.save')}
            </button>
            <button type="button" disabled={busy !== undefined || saved == null} onClick={() => void showReport()}>
              {t('patient.showReport')}
            </button>
            <button
              type="button"
              disabled={busy !== undefined || caseState == null}
              onClick={() => void showSubmitted()}
            >
              {t('patient.showSubmitted')}
            </button>
            <button type="button" disabled={busy !== undefined || saved == null} onClick={() => void submit()}>
              {busy === 'submit' ? t('patient.submitting') : t('patient.submit')}
            </button>
            <button type="button" disabled={!canShare || busy !== undefined} onClick={() => void share()}>
              {t('patient.share')}
            </button>
          </div>
          {staleRevision !== undefined ? (
            <div className="patient-conflict" role="alert">
              <strong>{t('patient.staleTitle')}</strong>
              <p>{t('patient.staleBody')} #{staleRevision}</p>
              <div className="patient-actions">
                <button type="button" onClick={() => void loadServerVersion()}>
                  {t('patient.useServer')}
                </button>
                <button type="button" onClick={() => setStaleRevision(undefined)}>
                  {t('patient.keepLocal')}
                </button>
              </div>
            </div>
          ) : null}
          <p className="patient-note">{t('patient.submitBody')}</p>
          {studio.assessment.guidanceJurisdiction === 'UNSPECIFIED' ? (
            <p className="patient-note">{t('patient.jurisdictionRequired')}</p>
          ) : null}
        </section>

        <section className="review-card" aria-labelledby="patient-inbox-title">
          <h2 id="patient-inbox-title">{t('patient.inboxTitle')}</h2>
          <button type="button" disabled={busy !== undefined || session == null} onClick={() => void refreshInbox()}>
            {t('patient.inboxRefresh')}
          </button>
          {inbox.length === 0 ? (
            <p>{t('patient.inboxEmpty')}</p>
          ) : (
            <ul className="patient-inbox">
              {inbox.map((item) => (
                <li key={item.id}>
                  <strong>{codeLabel(t, 'patient.inbox', item.kind)}</strong>
                  {item.reference !== undefined ? (
                    <span>
                      {t('patient.inbox.reference')}: {item.reference}
                    </span>
                  ) : null}
                  {item.assessmentRevision !== undefined ? (
                    <span>
                      {t('patient.inbox.revision')}: #{item.assessmentRevision}
                    </span>
                  ) : null}
                  <time>{item.createdAt}</time>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {reportUnavailable ? (
        <div className="patient-report-unavailable" role="alert">
          <strong>{t('patient.reportUnavailable')}</strong>
        </div>
      ) : null}

      {report !== undefined ? (
        <article
          className="patient-report"
          data-source={report.source}
          aria-labelledby="patient-report-title"
        >
          <div className="patient-report__header">
            <div>
              <p className="studio__eyebrow">{t('patient.reportTitle')}</p>
              <h2 id="patient-report-title">{t('patient.reportBody')}</h2>
              <p className="patient-watermark">{t('patient.watermark')}</p>
            </div>
            <div className="patient-actions">
              <button type="button" onClick={() => setLocale('pt-BR')} aria-pressed={locale === 'pt-BR'}>
                PT
              </button>
              <button type="button" onClick={() => setLocale('en-US')} aria-pressed={locale === 'en-US'}>
                EN
              </button>
              <button type="button" onClick={() => window.print()}>
                {t('patient.print')}
              </button>
            </div>
          </div>

          <dl className="patient-facts patient-facts--report">
            <dt>{t('patient.reportId')}</dt>
            <dd>{report.reportId}</dd>
            <dt>{t('patient.reportSource')}</dt>
            <dd>
              {report.source === 'submitted'
                ? t('patient.reportSource.submitted')
                : t('patient.reportSource.draft')}
            </dd>
            <dt>{t('patient.assessmentRevision')}</dt>
            <dd>{report.assessmentId} · #{report.revision}</dd>
            <dt>{t('patient.generatedAt')}</dt>
            <dd>{report.generatedAt}</dd>
            <dt>{t('patient.interfaceLocale')}</dt>
            <dd>{report.interfaceLocale}</dd>
            <dt>{t('patient.jurisdiction')}</dt>
            <dd>{report.guidanceJurisdiction}</dd>
            <dt>{t('patient.population')}</dt>
            <dd>{report.modelReferencePopulation}</dd>
          </dl>

          <section className="patient-report__section">
            <h3>{t('patient.summaryTitle')}</h3>
            <ul className="patient-summary">
              <li>{t('patient.persons')}: {report.summary.personCount}</li>
              <li>{t('patient.relationships')}: {report.summary.relationshipCount}</li>
              <li>{t('patient.events')}: {report.summary.eventCount}</li>
              <li>{t('patient.facts')}: {report.summary.factCount}</li>
              <li>{t('patient.reviewQueue')}: {report.summary.reviewQueueCount}</li>
            </ul>
          </section>

          <section className="patient-report__section">
            <h3>{t('patient.pedigreeTitle')}</h3>
            <ul className="patient-list">
              {report.pedigree.map((person) => (
                <li key={person.id}>
                  {person.displayName}
                  {person.isProband ? ` · ${t('patient.proband')}` : ''}
                  {person.eventCodes.length > 0 ? ` · ${person.eventCodes.join(', ')}` : ''}
                </li>
              ))}
            </ul>
            <ul className="patient-list">
              {report.facts.map((fact) => (
                <li key={`${fact.concept}:${fact.revision}:${fact.actorId}`}>
                  {fact.concept}: {fact.original} · {t('patient.factSource')} {fact.source} ·{' '}
                  {t('patient.factTier')} {fact.confirmationTier} · {t('patient.factRevision')} #{fact.revision}
                </li>
              ))}
            </ul>
          </section>

          <section className="patient-report__section">
            <h3>{t('patient.fhs7Title')}</h3>
            <p>
              {codeLabel(t, 'patient.fhs7State', report.fhs7.state)} · {t('patient.fhs7Version')}{' '}
              {report.fhs7.version} · {report.fhs7.instrument}
            </p>
            <p>{t('patient.fhs7Outcome')}: {report.fhs7.outcome}</p>
            <ul className="patient-list">
              {report.fhs7.items.map((item) => (
                <li key={item.id}>
                  {item.id}: {codeLabel(t, 'patient.fhs7Item', item.status)} · {item.rationaleCode}
                </li>
              ))}
            </ul>
            <p>{t('patient.openQuestions')}: {report.fhs7.openQuestions.join('; ') || '—'}</p>
          </section>

          <section className="patient-report__section">
            <h3>{t('patient.guidanceTitle')}</h3>
            <p>
              {codeLabel(t, 'patient.guidancePath', report.guidance.path)} · {t('patient.guidanceCatalog')}{' '}
              {report.guidance.catalogId} {report.guidance.catalogVersion}
            </p>
            <p>{t('patient.guidanceSources')}: {report.guidance.sourceIds.join(', ') || '—'}</p>
            <p>
              {t('patient.guidanceTitle')}: {report.guidance.reasonCodes.join('; ') || '—'};{' '}
              {report.guidance.ruleIds.join('; ') || '—'}
            </p>
            {report.guidance.reviewRequired ? <p>{t('patient.reviewRequired')}</p> : null}
            <p>{t('patient.bcratUnavailable')}</p>
          </section>

          <section className="patient-report__section">
            <h3>{t('patient.runsTitle')}</h3>
            <ul className="patient-list">
              {report.runs.map((run) => (
                <li key={`${run.instrument}:${run.createdAt}`}>
                  {run.instrument} {run.version} · {codeLabel(t, 'patient.fhs7State', run.state)} ·{' '}
                  {t('patient.runIdentity')} {run.inputIdentity ?? '—'}
                </li>
              ))}
            </ul>
          </section>
        </article>
      ) : null}

      <section className="review-card patient-reset" aria-labelledby="patient-reset-title">
        <h2 id="patient-reset-title">{t('patient.resetTitle')}</h2>
        <p>{t('patient.resetBody')}</p>
        <button type="button" disabled={busy !== undefined || session == null} onClick={() => void reset()}>
          {t('patient.reset')}
        </button>
      </section>
    </section>
  )
}
