import { useLocale } from '../i18n/use-locale'

export function ScopeNotices() {
  const { t } = useLocale()

  return (
    <aside className="scope-notices" aria-label={t('notice.regionLabel')}>
      <div className="scope-notice scope-notice--synthetic">
        <span className="scope-notice__marker" aria-hidden="true" />
        <div>
          <h2>{t('notice.syntheticTitle')}</h2>
          <p>{t('notice.syntheticBody')}</p>
        </div>
      </div>
      <div className="scope-notice scope-notice--prototype">
        <span className="scope-notice__marker" aria-hidden="true" />
        <div>
          <h2>{t('notice.prototypeTitle')}</h2>
          <p>{t('notice.prototypeBody')}</p>
        </div>
      </div>
      <div className="scope-notice scope-notice--results">
        <span className="scope-notice__marker" aria-hidden="true" />
        <div>
          <h2>{t('notice.resultsTitle')}</h2>
          <p>{t('notice.resultsBody')}</p>
        </div>
      </div>
    </aside>
  )
}
