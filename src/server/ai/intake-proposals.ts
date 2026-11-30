/**
 * Server-side, fixture-only family-history proposal capability for patient intake.
 *
 * No provider is contacted. The route accepts only screened synthetic text and
 * returns a versioned, span-exact proposal bundle through the same typed task
 * shape used by the synthetic adapter. Nothing is written to an assessment
 * here: the browser must show every item and apply it through canonical
 * commands only after explicit confirmation.
 */

import {
  FACT_CONCEPTS,
  asActorId,
  asAssertionId,
  asCancerEventId,
  asPersonId,
  asRelationshipId,
  asRevision,
  asSourceId,
  applyCommand,
  fixtureTimestamp,
  makeAssertion,
  makeCancerEvent,
  makeContext,
  makePerson,
  makeRelationship,
  makeSource,
} from '../../domain/assessment'
import type {
  Assessment,
  AssessmentId,
  CancerSite,
  InterfaceLocale,
  PersonId,
  SourceSpan,
} from '../../domain/assessment'
import type { ProposalItemMeta } from '../../features/pedigree-studio/proposals'

export const INTAKE_PROPOSAL_VERSION = 'vestal.intake-family-proposals.v1'
export const INTAKE_PROPOSAL_FIXTURE_ID = 'fx_wp14c_intake_family_v1'
export const INTAKE_ASSIST_MODE = 'fixture' as const

export type IntakeAssistMode = typeof INTAKE_ASSIST_MODE | 'unavailable'
export type IntakeAssistStatus = 'proposed' | 'unavailable' | 'no-proposals'

export interface IntakeAssistInput {
  readonly assessmentId: AssessmentId
  readonly probandId: PersonId
  readonly locale: InterfaceLocale
  readonly story: string
  readonly proposalKey: string
  readonly mode: IntakeAssistMode
}

export interface IntakeProposalBundle {
  readonly version: typeof INTAKE_PROPOSAL_VERSION
  readonly fixtureId: typeof INTAKE_PROPOSAL_FIXTURE_ID
  readonly mode: typeof INTAKE_ASSIST_MODE
  readonly assessmentId: AssessmentId
  readonly source: ReturnType<typeof makeSource>
  readonly persons: readonly ReturnType<typeof makePerson>[]
  readonly relationships: readonly ReturnType<typeof makeRelationship>[]
  readonly cancerEvents: readonly ReturnType<typeof makeCancerEvent>[]
  readonly assertions: readonly ReturnType<typeof makeAssertion>[]
  readonly items: readonly ProposalItemMeta[]
}

export type IntakeAssistResult =
  | { readonly status: 'proposed'; readonly bundle: IntakeProposalBundle }
  | { readonly status: 'unavailable'; readonly code: 'AI_CAPABILITY_DISABLED' | 'SYNTHETIC_ADAPTER_OFFLINE' }
  | { readonly status: 'no-proposals'; readonly code: 'NO_CLEAR_PROPOSAL' }

const KEY_PATTERN = /^[A-Za-z0-9_-]{8,64}$/

interface DetectedPhrase {
  readonly text: string
  readonly index: number
}

interface Detection {
  readonly relative: DetectedPhrase
  readonly sex: 'female' | 'male'
  readonly label: string
  readonly history: DetectedPhrase
  readonly site: CancerSite
  readonly age?: DetectedPhrase & { readonly years: number }
}

function find(
  text: string,
  pattern: RegExp,
): DetectedPhrase | undefined {
  const match = pattern.exec(text)
  return match === null ? undefined : { text: match[0], index: match.index }
}

/** Screen custom entry before it is used as fixture source; nothing egresses. */
export function screenSyntheticStory(story: string): boolean {
  const text = story.trim()
  return (
    text.length >= 8 &&
    text.length <= 600 &&
    !/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text) &&
    !/https?:\/\//i.test(text) &&
    !/\d{8,}/.test(text) &&
    !/(?:cpf|rg|passaporte|ssn|social security)/i.test(text)
  )
}

function detect(locale: InterfaceLocale, story: string): Detection | undefined {
  const mother = find(story, /\b(?:mãe|mother|mom)\b/i)
  const father = find(story, /\b(?:pai|father|dad)\b/i)
  const relative = mother ?? father
  if (relative === undefined) return undefined
  const isMother = relative === mother
  const label =
    locale === 'pt-BR'
      ? isMother ? 'Mãe fictícia' : 'Pai fictício'
      : isMother ? 'Fictional mother' : 'Fictional father'

  const breast = find(story, /\b(?:câncer de mama|breast cancer)\b/i)
  const ovary = find(story, /\b(?:câncer de ovário|ovarian cancer)\b/i)
  const colorectal = find(story, /\b(?:câncer colorretal|colorectal cancer)\b/i)
  const history = breast ?? ovary ?? colorectal
  if (history === undefined) return undefined
  const site: CancerSite = history === breast ? 'breast' : history === ovary ? 'ovary' : 'colorectal'

  const ageMatch = /\b(?:aos|at)\s+(\d{1,3})\b/i.exec(story)
  const age =
    ageMatch === null
      ? undefined
      : {
          text: ageMatch[0],
          index: ageMatch.index,
          years: Number(ageMatch[1]),
        }
  return { relative, sex: isMother ? 'female' : 'male', label, history, site, ...(age ? { age } : {}) }
}

const span = (sourceId: ReturnType<typeof asSourceId>, phrase: DetectedPhrase): SourceSpan => ({
  sourceId,
  start: phrase.index,
  end: phrase.index + phrase.text.length,
  quote: phrase.text,
})

/** Build a labeled bundle from reviewed synthetic phrases in the visitor's story. */
export function buildIntakeProposalBundle(input: IntakeAssistInput): IntakeProposalBundle | undefined {
  const detected = detect(input.locale, input.story)
  if (detected === undefined) return undefined
  if (!KEY_PATTERN.test(input.proposalKey)) return undefined

  const sourceId = asSourceId(`src_intake_assist_${input.proposalKey}`)
  const personId = asPersonId(`person_intake_assist_${input.proposalKey}`)
  const relationshipId = asRelationshipId(`rel_intake_assist_${input.proposalKey}`)
  const personAssertionId = asAssertionId(`assert_intake_assist_person_${input.proposalKey}`)
  const relationshipAssertionId = asAssertionId(
    `assert_intake_assist_relationship_${input.proposalKey}`,
  )
  const historyId = asAssertionId(`assert_intake_assist_history_${input.proposalKey}`)
  const siteId = asAssertionId(`assert_intake_assist_site_${input.proposalKey}`)
  const ageId = asAssertionId(`assert_intake_assist_age_${input.proposalKey}`)
  const eventId = asCancerEventId(`ca_intake_assist_${input.proposalKey}`)
  const eventAssertionIds = [siteId, ...(detected.age === undefined ? [] : [ageId])]

  const source = makeSource({
    id: sourceId,
    assessmentId: input.assessmentId,
    text: input.story.trim(),
    language: input.locale,
    actorId: asActorId('actor_synthetic_intake_assist'),
    recordedAt: fixtureTimestamp(0),
    revision: asRevision(0),
  })
  const personAssertion = makeAssertion({
    id: personAssertionId,
    assessmentId: input.assessmentId,
    subjectId: personId,
    concept: FACT_CONCEPTS.PERSON_SEX_ASSIGNED_AT_BIRTH,
    value: {
      original: detected.relative.text,
      normalized: { kind: 'category', value: detected.sex },
    },
    source: 'aiProposal',
    status: 'proposed',
    spans: [span(sourceId, detected.relative)],
  })
  const relationshipAssertion = makeAssertion({
    id: relationshipAssertionId,
    assessmentId: input.assessmentId,
    subjectId: personId,
    concept: FACT_CONCEPTS.RELATIONSHIP_BIOLOGICAL_PARENT,
    value: {
      original: detected.relative.text,
      normalized: { kind: 'category', value: detected.sex === 'female' ? 'mother' : 'father' },
    },
    source: 'aiProposal',
    status: 'proposed',
    spans: [span(sourceId, detected.relative)],
  })
  const historyAssertion = makeAssertion({
    id: historyId,
    assessmentId: input.assessmentId,
    subjectId: personId,
    concept:
      detected.site === 'breast'
        ? FACT_CONCEPTS.HISTORY_PRIOR_BREAST_CANCER
        : detected.site === 'ovary'
          ? FACT_CONCEPTS.HISTORY_PRIOR_OVARIAN_CANCER
          : FACT_CONCEPTS.HISTORY_PRIOR_COLORECTAL_CANCER,
    value: { original: detected.history.text, normalized: { kind: 'boolean', value: true } },
    source: 'aiProposal',
    status: 'proposed',
    spans: [span(sourceId, detected.history)],
  })
  const siteAssertion = makeAssertion({
    id: siteId,
    assessmentId: input.assessmentId,
    subjectId: personId,
    concept: FACT_CONCEPTS.CANCER_SITE,
    value: {
      original: detected.history.text,
      normalized: { kind: 'category', value: detected.site },
    },
    source: 'aiProposal',
    status: 'proposed',
    spans: [span(sourceId, detected.history)],
  })
  const person = makePerson({
    id: personId,
    assessmentId: input.assessmentId,
    displayName: detected.label,
    sexAssignedAtBirth: detected.sex,
    status: 'proposed',
    sourceAssertionIds: [personAssertion.id],
  })
  const relationship = makeRelationship({
    id: relationshipId,
    assessmentId: input.assessmentId,
    fromPersonId: detected.sex === 'female' && /mãe|mother|mom/i.test(detected.relative.text)
      ? personId
      : detected.sex === 'male' && /pai|father|dad/i.test(detected.relative.text)
        ? personId
        : input.probandId,
    toPersonId: /mãe|mother|mom|pai|father|dad/i.test(detected.relative.text)
      ? input.probandId
      : personId,
    kind: 'biological_parent',
    status: 'proposed',
    sourceAssertionIds: [relationshipAssertion.id],
  })
  const assertions = [personAssertion, relationshipAssertion, historyAssertion, siteAssertion]
  const items: ProposalItemMeta[] = [
    {
      id: 'intake-assist-person',
      kind: 'person',
      entityId: personAssertion.id,
      phrase: detected.relative.text,
      proposedValue: detected.label,
      ambiguity: 'none',
      span: span(sourceId, detected.relative),
    },
    {
      id: 'intake-assist-history',
      kind: 'assertion',
      entityId: historyId,
      phrase: detected.history.text,
      proposedValue: detected.history.text,
      ambiguity: 'none',
      span: span(sourceId, detected.history),
    },
    {
      id: 'intake-assist-site',
      kind: 'assertion',
      entityId: siteId,
      phrase: detected.history.text,
      proposedValue: detected.site,
      ambiguity: 'none',
      span: span(sourceId, detected.history),
      correctionHint: 'site',
    },
  ]

  if (detected.age !== undefined) {
    const ageAssertion = makeAssertion({
      id: ageId,
      assessmentId: input.assessmentId,
      subjectId: personId,
      concept: FACT_CONCEPTS.CANCER_DIAGNOSIS_AGE,
      value: {
        original: detected.age.text,
        normalized: { kind: 'integer', value: detected.age.years },
      },
      source: 'aiProposal',
      status: 'proposed',
      spans: [span(sourceId, detected.age)],
    })
    assertions.push(ageAssertion)
    items.push({
      id: 'intake-assist-age',
      kind: 'assertion',
      entityId: ageId,
      phrase: detected.age.text,
      proposedValue: `${detected.age.years}`,
      ambiguity: 'none',
      span: span(sourceId, detected.age),
    })
  }

  const event = makeCancerEvent({
    id: eventId,
    assessmentId: input.assessmentId,
    personId,
    site: detected.site,
    ...(detected.age === undefined ? {} : { diagnosisAge: { years: detected.age.years } }),
    status: 'proposed',
    sourceAssertionIds: eventAssertionIds,
  })
  items.push({
    id: 'intake-assist-event',
    kind: 'cancerEvent',
    entityId: eventId,
    phrase: detected.history.text,
    proposedValue: detected.site,
    ambiguity: 'none',
    span: span(sourceId, detected.history),
    correctionHint: 'site',
  })

  return {
    version: INTAKE_PROPOSAL_VERSION,
    fixtureId: INTAKE_PROPOSAL_FIXTURE_ID,
    mode: INTAKE_ASSIST_MODE,
    assessmentId: input.assessmentId,
    source,
    persons: [person],
    relationships: [relationship],
    cancerEvents: [event],
    assertions,
    items,
  }
}

/** Reject malformed bundles before their entities reach browser state. */
export function validateIntakeProposalBundle(
  bundle: IntakeProposalBundle | null | undefined,
  assessment: Assessment,
): readonly string[] {
  if (bundle === null || typeof bundle !== 'object') return ['schema.missing']
  if (bundle.version !== INTAKE_PROPOSAL_VERSION) return ['schema.versionMismatch']
  if (bundle.fixtureId !== INTAKE_PROPOSAL_FIXTURE_ID) return ['schema.fixtureMismatch']
  if (bundle.mode !== INTAKE_ASSIST_MODE) return ['schema.modeMismatch']
  if (bundle.assessmentId !== assessment.id) return ['assessment.mismatch']
  if (bundle.source.assessmentId !== assessment.id) return ['source.assessmentMismatch']
  if (!Array.isArray(bundle.items) || bundle.items.length === 0) return ['schema.itemsMissing']
  for (const item of bundle.items) {
    if (item.span.sourceId !== bundle.source.id) return ['span.sourceMismatch']
    const quote = bundle.source.text.slice(item.span.start, item.span.end)
    if (quote !== item.span.quote || quote !== item.phrase) return ['span.quoteMismatch']
  }
  const outcome = applyCommand(
    assessment,
    {
      type: 'applyProposalBatch',
      expectedRevision: assessment.revision,
      assessmentId: assessment.id,
      label: bundle.fixtureId,
      sources: [bundle.source],
      persons: bundle.persons,
      relationships: bundle.relationships,
      cancerEvents: bundle.cancerEvents,
      assertions: bundle.assertions,
    },
    makeContext(
      { actorId: assessment.ownerId, role: 'synthetic' },
      'validate-intake-assist-bundle',
      fixtureTimestamp(1),
    ),
  )
  if (outcome.ok) return []
  return outcome.error.code === 'INVALID'
    ? outcome.error.issues.map((issue) => `${issue.code}:${issue.path ?? ''}`)
    : [outcome.error.code]
}

export function resolveIntakeAssist(input: IntakeAssistInput): IntakeAssistResult {
  if (input.mode === 'unavailable') return { status: 'unavailable', code: 'SYNTHETIC_ADAPTER_OFFLINE' }
  if (!screenSyntheticStory(input.story)) return { status: 'no-proposals', code: 'NO_CLEAR_PROPOSAL' }
  const bundle = buildIntakeProposalBundle(input)
  if (bundle === undefined) return { status: 'no-proposals', code: 'NO_CLEAR_PROPOSAL' }
  return { status: 'proposed', bundle }
}
