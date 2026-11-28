import { createIsomorphicFn } from '@tanstack/react-start'
import {
  LOCALE_COOKIE,
  localeCookieValue,
  readCookieValue,
  resolveLocale,
  type Locale,
} from './locale'

export type RootContext = {
  locale: Locale
}

/**
 * The browser keeps a module-level override so a language change is applied
 * even when a browser refuses to persist the cookie. The cookie remains the
 * source of truth for the next reload.
 */
let clientLocaleOverride: Locale | null = null

export function persistLocale(locale: Locale): void {
  if (typeof document === 'undefined') {
    return
  }

  clientLocaleOverride = locale
  const secure = document.location.protocol === 'https:'
  document.cookie = localeCookieValue(locale, { secure })
}

/**
 * Resolves the interface locale from the request cookie during SSR and from
 * the document cookie during hydration. Both paths fall back to pt-BR.
 *
 * The server implementation is replaced by the Start compiler in the client
 * bundle, so the server-only import never reaches the browser.
 */
export const readRequestLocale = createIsomorphicFn()
  .server(async (): Promise<Locale> => {
    const { getCookie } = await import('@tanstack/react-start/server')
    return resolveLocale(getCookie(LOCALE_COOKIE))
  })
  .client((): Locale => {
    if (clientLocaleOverride) {
      return clientLocaleOverride
    }

    return resolveLocale(readCookieValue(document.cookie, LOCALE_COOKIE))
  })
