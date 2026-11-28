/** WP-06 evidence-linked FHS-7 and care-navigation review surface. */

import { useMemo } from 'react'
import { runFreshness } from '../../domain/assessment'
import type {
  Assessment,
  AssessmentCommand,
  CommandOutcome,
  GuidanceJurisdiction,
  TriState,
} from '../../domain/assessment'
import {
  evaluateFhs7,
  evaluateGuidance,
  FHS7_INSTRUMENT,
  FHS7_VERSION,
  GUIDANCE_CATALOG_VERSION,
  guidanceCatalog,
  guidanceInstrumentId,
  PLACEHOLDER_NAV_INSTRUMENT,
} from '../../domain/instruments'
import type { EvidenceKind, EvidenceLink, Fhs7Evaluation } from '../../domain/instruments'
import { useLocale } from '../../i18n/use-locale'
import type { StudioDraft, StudioFeedback, ReviewRunPlan } from './state'
import { studioT } from './messages'
import {
  evidenceKey,
  fhsItemKey,
  fhsOutcomeKey,
  fhsStatusKey,
  freshnessKey,
  guidancePathKey,
  guidanceReasonKey,
  jurisdictionKey,
  rationaleKey,
  reviewT,
  type ReviewMessageKey,
} from './review-messages'

interface Props {
  readonly assessment: Assessment
  readonly draft: StudioDraft
  readonly updateDraft: (changes: Partial<StudioDraft>) => void
  readonly commit: (build: (current: Assessment) => AssessmentCommand) => CommandOutcome
  readonly recordRuns: (plans: readonly ReviewRunPlan[]) => readonly CommandOutcome[]
  readonly feedback: StudioFeedback
  readonly setFeedback: (feedback: StudioFeedback) => void
  readonly onBack: () => void
  readonly onSelectEvidence: (kind: EvidenceKind, id: string) => void
}

const triState = (value: StudioDraft['reviewSymptomatic']): TriState =>
  value === 'yes' ? true : value === 'no' ? false : 'unknown'

const asPayload = (value: object): Readonly<Record<string, unknown>> =>
  value as unknown as Readonly<Record<string, unknown>>

function EvidenceLinks({
  evidence,
  t,
  onSelect,
}: {
  readonly evidence: readonly EvidenceLink[]
  readonly t: (key: ReviewMessageKey) => string
  readonly onSelect: (kind: EvidenceKind, id: string) => void
}) {
  if (evidence.length === 0) return <p>{t('review.evidence.none')}</p>
  return (
    <ul className="review-evidence">
      {evidence.map((link) => (
        <li key={`${link.kind}:${link.id}`}>
          <button
            type="button"
            className="review-evidence__link"
            onClick={() => {
              if (link.kind === 'coverage') {
                document.getElementById('review-coverage')?.scrollIntoView({ block: 'start' })
                return
              }
              onSelect(link.kind, link.id)
            }}
            title={t('review.evidence.openStudio')}
          >
            <span>{t(evidenceKey(link.kind))}</span>
            <code>{link.id}</code>
          </button>
          <small>{t(rationaleKey(link.labelKey as never))}</small>
        </li>
      ))}
    </ul>
  )
}

export function ReviewPanel({
  assessment,
  draft,
  updateDraft,
  commit,
  recordRuns,
  feedback,
  setFeedback,
  onBack,
  onSelectEvidence,
}: Props) {
  const { locale } = useLocale()
  const r = reviewT(locale)
  const studioMessage = studioT(locale)
  const fhs = useMemo(() => evaluateFhs7(assessment), [assessment])
  const guidance = useMemo(
    () => evaluateGuidance({ assessment, fhs7: fhs }),
    [assessment, fhs],
  )
  const catalog = guidanceCatalog(assessment.guidanceJurisdiction)
  const runs = useMemo(
    () =>
      Object.values(assessment.derivedRuns)
        .slice()
        .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)),
    [assessment.derivedRuns],
  )

  const selectJurisdiction = (jurisdiction: string): void => {
    commit((current) => ({
      type: 'setAssessmentContext',
      expectedRevision: current.revision,
      assessmentId: current.id,
      guidanceJurisdiction: jurisdiction as GuidanceJurisdiction,
    }))
  }

  const recordEvaluation = (): void => {
    const ageText = draft.reviewAge.trim()
    const age = Number(ageText)
    if (ageText.length === 0 || !Number.isFinite(age) || age < 0) {
      setFeedback({ kind: 'error', key: 'studio.feedback.ageRequired' })
      return
    }
    const contextOutcome = commit((current) => ({
      type: 'setGuidanceContext',
      expectedRevision: current.revision,
      assessmentId: current.id,
      ageYears: age,
      symptomatic: triState(draft.reviewSymptomatic),
      knownHighRisk: triState(draft.reviewKnownRisk),
    }))
    if (!contextOutcome.ok) return

    const assessed = contextOutcome.assessment
    const evaluated = evaluateFhs7(assessed)
    const navigated = evaluateGuidance({ assessment: assessed, fhs7: evaluated })
    const outcomes = recordRuns([
      {
        instrument: FHS7_INSTRUMENT,
        version: FHS7_VERSION,
        payload: asPayload(evaluated satisfies Fhs7Evaluation),
      },
      {
        instrument: guidanceInstrumentId(assessed.guidanceJurisdiction),
        version: GUIDANCE_CATALOG_VERSION,
        payload: asPayload(navigated),
      },
      {
        instrument: PLACEHOLDER_NAV_INSTRUMENT,
        version: '1.0.0',
        payload: {
          kind: 'independent-placeholder',
          note: 'No clinical meaning; proves independent recording on one confirmed snapshot.',
          observedAtRevision: assessed.revision,
        },
      },
    ])
    setFeedback({
      kind: outcomes.every((outcome) => outcome.ok) ? 'success' : 'error',
      key: outcomes.every((outcome) => outcome.ok)
        ? 'studio.feedback.reviewRecorded'
        : 'studio.feedback.reviewRefused',
    })
  }

  const openQuestions = [...new Set([...fhs.openQuestions, ...guidance.openQuestions])]

  return (
    <div className="review">
      <header className="review__header">
        <div>
          <p className="studio__eyebrow">{r('review.eyebrow')}</p>
          <h1>{r('review.title')}</h1>
          <p>{r('review.subtitle')}</p>
          <ul className="studio__badges">
            <li>{r('review.scope')}</li>
            <li>{r('review.aiDisabled')}</li>
            <li>{r('review.bcratUnavailable')}</li>
            <li>{r('review.notACalculation')}</li>
          </ul>
        </div>
        <div className="studio__header-actions">
          <button type="button" onClick={() => window.print()}>{r('review.print')}</button>
          <button type="button" onClick={onBack}>{r('review.back')}</button>
        </div>
      </header>
      <p className="studio__print-note">{r('review.printNote')}</p>
      <div
        className="studio-feedback"
        role="status"
        aria-live="polite"
        data-kind={feedback.kind}
      >
        <strong>{studioMessage(feedback.key)}</strong>
        {feedback.detail !== undefined ? (
          <span>{studioMessage('studio.feedback.detail')}: {feedback.detail}</span>
        ) : null}
      </div>

      <section className="review-card" aria-labelledby="review-context-title">
        <div className="studio-card__head">
          <div>
            <h2 id="review-context-title">{r('review.context.title')}</h2>
            <p>{r('review.context.body')}</p>
          </div>
        </div>
        <div className="review-context__grid">
          <label>
            {r('review.context.jurisdiction')}
            <select
              value={assessment.guidanceJurisdiction}
              onChange={(event) => selectJurisdiction(event.target.value)}
            >
              {(['BR', 'US', 'UNSPECIFIED'] as const).map((value) => (
                <option key={value} value={value}>{r(jurisdictionKey(value))}</option>
              ))}
            </select>
          </label>
          <label>
            {r('review.context.age')}
            <input
              inputMode="numeric"
              value={draft.reviewAge}
              onChange={(event) => updateDraft({ reviewAge: event.target.value })}
            />
          </label>
          <label>
            {r('review.context.symptoms')}
            <select
              value={draft.reviewSymptomatic}
              onChange={(event) =>
                updateDraft({
                  reviewSymptomatic: event.target.value as StudioDraft['reviewSymptomatic'],
                })
              }
            >
              {(['yes', 'no', 'unknown'] as const).map((value) => (
                <option key={value} value={value}>{r(`review.context.${value}` as ReviewMessageKey)}</option>
              ))}
            </select>
          </label>
          <label>
            {r('review.context.highRisk')}
            <select
              value={draft.reviewKnownRisk}
              onChange={(event) =>
                updateDraft({
                  reviewKnownRisk: event.target.value as StudioDraft['reviewKnownRisk'],
                })
              }
            >
              {(['yes', 'no', 'unknown'] as const).map((value) => (
                <option key={value} value={value}>{r(`review.context.${value}` as ReviewMessageKey)}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="review-context__actions">
          <button type="button" onClick={recordEvaluation}>
            {runs.some((run) => run.instrument === PLACEHOLDER_NAV_INSTRUMENT)
              ? r('review.context.recordAgain')
              : r('review.context.save')}
          </button>
          <small>{studioMessage('studio.revision')}: {assessment.revision}</small>
        </div>
      </section>

      <div className="review__grid">
        <section className="review-card" aria-labelledby="review-fhs-title">
          <div className="studio-card__head">
            <div>
              <h2 id="review-fhs-title">{r('review.fhs.title')}</h2>
              <p>{r('review.fhs.body')}</p>
              <p><small>{r('review.fhs.source')}</small></p>
            </div>
            <span className="status-pill">{r(fhsOutcomeKey(fhs.outcome))}</span>
          </div>
          <p className="review__outcome-label">
            <strong>{r('review.fhs.outcome')}</strong> {r(fhsOutcomeKey(fhs.outcome))}
          </p>
          <div className="review-item-list">
            {fhs.items.map((item) => (
              <article className="review-item" key={item.id}>
                <header>
                  <strong>
                    <span className="review-item__id">{item.id}</span> {r(fhsItemKey(item.id))}
                  </strong>
                  <span className={`status-pill status-pill--${item.status}`}>
                    {r(fhsStatusKey(item.status))}
                  </span>
                </header>
                <p>{r(rationaleKey(item.rationaleCode))}</p>
                <h3>{r('review.evidence.title')}</h3>
                <EvidenceLinks evidence={item.evidence} t={r} onSelect={onSelectEvidence} />
              </article>
            ))}
          </div>
        </section>

        <div className="review__side">
          <section className="review-card" aria-labelledby="review-guidance-title">
            <div className="studio-card__head">
              <div>
                <h2 id="review-guidance-title">{r('review.guidance.title')}</h2>
                <p>{r('review.guidance.body')}</p>
              </div>
            </div>
            <p className="review__outcome-label">
              <strong>{r('review.guidance.outcome')}</strong> {r(guidancePathKey(guidance.path))}
            </p>
            <ul className="review-reasons">
              {guidance.reasonCodes.map((code) => (
                <li key={code}>{r(guidanceReasonKey(code))}</li>
              ))}
            </ul>
            {guidance.ageBand ? (
              <p>
                {r('review.guidance.ageBand')}: {guidance.ageBand.min}–{guidance.ageBand.max} ·{' '}
                {r(guidanceReasonKey(`screening.interval.${guidance.ageBand.intervalYears}years`))}
              </p>
            ) : null}
            <p>
              {r('review.guidance.rules')}:{' '}
              {guidance.ruleIds.length === 0 ? '—' : guidance.ruleIds.join(', ')}
            </p>
            {guidance.reviewRequired ? (
              <p className="review-warning">{r('review.guidance.reviewRequired')}</p>
            ) : null}
            <p className="review-warning">{r('review.guidance.reason.bcrat.unavailable')}</p>
          </section>

          <section className="review-card" id="review-coverage" aria-labelledby="review-coverage-title">
            <div className="studio-card__head">
              <div>
                <h2 id="review-coverage-title">{r('review.coverage.title')}</h2>
                <p>{r('review.coverage.note')}</p>
              </div>
            </div>
            <dl className="review-facts">
              <dt>{r('review.coverage.relatives')}</dt>
              <dd>{fhs.coverage.relativeCount}</dd>
              <dt>{r('review.coverage.firstDegree')}</dt>
              <dd>{fhs.coverage.firstDegreeCount}</dd>
              <dt>{r('review.coverage.branches')}</dt>
              <dd>{r(fhs.coverage.familyBranchesComplete ? 'review.coverage.yes' : 'review.coverage.no')}</dd>
            </dl>
          </section>

          <section className="review-card" aria-labelledby="review-sources-title">
            <div className="studio-card__head">
              <div>
                <h2 id="review-sources-title">{r('review.guidance.sources')}</h2>
                <p>{catalog?.authority ?? '—'} · {catalog?.version ?? '—'}</p>
              </div>
            </div>
            {catalog?.sources.map((source) => (
              <article className="review-source" key={source.id}>
                <header>
                  <strong>{source.title}</strong>
                  <span className={`status-pill status-pill--${source.status}`}>
                    {r(`review.guidance.source.${source.status}` as ReviewMessageKey)}
                  </span>
                </header>
                <dl className="review-facts">
                  <dt>{r('review.guidance.source.authority')}</dt>
                  <dd>{source.authority}</dd>
                  <dt>{r('review.guidance.source.published')}</dt>
                  <dd>{source.published}</dd>
                  <dt>{r('review.guidance.source.note')}</dt>
                  <dd>{source.note}</dd>
                </dl>
                <a href={source.url} target="_blank" rel="noreferrer noopener">
                  {r('review.guidance.source.open')}
                </a>
              </article>
            ))}
          </section>
        </div>
      </div>

      <section className="review-card" aria-labelledby="review-runs-title">
        <div className="studio-card__head">
          <div>
            <h2 id="review-runs-title">{r('review.runs.title')}</h2>
            <p>{r('review.runs.body')}</p>
          </div>
        </div>
        {runs.length === 0 ? <p>{r('review.runs.empty')}</p> : null}
        <ul className="review-runs">
          {runs.map((run) => {
            const freshness = runFreshness(run, assessment)
            return (
              <article className="review-run" key={run.id}>
                <header>
                  <strong>{run.instrument}</strong>
                  <span className={`status-pill status-pill--${freshness}`}>
                    {r(freshnessKey(freshness))}
                  </span>
                </header>
                <dl className="review-facts">
                  <dt>{r('review.runs.version')}</dt>
                  <dd>{run.version}</dd>
                  <dt>{r('review.runs.inputIdentity')}</dt>
                  <dd><code>{run.inputIdentity ?? 'legacy-unresolved'}</code></dd>
                </dl>
                {run.instrument === PLACEHOLDER_NAV_INSTRUMENT ? (
                  <p className="review-warning">{r('review.runs.placeholder')}</p>
                ) : null}
                {freshness === 'unavailable' ? (
                  <p className="review-warning">{r('review.runs.legacyNote')}</p>
                ) : null}
              </article>
            )
          })}
        </ul>
      </section>

      <section className="review-card" aria-labelledby="review-questions-title">
        <div className="studio-card__head">
          <div>
            <h2 id="review-questions-title">{r('review.questions.title')}</h2>
            <p>{r('review.questions.body')}</p>
          </div>
        </div>
        <ul className="review-questions">
          {openQuestions.map((code) => (
            <li key={code}><code>{code}</code></li>
          ))}
        </ul>
        <p className="review-warning">{r('review.questions.metadata')}: {r('review.questions.performance')}</p>
      </section>
    </div>
  )
}
