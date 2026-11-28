/** Presentation rows that keep confirmed events effective and proposals visibly provisional. */

import type { CancerEvent, EffectiveCancerEvent } from '../../domain/assessment'
import type { ReadModel } from '../../domain/assessment'

export interface EventListRow {
  readonly event: CancerEvent | EffectiveCancerEvent
  readonly effective: boolean
}

/**
 * Confirmed events come only from the canonical read model, so their age and
 * other fields reflect the active evidence chain. Unconfirmed events remain
 * visible but are flagged as provisional and never presented as confirmed data.
 */
export function eventListRows(
  assessment: { readonly cancerEvents: Readonly<Record<string, CancerEvent>> },
  model: ReadModel,
): readonly EventListRow[] {
  const effectiveIds = new Set(model.cancerEvents.map((event) => event.id))
  return [
    ...model.cancerEvents.map((event) => ({ event, effective: true as const })),
    ...Object.values(assessment.cancerEvents)
      .filter((event) => !effectiveIds.has(event.id))
      .map((event) => ({ event, effective: false as const })),
  ]
}
