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
  type ExportSnapshot,
  type Fhs7Outcome,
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

const STATUS_KEYS: readonly CaseStatus[] = ['new', 'claimed', 'in_review', 'forwarded']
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
  not_case_assignee: 'error.not_case_assignee',
  owner_required: 'error.owner_required',
  session_required: 'error.session_required',
  invalid_request: 'error.invalid_request',
}

const FILTER_STORAGE_KEY = 'vestal-clinician-filters-v1'

function failureKey(code: string): WorkspaceMessageKey {
  return ERROR_KEYS[code] ?? 'workspace.feedback.error'
}

function closeSession<T>(result: ApiResult<T>): boolean {
  return !result.ok && (result.status === 401 || result.status === 403)
}

export function ClinicianWorkspace() {
  const { locale } = useLocale()
  const t = workspaceT(locale)
  const [session, setSession] = useState<Session>({ status: 'loading' })
  const [actorId, setActorId] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [signInError, setSignInError] = useState<WorkspaceMessageKey | null>(null)
  const [filters, setFilters] = useState<WorkspaceFilters>({ ...EMPTY_FILTERS })
  const [workspace, setWorkspace] = useState<WorkspaceResponse | null>(null)
  const [inbox, setInbox] = useState<readonly InboxItem[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<CaseDetail | null>(null)
  const [selectedRevision, setSelectedRevision] = useState<number | undefined>(undefined)
  const [snapshot, setSnapshot] = useState<ExportSnapshot | null>(null)
  const [targetActorId, setTargetActorId] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [loadError, setLoadError] = useState<WorkspaceMessageKey | null>(null)
  const [credentials, setCredentials] = useState<
    readonly { actorId: string; passphrase: string }[]
  >([])
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    if (typeof window === 'undefined') return
    setFilters(restoreFilters(window.localStorage.getItem(FILTER_STORAGE_KEY)))
    let active = true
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
    void readCase(selectedId).then((result) => {
      if (!active) return
      if (closeSession(result)) {
        setSession({ status: 'signedOut' })
        return
      }
      if (result.ok) {
        setDetail(result.data)
        setSelectedRevision(result.data.submittedRevisions.at(-1)?.revision)
        setSnapshot(null)
      } else {
        setDetail(null)
        setSelectedId(null)
        setFeedback({ kind: 'error', key: failureKey(result.code) })
      }
    })
    return () => {
      active = false
    }
  }, [session, selectedId, reloadToken])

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
    setBusy(true)
    setFeedback(null)
    const needsTarget = type === 'forward' || type === 'message'
    const needsBody = type === 'message' || type === 'addTask' || type === 'clarification' || type === 'contact'
    void mutateRequest({
      type,
      caseId: detail.id,
      expectedRevision: detail.revision,
      idempotencyKey: nextIdempotencyKey(type, detail.id),
      targetActorId: needsTarget && targetActorId.trim().length > 0 ? targetActorId.trim() : undefined,
      body: needsBody && body.trim().length > 0 ? body.trim() : undefined,
    }).then((result) => {
      setBusy(false)
      if (!result.ok) {
        setFeedback({ kind: 'error', key: failureKey(result.code) })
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
      setBody('')
      setTargetActorId('')
      refreshAfterMutation()
    })
  }

  const handleExport = (): void => {
    if (selectedId === null || busy) return
    setBusy(true)
    void readExport(selectedId, locale, selectedRevision).then((result) => {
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
          <p>{t('workspace.signin.body')}</p>
          <form className="workspace-form" onSubmit={handleSignIn}>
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
          <p className="workspace-hint">{t('workspace.signin.hint')}</p>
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
                <ul className="workspace-case-list">
                  {(workspace?.cases ?? []).map((record) => (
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
                          {t(`status.${record.status}` as WorkspaceMessageKey)} ·{' '}
                          {t(`fhs7.${record.fhs7Outcome}` as WorkspaceMessageKey)} ·{' '}
                          {t(`jurisdiction.${record.jurisdiction}` as WorkspaceMessageKey)}
                        </span>
                        <span className="workspace-case__revision">
                          {t('workspace.list.revision')} {record.revision}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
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
                      {t('workspace.detail.revision')} {detail.revision}
                    </p>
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
                      <dd>{detail.assigneeId ?? t('workspace.detail.unassigned')}</dd>
                    </div>
                    <div>
                      <dt>{t('workspace.detail.fhs7')}</dt>
                      <dd>{t(`fhs7.${detail.fhs7Outcome}` as WorkspaceMessageKey)}</dd>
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
                  <p className="workspace-boundary">{t('workspace.dashboard.noProbability')}</p>

                  <h4>{t('workspace.detail.facts')}</h4>
                  <ul className="workspace-code-list">
                    {detail.factCodes.length === 0
                      ? <li>{t('workspace.detail.none')}</li>
                      : detail.factCodes.map((code) => <li key={code}><code>{code}</code></li>)}
                  </ul>
                  <h4>{t('workspace.detail.pedigree')}</h4>
                  <ul className="workspace-code-list">
                    {detail.pedigreeCodes.length === 0
                      ? <li>{t('workspace.detail.none')}</li>
                      : detail.pedigreeCodes.map((code) => <li key={code}><code>{code}</code></li>)}
                  </ul>
                  <h4>{t('workspace.detail.sources')}</h4>
                  <ul className="workspace-code-list">
                    {detail.sourceIds.length === 0
                      ? <li>{t('workspace.detail.none')}</li>
                      : detail.sourceIds.map((code) => <li key={code}><code>{code}</code></li>)}
                  </ul>
                  <h4>{t('workspace.detail.proposals')}</h4>
                  <ul className="workspace-code-list">
                    {detail.proposalCodes.length === 0
                      ? <li>{t('workspace.detail.none')}</li>
                      : detail.proposalCodes.map((code) => <li key={code}><code>{code}</code></li>)}
                  </ul>
                  <h4>{t('workspace.detail.tasks')}</h4>
                  <ul className="workspace-code-list">
                    {detail.tasks.length === 0
                      ? <li>{t('workspace.detail.none')}</li>
                      : detail.tasks.map((task) => (
                          <li key={task.id}>
                            <code>{task.titleCode}</code> · {task.createdAt}
                          </li>
                        ))}
                  </ul>
                  <h4>{t('workspace.detail.messages')}</h4>
                  <ul className="workspace-code-list">
                    {detail.messages.length === 0
                      ? <li>{t('workspace.detail.none')}</li>
                      : detail.messages.map((message) => (
                          <li key={message.id}>
                            <code>{message.fromActorId} → {message.toActorId}</code>: {message.body}
                          </li>
                        ))}
                  </ul>
                  <h4>{t('workspace.detail.audit')}</h4>
                  <ul className="workspace-code-list">
                    {detail.audit.length === 0
                      ? <li>{t('workspace.detail.none')}</li>
                      : detail.audit.map((event) => (
                          <li key={event.id}>
                            <code>{event.type}</code> {t('workspace.detail.auditBy')}{' '}
                            {event.actorId} · {event.at} · r{event.revision}
                          </li>
                        ))}
                  </ul>

                  {detail.submittedRevisions.length > 0 ? (
                    <label className="workspace-evidence-select">
                      <span>{t('workspace.evidence.revision')}</span>
                      <select
                        value={selectedRevision ?? ''}
                        onChange={(event) =>
                          setSelectedRevision(
                            event.target.value === '' ? undefined : Number(event.target.value),
                          )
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
                    <div className="workspace-action__inputs">
                      <label>
                        <span>{t('workspace.action.target')}</span>
                        <input
                          type="text"
                          value={targetActorId}
                          maxLength={80}
                          onChange={(event) => setTargetActorId(event.target.value)}
                        />
                      </label>
                      <label>
                        <span>{t('workspace.action.body')}</span>
                        <textarea
                          value={body}
                          maxLength={1000}
                          rows={2}
                          onChange={(event) => setBody(event.target.value)}
                        />
                      </label>
                    </div>
                    <div className="workspace-action__buttons">
                      {(['claim', 'contact', 'clarification', 'forward', 'review', 'addTask', 'message'] as const).map(
                        (type) => (
                          <button
                            key={type}
                            type="button"
                            className="button button--secondary"
                            data-action={type}
                            disabled={busy}
                            onClick={() => handleAction(type)}
                          >
                            {t(`workspace.action.${type}` as WorkspaceMessageKey)}
                          </button>
                        ),
                      )}
                      <button type="button" className="button button--ghost" data-action="export" disabled={busy} onClick={handleExport}>
                        {t('workspace.action.export')}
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
                    <code>{item.summaryCode}</code> · {item.caseId} · {item.createdAt}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {snapshot !== null && (
            <section className="workspace-card workspace-export" aria-labelledby="workspace-export-heading">
              <h2 id="workspace-export-heading">{t('workspace.export.title')}</h2>
              <p className="workspace-export__status">
                {t('workspace.export.source')}: {t('workspace.export.source.submitted')}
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
                  <dd>#{snapshot.selection.assessmentRevision ?? '—'}</dd>
                </div>
                <div>
                  <dt>{t('workspace.evidence.reportId')}</dt>
                  <dd>{snapshot.selection.reportId ?? '—'}</dd>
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
