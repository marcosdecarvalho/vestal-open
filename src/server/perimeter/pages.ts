/** Minimal server-rendered perimeter pages. No app assets or client scripts. */

import { readCookieValue, resolveLocale } from '../../i18n/locale'
import type { InterfaceLocale } from '../../domain/assessment'

const SAFE_NEXT_PREFIX = /^\/(?![\/\\])[^\r\n\\]*$/

/**
 * Only same-origin absolute paths may be used as a post-gate destination.
 * Backslashes are rejected because browsers may normalize them to slashes,
 * turning `/\/host` into a protocol-relative URL.
 */
export function safeNext(value: string | undefined): string {
  if (value === undefined || !SAFE_NEXT_PREFIX.test(value) || /%5c/i.test(value)) return '/'
  return value
}

export function localeFromCookie(cookieHeader: string | null): InterfaceLocale {
  return resolveLocale(readCookieValue(cookieHeader ?? '', 'vestal_locale'))
}

const COPY = {
  'pt-BR': {
    title: 'Acesso ao Vestal',
    heading: 'Acesso restrito',
    body: 'Demonstração sintética. Informe o código de acesso fornecido pelo operador.',
    label: 'Código de acesso',
    submit: 'Entrar',
    error: 'Código inválido ou expirado.',
  },
  'en-US': {
    title: 'Vestal access',
    heading: 'Restricted access',
    body: 'Synthetic demonstration. Enter the access code supplied by the operator.',
    label: 'Access code',
    submit: 'Continue',
    error: 'Invalid or expired code.',
  },
} as const

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const PAGE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"

export function codeEntryPage(locale: InterfaceLocale, next: string, invalid: boolean): Response {
  const text = COPY[locale]
  const notice =
    locale === 'pt-BR'
      ? 'Ambiente de demonstração com dados sintéticos.'
      : 'Demonstration environment with synthetic data.'
  const html = `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(text.title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f5f7f6;color:#152b26}main{max-width:28rem;margin:10vh auto;padding:2rem;background:#fff;border:1px solid #cbd8d3;border-radius:12px}label{display:block;margin:1rem 0 .35rem}input{width:100%;box-sizing:border-box;padding:.6rem;border:1px solid #a99d8b;border-radius:8px;font:inherit}button{margin-top:1rem;padding:.65rem 1.2rem;border:0;border-radius:8px;background:#1f6b5a;color:#fffdf8;font:inherit;font-weight:650;cursor:pointer}button:hover{filter:brightness(1.08)}button:focus-visible{outline:3px solid #0b5cad;outline-offset:2px}.error{color:#8a2418}.notice{font-size:.875rem;opacity:.8;margin-top:1.5rem}</style>
</head>
<body>
<main>
<h1>${escapeHtml(text.heading)}</h1>
<p>${escapeHtml(text.body)}</p>
${invalid ? `<p class="error" role="alert">${escapeHtml(text.error)}</p>` : ''}
<form method="post" action="/gate/code">
<input type="hidden" name="next" value="${escapeHtml(safeNext(next))}">
<label for="code">${escapeHtml(text.label)}</label>
<input id="code" name="code" type="password" required autocomplete="off" maxlength="128">
<button type="submit">${escapeHtml(text.submit)}</button>
</form>
<p class="notice">${escapeHtml(notice)}</p>
</main>
</body>
</html>`
  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': PAGE_CSP,
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

/** Offline document navigation returns no application content at all. */
export function blankPage(): Response {
  return new Response(
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="robots" content="noindex"></head><body></body></html>',
    {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
      },
    },
  )
}

export function deniedResponse(): Response {
  return new Response(null, {
    status: 404,
    headers: { 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'" },
  })
}

export function forbiddenResponse(): Response {
  return new Response(null, {
    status: 403,
    headers: { 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'" },
  })
}
