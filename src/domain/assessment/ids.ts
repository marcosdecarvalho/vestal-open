/**
 * Branded identifier constructors for the assessment domain.
 *
 * These are deliberately simple, dependency-free casts. Branding gives
 * compile-time nominal safety (a PersonId cannot be passed where an
 * AssessmentId is expected) while the fixture and adapters supply stable,
 * human-readable string values. Runtime referential checks live in
 * `invariants.ts`; the brand is not a substitute for those checks.
 */

import type {
  ActorId,
  AssessmentId,
  AssertionId,
  AuditEventId,
  CancerEventId,
  ConfirmedInputIdentity,
  DerivedRunId,
  PersonId,
  RelationshipId,
  Revision,
  SourceId,
} from './types'

export const ASSESSMENT_PREFIX = 'asm'
export const PERSON_PREFIX = 'person'
export const RELATIONSHIP_PREFIX = 'rel'
export const CANCER_EVENT_PREFIX = 'ca'
export const ASSERTION_PREFIX = 'assert'
export const SOURCE_PREFIX = 'src'
export const AUDIT_PREFIX = 'audit'
export const DERIVED_RUN_PREFIX = 'run'
export const ACTOR_PREFIX = 'actor'

export const asAssessmentId = (value: string): AssessmentId => value as AssessmentId
export const asPersonId = (value: string): PersonId => value as PersonId
export const asRelationshipId = (value: string): RelationshipId => value as RelationshipId
export const asCancerEventId = (value: string): CancerEventId => value as CancerEventId
export const asAssertionId = (value: string): AssertionId => value as AssertionId
export const asSourceId = (value: string): SourceId => value as SourceId
export const asAuditEventId = (value: string): AuditEventId => value as AuditEventId
export const asDerivedRunId = (value: string): DerivedRunId => value as DerivedRunId
export const asActorId = (value: string): ActorId => value as ActorId
export const asConfirmedInputIdentity = (value: string): ConfirmedInputIdentity =>
  value as ConfirmedInputIdentity
export const asRevision = (value: number): Revision => value as Revision

/** The revision of an aggregate before it is first created. */
export const INITIAL_REVISION = asRevision(0)

export const nextRevision = (current: Revision): Revision => asRevision(current + 1)

/**
 * Stable identifier for one mutation, supplied by the trusted caller. Used as
 * an idempotency key so a retried command cannot be applied twice.
 */
export const auditEventId = (eventId: string): AuditEventId =>
  asAuditEventId(`${AUDIT_PREFIX}_${eventId}`)
