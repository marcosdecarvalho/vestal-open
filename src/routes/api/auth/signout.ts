import { createFileRoute } from '@tanstack/react-router'
import { clearSessionCookie } from '../../../server/auth/session'

export const Route = createFileRoute('/api/auth/signout')({
  server: {
    handlers: {
      POST: async () =>
        new Response(null, {
          status: 204,
          headers: { 'Set-Cookie': clearSessionCookie(), 'Cache-Control': 'no-store' },
        }),
    },
  },
})
