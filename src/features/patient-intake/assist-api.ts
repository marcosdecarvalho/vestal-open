/** Browser client for the fixture-only family assistance capability. */

import type { Locale } from '../../i18n/locale'
import type {
  IntakeAssistResult,
  IntakeAssistMode,
} from '../../server/ai/intake-proposals'

export interface FamilyAssistRequest {
  readonly assessmentId: string
  readonly probandId: string
  readonly locale: Locale
  readonly story: string
  readonly proposalKey: string
  readonly mode: IntakeAssistMode
}

export async function requestFamilyAssist(
  input: FamilyAssistRequest,
): Promise<{ readonly ok: true; readonly data: IntakeAssistResult } | { readonly ok: false; readonly code: string }> {
  try {
    const response = await fetch('/api/family-assist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
    const body = (await response.json()) as IntakeAssistResult & { code?: string }
    if (!response.ok) return { ok: false, code: body.code ?? `HTTP_${response.status}` }
    return { ok: true, data: body }
  } catch {
    return { ok: false, code: 'ASSIST_UNAVAILABLE' }
  }
}
