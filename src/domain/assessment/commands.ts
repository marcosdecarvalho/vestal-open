/**
 * Revision-safe application command boundary.
 *
 * `applyCommand` is a pure state transition: it never mutates its input and
 * returns either a wholly new aggregate or a typed error. Every successful
 * command requires the current revision, advances it by exactly one, and
 * appends an audit event in the same returned value. Callers must persist the
 * returned aggregate atomically; `adapter.ts` demonstrates the local CAS.
 */

import { auditEventId, INITIAL_REVISION, nextRevision } from './ids'
import { confirmedInputIdentity, LEGACY_INPUT_IDENTITY } from './input-identity'
import { validateAssessment } from './invariants'
import type {
  Assessment,
  AssessmentCommand,
  AuditEvent,
  CancerEvent,
  CommandContext,
  CommandError,
  CommandOutcome,
  DomainIssue,
  FamilyRelationship,
  Person,
  Revision,
  SourceAssertion,
  SourceStatement,
} from './types'

const ok = (assessment: Assessment, confirmedDataChanged: boolean): CommandOutcome => ({
  ok: true,
  assessment,
  confirmedDataChanged,
})

const fail = (error: CommandError): CommandOutcome => ({ ok: false, error })

const invalid = (issues: readonly DomainIssue[]): CommandOutcome =>
  fail({ code: 'INVALID', issues })

const duplicateId = <T extends { readonly id: string }>(items: readonly T[]): string | undefined => {
  const seen = new Set<string>()
  for (const item of items) {
    if (seen.has(item.id)) return item.id
    seen.add(item.id)
  }
  return undefined
}

const summaryOf = (command: AssessmentCommand, expected: Revision, resulting: Revision): string =>
  `${command.type}:${expected}->${resulting}`

function makeAudit(
  assessmentId: Assessment['id'],
  command: AssessmentCommand,
  context: CommandContext,
  expected: Revision,
  resulting: Revision,
  targetId?: string,
): AuditEvent {
  return {
    id: auditEventId(context.eventId),
    assessmentId,
    eventId: context.eventId,
    actor: context.actor,
    commandType: command.type,
    ...(targetId ? { targetId } : {}),
    expectedRevision: expected,
    resultingRevision: resulting,
    timestamp: context.timestamp,
    summary: summaryOf(command, expected, resulting),
  }
}

function isAuthorized(
  actor: CommandContext['actor'],
  ownerId: Assessment['ownerId'],
): boolean {
  if (actor.actorId === ownerId) return true
  // Trusted service roles are supplied by the server, never by the client.
  return actor.role === 'physician' || actor.role === 'synthetic'
}

function confirmationTierFor(context: CommandContext): 'synthetic' | 'user' | 'physician' {
  if (context.actor.role === 'physician') return 'physician'
  if (context.actor.role === 'synthetic') return 'synthetic'
  return 'user'
}

type Changes = Omit<Assessment, 'revision' | 'updatedAt' | 'audit' | 'id' | 'createdAt' | 'ownerId'>
type MutableChanges = { -readonly [K in keyof Changes]: Changes[K] }

function commit(
  current: Assessment,
  command: AssessmentCommand,
  context: CommandContext,
  changes: Partial<Changes>,
  targetId: string | undefined,
  confirmedDataChanged: boolean,
): CommandOutcome {
  const resulting = nextRevision(current.revision)
  const candidate: Assessment = {
    ...current,
    ...changes,
    revision: resulting,
    updatedAt: context.timestamp,
    audit: [
      ...current.audit,
      makeAudit(current.id, command, context, current.revision, resulting, targetId),
    ],
  }
  const issues = validateAssessment(candidate)
  if (issues.length > 0) return invalid(issues)
  return ok(candidate, confirmedDataChanged)
}

/**
 * Apply one command to an optional current assessment.
 *
 * `current === undefined` is only valid for `createAssessment`. Any other
 * command against a missing aggregate returns NOT_FOUND. Nothing is written
 * to any external store by this function.
 */
export function applyCommand(
  current: Assessment | undefined,
  command: AssessmentCommand,
  context: CommandContext,
): CommandOutcome {
  if (current !== undefined && current.audit.some((a) => a.eventId === context.eventId)) {
    return fail({ code: 'CONFLICT', message: `Command ${context.eventId} already applied` })
  }

  if (command.type === 'createAssessment') {
    if (current !== undefined) {
      return fail({ code: 'CONFLICT', message: 'Assessment already exists' })
    }
    if (command.expectedRevision !== INITIAL_REVISION) {
      return invalid([
        { code: 'INVALID_REVISION', message: 'Creation requires the initial revision' },
      ])
    }
    if (!isAuthorized(context.actor, command.ownerId)) {
      return fail({ code: 'UNAUTHORIZED', message: 'Actor cannot create this assessment' })
    }
    const resulting = nextRevision(INITIAL_REVISION)
    const created: Assessment = {
      id: command.assessmentId,
      ownerId: command.ownerId,
      revision: resulting,
      createdAt: context.timestamp,
      updatedAt: context.timestamp,
      interfaceLocale: command.interfaceLocale,
      guidanceJurisdiction: command.guidanceJurisdiction,
      modelReferencePopulation: command.modelReferencePopulation,
      lifecycle: 'draft',
      persons: {},
      relationships: {},
      cancerEvents: {},
      assertions: {},
      sources: {},
      audit: [
        makeAudit(command.assessmentId, command, context, INITIAL_REVISION, resulting),
      ],
      derivedRuns: {},
    }
    const issues = validateAssessment(created)
    if (issues.length > 0) return invalid(issues)
    return ok(created, true)
  }

  if (current === undefined) {
    return fail({ code: 'NOT_FOUND', message: 'Assessment does not exist' })
  }
  if (command.assessmentId !== current.id) {
    return invalid([
      {
        code: 'CROSS_ASSESSMENT_REFERENCE',
        message: `Command targets assessment ${command.assessmentId}, not ${current.id}`,
      },
    ])
  }
  if (command.expectedRevision !== current.revision) {
    return fail({
      code: 'STALE_REVISION',
      message: `Expected revision ${command.expectedRevision}, found ${current.revision}`,
      expected: command.expectedRevision,
      actual: current.revision,
    })
  }
  if (!isAuthorized(context.actor, current.ownerId)) {
    return fail({ code: 'UNAUTHORIZED', message: 'Actor cannot modify this assessment' })
  }

  switch (command.type) {
    case 'recordSource': {
      if (command.source.assessmentId !== current.id) {
        return invalid([
          { code: 'CROSS_ASSESSMENT_REFERENCE', message: 'Source belongs to another assessment' },
        ])
      }
      if (current.sources[command.source.id] !== undefined) {
        return invalid([{ code: 'DUPLICATE_ENTITY', message: 'Source id already exists' }])
      }
      return commit(
        current,
        command,
        context,
        { sources: { ...current.sources, [command.source.id]: command.source } },
        command.source.id,
        false,
      )
    }

    case 'proposeFact': {
      const assertion = command.assertion
      if (assertion.assessmentId !== current.id) {
        return invalid([
          { code: 'CROSS_ASSESSMENT_REFERENCE', message: 'Assertion belongs to another assessment' },
        ])
      }
      if (current.assertions[assertion.id] !== undefined) {
        return invalid([{ code: 'DUPLICATE_ENTITY', message: 'Assertion id already exists' }])
      }
      if (assertion.status !== 'proposed') {
        return invalid([{ code: 'INVALID_STATUS', message: 'A new assertion must be proposed' }])
      }
      return commit(
        current,
        command,
        context,
        { assertions: { ...current.assertions, [assertion.id]: assertion } },
        assertion.id,
        false,
      )
    }

    case 'confirmFact': {
      const assertion = current.assertions[command.assertionId]
      if (assertion === undefined) {
        return invalid([{ code: 'UNKNOWN_ENTITY', message: 'Assertion does not exist' }])
      }
      if (assertion.status !== 'proposed') {
        return invalid([
          {
            code: 'INVALID_STATUS',
            message: 'Only an active proposed assertion can be confirmed',
          },
        ])
      }
      if (assertion.ambiguity !== 'none') {
        return invalid([
          {
            code: 'AMBIGUOUS_REPORT',
            message: 'An ambiguous extraction needs clarification or correction first',
          },
        ])
      }
      const confirmed = {
        ...assertion,
        status: 'confirmed' as const,
        actorId: context.actor.actorId,
        recordedAt: context.timestamp,
        confirmationTier: confirmationTierFor(context),
        revision: nextRevision(current.revision),
      }
      return commit(
        current,
        command,
        context,
        { assertions: { ...current.assertions, [confirmed.id]: confirmed } },
        assertion.id,
        true,
      )
    }

    case 'rejectFact': {
      const assertion = current.assertions[command.assertionId]
      if (assertion === undefined) {
        return invalid([{ code: 'UNKNOWN_ENTITY', message: 'Assertion does not exist' }])
      }
      if (assertion.status !== 'proposed' && assertion.status !== 'contradicted') {
        return invalid([
          {
            code: 'INVALID_STATUS',
            message: 'Only an active proposal or contradiction can be rejected',
          },
        ])
      }
      const rejected = { ...assertion, status: 'rejected' as const }
      return commit(
        current,
        command,
        context,
        { assertions: { ...current.assertions, [rejected.id]: rejected } },
        assertion.id,
        false,
      )
    }

    case 'correctFact': {
      const previous = current.assertions[command.supersedes]
      const correction = command.correction
      if (previous === undefined) {
        return invalid([{ code: 'UNKNOWN_ENTITY', message: 'Superseded assertion does not exist' }])
      }
      if (previous.status !== 'confirmed') {
        return invalid([{ code: 'INVALID_STATUS', message: 'Only a confirmed fact can be corrected' }])
      }
      if (correction.assessmentId !== current.id) {
        return invalid([
          { code: 'CROSS_ASSESSMENT_REFERENCE', message: 'Correction belongs to another assessment' },
        ])
      }
      if (current.assertions[correction.id] !== undefined) {
        return invalid([{ code: 'DUPLICATE_ENTITY', message: 'Assertion id already exists' }])
      }
      if (
        correction.subjectId !== previous.subjectId ||
        correction.concept !== previous.concept
      ) {
        return invalid([
          { code: 'INVALID_STATUS', message: 'Correction must address the same subject and concept' },
        ])
      }
      if (correction.status !== 'confirmed' || correction.ambiguity !== 'none') {
        return invalid([
          { code: 'AMBIGUOUS_REPORT', message: 'Correction must be confirmed and unambiguous' },
        ])
      }
      const resulting = nextRevision(current.revision)
      const superseded = { ...previous, status: 'superseded' as const }
      const attributed: typeof correction = {
        ...correction,
        status: 'confirmed',
        supersedes: previous.id,
        actorId: context.actor.actorId,
        recordedAt: context.timestamp,
        confirmationTier: confirmationTierFor(context),
        revision: resulting,
      }
      return commit(
        current,
        command,
        context,
        {
          assertions: {
            ...current.assertions,
            [superseded.id]: superseded,
            [attributed.id]: attributed,
          },
        },
        previous.id,
        true,
      )
    }

    case 'addPerson': {
      const person = command.person
      if (person.assessmentId !== current.id) {
        return invalid([{ code: 'CROSS_ASSESSMENT_REFERENCE', message: 'Person belongs to another assessment' }])
      }
      if (current.persons[person.id] !== undefined) {
        return invalid([{ code: 'DUPLICATE_ENTITY', message: 'Person id already exists' }])
      }
      const isFirst = Object.keys(current.persons).length === 0
      if (isFirst && !person.isProband) {
        return invalid([{ code: 'NO_PROBAND', message: 'The first person must be the proband' }])
      }
      const stamped = { ...person, createdAtRevision: nextRevision(current.revision) }
      return commit(
        current,
        command,
        context,
        { persons: { ...current.persons, [stamped.id]: stamped } },
        person.id,
        true,
      )
    }

    case 'addRelationship': {
      const relationship = command.relationship
      if (relationship.assessmentId !== current.id) {
        return invalid([
          { code: 'CROSS_ASSESSMENT_REFERENCE', message: 'Relationship belongs to another assessment' },
        ])
      }
      if (current.relationships[relationship.id] !== undefined) {
        return invalid([{ code: 'DUPLICATE_ENTITY', message: 'Relationship id already exists' }])
      }
      const stamped = { ...relationship, createdAtRevision: nextRevision(current.revision) }
      return commit(
        current,
        command,
        context,
        { relationships: { ...current.relationships, [stamped.id]: stamped } },
        relationship.id,
        true,
      )
    }

    case 'addCancerEvent': {
      const event = command.event
      if (event.assessmentId !== current.id) {
        return invalid([
          { code: 'CROSS_ASSESSMENT_REFERENCE', message: 'Cancer event belongs to another assessment' },
        ])
      }
      if (current.cancerEvents[event.id] !== undefined) {
        return invalid([{ code: 'DUPLICATE_ENTITY', message: 'Cancer event id already exists' }])
      }
      const stamped = { ...event, createdAtRevision: nextRevision(current.revision) }
      return commit(
        current,
        command,
        context,
        { cancerEvents: { ...current.cancerEvents, [stamped.id]: stamped } },
        event.id,
        true,
      )
    }

    case 'updatePerson': {
      const person = command.person
      const existing = current.persons[person.id]
      if (person.assessmentId !== current.id) {
        return invalid([{ code: 'CROSS_ASSESSMENT_REFERENCE', message: 'Person belongs to another assessment' }])
      }
      if (existing === undefined) {
        return invalid([{ code: 'UNKNOWN_ENTITY', message: 'Person does not exist' }])
      }
      const stamped: Person = { ...person, createdAtRevision: existing.createdAtRevision }
      return commit(
        current,
        command,
        context,
        { persons: { ...current.persons, [stamped.id]: stamped } },
        stamped.id,
        true,
      )
    }

    case 'updateRelationship': {
      const relationship = command.relationship
      const existing = current.relationships[relationship.id]
      if (relationship.assessmentId !== current.id) {
        return invalid([
          { code: 'CROSS_ASSESSMENT_REFERENCE', message: 'Relationship belongs to another assessment' },
        ])
      }
      if (existing === undefined) {
        return invalid([{ code: 'UNKNOWN_ENTITY', message: 'Relationship does not exist' }])
      }
      if (
        relationship.fromPersonId !== existing.fromPersonId ||
        relationship.toPersonId !== existing.toPersonId
      ) {
        return invalid([
          {
            code: 'INVALID_EVIDENCE_REFERENCE',
            message: 'A relationship edit cannot replace its endpoints',
          },
        ])
      }
      const stamped: FamilyRelationship = {
        ...relationship,
        createdAtRevision: existing.createdAtRevision,
      }
      return commit(
        current,
        command,
        context,
        { relationships: { ...current.relationships, [stamped.id]: stamped } },
        stamped.id,
        true,
      )
    }

    case 'updateCancerEvent': {
      const event = command.event
      const existing = current.cancerEvents[event.id]
      if (event.assessmentId !== current.id) {
        return invalid([
          { code: 'CROSS_ASSESSMENT_REFERENCE', message: 'Cancer event belongs to another assessment' },
        ])
      }
      if (existing === undefined) {
        return invalid([{ code: 'UNKNOWN_ENTITY', message: 'Cancer event does not exist' }])
      }
      if (event.personId !== existing.personId) {
        return invalid([
          {
            code: 'INVALID_EVIDENCE_REFERENCE',
            message: 'A cancer event edit cannot replace its subject',
          },
        ])
      }
      const stamped: CancerEvent = { ...event, createdAtRevision: existing.createdAtRevision }
      return commit(
        current,
        command,
        context,
        { cancerEvents: { ...current.cancerEvents, [stamped.id]: stamped } },
        stamped.id,
        true,
      )
    }

    case 'addRelative': {
      const person = command.person
      const relationship = command.relationship
      if (person.assessmentId !== current.id || relationship.assessmentId !== current.id) {
        return invalid([
          { code: 'CROSS_ASSESSMENT_REFERENCE', message: 'Relative belongs to another assessment' },
        ])
      }
      if (
        current.persons[person.id] !== undefined ||
        current.relationships[relationship.id] !== undefined
      ) {
        return invalid([{ code: 'DUPLICATE_ENTITY', message: 'Relative id already exists' }])
      }
      if (person.isProband) {
        return invalid([{ code: 'MULTIPLE_PROBANDS', message: 'A new relative cannot be the proband' }])
      }
      if (
        relationship.fromPersonId !== person.id &&
        relationship.toPersonId !== person.id
      ) {
        return invalid([
          {
            code: 'INVALID_EVIDENCE_REFERENCE',
            message: 'The new edge must connect the new relative',
          },
        ])
      }
      const resulting = nextRevision(current.revision)
      const stampedPerson: Person = { ...person, createdAtRevision: resulting }
      const stampedRelationship: FamilyRelationship = {
        ...relationship,
        createdAtRevision: resulting,
      }
      return commit(
        current,
        command,
        context,
        {
          persons: { ...current.persons, [stampedPerson.id]: stampedPerson },
          relationships: { ...current.relationships, [stampedRelationship.id]: stampedRelationship },
        },
        stampedPerson.id,
        true,
      )
    }

    case 'reviewProposal': {
      const sources = command.sources ?? []
      const assertions = command.assertions ?? []
      if (
        sources.some((source) => source.assessmentId !== current.id || current.sources[source.id] !== undefined) ||
        assertions.some(
          (assertion) =>
            assertion.assessmentId !== current.id || current.assertions[assertion.id] !== undefined,
        )
      ) {
        return invalid([
          { code: 'CROSS_ASSESSMENT_REFERENCE', message: 'Review evidence is not local and new' },
        ])
      }
      if (command.kind === 'assertion') {
        const existing = current.assertions[command.id]
        const assertion = command.entity as SourceAssertion
        if (
          existing === undefined ||
          existing.status !== 'proposed' ||
          assertion.assessmentId !== current.id
        ) {
          return invalid([
            { code: 'INVALID_STATUS', message: 'Only an active assertion proposal can be reviewed' },
          ])
        }
        const resulting = nextRevision(current.revision)
        const evidenceChanges = {
          sources: { ...current.sources, ...Object.fromEntries(sources.map((s) => [s.id, s])) },
          assertions: {
            ...current.assertions,
            ...Object.fromEntries(assertions.map((a) => [a.id, a])),
          },
        }
        if (command.decision === 'reject') {
          if (assertion.id !== existing.id) {
            return invalid([{ code: 'UNKNOWN_ENTITY', message: 'Assertion id cannot change' }])
          }
          return commit(
            current,
            command,
            context,
            {
              ...evidenceChanges,
              assertions: {
                ...evidenceChanges.assertions,
                [existing.id]: { ...existing, status: 'rejected' as const },
              },
            },
            existing.id,
            false,
          )
        }
        if (command.decision === 'confirm') {
          if (
            assertion.id !== existing.id ||
            existing.ambiguity !== 'none' ||
            assertion.subjectId !== existing.subjectId ||
            assertion.concept !== existing.concept ||
            assertion.ambiguity !== 'none'
          ) {
            return invalid([
              { code: 'AMBIGUOUS_REPORT', message: 'An unambiguous assertion is required' },
            ])
          }
          const confirmed: SourceAssertion = {
            ...assertion,
            status: 'confirmed',
            actorId: context.actor.actorId,
            recordedAt: context.timestamp,
            confirmationTier: confirmationTierFor(context),
            revision: resulting,
          }
          return commit(
            current,
            command,
            context,
            { ...evidenceChanges, assertions: { ...evidenceChanges.assertions, [confirmed.id]: confirmed } },
            existing.id,
            true,
          )
        }
        if (
          assertion.id === existing.id ||
          current.assertions[assertion.id] !== undefined ||
          assertion.subjectId !== existing.subjectId ||
          assertion.concept !== existing.concept ||
          assertion.status !== 'confirmed' ||
          assertion.ambiguity !== 'none'
        ) {
          return invalid([
            {
              code: 'AMBIGUOUS_REPORT',
              message: 'A correction must be a new confirmed, unambiguous assertion',
            },
          ])
        }
        const attributed: SourceAssertion = {
          ...assertion,
          supersedes: existing.id,
          status: 'confirmed',
          actorId: context.actor.actorId,
          recordedAt: context.timestamp,
          confirmationTier: confirmationTierFor(context),
          revision: resulting,
        }
        return commit(
          current,
          command,
          context,
          {
            ...evidenceChanges,
            assertions: {
              ...evidenceChanges.assertions,
              [existing.id]: { ...existing, status: 'superseded' as const },
              [attributed.id]: attributed,
            },
          },
          existing.id,
          true,
        )
      }

      if (command.decision === 'correct' && assertions.length === 0) {
        return invalid([
          {
            code: 'AMBIGUOUS_REPORT',
            message: 'A correction needs a recorded clarification or corrected assertion',
          },
        ])
      }

      const proposedStatus = (existing: { readonly status: string }): boolean =>
        existing.status === 'proposed'
      const linkedClarification = (
        clarification: readonly SourceAssertion[],
        entity: { readonly sourceAssertionIds: readonly string[] },
      ): boolean =>
        clarification.some((assertion) => entity.sourceAssertionIds.includes(assertion.id))
      const resolvedEntity = (
        existing: { readonly status: string; readonly ambiguity: string },
        replacement: { readonly status: string; readonly ambiguity: string },
      ): { status: 'confirmed' | 'rejected'; ambiguity: 'none' | string } => {
        if (!proposedStatus(existing)) {
          return { status: existing.status as 'rejected', ambiguity: replacement.ambiguity }
        }
        if (command.decision === 'reject') {
          return { status: 'rejected', ambiguity: replacement.ambiguity }
        }
        if (command.decision === 'correct') {
          return { status: 'confirmed', ambiguity: 'none' }
        }
        if (replacement.status !== 'confirmed' || replacement.ambiguity !== 'none') {
          return { status: existing.status as 'rejected', ambiguity: replacement.ambiguity }
        }
        return { status: 'confirmed', ambiguity: 'none' }
      }

      const evidenceChanges = {
        sources: { ...current.sources, ...Object.fromEntries(sources.map((s) => [s.id, s])) },
        assertions: {
          ...current.assertions,
          ...Object.fromEntries(assertions.map((a) => [a.id, a])),
        },
      }

      if (command.kind === 'person') {
        const existing = current.persons[command.id]
        const person = command.entity as Person
        if (existing === undefined || person.id !== command.id || person.assessmentId !== current.id) {
          return invalid([{ code: 'UNKNOWN_ENTITY', message: 'Proposed person does not exist' }])
        }
        if (person.isProband !== existing.isProband) {
          return invalid([{ code: 'MULTIPLE_PROBANDS', message: 'Proband identity cannot change' }])
        }
        const resolution = resolvedEntity(existing, person)
        if (resolution.status === existing.status) {
          return invalid([{ code: 'INVALID_STATUS', message: 'Proposal cannot be resolved as requested' }])
        }
        if (
          existing.ambiguity !== 'none' &&
          command.decision !== 'reject' &&
          !linkedClarification(assertions, person)
        ) {
          return invalid([
            { code: 'AMBIGUOUS_REPORT', message: 'An ambiguous person needs recorded clarification' },
          ])
        }
        const reviewed: Person = {
          ...person,
          status: resolution.status,
          ambiguity: resolution.ambiguity as Person['ambiguity'],
          createdAtRevision: existing.createdAtRevision,
        }
        return commit(
          current,
          command,
          context,
          { ...evidenceChanges, persons: { ...current.persons, [reviewed.id]: reviewed } },
          reviewed.id,
          resolution.status === 'confirmed',
        )
      }

      if (command.kind === 'relationship') {
        const existing = current.relationships[command.id]
        const relationship = command.entity as FamilyRelationship
        if (
          existing === undefined ||
          relationship.id !== command.id ||
          relationship.assessmentId !== current.id
        ) {
          return invalid([{ code: 'UNKNOWN_ENTITY', message: 'Proposed relationship does not exist' }])
        }
        if (
          relationship.fromPersonId !== existing.fromPersonId ||
          relationship.toPersonId !== existing.toPersonId
        ) {
          return invalid([
            { code: 'INVALID_EVIDENCE_REFERENCE', message: 'Relationship endpoints cannot change' },
          ])
        }
        const resolution = resolvedEntity(existing, relationship)
        if (resolution.status === existing.status) {
          return invalid([{ code: 'INVALID_STATUS', message: 'Proposal cannot be resolved as requested' }])
        }
        if (
          existing.ambiguity !== 'none' &&
          command.decision !== 'reject' &&
          !linkedClarification(assertions, relationship)
        ) {
          return invalid([
            {
              code: 'AMBIGUOUS_REPORT',
              message: 'An ambiguous relationship needs recorded clarification',
            },
          ])
        }
        const reviewed: FamilyRelationship = {
          ...relationship,
          status: resolution.status,
          ambiguity: resolution.ambiguity as FamilyRelationship['ambiguity'],
          createdAtRevision: existing.createdAtRevision,
        }
        return commit(
          current,
          command,
          context,
          {
            ...evidenceChanges,
            relationships: { ...current.relationships, [reviewed.id]: reviewed },
          },
          reviewed.id,
          resolution.status === 'confirmed',
        )
      }

      const existing = current.cancerEvents[command.id]
      const event = command.entity as CancerEvent
      if (existing === undefined || event.id !== command.id || event.assessmentId !== current.id) {
        return invalid([{ code: 'UNKNOWN_ENTITY', message: 'Proposed event does not exist' }])
      }
      if (event.personId !== existing.personId) {
        return invalid([
          { code: 'INVALID_EVIDENCE_REFERENCE', message: 'Event subject cannot change' },
        ])
      }
      const resolution = resolvedEntity(existing, event)
      if (resolution.status === existing.status) {
        return invalid([{ code: 'INVALID_STATUS', message: 'Proposal cannot be resolved as requested' }])
      }
      if (
        existing.ambiguity !== 'none' &&
        command.decision !== 'reject' &&
        !linkedClarification(assertions, event)
      ) {
        return invalid([
          { code: 'AMBIGUOUS_REPORT', message: 'An ambiguous event needs recorded clarification' },
        ])
      }
      const reviewed: CancerEvent = {
        ...event,
        status: resolution.status,
        ambiguity: resolution.ambiguity as CancerEvent['ambiguity'],
        createdAtRevision: existing.createdAtRevision,
      }
      return commit(
        current,
        command,
        context,
        { ...evidenceChanges, cancerEvents: { ...current.cancerEvents, [reviewed.id]: reviewed } },
        reviewed.id,
        resolution.status === 'confirmed',
      )
    }

    case 'applyProposalBatch': {
      const entities: readonly { readonly id: string; readonly assessmentId: Assessment['id'] }[] = [
        ...command.sources,
        ...command.persons,
        ...command.relationships,
        ...command.cancerEvents,
        ...command.assertions,
      ]
      if (entities.length === 0) {
        return invalid([{ code: 'INVALID_STATUS', message: 'Proposal batch is empty' }])
      }
      if (entities.some((entity) => entity.assessmentId !== current.id)) {
        return invalid([
          { code: 'CROSS_ASSESSMENT_REFERENCE', message: 'A proposal belongs to another assessment' },
        ])
      }
      const duplicate = duplicateId(entities)
      if (duplicate !== undefined) {
        return invalid([{ code: 'DUPLICATE_ENTITY', message: `Duplicate proposal id ${duplicate}` }])
      }
      if (
        command.persons.some((person) => person.isProband) ||
        command.persons.some((person) => person.status !== 'proposed') ||
        command.relationships.some((relationship) => relationship.status !== 'proposed') ||
        command.cancerEvents.some((event) => event.status !== 'proposed') ||
        command.assertions.some((assertion) => assertion.status !== 'proposed')
      ) {
        return invalid([
          {
            code: 'INVALID_STATUS',
            message: 'A proposal batch may only add non-proband proposed entities',
          },
        ])
      }
      if (
        command.sources.some((source) => current.sources[source.id] !== undefined) ||
        command.persons.some((person) => current.persons[person.id] !== undefined) ||
        command.relationships.some((relationship) => current.relationships[relationship.id] !== undefined) ||
        command.cancerEvents.some((event) => current.cancerEvents[event.id] !== undefined) ||
        command.assertions.some((assertion) => current.assertions[assertion.id] !== undefined)
      ) {
        return invalid([{ code: 'DUPLICATE_ENTITY', message: 'Proposal id already exists' }])
      }

      const byId = <T extends { readonly id: string }>(items: readonly T[]): Record<string, T> => {
        const result: Record<string, T> = {}
        for (const item of items) result[item.id] = item
        return result
      }
      const persons: readonly Person[] = command.persons.map((person) => ({
        ...person,
        createdAtRevision: nextRevision(current.revision),
      }))
      const relationships: readonly FamilyRelationship[] = command.relationships.map((relationship) => ({
        ...relationship,
        createdAtRevision: nextRevision(current.revision),
      }))
      const cancerEvents: readonly CancerEvent[] = command.cancerEvents.map((event) => ({
        ...event,
        createdAtRevision: nextRevision(current.revision),
      }))
      const assertions: readonly SourceAssertion[] = command.assertions

      return commit(
        current,
        command,
        context,
        {
          sources: { ...current.sources, ...byId<SourceStatement>(command.sources) },
          persons: { ...current.persons, ...byId(persons) },
          relationships: { ...current.relationships, ...byId(relationships) },
          cancerEvents: { ...current.cancerEvents, ...byId(cancerEvents) },
          assertions: { ...current.assertions, ...byId(assertions) },
        },
        command.label,
        false,
      )
    }

    case 'setGuidanceContext': {
      if (
        command.ageYears !== undefined &&
        (!Number.isFinite(command.ageYears) || command.ageYears < 0)
      ) {
        return invalid([
          { code: 'INVALID_AGE_BOUNDS', message: 'A confirmed age must be non-negative and finite' },
        ])
      }
      const previous = current.guidanceContext
      const changed =
        (command.ageYears !== undefined && command.ageYears !== previous?.ageYears) ||
        (command.symptomatic !== undefined && command.symptomatic !== previous?.symptomatic) ||
        (command.knownHighRisk !== undefined && command.knownHighRisk !== previous?.knownHighRisk)
      const next = {
        ...(command.ageYears !== undefined ? { ageYears: command.ageYears } : previous?.ageYears !== undefined ? { ageYears: previous.ageYears } : {}),
        ...(command.symptomatic !== undefined ? { symptomatic: command.symptomatic } : previous?.symptomatic !== undefined ? { symptomatic: previous.symptomatic } : {}),
        ...(command.knownHighRisk !== undefined ? { knownHighRisk: command.knownHighRisk } : previous?.knownHighRisk !== undefined ? { knownHighRisk: previous.knownHighRisk } : {}),
        recordedAt: context.timestamp,
        actorId: context.actor.actorId,
      }
      return commit(
        current,
        command,
        context,
        { guidanceContext: next },
        undefined,
        changed,
      )
    }

    case 'setAssessmentContext': {
      // Presentation locale, guidance jurisdiction and model population are
      // separate fields. None of them is a confirmed clinical input; derived
      // freshness is decided per instrument by input-identity.ts.
      const changes: Partial<MutableChanges> = {}
      if (command.interfaceLocale !== undefined) changes.interfaceLocale = command.interfaceLocale
      if (command.guidanceJurisdiction !== undefined) {
        changes.guidanceJurisdiction = command.guidanceJurisdiction
      }
      if (command.modelReferencePopulation !== undefined) {
        changes.modelReferencePopulation = command.modelReferencePopulation
      }
      return commit(current, command, context, changes, undefined, false)
    }

    case 'recordDerivedRun': {
      const run = command.run
      if (run.assessmentId !== current.id) {
        return invalid([
          { code: 'CROSS_ASSESSMENT_REFERENCE', message: 'Derived run belongs to another assessment' },
        ])
      }
      if (current.derivedRuns[run.id] !== undefined) {
        return invalid([{ code: 'DUPLICATE_ENTITY', message: 'Derived run id already exists' }])
      }

      // The storage revision identifies the write, not the facts evaluated.
      // A new-style run must name the identity observed when evaluation began
      // and must be recorded against that same confirmed-input snapshot.
      const currentIdentity = confirmedInputIdentity(current, run.instrument)
      const isLegacy = run.inputIdentity === undefined || run.inputIdentity === LEGACY_INPUT_IDENTITY
      if (!isLegacy) {
        if (command.expectedInputIdentity === undefined) {
          return invalid([
            {
              code: 'INPUT_IDENTITY_REQUIRED',
              message: 'A derived run must record the confirmed-input identity observed before evaluation',
            },
          ])
        }
        if (command.expectedInputIdentity !== currentIdentity || run.inputIdentity !== currentIdentity) {
          return fail({
            code: 'INPUT_CHANGED',
            message: 'Confirmed inputs changed after evaluation began; re-evaluate before recording',
          })
        }
      } else if (
        command.expectedInputIdentity !== undefined &&
        command.expectedInputIdentity !== currentIdentity
      ) {
        return fail({
          code: 'INPUT_CHANGED',
          message: 'Confirmed inputs changed after evaluation began; re-evaluate before recording',
        })
      }

      // Legacy records remain in the audit trail but cannot be presented as
      // current because their evaluated input identity is not establishable.
      const stored = {
        ...run,
        inputRevision: nextRevision(current.revision),
        ...(isLegacy
          ? {}
          : { inputIdentity: run.inputIdentity, evaluatedAtRevision: current.revision }),
      }
      return commit(
        current,
        command,
        context,
        { derivedRuns: { ...current.derivedRuns, [stored.id]: stored } },
        run.id,
        false,
      )
    }
  }
}
