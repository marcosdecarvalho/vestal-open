import type { ReactNode } from 'react'
import { useLocale } from '../i18n/use-locale'
import { ExternalLinkIcon } from './icons'

type ExternalLinkProps = {
  href: string
  children: ReactNode
  className?: string
}

export function ExternalLink({ href, children, className }: ExternalLinkProps) {
  const { t } = useLocale()

  return (
    <a
      className={className ? `text-link ${className}` : 'text-link'}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
      <ExternalLinkIcon className="text-link__icon" />
      <span className="visually-hidden"> ({t('common.externalLink')})</span>
    </a>
  )
}
