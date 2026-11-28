import { Link, createFileRoute } from '@tanstack/react-router'
import { ExternalLink } from '../components/ExternalLink'
import { LineageMotif } from '../components/LineageMotif'
import { ScopeNotices } from '../components/ScopeNotices'
import { ArrowIcon } from '../components/icons'
import { getMessages, type MessageKey } from '../i18n/messages'
import type { RootContext } from '../i18n/request-locale'
import { useLocale } from '../i18n/use-locale'

export const Route = createFileRoute('/')({
  head: ({ match }) => {
    const messages = getMessages((match.context as RootContext).locale)
    return {
      meta: [
        { title: messages['meta.landingTitle'] },
        { name: 'description', content: messages['meta.landingDescription'] },
      ],
    }
  },
  component: LandingPage,
})

const flowSteps: ReadonlyArray<{
  title: MessageKey
  body: MessageKey
}> = [
  { title: 'flow.storyTitle', body: 'flow.storyBody' },
  { title: 'flow.graphTitle', body: 'flow.graphBody' },
  { title: 'flow.evidenceTitle', body: 'flow.evidenceBody' },
  { title: 'flow.assessmentTitle', body: 'flow.assessmentBody' },
  { title: 'flow.careTitle', body: 'flow.careBody' },
]

const instruments: ReadonlyArray<{
  name: MessageKey
  tag: MessageKey
  body: MessageKey
  note: MessageKey
}> = [
  {
    name: 'instruments.fhsName',
    tag: 'instruments.fhsTag',
    body: 'instruments.fhsBody',
    note: 'instruments.fhsNote',
  },
  {
    name: 'instruments.bcratName',
    tag: 'instruments.bcratTag',
    body: 'instruments.bcratBody',
    note: 'instruments.bcratNote',
  },
]

function LandingPage() {
  const { t } = useLocale()

  return (
    <main id="main">
      <section className="hero shell" aria-labelledby="landing-heading">
        <div className="hero__copy">
          <p className="eyebrow">{t('landing.eyebrow')}</p>
          <h1 id="landing-heading">{t('landing.title')}</h1>
          <p className="lede">{t('landing.subtitle')}</p>
          <div className="button-row">
            <Link to="/experience" className="button button--primary">
              {t('landing.primaryCta')}
              <ArrowIcon />
            </Link>
            <Link to="/clinician" className="button button--secondary">
              {t('landing.secondaryCta')}
              <ArrowIcon />
            </Link>
          </div>
          <p className="hero__note">{t('landing.heroNote')}</p>
        </div>

        <figure className="hero__figure">
          <LineageMotif />
          <figcaption>{t('landing.motifCaption')}</figcaption>
        </figure>
      </section>

      <div className="shell">
        <ScopeNotices />
      </div>

      <section className="section shell" id="flow" aria-labelledby="flow-heading">
        <header className="section-head">
          <p className="eyebrow">{t('landing.flowEyebrow')}</p>
          <h2 id="flow-heading">{t('landing.flowTitle')}</h2>
          <p>{t('landing.flowIntro')}</p>
        </header>
        <ol className="flow-list">
          {flowSteps.map((step, index) => (
            <li className="flow-step" key={step.title}>
              <span className="flow-step__number" aria-hidden="true">
                {String(index + 1).padStart(2, '0')}
              </span>
              <h3>{t(step.title)}</h3>
              <p>{t(step.body)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="section shell" aria-labelledby="instruments-heading">
        <header className="section-head">
          <p className="eyebrow">{t('landing.instrumentsEyebrow')}</p>
          <h2 id="instruments-heading">{t('landing.instrumentsTitle')}</h2>
          <p>{t('landing.instrumentsIntro')}</p>
        </header>
        <div className="instrument-grid">
          {instruments.map((instrument) => (
            <article className="instrument-card" key={instrument.name}>
              <p className="instrument-card__tag">{t(instrument.tag)}</p>
              <h3>{t(instrument.name)}</h3>
              <p>{t(instrument.body)}</p>
              <p className="instrument-card__note">{t(instrument.note)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section shell split" id="method" aria-labelledby="method-heading">
        <div className="callout callout--method">
          <p className="eyebrow">{t('landing.methodEyebrow')}</p>
          <h2 id="method-heading">{t('landing.methodTitle')}</h2>
          <p>{t('landing.methodBody')}</p>
          <ul className="link-list">
            <li>
              <ExternalLink href="https://doi.org/10.1186/1471-2407-9-283">
                {t('landing.methodFhsLink')}
              </ExternalLink>
            </li>
            <li>
              <ExternalLink href="https://www.cancer.gov/bcrisktool/">
                {t('landing.methodBcratLink')}
              </ExternalLink>
            </li>
          </ul>
        </div>
        <div className="callout callout--boundary">
          <p className="eyebrow">{t('landing.boundaryEyebrow')}</p>
          <h2>{t('landing.boundaryTitle')}</h2>
          <p>{t('landing.boundaryBody')}</p>
        </div>
      </section>
    </main>
  )
}
