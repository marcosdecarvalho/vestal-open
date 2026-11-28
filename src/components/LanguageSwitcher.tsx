import { useLocale } from '../i18n/use-locale'
import type { Locale } from '../i18n/locale'
import { GlobeIcon } from './icons'

const choices: ReadonlyArray<{
  locale: Locale
  labelKey: 'language.pt' | 'language.en'
  shortKey: 'language.ptShort' | 'language.enShort'
}> = [
  { locale: 'pt-BR', labelKey: 'language.pt', shortKey: 'language.ptShort' },
  { locale: 'en-US', labelKey: 'language.en', shortKey: 'language.enShort' },
]

export function LanguageSwitcher() {
  const { locale, t, setLocale } = useLocale()

  return (
    <div className="language-switcher" role="group" aria-label={t('language.label')}>
      <GlobeIcon className="language-switcher__icon" />
      {choices.map((choice) => {
        const selected = locale === choice.locale
        return (
          <button
            key={choice.locale}
            type="button"
            className="language-switcher__button"
            aria-label={t(choice.labelKey)}
            aria-pressed={selected}
            lang={choice.locale}
            onClick={() => setLocale(choice.locale)}
          >
            {t(choice.shortKey)}
          </button>
        )
      })}
    </div>
  )
}
