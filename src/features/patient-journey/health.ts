/** Which health questions are still worth asking for one confirmed snapshot. */

import { FACT_CONCEPTS, buildReadModel } from '../../domain/assessment'
import type { Assessment } from '../../domain/assessment'

export const HEALTH_QUESTIONS = ['age', 'jurisdiction', 'symptoms', 'highRisk'] as const
export type HealthQuestion = (typeof HEALTH_QUESTIONS)[number]

/**
 * Age and jurisdiction always shape the accepted FHS-7/guidance outputs.
 * A personal fact already confirmed in the canonical aggregate is never asked
 * again; an unknown stays explicitly unknown and is not recoded to "no".
 */
export function pendingHealthQuestions(assessment: Assessment): readonly HealthQuestion[] {
  const concepts = new Set(
    buildReadModel(assessment).facts.map((fact) => fact.concept),
  )
  const pending: HealthQuestion[] = ['age', 'jurisdiction']
  if (!concepts.has(FACT_CONCEPTS.HISTORY_SYMPTOMS)) pending.push('symptoms')
  if (!concepts.has(FACT_CONCEPTS.HISTORY_KNOWN_VARIANT)) pending.push('highRisk')
  return pending
}
