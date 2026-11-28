/**
 * Locale primitives shared by the server and the browser.
 *
 * The interface locale is deliberately separate from guideline jurisdiction,
 * clinical facts and the BCRAT reference population. This module contains no
 * clinical state.
 */

export const SUPPORTED_LOCALES = ['pt-BR', 'en-US'] as const

export type Locale = (typeof SUPPORTED_LOCALES)[number]

export const DEFAULT_LOCALE: Locale = 'pt-BR'

export const LOCALE_COOKIE = 'vestal_locale'

const LOCALE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365

export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === 'string' &&
    (SUPPORTED_LOCALES as readonly string[]).includes(value)
  )
}

/**
 * Resolves any stored value to a supported locale. Unknown, empty or malformed
 * values fall back to Brazilian Portuguese rather than reaching the UI.
 */
export function resolveLocale(value: string | null | undefined): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE
}

/**
 * Reads one cookie from a raw `Cookie` header. The parser is intentionally
 * small and pure so it can be tested without a DOM or a running Worker.
 */
export function readCookieValue(
  cookieHeader: string | null | undefined,
  name: string,
): string | null {
  if (!cookieHeader) {
    return null
  }

  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=')
    if (separator === -1) {
      continue
    }

    const key = part.slice(0, separator).trim()
    if (key !== name) {
      continue
    }

    const rawValue = part.slice(separator + 1).trim()
    try {
      return decodeURIComponent(rawValue)
    } catch {
      return rawValue
    }
  }

  return null
}

/**
 * Serializes the persisted locale preference. `Secure` is added only on HTTPS
 * so the local Worker preview can exercise the same persistence path.
 */
export function localeCookieValue(
  locale: Locale,
  options: { secure?: boolean } = {},
): string {
  const secure = options.secure ? '; Secure' : ''
  return `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`
}
