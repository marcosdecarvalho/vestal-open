import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  SUPPORTED_LOCALES,
  isLocale,
  localeCookieValue,
  readCookieValue,
  resolveLocale,
} from '../../src/i18n/locale'
import { enUS, getMessages, messages, ptBR } from '../../src/i18n/messages'

describe('locale resolution', () => {
  it('defaults to Brazilian Portuguese', () => {
    expect(DEFAULT_LOCALE).toBe('pt-BR')
    expect(SUPPORTED_LOCALES).toEqual(['pt-BR', 'en-US'])
  })

  it('accepts only exact supported locale tags', () => {
    expect(isLocale('pt-BR')).toBe(true)
    expect(isLocale('en-US')).toBe(true)
    expect(isLocale('pt_BR')).toBe(false)
    expect(isLocale('PT-br')).toBe(false)
    expect(isLocale('en')).toBe(false)
    expect(isLocale(null)).toBe(false)
    expect(isLocale(42)).toBe(false)
  })

  it('keeps supported values and falls back for anything else', () => {
    expect(resolveLocale('en-US')).toBe('en-US')
    expect(resolveLocale('pt-BR')).toBe('pt-BR')
    expect(resolveLocale('fr-FR')).toBe(DEFAULT_LOCALE)
    expect(resolveLocale('')).toBe(DEFAULT_LOCALE)
    expect(resolveLocale('   ')).toBe(DEFAULT_LOCALE)
    expect(resolveLocale(null)).toBe(DEFAULT_LOCALE)
    expect(resolveLocale(undefined)).toBe(DEFAULT_LOCALE)
  })
})

describe('locale cookie persistence', () => {
  it('reads the named cookie from a raw Cookie header', () => {
    expect(
      readCookieValue('theme=dark; vestal_locale=en-US; session=synthetic', LOCALE_COOKIE),
    ).toBe('en-US')
  })

  it('decodes a URL-encoded cookie value', () => {
    expect(readCookieValue('vestal_locale=en-US', LOCALE_COOKIE)).toBe('en-US')
    expect(readCookieValue('vestal_locale=en%2DUS', LOCALE_COOKIE)).toBe('en-US')
  })

  it('returns null for missing, malformed and empty cookies', () => {
    expect(readCookieValue(null, LOCALE_COOKIE)).toBeNull()
    expect(readCookieValue('', LOCALE_COOKIE)).toBeNull()
    expect(readCookieValue('theme=dark', LOCALE_COOKIE)).toBeNull()
    expect(readCookieValue('vestal_locale', LOCALE_COOKIE)).toBeNull()
    expect(readCookieValue('vestal_locale=', LOCALE_COOKIE)).toBe('')
  })

  it('keeps a malformed escape sequence as a fallback rather than throwing', () => {
    expect(readCookieValue('vestal_locale=%E0%A4%A', LOCALE_COOKIE)).toBe(
      '%E0%A4%A',
    )
  })

  it('serializes a first-party, year-long, SameSite=Lax cookie', () => {
    const cookie = localeCookieValue('en-US')

    expect(cookie).toContain(`${LOCALE_COOKIE}=en-US`)
    expect(cookie).toContain('Path=/')
    expect(cookie).toContain('Max-Age=31536000')
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).not.toContain('Secure')
  })

  it('adds Secure only for HTTPS', () => {
    expect(localeCookieValue('pt-BR', { secure: true })).toContain('; Secure')
    expect(localeCookieValue('pt-BR', { secure: false })).not.toContain(
      '; Secure',
    )
  })

  it('round-trips both supported locales through the cookie helpers', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const cookie = localeCookieValue(locale).split(';', 1)[0] ?? ''
      const header = `other=value; ${cookie}`
      expect(resolveLocale(readCookieValue(header, LOCALE_COOKIE))).toBe(locale)
    }
  })
})

describe('message dictionaries', () => {
  it('has matching key sets and no empty translations', () => {
    const portugueseKeys = Object.keys(ptBR)
    const englishKeys = Object.keys(enUS)

    expect(englishKeys.sort()).toEqual(portugueseKeys.sort())

    for (const locale of SUPPORTED_LOCALES) {
      const dictionary = getMessages(locale)
      for (const key of portugueseKeys) {
        const value = dictionary[key as keyof typeof dictionary]
        expect(value, `${locale}:${key}`).toBeTypeOf('string')
        expect(value.trim(), `${locale}:${key}`).not.toBe('')
      }
    }
  })

  it('returns the matching dictionary for each supported locale', () => {
    expect(getMessages('pt-BR')).toBe(messages['pt-BR'])
    expect(getMessages('en-US')).toBe(messages['en-US'])
  })
})
