/** Narrative-first entry: the patient's words are evidence, never invented facts. */

import { useLocale } from '../../i18n/use-locale'
import { asRevision, asSourceId, makeSource } from '../../domain/assessment'
import type { StudioState } from '../pedigree-studio/state'
import { journeyT } from './messages'

const STORY_PREFIX = 'src_wp14_story_'

export function StoryCanvas({ studio }: { studio: StudioState }) {
  const { locale } = useLocale()
  const t = journeyT(locale)
  const text = studio.draft.narrativeText
  const saved = Object.values(studio.assessment.sources).some(
    (source) => source.id.startsWith(STORY_PREFIX) && source.text === text.trim(),
  )

  const saveStory = (): void => {
    const story = text.trim()
    if (story.length === 0 || saved) return
    studio.commit((current) => ({
      type: 'recordSource',
      expectedRevision: current.revision,
      assessmentId: current.id,
      source: makeSource({
        id: asSourceId(`${STORY_PREFIX}${current.revision + 1}`),
        assessmentId: current.id,
        text: story,
        language: locale,
        revision: asRevision(current.revision + 1),
      }),
    }))
  }

  return (
    <section className="review-card journey-story" aria-labelledby="journey-story-title">
      <div className="studio-card__head">
        <div>
          <h2 id="journey-story-title">{t('journey.story.narrativeTitle')}</h2>
          <p>{t('journey.story.narrativeBody')}</p>
        </div>
      </div>
      <label className="journey-story__label">
        {t('journey.story.narrativeTitle')}
        <textarea
          rows={5}
          value={text}
          placeholder={t('journey.story.narrativePlaceholder')}
          onChange={(event) => studio.updateDraft({ narrativeText: event.target.value })}
        />
      </label>
      <div className="journey-health__actions">
        <button type="button" data-action="save-story" onClick={saveStory} disabled={text.trim().length === 0 || saved}>
          {saved ? t('journey.story.narrativeSaved') : t('journey.story.narrativeSave')}
        </button>
      </div>
      <p className="patient-note">{t('journey.story.noAi')}</p>
    </section>
  )
}
