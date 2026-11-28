import { useRouteContext, useRouter } from '@tanstack/react-router'
import type { Locale } from './locale'
import { getMessages, type MessageKey } from './messages'
import { persistLocale, type RootContext } from './request-locale'

export function useLocale() {
  const router = useRouter()
  const { locale } = useRouteContext({ from: '__root__' }) as RootContext
  const messages = getMessages(locale)

  const t = (key: MessageKey): string => messages[key]

  const setLocale = (next: Locale): void => {
    if (next === locale) {
      return
    }

    persistLocale(next)
    document.documentElement.lang = next
    void router.invalidate()
  }

  return { locale, messages, t, setLocale }
}
