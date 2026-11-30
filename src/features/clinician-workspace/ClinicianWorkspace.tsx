/** WP-08 bilingual physician workspace over the server-enforced case perimeter. */

import { useEffect, useState, type FormEvent } from 'react'
import { ScopeNotices } from '../../components/ScopeNotices'
import { useLocale } from '../../i18n/use-locale'
import {
  conceptLabel,
  fhsItemLabel,
  fhsOutcomeLabel,
  guidancePathLabel,
  rationaleLabel,
  relationshipKindLabel,
} from '../../i18n/domain-labels'
import {
  mutate as mutateRequest,
  nextIdempotencyKey,
  provision as provisionRequest,
  readCase,
  readExport,
  readInbox,
  readSession,
  readWorkspace,
  signIn,
  enterDemo,
  readDemoCapability,
  signOut,
  type ApiResult,
} from './api'
import {
  workspaceT,
  type WorkspaceMessageKey,
} from './messages'
import { personLabel } from '../pedigree-studio/person-labels'
import {
  EMPTY_FILTERS,
  restoreFilters,
  type Actor,
  type BcratState,
  type CaseDetail,
  type CaseStatus,
  type CaseSummary,
  type ClarificationChoice,
  type ExportSnapshot,
  type Fhs7Outcome,
  type ForwardCandidate,
  type InboxItem,
  type MutationType,
  type WorkspaceFilters,
  type WorkspaceResponse,
} from './types'

type Session =
  | { readonly status: 'loading' }
  | { readonly status: 'signedOut' }
  | { readonly status: 'signedIn'; readonly actor: Actor }

type Feedback = { readonly kind: 'info' | 'error'; readonly key: WorkspaceMessageKey }

const STATUS_KEYS: readonly CaseStatus[] = [
  'new',
  'claimed',
  'awaiting_info',
  'in_review',
  'reviewed',
  'forwarded',
]
const ACTION_TYPES: readonly MutationType[] = [
  'claim',
  'contact',
  'clarification',
  'forward',
  'review',
  'addTask',
  'message',
]
const FHS7_KEYS: readonly Fhs7Outcome[] = ['positive', 'indeterminate', 'negative']
const BCRAT_KEYS: readonly BcratState[] = [
  'not_applicable',
  'eligible_unverified',
  'not_eligible',
]

const ERROR_KEYS: Readonly<Record<string, WorkspaceMessageKey>> = {
  case_not_found: 'error.case_not_found',
  case_already_assigned: 'error.case_already_assigned',
  revision_conflict: 'error.revision_conflict',
  idempotency_conflict: 'error.idempotency_conflict',
  recipient_unavailable: 'error.recipient_unavailable',
  recipient_out_of_scope: 'error.recipient_out_of_scope',
  recipient_not_allowed: 'error.recipient_not_allowed',
  not_case_assignee: 'error.not_case_assignee',
  owner_required: 'error.owner_required',
  session_required: 'error.session_required',
  invalid_request: 'error.invalid_request',
  evidence_revision_conflict: 'error.evidence_revision_conflict',
  evidence_revision_required: 'error.evidence_revision_required',
  invalid_evidence_selection: 'error.invalid_evidence_selection',
  revision_unavailable: 'error.revision_unavailable',
  context_required: 'error.context_required',
}

const INBOX_KEYS: Readonly<Record<InboxItem['kind'], WorkspaceMessageKey>> = {
  forwarded: 'workspace.inbox.forwarded',
  message: 'workspace.inbox.message',
  task: 'workspace.inbox.task',
  contact: 'workspace.inbox.contact',
  clarification: 'workspace.inbox.clarification',
  revision_shared: 'workspace.inbox.revision_shared',
}

const BODY_KEYS: Readonly<Record<'contact' | 'clarification' | 'message', WorkspaceMessageKey>> = {
  contact: 'workspace.action.contactBody',
  clarification: 'workspace.action.clarificationBody',
  message: 'workspace.action.messageBody',
}

const FILTER_STORAGE_KEY = 'vestal-clinician-filters-v1'

function failureKey(code: string): WorkspaceMessageKey {
  return ERROR_KEYS[code] ?? 'workspace.feedback.error'
}

function nextActionKey(record: CaseSummary, actorId: string): WorkspaceMessageKey {
  if (record.reviewPending) return 'workspace.next.reviewPending'
  if (record.status === 'awaiting_info') return 'workspace.next.awaitingInfo'
  if (record.status === 'reviewed') return 'workspace.next.reviewed'
  if (record.assigneeId === null) return 'workspace.next.new'
  if (record.assigneeId === actorId) return 'workspace.next.mine'
  return 'workspace.next.forwarded'
}

function primaryAction(record: CaseDetail): MutationType {
  if (record.reviewPending || record.status === 'awaiting_info' || record.status === 'claimed') {
    return 'review'
  }
  if (record.assigneeId === null || record.status === 'new') return 'claim'
  if (record.status === 'reviewed') return 'addTask'
  return 'review'
}

function displayActor(
  actorId: string,
  candidates: readonly ForwardCandidate[],
  actor: Actor | null,
  translate: (key: WorkspaceMessageKey) => string,
): string {
  if (actor?.actorId === actorId) return actor.displayName
  if (actorId === 'patient.unlinked') return translate('workspace.actor.unlinked')
  if (actorId.startsWith('actor_patient_')) return translate('workspace.actor.patient')
  return candidates.find((candidate) => candidate.actorId === actorId)?.displayName ?? translate('workspace.actor.other')
}

function choiceLabel(
  choice: ClarificationChoice,
  locale: 'pt-BR' | 'en-US',
): string {
  const label =
    choice.kind === 'fhs7'
      ? fhsItemLabel(choice.labelCode, locale)
      : conceptLabel(choice.labelCode, locale)
  return `${label} · ${choice.sourceText}`
}

function closeSession<T>(result: ApiResult<T>): boolean {
  return !result.ok && (result.status === 401 || result.status === 403)
}

export function ClinicianWorkspace() {
  const { locale } = useLocale()
  const t = workspaceT(locale)
  const [session, setSession] = useState<Session>({ status: 'loading' })
  const [demoAvailable, setDemoAvailable] = useState(false)
  const [actorId, setActorId] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [signInError, setSignInError] = useState<WorkspaceMessageKey | null>(null)
  const [filters, setFilters] = useState<WorkspaceFilters>({ ...EMPTY_FILTERS })
  const [workspace, setWorkspace] = useState<WorkspaceResponse | null>(null)
  const [inbox, setInbox] = useState<readonly InboxItem[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<CaseDetail | null>(null)
  /** Revision choice is keyed by case so reload, locale and print keep it. */
  const [revisionByCase, setRevisionByCase] = useState<Readonly<Record<string, number | undefined>>>({})
  const [snapshot, setSnapshot] = useState<ExportSnapshot | null>(null)
  const [action, setAction] = useState<MutationType>('claim')
  const [targetActorId, setTargetActorId] = useState('')
  const [body, setBody] = useState('')
  const [note, setNote] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [reason, setReason] = useState('')
  const [itemCodes, setItemCodes] = useState<readonly string[]>([])
  const [forwardContext, setForwardContext] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [deliveryFeedback, setDeliveryFeedback] = useState<WorkspaceMessageKey | null>(null)
  const [loadError, setLoadError] = useState<WorkspaceMessageKey | null>(null)
  const [credentials, setCredentials] = useState<
    readonly { actorId: string; passphrase: string }[]
  >([])
  const [reloadToken, setReloadToken] = useState(0)
  const selectedRevision = selectedId === null ? undefined : revisionByCase[selectedId]

  useEffect(() => {
    if (typeof window === 'undefined') return
    setFilters(restoreFilters(window.localStorage.getItem(FILTER_STORAGE_KEY)))
    let active = true
    void readDemoCapability().then((result) => {
      if (active && result.ok) setDemoAvailable(result.data.demo)
    })
    void readSession().then((result) => {
      if (!active) return
      if (result.ok) {
        setSession({ status: 'signedIn', actor: result.data })
      } else {
        setSession({ status: 'signedOut' })
      }
    })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return
    window.localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(filters))
  }, [filters])

  useEffect(() => {
    if (session.status !== 'signedIn') return
    let active = true
    void readWorkspace(filters).then((result) => {
      if (!active) return
      if (closeSession(result)) {
        setSession({ status: 'signedOut' })
        return
      }
      if (result.ok) {
        setWorkspace(result.data)
        setLoadError((current) =>
          current === 'workspace.workspaceError' ? null : current,
        )
        if (result.data.cases.length === 0) {
          setSelectedId(null)
          setDetail(null)
        }
      } else {
        setLoadError('workspace.workspaceError')
      }
    })
    void readInbox().then((result) => {
      if (!active) return
      if (result.ok) {
        setInbox(result.data.items)
        setLoadError((current) => (current === 'workspace.inboxError' ? null : current))
      } else {
        setLoadError('workspace.inboxError')
      }
    })
    return () => {
      active = false
    }
  }, [session, filters, reloadToken])

  useEffect(() => {
    if (session.status !== 'signedIn' || selectedId === null) {
      setDetail(null)
      return
    }
    let active = true
    setSnapshot(null)
    void readCase(selectedId, selectedRevision).then((result) => {
      if (!active) return
      if (closeSession(result)) {
        setSession({ status: 'signedOut' })
        return
      }
      if (result.ok) {
        setDetail(result.data)
        setAction(primaryAction(result.data))
        setTargetActorId('')
        setBody('')
        setNote('')
        setDueDate('')
        setReason('')
        setItemCodes([])
        setForwardContext('')
        setSnapshot(null)
      } else {
        setDetail(null)
        if (result.code === 'revision_unavailable' || result.code === 'snapshot_unavailable') {
          setRevisionByCase((current) => ({ ...current, [selectedId]: undefined }))
          setFeedback({ kind: 'error', key: 'workspace.feedback.selectionUnavailable' })
        } else {
          setSelectedId(null)
          setFeedback({ kind: 'error', key: failureKey(result.code) })
        }
      }
    })
    return () => {
      active = false
    }
  }, [session, selectedId, selectedRevision, reloadToken])

  const handleSignIn = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    setBusy(true)
    setSignInError(null)
    void signIn(actorId.trim(), passphrase).then((result) => {
      setBusy(false)
      if (result.ok) {
        setSession({ status: 'signedIn', actor: result.data })
        setPassphrase('')
        setFeedback(null)
      } else {
        setSignInError(
          result.status === 503
            ? 'workspace.signin.unavailable'
            : 'workspace.signin.error',
        )
      }
    })
  }

  const handleDemo = (): void => {
    setBusy(true)
    setSignInError(null)
    void enterDemo().then((result) => {
      setBusy(false)
      if (result.ok) setSession({ status: 'signedIn', actor: result.data })
      else setSignInError('workspace.signin.unavailable')
    })
  }

  const handleSignOut = (): void => {
    setBusy(true)
    void signOut().then(() => {
      setBusy(false)
      setSession({ status: 'signedOut' })
      setWorkspace(null)
      setInbox([])
      setDetail(null)
      setSelectedId(null)
      setSnapshot(null)
      setCredentials([])
      setFeedback(null)
    })
  }

  const handleProvision = (): void => {
    setBusy(true)
    void provisionRequest(true).then((result) => {
      setBusy(false)
      if (!result.ok) {
        setFeedback({ kind: 'error', key: failureKey(result.code) })
        return
      }
      setCredentials(result.data.credentials ?? [])
      setFeedback({ kind: 'info', key: 'workspace.owner.done' })
      setReloadToken((value) => value + 1)
    })
  }

  const refreshAfterMutation = (): void => {
    setReloadToken((value) => value + 1)
  }

  const handleAction = (type: MutationType): void => {
    if (detail === null || busy) return
    const optional = (value: string): string | undefined => {
      const trimmed = value.trim()
      return trimmed.length === 0 ? undefined : trimmed
    }
    const context = type === 'forward' ? optional(forwardContext) : undefined
    if (type === 'review' && detail.evidenceSummary.historical) {
      setFeedback({ kind: 'error', key: 'workspace.feedback.historicalReviewBlocked' })
      return
    }
    if (type === 'forward' && context === undefined) {
      setFeedback({ kind: 'error', key: 'workspace.feedback.contextRequired' })
      return
    }
    setBusy(true)
    setFeedback(null)
    void mutateRequest({
      type,
      caseId: detail.id,
      expectedRevision: detail.revision,
      idempotencyKey: nextIdempotencyKey(type, detail.id),
      targetActorId: type === 'forward' || type === 'message' ? optional(targetActorId) : undefined,
      body: type === 'message' || type === 'contact' || type === 'clarification' ? optional(body) : undefined,
      note: type === 'addTask' ? optional(note) : undefined,
      dueDate: type === 'addTask' ? optional(dueDate) : undefined,
      reason: type === 'review' ? optional(reason) : undefined,
      itemCodes: type === 'clarification' && itemCodes.length > 0 ? [...itemCodes] : undefined,
      expectedEvidenceRevision:
        type === 'review' || (type === 'clarification' && itemCodes.length > 0)
          ? detail.evidenceSummary.revision
          : undefined,
      context,
    }).then((result) => {
      setBusy(false)
      if (!result.ok) {
        setFeedback({ kind: 'error', key: failureKey(result.code) })
        setDeliveryFeedback(null)
        if (result.code === 'revision_conflict') refreshAfterMutation()
        return
      }
      const actionKeys: Readonly<Record<MutationType, WorkspaceMessageKey>> = {
        claim: 'workspace.feedback.claimed',
        contact: 'workspace.feedback.contacted',
        clarification: 'workspace.feedback.clarified',
        forward: 'workspace.feedback.forwarded',
        review: 'workspace.feedback.reviewed',
        addTask: 'workspace.feedback.taskAdded',
        message: 'workspace.feedback.messageSent',
      }
      setFeedback({ kind: 'info', key: actionKeys[type] })
      if (result.data.inboxDelivered) {
        setDeliveryFeedback('workspace.feedback.delivered')
      } else if (type === 'contact' || type === 'clarification') {
        setDeliveryFeedback('workspace.feedback.notDelivered')
      } else {
        setDeliveryFeedback(null)
      }
      setBody('')
      setNote('')
      setDueDate('')
      setReason('')
      setItemCodes([])
      setForwardContext('')
      setAction(primaryAction({ ...detail, revision: result.data.revision, status: result.data.status, assigneeId: result.data.assigneeId }))
      refreshAfterMutation()
    })
  }

  const handleExport = (renderLocale: 'pt-BR' | 'en-US'): void => {
    if (selectedId === null || detail === null || busy) return
    setBusy(true)
    void readExport(selectedId, renderLocale, selectedRevision, detail.revision).then((result) => {
      setBusy(false)
      if (!result.ok) {
        setFeedback({ kind: 'error', key: failureKey(result.code) })
        return
      }
      setSnapshot(result.data)
      setFeedback({ kind: 'info', key: 'workspace.feedback.exported' })
    })
  }

  const retryLoad = (): void => {
    if (busy) return
    setLoadError(null)
    setReloadToken((token) => token + 1)
  }

  if (session.status === 'loading') {
    return (
      <main id="main" className="page shell page--workspace">
        <p className="workspace-loading" role="status">
          {t('workspace.loading')}
        </p>
      </main>
    )
  }

  return (
    <main id="main" className="page shell page--workspace">
      <header className="page-hero workspace__header">
        <p className="eyebrow">{t('workspace.eyebrow')}</p>
        <h1>{t('workspace.title')}</h1>
        <p className="lede">{t('workspace.subtitle')}</p>
        <span className="badge badge--available">{t('workspace.scope')}</span>
        <p className="print-watermark" aria-hidden="true">
          {t('workspace.print.watermark')}
        </p>
      </header>

      <ScopeNotices />

      {session.status === 'signedOut' ? (
        <section className="workspace-card workspace-signin" aria-labelledby="workspace-signin-heading">
          <h2 id="workspace-signin-heading">{t('workspace.signin.title')}</h2>
          {demoAvailable ? (
            <button type="button" className="button button--primary" data-action="jury-demo" disabled={busy} onClick={handleDemo}>
              {t('workspace.signin.demo')}
            </button>
          ) : <p>{t('workspace.signin.body')}</p>}
          <form hidden={demoAvailable} className="workspace-form" onSubmit={handleSignIn}>
            <label>
              <span>{t('workspace.signin.actor')}</span>
              <input
                type="text"
                value={actorId}
                placeholder={t('workspace.signin.actorPlaceholder')}
                autoComplete="username"
                onChange={(event) => setActorId(event.target.value)}
                required
              />
            </label>
            <label>
              <span>{t('workspace.signin.passphrase')}</span>
              <input
                type="password"
                value={passphrase}
                autoComplete="current-password"
                onChange={(event) => setPassphrase(event.target.value)}
                required
              />
            </label>
            <button type="submit" className="button button--primary" data-action="signin" disabled={busy}>
              {busy ? t('workspace.action.busy') : t('workspace.signin.submit')}
            </button>
          </form>
          {signInError !== null && (
            <p className="workspace-feedback" data-kind="error" role="alert">
              {t(signInError)}
            </p>
          )}
          {demoAvailable ? null : <p className="workspace-hint">{t('workspace.signin.hint')}</p>}
        </section>
      ) : (
        <div className="workspace">
          <div className="workspace-session-bar">
            <p>
              <strong>{t('workspace.signedInAs')}:</strong> {session.actor.displayName} ·{' '}
              {session.actor.role === 'owner'
                ? t('workspace.role.owner')
                : t('workspace.role.physician')}
            </p>
            <button
              type="button"
              className="button button--ghost"
              data-action="signout"
              onClick={handleSignOut}
              disabled={busy}
            >
              {t('workspace.signout')}
            </button>
          </div>

          {feedback !== null && (
            <p className="workspace-feedback" data-kind={feedback.kind} role="status">
              {t(feedback.key)}
            </p>
          )}
          {deliveryFeedback !== null && (
            <p className="workspace-feedback" data-kind="info" role="status">
              {t(deliveryFeedback)}
            </p>
          )}
          {loadError !== null && (
            <div className="workspace-feedback workspace-feedback--load" data-kind="error" role="alert">
              <span>{t(loadError)}</span>
              <button type="button" onClick={retryLoad} disabled={busy}>
                {t('workspace.retryLoad')}
              </button>
            </div>
          )}

          {session.actor.role === 'owner' && (
            <section className="workspace-card workspace-owner" aria-labelledby="workspace-owner-heading">
              <h2 id="workspace-owner-heading">{t('workspace.owner.title')}</h2>
              <p>{t('workspace.owner.body')}</p>
              <button
                type="button"
                className="button button--secondary"
                data-action="provision"
                onClick={handleProvision}
                disabled={busy}
              >
                {t('workspace.owner.provision')}
              </button>
              {credentials.length > 0 && (
                <details className="workspace-credentials">
                  <summary>{t('workspace.signin.passphrase')}</summary>
                  <ul>
                    {credentials.map((credential) => (
                      <li key={credential.actorId}>
                        <code>{credential.actorId}</code> <code>{credential.passphrase}</code>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          )}

          {workspace !== null && (
            <section className="workspace-dashboard" aria-labelledby="workspace-dashboard-heading">
              <h2 id="workspace-dashboard-heading">{t('workspace.dashboard.title')}</h2>
              <div className="workspace-dashboard__summary">
                <p>
                  <strong>{t('workspace.dashboard.denominator')}:</strong>{' '}
                  {workspace.metrics.denominator}
                </p>
                <p>
                  <strong>{t('workspace.dashboard.indeterminate')}:</strong>{' '}
                  {workspace.metrics.indeterminateCount}
                </p>
                <p>
                  <strong>{t('workspace.dashboard.openTasks')}:</strong>{' '}
                  {workspace.metrics.openTaskCount}
                </p>
                <p>
                  <strong>{t('workspace.dashboard.generatedAt')}:</strong>{' '}
                  <time dateTime={workspace.metrics.generatedAt}>
                    {workspace.metrics.generatedAt}
                  </time>
                </p>
              </div>
              <p className="workspace-boundary">{t('workspace.dashboard.noProbability')}</p>
              <div className="workspace-dashboard__counts">
                <div className="workspace-card">
                  <h3>{t('workspace.dashboard.statusCounts')}</h3>
                  <dl className="workspace-counts">
                    {STATUS_KEYS.map((key) => (
                      <div key={key}>
                        <dt>{t(`status.${key}` as WorkspaceMessageKey)}</dt>
                        <dd>{workspace.metrics.statusCounts[key]}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
                <div className="workspace-card">
                  <h3>{t('workspace.dashboard.fhs7Counts')}</h3>
                  <dl className="workspace-counts">
                    {FHS7_KEYS.map((key) => (
                      <div key={key}>
                        <dt>{t(`fhs7.${key}` as WorkspaceMessageKey)}</dt>
                        <dd>{workspace.metrics.fhs7Counts[key]}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
                <div className="workspace-card">
                  <h3>{t('workspace.dashboard.bcratCounts')}</h3>
                  <dl className="workspace-counts">
                    {BCRAT_KEYS.map((key) => (
                      <div key={key}>
                        <dt>{t(`bcrat.${key}` as WorkspaceMessageKey)}</dt>
                        <dd>{workspace.metrics.bcratCounts[key]}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>
              <p className="workspace-hint">
                {t('workspace.dashboard.scope')}: {workspace.metrics.scopeCode}
              </p>
            </section>
          )}

          <section className="workspace-card workspace-filters" aria-labelledby="workspace-filters-heading">
            <h2 id="workspace-filters-heading">{t('workspace.filters.title')}</h2>
            <form
              className="workspace-form workspace-form--filters"
              onSubmit={(event) => event.preventDefault()}
            >
              <label className="workspace-search">
                <span>{t('workspace.filters.search')}</span>
                <input
                  type="search"
                  value={filters.search}
                  maxLength={80}
                  onChange={(event) => setFilters({ ...filters, search: event.target.value })}
                />
              </label>
              <label>
                <span>{t('workspace.filters.status')}</span>
                <select
                  value={filters.status}
                  data-filter="status"
                  onChange={(event) =>
                    setFilters({ ...filters, status: event.target.value as WorkspaceFilters['status'] })
                  }
                >
                  <option value="all">{t('workspace.filters.all')}</option>
                  {STATUS_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {t(`status.${key}` as WorkspaceMessageKey)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t('workspace.filters.jurisdiction')}</span>
                <select
                  value={filters.jurisdiction}
                  data-filter="jurisdiction"
                  onChange={(event) =>
                    setFilters({
                      ...filters,
                      jurisdiction: event.target.value as WorkspaceFilters['jurisdiction'],
                    })
                  }
                >
                  <option value="all">{t('workspace.filters.all')}</option>
                  <option value="BR">{t('jurisdiction.BR')}</option>
                  <option value="US">{t('jurisdiction.US')}</option>
                </select>
              </label>
              <label>
                <span>{t('workspace.filters.fhs7')}</span>
                <select
                  value={filters.fhs7}
                  data-filter="fhs7"
                  onChange={(event) =>
                    setFilters({ ...filters, fhs7: event.target.value as WorkspaceFilters['fhs7'] })
                  }
                >
                  <option value="all">{t('workspace.filters.all')}</option>
                  {FHS7_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {t(`fhs7.${key}` as WorkspaceMessageKey)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t('workspace.filters.bcrat')}</span>
                <select
                  value={filters.bcrat}
                  data-filter="bcrat"
                  onChange={(event) =>
                    setFilters({ ...filters, bcrat: event.target.value as WorkspaceFilters['bcrat'] })
                  }
                >
                  <option value="all">{t('workspace.filters.all')}</option>
                  {BCRAT_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {t(`bcrat.${key}` as WorkspaceMessageKey)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="workspace-checkbox">
                <input
                  type="checkbox"
                  checked={filters.assignedOnly}
                  onChange={(event) => setFilters({ ...filters, assignedOnly: event.target.checked })}
                />
                <span>{t('workspace.filters.assignedOnly')}</span>
              </label>
              <button
                type="button"
                className="button button--ghost"
                onClick={() => setFilters({ ...EMPTY_FILTERS })}
              >
                {t('workspace.filters.clear')}
              </button>
            </form>
            <p className="workspace-hint">{t('workspace.filters.saved')}</p>
          </section>

          <div className="workspace__grid">
            <section className="workspace-card workspace-worklist" aria-labelledby="workspace-list-heading">
              <h2 id="workspace-list-heading">{t('workspace.list.title')}</h2>
              <p className="workspace-list__count">
                {workspace?.cases.length ?? 0} {t('workspace.list.count')}
              </p>
              {workspace !== null && workspace.cases.length === 0 ? (
                <div className="workspace-empty">
                  <p>{t('workspace.list.empty')}</p>
                  <p>{t('workspace.list.emptyHint')}</p>
                </div>
              ) : (
                <div className="workspace-case-groups">
                  {STATUS_KEYS.filter((status) =>
                    (workspace?.cases ?? []).some((record) => record.status === status),
                  ).map((status) => (
                    <section className="workspace-case-group" key={status} aria-label={t(`status.${status}` as WorkspaceMessageKey)}>
                      <h3>
                        {t(`status.${status}` as WorkspaceMessageKey)}{' '}
                        <span>
                          ({(workspace?.cases ?? []).filter((record) => record.status === status).length})
                        </span>
                      </h3>
                      <ul className="workspace-case-list">
                        {(workspace?.cases ?? [])
                          .filter((record) => record.status === status)
                          .map((record) => (
                            <li key={record.id}>
                              <button
                                type="button"
                                className="workspace-case"
                                data-case-id={record.id}
                                aria-pressed={selectedId === record.id}
                                onClick={() => {
                                  setSelectedId(record.id)
                                  setSnapshot(null)
                                }}
                              >
                                <span className="workspace-case__reference">{record.reference}</span>
                                <span className="workspace-case__subject">{record.subjectCode}</span>
                                <span className="workspace-case__meta">
                                  {t(`fhs7.${record.fhs7Outcome}` as WorkspaceMessageKey)} ·{' '}
                                  {t(`jurisdiction.${record.jurisdiction}` as WorkspaceMessageKey)} ·{' '}
                                  {record.assigneeId === null
                                    ? t('workspace.detail.unassigned')
                                    : displayActor(
                                        record.assigneeId,
                                        workspace?.forwardCandidates[record.id] ?? [],
                                        session.actor,
                                        t,
                                      )}
                                </span>
                                <span className="workspace-case__revision">
                                  {t('workspace.list.revision')} {record.revision}
                                </span>
                                <span className="workspace-case__next">
                                  {t('workspace.list.next')}: {t(nextActionKey(record, session.actor.actorId))}
                                </span>
                              </button>
                            </li>
                          ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </section>

            <section className="workspace-card workspace-detail" aria-labelledby="workspace-detail-heading">
              <h2 id="workspace-detail-heading">{t('workspace.detail.title')}</h2>
              {detail === null ? (
                <p className="workspace-empty">{t('workspace.detail.empty')}</p>
              ) : (
                <article className="workspace-detail__body">
                  <header className="workspace-detail__header">
                    <h3>{detail.reference}</h3>
                    <p className="workspace-detail__status">
                      {t(`status.${detail.status}` as WorkspaceMessageKey)} ·{' '}
                      {t('workspace.detail.revision')} {detail.revision} ·{' '}
                      {t('workspace.detail.selectedRevision')}{' '}
                      {selectedRevision === undefined
                        ? t('workspace.evidence.latest')
                        : `#${selectedRevision}`}
                    </p>
                    <p className="workspace-detail__status">
                      {t('workspace.detail.assignee')}:{' '}
                      {detail.assigneeId === null
                        ? t('workspace.detail.unassigned')
                        : displayActor(
                            detail.assigneeId,
                            detail.forwardCandidates[detail.id] ?? [],
                            session.actor,
                            t,
                          )}
                    </p>
                    <button
                      type="button"
                      className="button button--primary workspace-detail__primary"
                      data-action="primary"
                      data-readonly={
                        primaryAction(detail) === 'review' && detail.evidenceSummary.historical
                          ? 'true'
                          : undefined
                      }
                      disabled={
                        busy ||
                        (primaryAction(detail) === 'review' && detail.evidenceSummary.historical)
                      }
                      onClick={() => {
                        const primary = primaryAction(detail)
                        setAction(primary)
                        handleAction(primary)
                      }}
                    >
                      {t('workspace.detail.primary')}: {t(`workspace.action.${primaryAction(detail)}` as WorkspaceMessageKey)}
                    </button>
                    <p className="workspace-hint">{t('workspace.detail.primaryNote')}</p>
                    <button
                      type="button"
                      className="button button--ghost"
                      data-action="back-to-list"
                      onClick={() => {
                        setSelectedId(null)
                        setSnapshot(null)
                      }}
                    >
                      {t('workspace.list.back')}
                    </button>
                  </header>
                  <dl className="workspace-facts">
                    <div>
                      <dt>{t('workspace.detail.subject')}</dt>
                      <dd>{detail.subjectCode}</dd>
                    </div>
                    <div>
                      <dt>{t('workspace.detail.jurisdiction')}</dt>
                      <dd>{t(`jurisdiction.${detail.jurisdiction}` as WorkspaceMessageKey)}</dd>
                    </div>
                    <div>
                      <dt>{t('workspace.detail.assignee')}</dt>
                      <dd>
                        {detail.assigneeId === null
                          ? t('workspace.detail.unassigned')
                          : displayActor(
                              detail.assigneeId,
                              detail.forwardCandidates[detail.id] ?? [],
                              session.actor,
                              t,
                            )}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('workspace.detail.selectedRevision')}</dt>
                      <dd data-revision={detail.evidenceSummary.revision ?? ''}>
                        #{detail.evidenceSummary.revision ?? '—'} ·{' '}
                        {detail.evidenceSummary.historical
                          ? t('workspace.evidence.historicalReadOnly')
                          : detail.evidenceSummary.source === 'submitted'
                            ? t('workspace.evidence.current')
                            : t('workspace.evidence.fallback')}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('workspace.detail.fhs7')}</dt>
                      <dd>
                        {t(
                          `fhs7.${detail.evidenceSummary.fhs7Outcome ?? detail.fhs7Outcome}` as WorkspaceMessageKey,
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('workspace.detail.fhs7Version')}</dt>
                      <dd>{detail.fhs7Version}</dd>
                    </div>
                    <div>
                      <dt>{t('workspace.detail.bcratState')}</dt>
                      <dd>{t(`bcrat.${detail.bcratState}` as WorkspaceMessageKey)}</dd>
                    </div>
                  </dl>
                  {detail.fhs7Indeterminate && (
                    <p className="workspace-warning">{t('workspace.detail.indeterminate')}</p>
                  )}
                  {detail.reviewPending && (
                    <p className="workspace-warning">{t('workspace.detail.reviewPending')}</p>
                  )}
                  {detail.reviewNote !== undefined && (
                    <p>
                      <strong>{t('workspace.detail.reviewNote')}:</strong> {detail.reviewNote}
                    </p>
                  )}
                  {detail.reviewEvidenceRevision !== undefined && (
                    <p data-evidence-reviewed={detail.reviewEvidenceRevision}>
                      <strong>{t('workspace.detail.reviewEvidence')}:</strong> #
                      {detail.reviewEvidenceRevision}
                    </p>
                  )}
                  {detail.forwardContext !== undefined && (
                    <p data-forward-context={detail.forwardContext}>
                      <strong>{t('workspace.detail.forwardContext')}:</strong> {detail.forwardContext}
                    </p>
                  )}
                  <p className="workspace-boundary">{t('workspace.dashboard.noProbability')}</p>

                  <section className="workspace-detail__group" aria-labelledby="detail-evidence-group">
                    <h4 id="detail-evidence-group">{t('workspace.detail.evidenceGroup')}</h4>
                    <h5>{t('workspace.detail.facts')}</h5>
                    <ul className="workspace-code-list" data-evidence-source={detail.evidenceSummary.source}>
                      {detail.evidenceSummary.factCodes.length === 0
                        ? <li>{t('workspace.detail.none')}</li>
                        : detail.evidenceSummary.factCodes.map((code) => <li key={code}><code>{code}</code></li>)}
                    </ul>
                    <h5>{t('workspace.detail.pedigree')}</h5>
                    <ul className="workspace-code-list">
                      {detail.evidenceSummary.pedigreeCodes.length === 0
                        ? <li>{t('workspace.detail.none')}</li>
                        : detail.evidenceSummary.pedigreeCodes.map((code) => <li key={code}><code>{code}</code></li>)}
                    </ul>
                    <h5>{t('workspace.detail.sources')}</h5>
                    <ul className="workspace-code-list">
                      {detail.evidenceSummary.sourceIds.length === 0
                        ? <li>{t('workspace.detail.none')}</li>
                        : detail.evidenceSummary.sourceIds.map((code) => <li key={code}><code>{code}</code></li>)}
                    </ul>
                    <h5>{t('workspace.detail.proposals')}</h5>
                    <ul className="workspace-code-list">
                      {detail.evidenceSummary.proposalCodes.length === 0
                        ? <li>{t('workspace.detail.none')}</li>
                        : detail.evidenceSummary.proposalCodes.map((code) => <li key={code}><code>{code}</code></li>)}
                    </ul>
                    <dl className="workspace-facts">
                      <div>
                        <dt>{t('workspace.detail.evidenceFhsItem')}</dt>
                        <dd>
                          {detail.evidenceSummary.fhs7Items.length === 0
                            ? t('workspace.detail.none')
                            : detail.evidenceSummary.fhs7Items.map((item) => (
                                <span key={item.id}>
                                  {fhsItemLabel(item.id, locale)} ·{' '}
                                  {t(`fhs7.${item.status}` as WorkspaceMessageKey) || item.status} ·{' '}
                                  {rationaleLabel(item.rationaleCode, locale)}
                                </span>
                              ))}
                        </dd>
                      </div>
                      <div>
                        <dt>{t('workspace.detail.guidanceJurisdiction')}</dt>
                        <dd>{detail.evidenceSummary.guidanceJurisdiction}</dd>
                      </div>
                      <div>
                        <dt>{t('workspace.detail.guidancePath')}</dt>
                        <dd>{guidancePathLabel(detail.evidenceSummary.guidancePath ?? '', locale) || t('workspace.detail.none')}</dd>
                      </div>
                      <div>
                        <dt>{t('workspace.detail.guidanceSources')}</dt>
                        <dd>
                          {detail.evidenceSummary.guidanceSourceIds.length === 0
                            ? t('workspace.detail.none')
                            : detail.evidenceSummary.guidanceSourceIds.join('; ')}
                        </dd>
                      </div>
                      <div>
                        <dt>{t('workspace.detail.bcratAvailability')}</dt>
                        <dd>
                          {detail.evidenceSummary.bcratAvailable
                            ? t(`bcrat.${detail.bcratState}` as WorkspaceMessageKey)
                            : `${t('workspace.export.source.unavailable')} · ${t('workspace.dashboard.noProbability')}`}
                        </dd>
                      </div>
                    </dl>
                  </section>

                  <section className="workspace-detail__group" aria-labelledby="detail-communication-group">
                    <h4 id="detail-communication-group">{t('workspace.detail.communicationGroup')}</h4>
                    <ul className="workspace-code-list">
                      {detail.messages.length === 0
                        ? <li>{t('workspace.detail.none')}</li>
                        : detail.messages.map((message) => (
                            <li key={message.id}>
                              {displayActor(
                                message.fromActorId,
                                detail.forwardCandidates[detail.id] ?? [],
                                session.actor,
                                t,
                              )}{' '}
                              →{' '}
                              {displayActor(
                                message.toActorId,
                                detail.forwardCandidates[detail.id] ?? [],
                                session.actor,
                                t,
                              )}
                              : {message.body}
                              {message.evidence?.map((reference) => (
                                <span key={reference.code} data-evidence-text={reference.sourceText}>
                                  {' '}
                                  · {t('workspace.inbox.evidence')}:{' '}
                                  {choiceLabel(
                                    {
                                      ...reference,
                                      kind: reference.code.startsWith('fhs:') ? 'fhs7' : 'unresolved',
                                    },
                                    locale,
                                  )}
                                </span>
                              ))}
                            </li>
                          ))}
                    </ul>
                  </section>

                  <section className="workspace-detail__group" aria-labelledby="detail-tasks-group">
                    <h4 id="detail-tasks-group">{t('workspace.detail.tasksGroup')}</h4>
                    <ul className="workspace-code-list">
                      {detail.tasks.length === 0
                        ? <li>{t('workspace.detail.none')}</li>
                        : detail.tasks.map((task) => (
                            <li key={task.id}>
                              {t('workspace.detail.tasks')} · {task.createdAt} ·{' '}
                              {displayActor(
                                task.createdBy,
                                detail.forwardCandidates[detail.id] ?? [],
                                session.actor,
                                t,
                              )}
                              {task.note !== undefined && (
                                <span> · {t('workspace.detail.taskNote')}: {task.note}</span>
                              )}
                              {task.dueDate !== undefined && (
                                <span> · {t('workspace.detail.taskDue')}: {task.dueDate}</span>
                              )}
                            </li>
                          ))}
                    </ul>
                  </section>

                  <section className="workspace-detail__group" aria-labelledby="detail-action-group">
                    <h4 id="detail-action-group">{t('workspace.detail.actionGroup')}</h4>
                    <ul className="workspace-code-list">
                      {detail.audit.length === 0
                        ? <li>{t('workspace.detail.none')}</li>
                        : detail.audit.map((event) => (
                            <li key={event.id}>
                              {event.type} {t('workspace.detail.auditBy')}{' '}
                              {displayActor(
                                event.actorId,
                                detail.forwardCandidates[detail.id] ?? [],
                                session.actor,
                                t,
                              )}{' '}
                              · {event.at} · {t('workspace.list.revision')} {event.revision}
                              {event.evidenceRevision !== undefined && (
                                <span data-audit-evidence={event.evidenceRevision}>
                                  {' '}
                                  · {t('workspace.detail.reviewEvidence')} #{event.evidenceRevision}
                                </span>
                              )}
                              {event.context !== undefined && (
                                <span data-audit-context={event.context}>
                                  {' '}
                                  · {t('workspace.inbox.context')}: {event.context}
                                </span>
                              )}
                              {event.detailText !== undefined && (
                                <span> · {event.detailText}</span>
                              )}
                            </li>
                          ))}
                    </ul>
                  </section>

                  {detail.submittedRevisions.length > 0 ? (
                    <label className="workspace-evidence-select">
                      <span>{t('workspace.evidence.revision')}</span>
                      <select
                        value={selectedRevision ?? ''}
                        data-action="revision"
                        onChange={(event) =>
                          setRevisionByCase({
                            ...revisionByCase,
                            [detail.id]: event.target.value === '' ? undefined : Number(event.target.value),
                          })
                        }
                      >
                        <option value="">{t('workspace.evidence.latest')}</option>
                        {detail.submittedRevisions.map((entry) => (
                          <option key={entry.revision} value={entry.revision}>
                            #{entry.revision} · {entry.reportId ?? entry.recordedAt}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <p className="workspace-empty">{t('workspace.evidence.none')}</p>
                  )}

                  <div className="workspace-actions">
                    <label>
                      <span>{t('workspace.action.choose')}</span>
                      <select
                        value={action}
                        data-action="choose"
                        onChange={(event) => setAction(event.target.value as MutationType)}
                      >
                        {ACTION_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {t(`workspace.action.${type}` as WorkspaceMessageKey)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="workspace-action__inputs">
                      {(action === 'forward' || action === 'message') && (
                        <label>
                          <span>{t('workspace.action.target')}</span>
                          <select
                            value={targetActorId}
                            data-action="target"
                            onChange={(event) => setTargetActorId(event.target.value)}
                          >
                            <option value="">—</option>
                            {(detail.forwardCandidates[detail.id] ?? []).map((candidate) => (
                              <option key={candidate.actorId} value={candidate.actorId}>
                                {candidate.displayName}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {(action === 'contact' || action === 'clarification' || action === 'message') && (
                        <label>
                          <span>{t(BODY_KEYS[action])}</span>
                          <textarea
                            value={body}
                            maxLength={1000}
                            rows={2}
                            onChange={(event) => setBody(event.target.value)}
                          />
                        </label>
                      )}
                      {action === 'clarification' && (
                        <fieldset className="workspace-clarification-choices">
                          <legend>{t('workspace.clarification.choices')}</legend>
                          <label>
                            <input
                              type="checkbox"
                              data-action="general-clarification"
                              checked={itemCodes.length === 0}
                              onChange={() => setItemCodes([])}
                            />
                            {t('workspace.clarification.general')}
                          </label>
                          {detail.clarificationChoices.length === 0 ? (
                            <p className="workspace-hint">{t('workspace.clarification.noChoices')}</p>
                          ) : (
                            detail.clarificationChoices.map((choice) => (
                              <label key={choice.code}>
                                <input
                                  type="checkbox"
                                  data-action="evidence-choice"
                                  data-code={choice.code}
                                  checked={itemCodes.includes(choice.code)}
                                  onChange={(event) =>
                                    setItemCodes((current) =>
                                      event.target.checked
                                        ? [...current, choice.code]
                                        : current.filter((code) => code !== choice.code),
                                    )
                                  }
                                />
                                {choiceLabel(choice, locale)}
                              </label>
                            ))
                          )}
                        </fieldset>
                      )}
                      {action === 'forward' && (
                        <label>
                          <span>{t('workspace.action.forwardContext')}</span>
                          <textarea
                            value={forwardContext}
                            data-action="forward-context"
                            maxLength={280}
                            rows={2}
                            onChange={(event) => setForwardContext(event.target.value)}
                          />
                        </label>
                      )}
                      {action === 'addTask' && (
                        <>
                          <label>
                            <span>{t('workspace.action.note')}</span>
                            <textarea
                              value={note}
                              maxLength={1000}
                              rows={2}
                              onChange={(event) => setNote(event.target.value)}
                            />
                          </label>
                          <label>
                            <span>{t('workspace.action.dueDate')}</span>
                            <input
                              type="date"
                              value={dueDate}
                              onChange={(event) => setDueDate(event.target.value)}
                            />
                          </label>
                        </>
                      )}
                      {action === 'review' && (
                        <label>
                          <span>{t('workspace.action.reason')}</span>
                          <textarea
                            value={reason}
                            maxLength={1000}
                            rows={2}
                            onChange={(event) => setReason(event.target.value)}
                          />
                        </label>
                      )}
                    </div>
                    <div className="workspace-action__buttons">
                      <button
                        type="button"
                        className="button button--secondary"
                        data-action="record"
                        data-readonly={
                          action === 'review' && detail.evidenceSummary.historical ? 'true' : undefined
                        }
                        disabled={busy || (action === 'review' && detail.evidenceSummary.historical)}
                        onClick={() => handleAction(action)}
                      >
                        {busy ? t('workspace.action.busy') : t('workspace.action.send')}
                      </button>
                      <button
                        type="button"
                        className="button button--ghost"
                        data-action="export-pt"
                        disabled={busy}
                        onClick={() => handleExport('pt-BR')}
                      >
                        {t('workspace.export.locale.pt')}
                      </button>
                      <button
                        type="button"
                        className="button button--ghost"
                        data-action="export-en"
                        disabled={busy}
                        onClick={() => handleExport('en-US')}
                      >
                        {t('workspace.export.locale.en')}
                      </button>
                      <button type="button" className="button button--ghost" data-action="print" onClick={() => window.print()}>
                        {t('workspace.action.print')}
                      </button>
                    </div>
                  </div>
                </article>
              )}
            </section>
          </div>

          <section className="workspace-card workspace-inbox" aria-labelledby="workspace-inbox-heading">
            <h2 id="workspace-inbox-heading">{t('workspace.detail.inbox')}</h2>
            {inbox.length === 0 ? (
              <p className="workspace-empty">{t('workspace.detail.inboxEmpty')}</p>
            ) : (
              <ul className="workspace-code-list">
                {inbox.map((item) => (
                  <li key={item.id}>
                    {t(INBOX_KEYS[item.kind])} ·{' '}
                    {workspace?.cases.find((record) => record.id === item.caseId)?.reference ??
                      t('workspace.inbox.case')}{' '}
                    · {item.createdAt}
                    {item.detailText !== undefined && <span> · {item.detailText}</span>}
                    {item.evidence?.map((reference) => (
                      <span key={reference.code} data-evidence-text={reference.sourceText}>
                        {' '}
                        · {t('workspace.inbox.evidence')}:{' '}
                        {choiceLabel(
                          {
                            ...reference,
                            kind: reference.code.startsWith('fhs:') ? 'fhs7' : 'unresolved',
                          },
                          locale,
                        )}
                      </span>
                    ))}
                    {item.context !== undefined && (
                      <span data-inbox-context={item.context}>
                        {' '}
                        · {t('workspace.inbox.context')}: {item.context}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {snapshot !== null && (
            <section className="workspace-card workspace-export" aria-labelledby="workspace-export-heading">
              <h2 id="workspace-export-heading">{t('workspace.export.title')}</h2>
              <p className="workspace-export__status">
                {t('workspace.export.source')}:{' '}
                {t(
                  snapshot.evidence.state === 'available'
                    ? 'workspace.export.source.submitted'
                    : 'workspace.export.source.unavailable',
                )}
              </p>
              <dl className="workspace-facts">
                <div>
                  <dt>{t('workspace.export.watermark')}</dt>
                  <dd>{snapshot.snapshot.watermarkCode}</dd>
                </div>
                <div>
                  <dt>{t('workspace.export.generatedAt')}</dt>
                  <dd>{snapshot.snapshot.generatedAt}</dd>
                </div>
                <div>
                  <dt>{t('workspace.detail.fhs7Version')}</dt>
                  <dd>{snapshot.snapshot.fhs7Version}</dd>
                </div>
                <div>
                  <dt>{t('workspace.evidence.revision')}</dt>
                  <dd data-export-revision={snapshot.selection.assessmentRevision ?? ''}>
                    #{snapshot.selection.assessmentRevision ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt>{t('workspace.evidence.reportId')}</dt>
                  <dd data-export-report-id={snapshot.selection.reportId ?? ''}>
                    {snapshot.selection.reportId ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt>{t('workspace.export.modelPopulation')}</dt>
                  <dd>{snapshot.selection.modelReferencePopulation}</dd>
                </div>
              </dl>
              {snapshot.evidence.state === 'available' ? (
                <>
                  <dl className="workspace-facts">
                    <div>
                      <dt>{t('workspace.evidence.locale')}</dt>
                      <dd>{snapshot.evidence.report.interfaceLocale}</dd>
                    </div>
                    <div>
                      <dt>{t('workspace.evidence.recordedAt')}</dt>
                      <dd>{snapshot.evidence.recordedAt}</dd>
                    </div>
                    <div>
                      <dt>{t('workspace.evidence.outcome')}</dt>
                      <dd>{fhsOutcomeLabel(snapshot.evidence.report.fhs7.outcome, locale)}</dd>
                    </div>
                    <div>
                      <dt>{t('workspace.evidence.guidance')}</dt>
                      <dd>{guidancePathLabel(snapshot.evidence.report.guidance.path, locale)}</dd>
                    </div>
                  </dl>
                  <h4>{t('workspace.evidence.pedigree')}</h4>
                  <ul className="workspace-code-list">
                    {snapshot.evidence.report.pedigree.length === 0
                      ? <li>{t('workspace.detail.none')}</li>
                      : snapshot.evidence.report.pedigree.map((person) => (
                          <li key={person.id}>
                            {personLabel(person, locale)} ·{' '}
                            {person.relationshipCodes
                              .map((code) => relationshipKindLabel(code, locale))
                              .join(', ') || '—'}
                          </li>
                        ))}
                  </ul>
                  <h4>{t('workspace.evidence.facts')}</h4>
                  <ul className="workspace-code-list">
                    {snapshot.evidence.report.facts.length === 0
                      ? <li>{t('workspace.detail.none')}</li>
                      : snapshot.evidence.report.facts.map((fact) => (
                          <li key={`${fact.concept}:${fact.revision}`}>
                            {conceptLabel(fact.concept, locale)} · {fact.original}
                          </li>
                        ))}
                  </ul>
                  <h4>{t('workspace.detail.fhs7')}</h4>
                  <ul className="workspace-code-list">
                    {snapshot.evidence.report.fhs7.items.length === 0
                      ? <li>{t('workspace.detail.none')}</li>
                      : snapshot.evidence.report.fhs7.items.map((item) => (
                          <li key={item.id}>
                            {fhsItemLabel(item.id, locale)} · {rationaleLabel(item.rationaleCode, locale)}
                          </li>
                        ))}
                  </ul>
                </>
              ) : (
                <p className="workspace-warning">
                  {t('workspace.evidence.unavailable')}: {snapshot.evidence.reasonCode}
                </p>
              )}
              <p className="workspace-boundary">{t('workspace.export.probability')}</p>
            </section>
          )}

          <p className="workspace__print-note">{t('workspace.print.note')}</p>
        </div>
      )}
    </main>
  )
}
