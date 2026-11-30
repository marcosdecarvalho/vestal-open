/**
 * Canonical assessment domain types.
 *
 * This module is pure TypeScript. It has no imports from React, TanStack,
 * Cloudflare, Drizzle, Neon or any AI adapter. Anything that needs a clock,
 * a database or a provider supplies values through a command context.
 *
 * The interface locale, guidance jurisdiction and model reference population
 * are deliberately three separate fields. Changing one never changes another.
 */

declare const brand: unique symbol
type Branded<T, B extends string> = T & { readonly [brand]: B }

export type AssessmentId = Branded<string, 'AssessmentId'>
export type PersonId = Branded<string, 'PersonId'>
export type RelationshipId = Branded<string, 'RelationshipId'>
export type CancerEventId = Branded<string, 'CancerEventId'>
export type AssertionId = Branded<string, 'AssertionId'>
export type SourceId = Branded<string, 'SourceId'>
export type AuditEventId = Branded<string, 'AuditEventId'>
export type DerivedRunId = Branded<string, 'DerivedRunId'>
export type ConfirmedInputIdentity = Branded<string, 'ConfirmedInputIdentity'>
export type ActorId = Branded<string, 'ActorId'>
export type Revision = number & { readonly [brand]: 'Revision' }

/** Presentation-only. Structurally matches the WP-03 shell locale. */
export type InterfaceLocale = 'pt-BR' | 'en-US'

/** Which guideline catalog applies. Independent of the interface locale. */
export type GuidanceJurisdiction = 'BR' | 'US' | 'UNSPECIFIED'

/** Which population a risk model was parameterized for. Independent of both. */
export type ModelReferencePopulation = 'US_SEER_CANCER_STATISTICS' | 'UNSPECIFIED'

/**
 * Confirmed routing context for care navigation. It is clinical input, not
 * presentation metadata: changing it stales a guidance result but never an
 * FHS-7 result or a locale-only change.
 */
export interface GuidanceContext {
  readonly ageYears?: number
  readonly symptomatic?: TriState
  readonly knownHighRisk?: TriState
  readonly recordedAt: string
  readonly actorId: ActorId
}

export type ActorRole = 'patient' | 'physician' | 'owner' | 'synthetic'

export interface ActorContext {
  readonly actorId: ActorId
  readonly role: ActorRole
  readonly displayName?: string
}

/** A value that is absent for an explicit, clinically meaningful reason. */
export type Missingness = 'unknown' | 'notAsked' | 'notApplicable' | 'conflicting'

/** A boolean that cannot be mistaken for an absent or conflicting answer. */
export type TriState = boolean | Missingness

/**
 * Status of one assertion. Only `confirmed` assertions reach the canonical
 * read model. Proposals and contradictions remain available for review.
 */
export type AssertionStatus =
  | 'proposed'
  | 'confirmed'
  | 'contradicted'
  | 'superseded'
  | 'rejected'

/**
 * Extraction ambiguity is provenance metadata. A non-`none` value prevents an
 * ambiguous report from creating a confirmed relationship or diagnosis.
 */
export type ExtractionAmbiguity = 'none' | 'relationship' | 'diagnosis' | 'unresolved'

export const FACT_CONCEPTS = {
  HISTORY_PRIOR_BREAST_CANCER: 'history.priorBreastCancer',
  HISTORY_PRIOR_OVARIAN_CANCER: 'history.priorOvarianCancer',
  HISTORY_PRIOR_COLORECTAL_CANCER: 'history.priorColorectalCancer',
  HISTORY_CHEST_IRRADIATION: 'history.chestIrradiation',
  HISTORY_KNOWN_VARIANT: 'history.knownVariant',
  HISTORY_SYMPTOMS: 'history.symptoms',
  PERSON_SEX_ASSIGNED_AT_BIRTH: 'person.sexAssignedAtBirth',
  PERSON_VITAL_STATUS: 'person.vitalStatus',
  PERSON_BIRTH_YEAR: 'person.birthYear',
  PERSON_AGE_AT_DEATH: 'person.ageAtDeath',
  RELATIONSHIP_BIOLOGICAL_PARENT: 'relationship.biologicalParent',
  RELATIONSHIP_ADOPTIVE_PARENT: 'relationship.adoptiveParent',
  RELATIONSHIP_PARTNER: 'relationship.partner',
  CANCER_SITE: 'cancer.site',
  CANCER_LATERALITY: 'cancer.laterality',
  CANCER_DIAGNOSIS_AGE: 'cancer.diagnosisAge',
  CANCER_DISTINCT_PRIMARY: 'cancer.distinctPrimary',
  REPRODUCTIVE_MENARCHE_AGE: 'reproductive.menarcheAge',
  REPRODUCTIVE_FIRST_LIVE_BIRTH_AGE: 'reproductive.firstLiveBirthAge',
  REPRODUCTIVE_NULLIPARITY: 'reproductive.nulliparity',
  REPRODUCTIVE_BIOPSY_COUNT: 'reproductive.biopsyCount',
  REPRODUCTIVE_ATYPIA: 'reproductive.atypia',
  MODEL_POPULATION_CATEGORY: 'model.populationCategory',
  MODEL_US_ORIGIN: 'model.usOrigin',
  /** Explicit U.S. reference subgroup for BCRAT-family models; never inferred. */
  MODEL_US_REFERENCE_SUBGROUP: 'model.usReferenceSubgroup',
  /** Exact age at assessment; an age interval or birth year alone is not enough. */
  ASSESSMENT_EXACT_AGE_YEARS: 'assessment.exactAgeYears',
  /** BCRAT exclusion contexts. Unknown is never a negative answer. */
  HISTORY_DCIS_OR_LCIS: 'history.dcisOrLcis',
  HISTORY_BRCA1_OR_BRCA2_VARIANT: 'history.brca1OrBrca2Variant',
  HISTORY_RARE_BREAST_CANCER_SYNDROME: 'history.rareBreastCancerSyndrome',
  /** Confirms mother/sister/daughter coverage, so absence cannot be read as zero. */
  BCRAT_FAMILY_COVERAGE_COMPLETE: 'bcrat.familyCoverageComplete',
  /** Optional direct count, compared against confirmed pedigree evidence. */
  BCRAT_FIRST_DEGREE_BREAST_CANCER_COUNT: 'bcrat.firstDegreeBreastCancerCount',
} as const

export type FactConcept = (typeof FACT_CONCEPTS)[keyof typeof FACT_CONCEPTS]

/**
 * Facts whose confirmed or disputed state can change a mapped BCRAT input.
 * Confirmed-input identity uses this set so locale and unrelated edits never
 * stale a BCRAT result, while a material mapped-fact change always does.
 */
export const BCRAT_IDENTITY_CONCEPTS: readonly FactConcept[] = [
  FACT_CONCEPTS.MODEL_POPULATION_CATEGORY,
  FACT_CONCEPTS.MODEL_US_ORIGIN,
  FACT_CONCEPTS.MODEL_US_REFERENCE_SUBGROUP,
  FACT_CONCEPTS.ASSESSMENT_EXACT_AGE_YEARS,
  FACT_CONCEPTS.HISTORY_PRIOR_BREAST_CANCER,
  FACT_CONCEPTS.HISTORY_DCIS_OR_LCIS,
  FACT_CONCEPTS.HISTORY_CHEST_IRRADIATION,
  FACT_CONCEPTS.HISTORY_BRCA1_OR_BRCA2_VARIANT,
  FACT_CONCEPTS.HISTORY_RARE_BREAST_CANCER_SYNDROME,
  FACT_CONCEPTS.REPRODUCTIVE_MENARCHE_AGE,
  FACT_CONCEPTS.REPRODUCTIVE_FIRST_LIVE_BIRTH_AGE,
  FACT_CONCEPTS.REPRODUCTIVE_NULLIPARITY,
  FACT_CONCEPTS.REPRODUCTIVE_BIOPSY_COUNT,
  FACT_CONCEPTS.REPRODUCTIVE_ATYPIA,
  FACT_CONCEPTS.BCRAT_FAMILY_COVERAGE_COMPLETE,
  FACT_CONCEPTS.BCRAT_FIRST_DEGREE_BREAST_CANCER_COUNT,
  FACT_CONCEPTS.PERSON_SEX_ASSIGNED_AT_BIRTH,
  FACT_CONCEPTS.RELATIONSHIP_BIOLOGICAL_PARENT,
  FACT_CONCEPTS.CANCER_SITE,
]

export type SourceKind =
  | 'manual'
  | 'importedExample'
  | 'aiProposal'
  | 'physicianCorrection'
  | 'inferred'

export type ConfirmationTier = 'synthetic' | 'user' | 'physician'

/** An age with an independent uncertainty interval. */
export interface AgeValue {
  readonly years: number
  readonly lowerBound?: number
  readonly upperBound?: number
  readonly approximate?: boolean
}

export interface YearValue {
  readonly year: number
  readonly lowerBound?: number
  readonly upperBound?: number
}

export type NormalizedValue =
  | { readonly kind: 'boolean'; readonly value: TriState }
  | {
      readonly kind: 'integer'
      readonly value: number
      readonly lowerBound?: number
      readonly upperBound?: number
      readonly approximate?: boolean
    }
  | { readonly kind: 'category'; readonly value: string }
  | { readonly kind: 'missing'; readonly reason: Missingness }

/** The original assertion plus an optional normalized form. */
export interface FactValue {
  readonly original: string
  readonly normalized?: NormalizedValue
  readonly unit?: string
  readonly categoricalCode?: string
}

/** Half-open character span into a recorded source statement. */
export interface SourceSpan {
  readonly sourceId: SourceId
  readonly start: number
  readonly end: number
  readonly quote?: string
}

export interface SourceStatement {
  readonly id: SourceId
  readonly assessmentId: AssessmentId
  readonly language: InterfaceLocale
  readonly text: string
  readonly actorId: ActorId
  readonly recordedAt: string
  readonly revision: Revision
}

export interface SourceAssertion {
  readonly id: AssertionId
  readonly assessmentId: AssessmentId
  readonly subjectId: PersonId
  readonly concept: FactConcept
  readonly value: FactValue
  readonly status: AssertionStatus
  readonly source: SourceKind
  readonly confirmationTier: ConfirmationTier
  readonly ambiguity: ExtractionAmbiguity
  readonly spans: readonly SourceSpan[]
  readonly actorId: ActorId
  readonly recordedAt: string
  readonly revision: Revision
  readonly supersedes?: AssertionId
  readonly note?: string
}

export type VitalStatus = 'alive' | 'deceased' | 'unknown'
export type SexAssignedAtBirth = 'female' | 'male' | 'intersex' | 'unknown'

export interface Person {
  readonly id: PersonId
  readonly assessmentId: AssessmentId
  readonly isProband: boolean
  readonly displayName?: string
  readonly sexAssignedAtBirth?: SexAssignedAtBirth
  readonly genderIdentity?: string
  readonly vitalStatus: VitalStatus
  readonly birthYear?: YearValue
  readonly ageAtDeath?: AgeValue
  readonly status: AssertionStatus
  readonly ambiguity: ExtractionAmbiguity
  readonly sourceAssertionIds: readonly AssertionId[]
  readonly createdAtRevision: Revision
}

/**
 * For parent kinds, `fromPersonId` is the parent and `toPersonId` is the child.
 * Partner and other kinds are undirected. Only `biological_parent` edges take
 * part in ancestry and cycle checks.
 */
export type RelationshipKind =
  | 'biological_parent'
  | 'adoptive_parent'
  | 'partner'
  | 'other'
  | 'uncertain'

export interface FamilyRelationship {
  readonly id: RelationshipId
  readonly assessmentId: AssessmentId
  readonly fromPersonId: PersonId
  readonly toPersonId: PersonId
  readonly kind: RelationshipKind
  readonly status: AssertionStatus
  readonly ambiguity: ExtractionAmbiguity
  readonly sourceAssertionIds: readonly AssertionId[]
  readonly createdAtRevision: Revision
}

export type CancerSite = 'breast' | 'ovary' | 'colorectal' | 'other' | 'unknown'
export type Laterality = 'left' | 'right' | 'bilateral' | 'unknown'
export type CancerConfirmation = 'reported' | 'documented' | 'unknown'

export interface CancerEvent {
  readonly id: CancerEventId
  readonly assessmentId: AssessmentId
  readonly personId: PersonId
  readonly site: CancerSite
  readonly siteDetail?: string
  readonly laterality?: Laterality
  readonly diagnosisAge?: AgeValue
  readonly confirmation: CancerConfirmation
  /** Links two independently reported primaries; never derived from laterality. */
  readonly distinctPrimaryGroup?: string
  readonly status: AssertionStatus
  readonly ambiguity: ExtractionAmbiguity
  readonly sourceAssertionIds: readonly AssertionId[]
  readonly createdAtRevision: Revision
}

export type AssessmentLifecycle =
  | 'draft'
  | 'in_progress'
  | 'review_ready'
  | 'assessed'
  | 'submitted'
  | 'revised'

export interface Assessment {
  readonly id: AssessmentId
  readonly ownerId: ActorId
  readonly revision: Revision
  readonly createdAt: string
  readonly updatedAt: string
  readonly interfaceLocale: InterfaceLocale
  readonly guidanceJurisdiction: GuidanceJurisdiction
  readonly modelReferencePopulation: ModelReferencePopulation
  readonly guidanceContext?: GuidanceContext
  readonly lifecycle: AssessmentLifecycle
  readonly persons: Readonly<Record<string, Person>>
  readonly relationships: Readonly<Record<string, FamilyRelationship>>
  readonly cancerEvents: Readonly<Record<string, CancerEvent>>
  readonly assertions: Readonly<Record<string, SourceAssertion>>
  readonly sources: Readonly<Record<string, SourceStatement>>
  readonly audit: readonly AuditEvent[]
  readonly derivedRuns: Readonly<Record<string, DerivedRun>>
}

export interface AuditEvent {
  readonly id: AuditEventId
  readonly assessmentId: AssessmentId
  /** Stable, unique idempotency key supplied by the trusted command context. */
  readonly eventId: string
  readonly actor: ActorContext
  readonly commandType: string
  readonly targetId?: string
  readonly expectedRevision: Revision
  readonly resultingRevision: Revision
  readonly timestamp: string
  readonly summary: string
}

export interface DerivedRun {
  readonly id: DerivedRunId
  readonly assessmentId: AssessmentId
  readonly instrument: string
  readonly version: string
  /** Storage revision produced by the recording write; not a freshness rule. */
  readonly inputRevision: Revision
  /** Stable identity of the confirmed clinical inputs the instrument evaluated. */
  readonly inputIdentity?: ConfirmedInputIdentity
  /** Aggregate revision observed when evaluation began. */
  readonly evaluatedAtRevision?: Revision
  readonly createdAt: string
  readonly payload: Readonly<Record<string, unknown>>
}

export interface CommandContext {
  /** Derived from a trusted session by the caller, never from client input. */
  readonly actor: ActorContext
  /** Trusted synthetic clock value. */
  readonly timestamp: string
  /** Unique idempotency key for this command. */
  readonly eventId: string
}

interface RevisionCommand {
  readonly expectedRevision: Revision
}

export interface CreateAssessmentCommand extends RevisionCommand {
  readonly type: 'createAssessment'
  readonly assessmentId: AssessmentId
  readonly ownerId: ActorId
  readonly interfaceLocale: InterfaceLocale
  readonly guidanceJurisdiction: GuidanceJurisdiction
  readonly modelReferencePopulation: ModelReferencePopulation
}

export interface RecordSourceCommand extends RevisionCommand {
  readonly type: 'recordSource'
  readonly assessmentId: AssessmentId
  readonly source: SourceStatement
}

export interface ProposeFactCommand extends RevisionCommand {
  readonly type: 'proposeFact'
  readonly assessmentId: AssessmentId
  readonly assertion: SourceAssertion
}

export interface ConfirmFactCommand extends RevisionCommand {
  readonly type: 'confirmFact'
  readonly assessmentId: AssessmentId
  readonly assertionId: AssertionId
}

export interface RejectFactCommand extends RevisionCommand {
  readonly type: 'rejectFact'
  readonly assessmentId: AssessmentId
  readonly assertionId: AssertionId
}

export interface CorrectFactCommand extends RevisionCommand {
  readonly type: 'correctFact'
  readonly assessmentId: AssessmentId
  readonly supersedes: AssertionId
  /** A fully attributed replacement assertion, already marked confirmed. */
  readonly correction: SourceAssertion
}

export interface AddPersonCommand extends RevisionCommand {
  readonly type: 'addPerson'
  readonly assessmentId: AssessmentId
  readonly person: Person
}

export interface AddRelationshipCommand extends RevisionCommand {
  readonly type: 'addRelationship'
  readonly assessmentId: AssessmentId
  readonly relationship: FamilyRelationship
}

export interface AddCancerEventCommand extends RevisionCommand {
  readonly type: 'addCancerEvent'
  readonly assessmentId: AssessmentId
  readonly event: CancerEvent
}

/** Edit an existing person without replacing its identity or provenance. */
export interface UpdatePersonCommand extends RevisionCommand {
  readonly type: 'updatePerson'
  readonly assessmentId: AssessmentId
  readonly person: Person
}

/** Edit an existing relationship without replacing its identity or endpoints. */
export interface UpdateRelationshipCommand extends RevisionCommand {
  readonly type: 'updateRelationship'
  readonly assessmentId: AssessmentId
  readonly relationship: FamilyRelationship
}

/** Edit an existing cancer event without replacing its identity or subject. */
export interface UpdateCancerEventCommand extends RevisionCommand {
  readonly type: 'updateCancerEvent'
  readonly assessmentId: AssessmentId
  readonly event: CancerEvent
}

/** Add a manually entered relative and one edge as a single graph revision. */
export interface AddRelativeCommand extends RevisionCommand {
  readonly type: 'addRelative'
  readonly assessmentId: AssessmentId
  readonly person: Person
  readonly relationship: FamilyRelationship
}

export type ProposalEntityKind = 'person' | 'relationship' | 'cancerEvent' | 'assertion'

/**
 * Resolve one proposed entity. For assertions, `correct` supplies the new
 * confirmed assertion itself. For other entities it requires a newly recorded
 * assertion that documents the clarification and keeps the original evidence.
 */
export interface ReviewProposalCommand extends RevisionCommand {
  readonly type: 'reviewProposal'
  readonly assessmentId: AssessmentId
  readonly kind: ProposalEntityKind
  readonly id: string
  readonly decision: 'confirm' | 'reject' | 'correct'
  readonly entity: Person | FamilyRelationship | CancerEvent | SourceAssertion
  readonly assertions?: readonly SourceAssertion[]
  readonly sources?: readonly SourceStatement[]
}

/**
 * Add a reviewed set of proposed entities in one revision. A multi-entity
 * proposal is never partially applied: the candidate aggregate is validated
 * as a whole before it is returned. Proposed entities remain outside
 * confirmed ancestry and clinical inputs until individually confirmed.
 */
export interface ApplyProposalBatchCommand extends RevisionCommand {
  readonly type: 'applyProposalBatch'
  readonly assessmentId: AssessmentId
  readonly label: string
  readonly sources: readonly SourceStatement[]
  readonly persons: readonly Person[]
  readonly relationships: readonly FamilyRelationship[]
  readonly cancerEvents: readonly CancerEvent[]
  readonly assertions: readonly SourceAssertion[]
}

export interface RecordDerivedRunCommand extends RevisionCommand {
  readonly type: 'recordDerivedRun'
  readonly assessmentId: AssessmentId
  readonly run: DerivedRun
  /** Identity observed before evaluation. The write refuses a later mismatch. */
  readonly expectedInputIdentity?: ConfirmedInputIdentity
}

/** Record the confirmed routing context used by care-navigation catalogs. */
export interface SetGuidanceContextCommand extends RevisionCommand {
  readonly type: 'setGuidanceContext'
  readonly assessmentId: AssessmentId
  readonly ageYears?: number
  readonly symptomatic?: TriState
  readonly knownHighRisk?: TriState
  readonly note?: string
}

/**
 * Update presentation/jurisdiction metadata without touching clinical facts.
 * Each field is independent: changing one never changes another. Derived-run
 * freshness is evaluated per instrument, so this only affects instruments whose
 * identity includes the changed field.
 */
export interface SetAssessmentContextCommand extends RevisionCommand {
  readonly type: 'setAssessmentContext'
  readonly assessmentId: AssessmentId
  readonly interfaceLocale?: InterfaceLocale
  readonly guidanceJurisdiction?: GuidanceJurisdiction
  readonly modelReferencePopulation?: ModelReferencePopulation
}

export type AssessmentCommand =
  | CreateAssessmentCommand
  | RecordSourceCommand
  | ProposeFactCommand
  | ConfirmFactCommand
  | RejectFactCommand
  | CorrectFactCommand
  | AddPersonCommand
  | AddRelationshipCommand
  | AddCancerEventCommand
  | UpdatePersonCommand
  | UpdateRelationshipCommand
  | UpdateCancerEventCommand
  | AddRelativeCommand
  | ReviewProposalCommand
  | ApplyProposalBatchCommand
  | RecordDerivedRunCommand
  | SetGuidanceContextCommand
  | SetAssessmentContextCommand

export type CommandType = AssessmentCommand['type']

export type IssueCode =
  | 'INVALID_IDENTIFIER'
  | 'INVALID_REVISION'
  | 'CROSS_ASSESSMENT_REFERENCE'
  | 'UNKNOWN_ENTITY'
  | 'DUPLICATE_ENTITY'
  | 'SELF_LINK'
  | 'DUPLICATE_LINK'
  | 'MULTIPLE_PROBANDS'
  | 'NO_PROBAND'
  | 'BIOLOGICAL_CYCLE'
  | 'INVALID_AGE_BOUNDS'
  | 'INVALID_SPAN'
  | 'INVALID_STATUS'
  | 'AMBIGUOUS_REPORT'
  | 'UNAUTHORIZED_OWNER'
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'STALE_REVISION'
  | 'DUPLICATE_EVENT'
  | 'INVALID_EVIDENCE_REFERENCE'
  | 'INPUT_IDENTITY_REQUIRED'
  | 'INPUT_CHANGED'

export interface DomainIssue {
  readonly code: IssueCode
  readonly message: string
  readonly path?: string
}

export type CommandError =
  | { readonly code: 'UNAUTHORIZED'; readonly message: string }
  | { readonly code: 'NOT_FOUND'; readonly message: string }
  | { readonly code: 'STALE_REVISION'; readonly message: string; readonly expected: Revision; readonly actual: Revision }
  | { readonly code: 'INVALID'; readonly issues: readonly DomainIssue[] }
  | { readonly code: 'CONFLICT'; readonly message: string }
  | { readonly code: 'INPUT_CHANGED'; readonly message: string }

export type CommandOutcome =
  | { readonly ok: true; readonly assessment: Assessment; readonly confirmedDataChanged: boolean }
  | { readonly ok: false; readonly error: CommandError }
