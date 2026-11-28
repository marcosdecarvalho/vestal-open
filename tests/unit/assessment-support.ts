/** Shared helpers for the canonical assessment contract tests. */

import { applyCommand, fixtureTimestamp, makeContext } from '../../src/domain/assessment'
import type { Assessment, AssessmentCommand, CommandOutcome } from '../../src/domain/assessment'

let eventCounter = 0

export function attempt(
  base: Assessment | undefined,
  command: AssessmentCommand,
  eventId = `test-event-${++eventCounter}`,
  context = makeContext(undefined, eventId, fixtureTimestamp(77)),
): CommandOutcome {
  return applyCommand(base, command, context)
}

export function expectOk(outcome: CommandOutcome): Assessment {
  if (!outcome.ok) throw new Error(`Expected success, got ${JSON.stringify(outcome.error)}`)
  return outcome.assessment
}

export function errorCode(outcome: CommandOutcome): string | undefined {
  return outcome.ok ? undefined : outcome.error.code
}

export function issueCodes(outcome: CommandOutcome): string[] {
  if (outcome.ok || outcome.error.code !== 'INVALID') return []
  return outcome.error.issues.map((issue) => issue.code)
}
