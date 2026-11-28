/**
 * Minimal local reference adapter with atomic compare-and-swap semantics.
 *
 * A future Postgres/Drizzle adapter MUST provide the same guarantees:
 *
 *  1. Conditional update in one statement or explicit transaction:
 *     `UPDATE assessments SET revision = revision + 1, ... WHERE id = $1
 *      AND revision = $2 RETURNING *`. A zero-row result means STALE_REVISION.
 *  2. The audit row, fact/person/relationship/event writes, derived-run
 *     records and derived invalidation state commit in that SAME transaction;
 *     a rejected command writes nothing (no partial state, no orphan audit).
 *  3. Row-level lock or SERIALIZABLE isolation for the assessed row so two
 *     concurrent writers with the same expected revision cannot both succeed.
 *  4. Schema constraints mirroring the domain: unique proband per assessment,
 *     foreign keys including assessment_id on every child row, self-link and
 *     duplicate-edge uniqueness, and a unique (event_id, assessment_id)
 *     idempotency key.
 *  5. Idempotency: a repeated trusted event id returns the prior result rather
 *     than applying twice.
 *
 * This in-memory adapter serializes read-check-write in a mutex so the local
 * behavior matches that contract exactly. It is synthetic and non-durable.
 */

import { applyCommand } from './commands'
import type {
  Assessment,
  AssessmentCommand,
  AssessmentId,
  CommandContext,
  CommandOutcome,
} from './types'

/** Serialize critical sections so concurrent submits cannot interleave. */
class Mutex {
  private tail: Promise<void> = Promise.resolve()

  async runExclusive<T>(work: () => T | Promise<T>): Promise<T> {
    const previous = this.tail
    let release!: () => void
    this.tail = new Promise<void>((resolve) => {
      release = resolve
    })
    await previous
    try {
      return await work()
    } finally {
      release()
    }
  }
}

export interface AssessmentAdapter {
  load(id: AssessmentId): Promise<Assessment | undefined>
  submit(command: AssessmentCommand, context: CommandContext): Promise<CommandOutcome>
}

export class LocalSyntheticAssessmentAdapter implements AssessmentAdapter {
  private readonly store = new Map<string, Assessment>()
  private readonly mutex = new Mutex()

  constructor(seed: readonly Assessment[] = []) {
    for (const assessment of seed) this.store.set(assessment.id, assessment)
  }

  async load(id: AssessmentId): Promise<Assessment | undefined> {
    return this.store.get(id)
  }

  /**
   * Atomic CAS: the expected-revision check and the write happen inside one
   * serialized critical section. Losing writers receive STALE_REVISION.
   */
  async submit(command: AssessmentCommand, context: CommandContext): Promise<CommandOutcome> {
    return this.mutex.runExclusive(() => {
      const current = this.store.get(command.assessmentId)
      const outcome = applyCommand(current, command, context)
      if (outcome.ok) {
        // Aggregate, audit trail and derived invalidation state are one value,
        // written together. A rejected outcome writes nothing at all.
        this.store.set(outcome.assessment.id, outcome.assessment)
      }
      return outcome
    })
  }

  /** Test/diagnostic view of the committed state. */
  snapshot(id: AssessmentId): Assessment | undefined {
    return this.store.get(id)
  }

  get size(): number {
    return this.store.size
  }
}
