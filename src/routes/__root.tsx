import {
  HeadContent,
  Scripts,
  createRootRoute,
  useRouteContext,
} from '@tanstack/react-router'
import { useEffect, type ReactNode } from 'react'
import { AppShell } from '../components/AppShell'
import { readRequestLocale, type RootContext } from '../i18n/request-locale'
import appCss from '../styles.css?url'

/** Original inline SVG favicon; no external image asset is downloaded. */
const FAVICON_HREF =
  'data:image/svg+xml,' +
  '%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2032%2032%27%3E' +
  '%3Crect%20width=%2732%27%20height=%2732%27%20rx=%277%27%20fill=%27%231f6b5a%27/%3E' +
  '%3Cpath%20d=%27M16%207v6M9%2019v-6h14v6M9%2019v6M23%2019v6M9%2025h14%27%20' +
  'stroke=%27%23fffdf8%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20fill=%27none%27/%3E' +
  '%3C/svg%3E'

export const Route = createRootRoute({
  beforeLoad: async (): Promise<RootContext> => ({
    locale: await readRequestLocale(),
  }),
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Vestal' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', href: FAVICON_HREF, type: 'image/svg+xml' },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: ReactNode }) {
  const { locale } = useRouteContext({ from: '__root__' }) as RootContext

  // The server renders the language; hydration keeps it authoritative even when
  // a browser or client-side navigation bypasses the initial document.
  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  return (
    <html lang={locale}>
      <head>
        <HeadContent />
      </head>
      <body>
        <AppShell>{children}</AppShell>
        <Scripts />
      </body>
    </html>
  )
}
