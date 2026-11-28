import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useLocale } from '../i18n/use-locale'
import { BrandMark } from './icons'
import { LanguageSwitcher } from './LanguageSwitcher'

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useLocale()

  return (
    <>
      <a className="skip-link" href="#main">
        {t('nav.skip')}
      </a>
      <header className="site-header">
        <div className="shell header-inner">
          <Link
            to="/"
            className="brand"
            aria-label={t('brand.homeLabel')}
            activeOptions={{ exact: true }}
          >
            <BrandMark className="brand__mark" />
            <span className="brand__wordmark">Vestal</span>
          </Link>

          <nav className="site-nav" aria-label={t('nav.label')}>
            <ul>
              <li>
                <Link
                  to="/"
                  activeOptions={{ exact: true }}
                  activeProps={{ 'aria-current': 'page' }}
                >
                  {t('nav.overview')}
                </Link>
              </li>
              <li>
                <Link
                  to="/experience"
                  activeProps={{ 'aria-current': 'page' }}
                >
                  {t('nav.patient')}
                </Link>
              </li>
              <li>
                <Link to="/clinician" activeProps={{ 'aria-current': 'page' }}>
                  {t('nav.clinician')}
                </Link>
              </li>
            </ul>
          </nav>

          <LanguageSwitcher />
        </div>
      </header>

      {children}

      <footer className="site-footer">
        <div className="shell footer-inner">
          <div className="footer-brand">
            <BrandMark className="footer-brand__mark" />
            <p className="footer-tagline">{t('footer.tagline')}</p>
          </div>
          <div className="footer-notes">
            <p>{t('footer.synthetic')}</p>
            <p>{t('footer.prototype')}</p>
          </div>
          <Link className="text-link footer-link" to="/" hash="method">
            {t('footer.methodology')}
          </Link>
        </div>
      </footer>
    </>
  )
}
