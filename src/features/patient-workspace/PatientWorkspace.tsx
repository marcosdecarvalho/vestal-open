/** Server-backed patient continuation of the browser-local pedigree studio. */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocale } from '../../i18n/use-locale'
import {
  confirmationTierLabel,
  conceptLabel,
  fhsItemLabel,
  fhsOutcomeLabel,
  fhsStatusLabel,
  guidancePathLabel,
  guidanceReasonLabel,
  jurisdictionLabel,
  populationLabel,
  rationaleLabel,
  siteLabel,
  sourceKindLabel,
} from '../../i18n/domain-labels'
import { newPatientKey, patientApi } from './api'
import {
  patientT,
  type PatientMessageKey,
} from './messages'
import {
  isActiveReportRequest,
  isGuestLoadFailure,
  isReportResponseForTarget,
  requestedSubmittedRevision,
  selectionMatchesAssessment,
  type ActiveReportRequest,
  type ReportRequestTarget,
  type ReportSelection,
} from './session-state'
import { personLabel } from '../pedigree-studio/person-labels'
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

const REPORT_SELECTION_KEY = 'vestal.patient-report.v1'

function readReportSelection(): ReportSelection | undefined {
  try {
    const raw = window.localStorage.getItem(REPORT_SELECTION_KEY)
    if (raw === null) return undefined
    const parsed = JSON.parse(raw) as Partial<ReportSelection>
    if (
      (parsed.source === 'draft' || parsed.source === 'submitted') &&
      typeof parsed.assessmentId === 'string' &&
      typeof parsed.revision === 'number'
    ) {
      return parsed as ReportSelection
    }
  } catch {
    // Blocked storage never blocks the journey.
  }
  return undefined
}

function writeReportSelection(selection: ReportSelection): void {
  try {
    window.localStorage.setItem(REPORT_SELECTION_KEY, JSON.stringify(selection))
  } catch {
    // Blocked storage never blocks the journey.
  }
}

function clearReportSelection(): void {
  try {
    window.localStorage.removeItem(REPORT_SELECTION_KEY)
  } catch {
    // Blocked storage never blocks the journey.
  }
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
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState<string | undefined>()
  const [inboxBusy, setInboxBusy] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>({ kind: 'info', key: 'patient.feedbackReady' })
  const [staleRevision, setStaleRevision] = useState<number | undefined>()
  const [caseState, setCaseState] = useState<
    { caseId: string; caseRevision: number; submittedRevision: number } | undefined
  >()
  const loadRef = useRef<PatientLoad | undefined>(undefined)
  const reportRef = useRef<PatientReportSnapshot | undefined>(undefined)
  const reportSourceRef = useRef<'draft' | 'submitted'>('draft')
  const reportRequestRef = useRef(0)
  const reportTargetRef = useRef<ReportRequestTarget | undefined>(undefined)
  const activeReportRequestRef = useRef<ActiveReportRequest | undefined>(undefined)
  const submittedSelectionRef = useRef<ReportSelection | undefined>(undefined)
  const restoredSelectionRef = useRef(false)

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
    writeReportSelection({
      source,
      assessmentId: next.assessmentId,
      revision: next.revision,
    })
    setReport(next)
    setReportUnavailable(false)
  }, [])

  const markReportUnavailable = useCallback((code: string) => {
    reportRef.current = undefined
    setReport(undefined)
    setReportUnavailable(true)
    setFeedback({ kind: 'error', key: 'patient.reportUnavailable', detail: code })
  }, [])

  const beginReportRequest = useCallback(
    (source: 'draft' | 'submitted', revision?: number): ActiveReportRequest | undefined => {
      const saved = loadRef.current?.saved
      if (saved == null || (source === 'submitted' && revision === undefined)) return undefined
      const target: ReportRequestTarget = {
        source,
        assessmentId: saved.assessmentId,
        ...(source === 'submitted' ? { revision } : {}),
        locale,
      }
      const active: ActiveReportRequest = { ...target, id: ++reportRequestRef.current }
      // The target survives an absent or unavailable report body. A locale
      // switch therefore retries this exact selection in the new language.
      reportTargetRef.current = target
      activeReportRequestRef.current = active
      reportSourceRef.current = source
      setReportUnavailable(false)
      setBusy(source === 'submitted' ? 'submittedReport' : 'report')
      return active
    },
    [locale],
  )

  const requestReport = useCallback(
    async (source: 'draft' | 'submitted', revision?: number): Promise<void> => {
      const active = beginReportRequest(source, revision)
      if (active === undefined) return
      try {
        const result = await patientApi.report(active.assessmentId, active.locale, active.revision)
        // A late success or failure cannot replace the newer request's report,
        // error or loading state.
        if (!isActiveReportRequest(activeReportRequestRef.current, active)) return
        if (!result.ok) {
          if (
            source === 'submitted' ||
            result.code === 'revision_unavailable' ||
            result.code === 'snapshot_unavailable'
          ) {
            markReportUnavailable(result.code)
          } else {
            setFeedback({ kind: 'error', key: 'patient.saveError', detail: result.code })
          }
          return
        }
        if (!isReportResponseForTarget(result.data, active)) {
          markReportUnavailable('revision_mismatch')
          return
        }
        applyReport(result.data, result.data.source)
      } finally {
        if (isActiveReportRequest(activeReportRequestRef.current, active)) {
          activeReportRequestRef.current = undefined
          setBusy(undefined)
        }
      }
    },
    [applyReport, beginReportRequest, markReportUnavailable],
  )

  const refreshInbox = useCallback(async () => {
    setInboxBusy(true)
    try {
      const result = await patientApi.inbox()
      if (result.ok) setInbox(result.data.items)
      else setFeedback({ kind: 'error', key: 'patient.inboxError', detail: result.code })
    } finally {
      setInboxBusy(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      const restored = await patientApi.load()
      if (!active) return
      if (!restored.ok) {
        if (isGuestLoadFailure(restored)) {
          // The unsigned load is an expected guest state, not a failure. The
          // browser draft stays authoritative until a synthetic identity is created.
          setLoadFailed(false)
          applyLoad(undefined)
          setSession(undefined)
          return
        }
        // Genuine transport/server failures are shown once by the retry alert.
        setLoadFailed(true)
        return
      }
      setLoadFailed(false)
      applyLoad(restored.data)
      setSession(restored.data.actor)
      if (restored.data.assessment !== null) studio.replaceAssessment(restored.data.assessment)
      await refreshInbox()
    })()
    return () => {
      active = false
    }
  }, [applyLoad, refreshInbox, studio.replaceAssessment])

  // Language is presentation-only. Retarget the active request, not the
  // displayed body: a pending or unavailable submitted revision still needs the
  // exact same revision rendered in the newly selected language.
  useEffect(() => {
    const saved = loadRef.current?.saved
    if (saved == null) return
    const target = reportTargetRef.current
    if (target !== undefined && target.assessmentId === saved.assessmentId) {
      void requestReport(target.source, target.revision)
      return
    }
    const pinned = submittedSelectionRef.current
    if (pinned !== undefined && selectionMatchesAssessment(pinned, saved.assessmentId)) {
      void requestReport('submitted', pinned.revision)
      return
    }
    const displayed = reportRef.current
    if (displayed !== undefined && displayed.assessmentId === saved.assessmentId) {
      void requestReport(
        displayed.source,
        displayed.source === 'submitted' ? displayed.revision : undefined,
      )
    }
  }, [requestReport])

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
    // A draft has no pinned revision: every request follows the latest save.
    await requestReport('draft')
  }, [requestReport])

  const showSubmitted = useCallback(
    async (explicitRevision?: number): Promise<void> => {
      const saved = loadRef.current?.saved
      if (saved == null) return
      const pinned = submittedSelectionRef.current
      const revision = requestedSubmittedRevision(
        explicitRevision,
        pinned?.assessmentId === saved.assessmentId ? pinned.revision : undefined,
        caseState?.submittedRevision,
      )
      if (revision === undefined) return
      // Retry and locale switches stay on this exact revision. Opening a newer
      // submitted revision is a separate, explicit action by the visitor.
      submittedSelectionRef.current = {
        source: 'submitted',
        assessmentId: saved.assessmentId,
        revision,
      }
      await requestReport('submitted', revision)
    },
    [caseState?.submittedRevision, requestReport],
  )

  const retryLoad = useCallback(async (): Promise<void> => {
    const restored = await patientApi.load()
    if (!restored.ok) {
      if (isGuestLoadFailure(restored)) {
        setLoadFailed(false)
        applyLoad(undefined)
        setSession(undefined)
        return
      }
      setLoadFailed(true)
      return
    }
    setLoadFailed(false)
    applyLoad(restored.data)
    setSession(restored.data.actor)
    if (restored.data.assessment !== null) studio.replaceAssessment(restored.data.assessment)
    await refreshInbox()
  }, [applyLoad, refreshInbox, studio])

  /** Restore the exact report kind and revision after reload or a locale switch. */
  useEffect(() => {
    if (restoredSelectionRef.current) return
    const saved = loadRef.current?.saved
    if (saved == null) return
    const selection = readReportSelection()
    if (selection === undefined || !selectionMatchesAssessment(selection, saved.assessmentId)) return
    restoredSelectionRef.current = true
    if (selection.source === 'submitted') {
      // Pin the stored revision even when a newer revision has been shared.
      void showSubmitted(selection.revision)
      return
    }
    void showReport()
  }, [load, showReport, showSubmitted])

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
      clearReportSelection()
      restoredSelectionRef.current = false
      submittedSelectionRef.current = undefined
      reportRef.current = undefined
      reportSourceRef.current = 'draft'
      reportTargetRef.current = undefined
      activeReportRequestRef.current = undefined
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
      </div>
      {loadFailed ? (
        <div className="patient-report-unavailable" role="alert">
          <strong>{t('patient.loadFailure')}</strong>
          <button type="button" onClick={() => void retryLoad()}>
            {t('patient.retryLoad')}
          </button>
        </div>
      ) : null}
      {(busy === 'report' || busy === 'submittedReport') && report === undefined ? (
        <p className="patient-loading" role="status">
          {t('patient.loadingReport')}
        </p>
      ) : null}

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
              {busy === 'report' ? t('patient.loadingDraft') : t('patient.showReport')}
            </button>
            <button
              type="button"
              disabled={busy !== undefined || caseState == null}
              onClick={() => void showSubmitted(caseState?.submittedRevision)}
            >
              {busy === 'submittedReport' ? t('patient.loadingSubmitted') : t('patient.showSubmitted')}
            </button>
            <button type="button" disabled={busy !== undefined || saved == null} onClick={() => void submit()}>
              {busy === 'submit' ? t('patient.submitting') : t('patient.submit')}
            </button>
            <button type="button" disabled={!canShare || busy !== undefined} onClick={() => void share()}>
              {busy === 'share' ? t('patient.sharing') : t('patient.share')}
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
          <button type="button" disabled={inboxBusy || busy !== undefined || session == null} onClick={() => void refreshInbox()}>
            {inboxBusy ? t('patient.refreshingInbox') : t('patient.inboxRefresh')}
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
          <button
            type="button"
            onClick={() => {
              void (reportSourceRef.current === 'submitted' ? showSubmitted() : showReport())
            }}
          >
            {t('patient.reportRetry')}
          </button>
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
              <p className="patient-report__status" data-source={report.source}>
                {t(`patient.reportStatus.${report.source}` as PatientMessageKey)}
              </p>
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
            <dd>{codeLabel(t, 'patient.interfaceLocale', report.interfaceLocale)}</dd>
            <dt>{t('patient.jurisdiction')}</dt>
            <dd>{jurisdictionLabel(report.guidanceJurisdiction, locale)}</dd>
            <dt>{t('patient.population')}</dt>
            <dd>{populationLabel(report.modelReferencePopulation, locale)}</dd>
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
                  {personLabel(person, locale)}
                  {person.isProband ? ` · ${t('patient.proband')}` : ''}
                  {person.eventCodes.length > 0
                    ? ` · ${person.eventCodes.map((code) => siteLabel(code, locale)).join(', ')}`
                    : ''}
                </li>
              ))}
            </ul>
            <ul className="patient-list">
              {report.facts.map((fact) => (
                <li key={`${fact.concept}:${fact.revision}:${fact.actorId}`}>
                  {conceptLabel(fact.concept, locale)}: {fact.original} · {t('patient.factSource')}{' '}
                  {sourceKindLabel(fact.source, locale)} · {t('patient.factTier')}{' '}
                  {confirmationTierLabel(fact.confirmationTier, locale)} · {t('patient.factRevision')} #{fact.revision}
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
            <p>{t('patient.fhs7Outcome')}: {fhsOutcomeLabel(report.fhs7.outcome, locale)}</p>
            <ul className="patient-list">
              {report.fhs7.items.map((item) => (
                <li key={item.id}>
                  {fhsItemLabel(item.id, locale)}: {fhsStatusLabel(item.status, locale)} ·{' '}
                  {rationaleLabel(item.rationaleCode, locale)}
                </li>
              ))}
            </ul>
            <p>{t('patient.openQuestions')}: {report.fhs7.openQuestions.join('; ') || '—'}</p>
          </section>

          <section className="patient-report__section">
            <h3>{t('patient.guidanceTitle')}</h3>
            <p>
              {guidancePathLabel(report.guidance.path, locale)} · {t('patient.guidanceCatalog')}{' '}
              {report.guidance.catalogId} {report.guidance.catalogVersion}
            </p>
            <p>{t('patient.guidanceSources')}: {report.guidance.sourceIds.join(', ') || '—'}</p>
            <p>
              {t('patient.guidanceReasons')}:{' '}
              {report.guidance.reasonCodes.map((code) => guidanceReasonLabel(code, locale)).join('; ') || '—'};{' '}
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
