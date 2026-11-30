import { runJuryRequest } from './server/cases/jury-scope'
/**
 * Vestal Worker entry: the site perimeter runs before SSR, server routes and
 * static asset delivery. Wrangler's `assets.run_worker_first` plus the ASSETS
 * binding are required so assets cannot bypass this entry point while still
 * being served once the perimeter permits them.
 */

import start from '@tanstack/react-start/server-entry'
import { decidePerimeter } from './server/perimeter/decision'
import { readPerimeterConfig } from './server/perimeter/env'

export { CaseStore } from './server/cases/durable'

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const decision = await decidePerimeter(
      request,
      readPerimeterConfig(env),
      Math.floor(Date.now() / 1000),
    )
    if (decision.kind === 'respond') return decision.response

    // Static assets are read-only. The asset binding consumes the request body,
    // so it must not be called for writes: the API route would then see an empty
    // body and reject a valid JSON request.
    if (request.method === 'GET' || request.method === 'HEAD') {
      const assetResponse = await env.ASSETS.fetch(request)
      if (assetResponse.status !== 404) return assetResponse
    }
    if (env.VESTAL_ACCESS_MODE === 'public' && env.VESTAL_JURY_DEMO === 'enabled' && env.VESTAL_SESSION_KEY) {
      return runJuryRequest(request, env.VESTAL_SESSION_KEY, () => start.fetch(request))
    }
    return start.fetch(request)
  },
}
