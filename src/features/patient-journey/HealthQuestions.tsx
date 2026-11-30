/** Guided, once-only personal questions with explicit unknown values. */

import { useState } from 'react'
import { useLocale } from '../../i18n/use-locale'
import type { GuidanceJurisdiction } from '../../domain/assessment'
import type { StudioState } from '../pedigree-studio/state'
import { HEALTH_QUESTIONS, pendingHealthQuestions } from './health'
import { journeyT, type JourneyMessageKey } from './messages'

const jurisdictions: readonly GuidanceJurisdiction[] = ['UNSPECIFIED', 'BR', 'US']
const triStates = ['unknown', 'yes', 'no'] as const

const questionLabel: Record<(typeof HEALTH_QUESTIONS)[number], JourneyMessageKey> = {
  age: 'journey.family.age',
  jurisdiction: 'journey.family.jurisdiction',
  symptoms: 'journey.family.symptoms',
  highRisk: 'journey.family.highRisk',
}

export function HealthQuestions({ studio }: { studio: StudioState }) {
  const { locale } = useLocale()
  const t = journeyT(locale)
  const [error, setError] = useState<JourneyMessageKey | undefined>()
  const [saved, setSaved] = useState(false)
  const pending = pendingHealthQuestions(studio.assessment)

  const save = (): void => {
    setSaved(false)
    const ageText = studio.draft.reviewAge.trim()
    const ageYears = ageText.length === 0 ? undefined : Number(ageText)
    if (ageYears !== undefined && (!Number.isFinite(ageYears) || ageYears < 0)) {
      setError('journey.family.ageInvalid')
      return
    }
    setError(undefined)

    const context = studio.commit((current) => ({
      type: 'setGuidanceContext',
      expectedRevision: current.revision,
      assessmentId: current.id,
      ...(ageYears === undefined ? {} : { ageYears }),
      symptomatic: studio.draft.reviewSymptomatic === 'yes'
        ? true
        : studio.draft.reviewSymptomatic === 'no'
          ? false
          : 'unknown',
      knownHighRisk: studio.draft.reviewKnownRisk === 'yes'
        ? true
        : studio.draft.reviewKnownRisk === 'no'
          ? false
          : 'unknown',
      note: ageYears === undefined ? 'Age explicitly left unknown in the guided journey' : undefined,
    }))
    // Jurisdiction is a separate context write in its own select handler; an
    // explicit UNSPECIFIED is allowed here and is reported as unknown later.
    setSaved(context.ok)
  }

  return (
    <section className="review-card journey-health" aria-labelledby="journey-health-title">
      <div className="studio-card__head">
        <div>
          <h2 id="journey-health-title">{t('journey.family.healthTitle')}</h2>
          <p>{t('journey.family.askedOnce')}</p>
        </div>
      </div>
      <div className="journey-health__grid">
        {pending.includes('age') ? (
          <label>
            {t('journey.family.age')}
            <input
              inputMode="numeric"
              value={studio.draft.reviewAge}
              onChange={(event) => studio.updateDraft({ reviewAge: event.target.value })}
            />
          </label>
        ) : null}
        {pending.includes('jurisdiction') ? (
          <label>
            {t('journey.family.jurisdiction')}
            <select
              id="journey-jurisdiction"
              value={studio.assessment.guidanceJurisdiction}
              onChange={(event) => {
                const jurisdiction = jurisdictions.find((value) => value === event.target.value)
                if (jurisdiction === undefined) return
                studio.commit((current) => ({
                  type: 'setAssessmentContext',
                  expectedRevision: current.revision,
                  assessmentId: current.id,
                  guidanceJurisdiction: jurisdiction,
                }))
              }}
            >
              <option value="UNSPECIFIED">{t('journey.family.unknown')}</option>
              <option value="BR">BR</option>
              <option value="US">US</option>
            </select>
          </label>
        ) : null}
        {pending.includes('symptoms') ? (
          <label>
            {t(questionLabel.symptoms)}
            <select
              value={studio.draft.reviewSymptomatic}
              onChange={(event) =>
                studio.updateDraft({
                  reviewSymptomatic: event.target.value as (typeof triStates)[number],
                })
              }
            >
              {triStates.map((value) => (
                <option key={value} value={value}>
                  {t(`journey.family.${value}` as JourneyMessageKey)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {pending.includes('highRisk') ? (
          <label>
            {t(questionLabel.highRisk)}
            <select
              value={studio.draft.reviewKnownRisk}
              onChange={(event) =>
                studio.updateDraft({
                  reviewKnownRisk: event.target.value as (typeof triStates)[number],
                })
              }
            >
              {triStates.map((value) => (
                <option key={value} value={value}>
                  {t(`journey.family.${value}` as JourneyMessageKey)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <details className="journey-health__why">
        <summary>{t('journey.family.whyTitle')}</summary>
        <p>{t('journey.family.whyBody')}</p>
        <p>{t('journey.family.unknownTitle')}: {t('journey.family.unknownBody')}</p>
      </details>
      <div className="journey-health__actions">
        <button type="button" data-action="save-answers" onClick={save}>{t('journey.family.saveAnswers')}</button>
        {error !== undefined ? <p role="alert">{t(error)}</p> : null}
        {saved ? <p role="status">{t('journey.family.answersSaved')}</p> : null}
      </div>
    </section>
  )
}
