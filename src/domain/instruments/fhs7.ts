/**
 * Deterministic FHS-7 assessment over the confirmed assessment read model.
 *
 * Source: Ashton-Prolla et al., BMC Cancer 2009;9:283,
 * doi:10.1186/1471-2407-9-283. The seven items and the one-positive cut point
 * are reproduced in USPSTF/AHRQ Table 5. No provider, clock, database or
 * presentation locale enters this module. Unrecorded branches never become
 * negatives; only explicit confirmed facts or precise disease evidence do.
 */

import {
  biologicalChildrenOf,
  biologicalFamilyOf,
  biologicalParentsOf,
  buildReadModel,
  effectiveNormalized,
  factKey,
  isConfirmedEntity,
  lineageStatus,
} from '../assessment'
import type {
  Assessment,
  AssertionId,
  CancerEvent,
  FactConcept,
  Person,
  PersonId,
  ReadModel,
  ReviewItem,
} from '../assessment'

export const FHS7_INSTRUMENT = 'FHS-7-v1'
/** Bumped for the ACT-0036 kinship correction; older runs are no longer current. */
export const FHS7_VERSION = '1.1.0'
export const FHS7_SOURCE_ID = 'ashton-prolla-2009'

export type Fhs7ItemId =
  | 'FHS7-01'
  | 'FHS7-02'
  | 'FHS7-03'
  | 'FHS7-04'
  | 'FHS7-05'
  | 'FHS7-06'
  | 'FHS7-07'

export type Fhs7Status = 'yes' | 'no' | 'unknown' | 'conflicting'
export type Fhs7Outcome = 'positive' | 'negative' | 'indeterminate'

export type EvidenceKind = 'person' | 'event' | 'assertion' | 'coverage'

export interface EvidenceLink {
  readonly kind: EvidenceKind
  readonly id: string
  /** Stable, locale-independent rationale/evidence code for presentation. */
  readonly labelKey: string
}

export type Fhs7RationaleCode =
  | 'positive.firstDegreeBreastOrOvarian'
  | 'positive.bilateralBreast'
  | 'positive.maleBreast'
  | 'positive.sameWomanBoth'
  | 'positive.breastBefore50'
  | 'positive.twoRelativesBreastOrOvarian'
  | 'positive.twoRelativesBreastOrBowel'
  | 'negative.explicitCoverage'
  | 'unknown.noFirstDegreeRecorded'
  | 'unknown.noCandidates'
  | 'unknown.ageNotPrecise'
  | 'unknown.ageCrossesCutoff'
  | 'unknown.missingSexOrSite'
  | 'unknown.unsupportedNegative'
  | 'conflicting.unresolvedEvidence'
  | 'conflicting.uncertainKinship'
  | 'conflicting.noProband'
  | 'unknown.noProband'
  | 'coverage.firstDegreeRelatives'
  | 'coverage.halfSibling'
  | 'coverage.siblingDegreeUnresolved'
  | 'coverage.familyBranches'
  | 'coverage.missingParent'
  | 'coverage.bowelSite'
  | 'coverage.uncertainRelationship'
  | 'evidence.person'
  | 'evidence.event'
  | 'evidence.assertion'

export interface Fhs7ItemResult {
  readonly id: Fhs7ItemId
  readonly status: Fhs7Status
  readonly rationaleCode: Fhs7RationaleCode
  readonly evidence: readonly EvidenceLink[]
}

export interface Fhs7Evaluation {
  readonly instrument: typeof FHS7_INSTRUMENT
  readonly version: typeof FHS7_VERSION
  readonly sourceIds: readonly string[]
  readonly outcome: Fhs7Outcome
  readonly items: readonly Fhs7ItemResult[]
  readonly evidence: readonly EvidenceLink[]
  readonly coverage: {
    readonly relativeCount: number
    readonly firstDegreeCount: number
    /** Siblings sharing one, not both, biological parents with the proband. */
    readonly halfSiblingCount: number
    readonly familyBranchesComplete: boolean
  }
  readonly openQuestions: readonly string[]
}

const ITEM_IDS: readonly Fhs7ItemId[] = [
  'FHS7-01',
  'FHS7-02',
  'FHS7-03',
  'FHS7-04',
  'FHS7-05',
  'FHS7-06',
  'FHS7-07',
]

const SITE_CONCEPT: Partial<Record<'breast' | 'ovary' | 'colorectal', FactConcept>> = {
  breast: 'history.priorBreastCancer',
  ovary: 'history.priorOvarianCancer',
  colorectal: 'history.priorColorectalCancer',
}

const personLink = (person: Person): EvidenceLink => ({
  kind: 'person',
  id: String(person.id),
  labelKey: 'evidence.person',
})
const eventLink = (event: CancerEvent): EvidenceLink => ({
  kind: 'event',
  id: String(event.id),
  labelKey: 'evidence.event',
})
const assertionLink = (assertionId: AssertionId): EvidenceLink => ({
  kind: 'assertion',
  id: String(assertionId),
  labelKey: 'evidence.assertion',
})
const coverageLink = (id: string, labelKey: Fhs7RationaleCode): EvidenceLink => ({
  kind: 'coverage',
  id,
  labelKey,
})

function booleanFact(model: ReadModel, personId: PersonId, concept: FactConcept): boolean | undefined {
  const normalized = effectiveNormalized(model, personId, concept)
  return normalized?.kind === 'boolean' && typeof normalized.value === 'boolean'
    ? normalized.value
    : undefined
}

/** Explicit confirmed disease evidence only; absence of an event is not a negative. */
function positiveSite(
  model: ReadModel,
  person: Person,
  site: 'breast' | 'ovary' | 'colorectal',
): readonly EvidenceLink[] {
  const links: EvidenceLink[] = []
  for (const event of model.cancerEvents.filter((entry) => entry.personId === person.id && entry.site === site)) {
    links.push(eventLink(event))
    for (const assertionId of event.evidenceAssertionIds) links.push(assertionLink(assertionId))
  }
  const concept = SITE_CONCEPT[site]
  if (concept !== undefined && booleanFact(model, person.id, concept) === true) {
    const fact = model.effectiveFacts[factKey(person.id, concept)]
    if (fact !== undefined) links.push(assertionLink(fact.assertionId))
  }
  return links
}

/** A confirmed, explicit 'no history' fact. Never inferred from a blank branch. */
function negativeSite(
  model: ReadModel,
  person: Person,
  site: 'breast' | 'ovary' | 'colorectal',
): EvidenceLink | undefined {
  const concept = SITE_CONCEPT[site]
  if (concept === undefined || booleanFact(model, person.id, concept) !== false) return undefined
  const fact = model.effectiveFacts[factKey(person.id, concept)]
  return fact === undefined ? undefined : assertionLink(fact.assertionId)
}

function relevantConflicts(model: ReadModel, concepts: readonly FactConcept[]): readonly EvidenceLink[] {
  return model.reviewQueue
    .filter((item: ReviewItem) => item.status !== 'rejected' && concepts.includes(item.concept))
    .map((item) => assertionLink(item.assertionId))
}

interface AgeFinding {
  readonly early: readonly EvidenceLink[]
  readonly later: readonly EvidenceLink[]
  readonly unresolved: readonly EvidenceLink[]
}

/**
 * A precise age below 50 is positive. A precise age at or above 50 is evidence
 * against early onset for that woman. An interval that crosses the cutoff or an
 * approximate point age is unresolved, never silently rounded down.
 */
function breastAgeFinding(model: ReadModel, person: Person): AgeFinding {
  const early: EvidenceLink[] = []
  const later: EvidenceLink[] = []
  const unresolved: EvidenceLink[] = []
  const sources: Array<{ years: number; upperBound?: number; approximate?: boolean; link: EvidenceLink }> = []

  for (const event of model.cancerEvents.filter((entry) => entry.personId === person.id && entry.site === 'breast')) {
    const age = event.diagnosisAge
    if (age === undefined) {
      unresolved.push(eventLink(event))
      continue
    }
    sources.push({ ...age, link: eventLink(event) })
  }
  const fact = model.effectiveFacts[factKey(person.id, 'cancer.diagnosisAge')]
  const normalized = fact?.normalized
  if (fact !== undefined && normalized?.kind === 'integer' && positiveSite(model, person, 'breast').length > 0) {
    const link = assertionLink(fact.assertionId)
    if (!sources.some((entry) => entry.link.id === link.id)) {
      sources.push({
        years: normalized.value,
        ...(normalized.lowerBound === undefined ? {} : { lowerBound: normalized.lowerBound }),
        ...(normalized.upperBound === undefined ? {} : { upperBound: normalized.upperBound }),
        ...(normalized.approximate === undefined ? {} : { approximate: normalized.approximate }),
        link,
      })
    }
  }

  for (const source of sources) {
    if (source.upperBound !== undefined) {
      if (source.upperBound < 50) early.push(source.link)
      else unresolved.push(source.link)
    } else if (source.approximate === true) {
      unresolved.push(source.link)
    } else if (source.years < 50) {
      early.push(source.link)
    } else {
      later.push(source.link)
    }
  }
  return { early, later, unresolved }
}

interface EvaluationInput {
  readonly positives: readonly EvidenceLink[]
  readonly negatives: readonly EvidenceLink[]
  readonly coverage: readonly EvidenceLink[]
  readonly conflicts: readonly EvidenceLink[]
  readonly positiveCode: Fhs7RationaleCode
  readonly negativeCode: Fhs7RationaleCode
  readonly conflictCode?: Fhs7RationaleCode
  readonly unknownCode: Fhs7RationaleCode
}

function decide(input: EvaluationInput): Pick<Fhs7ItemResult, 'status' | 'rationaleCode' | 'evidence'> {
  const dedupe = (links: readonly EvidenceLink[]): readonly EvidenceLink[] => {
    const seen = new Set<string>()
    return links.filter((link) => {
      const key = `${link.kind}:${link.id}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }
  if (input.positives.length > 0) {
    return {
      status: 'yes',
      rationaleCode: input.positiveCode,
      evidence: dedupe([...input.positives, ...input.coverage]),
    }
  }
  if (input.conflicts.length > 0) {
    return {
      status: 'conflicting',
      rationaleCode: input.conflictCode ?? 'conflicting.unresolvedEvidence',
      evidence: dedupe([...input.conflicts, ...input.coverage]),
    }
  }
  if (input.negatives.length > 0) {
    return {
      status: 'no',
      rationaleCode: input.negativeCode,
      evidence: dedupe([...input.negatives, ...input.coverage]),
    }
  }
  return {
    status: 'unknown',
    rationaleCode: input.unknownCode,
    evidence: dedupe([...input.coverage, ...input.conflicts]),
  }
}

/** Evaluate a confirmed aggregate. Pure, stable and independent of locale. */
export function evaluateFhs7(assessment: Assessment): Fhs7Evaluation {
  const model = buildReadModel(assessment)
  const proband = model.persons.find((person) => person.isProband && isConfirmedEntity(person))
  const parents = proband === undefined ? [] : biologicalParentsOf(assessment, proband.id)
  const children = proband === undefined ? [] : biologicalChildrenOf(assessment, proband.id)
  // Family scope is blood kinship through confirmed common ancestry or direct
  // descent: ancestors and their biological descendants. It retains collateral
  // relatives (a parent's sibling, a cousin, a niece) while excluding an
  // unrelated co-parent reached through the proband's child, partners, adoptive
  // links, proposed edges and uncertain kinship. Degree is audited separately.
  const familyIds = new Set<PersonId>(
    proband === undefined ? [] : biologicalFamilyOf(assessment, proband.id).map((person) => person.id),
  )
  const relatives = model.persons.filter(
    (person) => person.id !== proband?.id && familyIds.has(person.id) && isConfirmedEntity(person),
  )
  const siblingIds = new Set<PersonId>(
    parents.flatMap((parent) =>
      biologicalChildrenOf(assessment, parent.id)
        .filter((person) => person.id !== proband?.id)
        .map((person) => person.id),
    ),
  )
  // Only a confirmed full sibling is first degree. A confirmed half-sibling is
  // second degree and stays eligible for broader family-history items. A shared
  // parent without evidence about the other parent is unresolved: it can never
  // make item 01 positive and its uncertainty is kept in the evidence trace.
  const parentIds = new Set(parents.map((person) => person.id))
  const fullSiblingIds = new Set<PersonId>()
  const halfSiblingIds = new Set<PersonId>()
  const unresolvedSiblingIds: PersonId[] = []
  for (const id of siblingIds) {
    const sibling = assessment.persons[id]
    if (sibling === undefined || !isConfirmedEntity(sibling)) continue
    const ownParents = biologicalParentsOf(assessment, id)
    const shared = ownParents.filter((person) => parentIds.has(person.id))
    const unresolvedLink = parents.some(
      (parent) =>
        !shared.some((person) => person.id === parent.id) &&
        ['proposed', 'uncertain'].includes(lineageStatus(assessment, parent.id, id)),
    )
    if (shared.length === 2 && parents.length >= 2) {
      fullSiblingIds.add(id)
    } else if (!unresolvedLink && shared.length === 1 && ownParents.length >= 2) {
      halfSiblingIds.add(id)
    } else {
      unresolvedSiblingIds.push(id)
    }
  }
  const firstDegree = new Set<PersonId>([
    ...parents.map((person) => person.id),
    ...children.map((person) => person.id),
    ...fullSiblingIds,
  ])
  const familyBranchesComplete =
    proband !== undefined &&
    parents.length === 2 &&
    parents.every(
      (parent) =>
        biologicalParentsOf(assessment, parent.id).filter((person) => isConfirmedEntity(person)).length === 2,
    )
  const branchCoverage = [
    coverageLink('family-branches', familyBranchesComplete ? 'coverage.familyBranches' : 'coverage.missingParent'),
  ]
  const unresolvedRelationships = Object.values(assessment.relationships).filter(
    (relationship) =>
      relationship.status !== 'rejected' &&
      (relationship.kind === 'uncertain' || relationship.ambiguity !== 'none'),
  )
  const kinshipConflicts = unresolvedRelationships.map((relationship) =>
    coverageLink(String(relationship.id), 'coverage.uncertainRelationship'),
  )

  if (proband === undefined) {
    const items = ITEM_IDS.map((id) => ({
      id,
      status: 'unknown' as const,
      rationaleCode: 'unknown.noProband' as const,
      evidence: [coverageLink('missing-proband', 'coverage.missingParent')],
    }))
    return {
      instrument: FHS7_INSTRUMENT,
      version: FHS7_VERSION,
      sourceIds: [FHS7_SOURCE_ID],
      outcome: 'indeterminate',
      items,
      evidence: items.flatMap((item) => item.evidence),
      coverage: { relativeCount: 0, firstDegreeCount: 0, halfSiblingCount: 0, familyBranchesComplete: false },
      openQuestions: [
        'FHS7_ITEM7_WORDING',
        'FHS7_87_6_56_4_DISPLAY',
        'FHS7_BRAZIL_APPLICABILITY',
      ],
    }
  }

  const firstDegreeRelatives = relatives.filter((person) => firstDegree.has(person.id))
  const firstDegreeCoverage = [
    ...branchCoverage,
    coverageLink('first-degree', 'coverage.firstDegreeRelatives'),
    ...(halfSiblingIds.size > 0 ? [coverageLink('half-sibling', 'coverage.halfSibling')] : []),
    ...(unresolvedSiblingIds.length > 0
      ? [coverageLink('sibling-degree-unresolved', 'coverage.siblingDegreeUnresolved')]
      : []),
  ]
  const positiveFirstDegree = firstDegreeRelatives.flatMap((person) => [
    ...positiveSite(model, person, 'breast'),
    ...positiveSite(model, person, 'ovary'),
  ])
  const firstDegreeNegatives = firstDegreeRelatives.flatMap((person) => {
    const breast = negativeSite(model, person, 'breast')
    const ovary = negativeSite(model, person, 'ovary')
    return breast === undefined || ovary === undefined ? [] : [breast, ovary]
  })
  // Cancer in a sibling whose degree is unresolved must keep item 01 from
  // becoming positive or negative. The underlying person/event ids remain in
  // the evidence trace so the reviewer can see what needs clarification.
  const unresolvedSiblingEvidence = unresolvedSiblingIds.flatMap((id) => {
    const person = relatives.find((relative) => relative.id === id)
    if (person === undefined) return []
    const diseaseLinks = [
      ...positiveSite(model, person, 'breast'),
      ...positiveSite(model, person, 'ovary'),
    ]
    return diseaseLinks.length === 0
      ? []
      : [coverageLink(`sibling-degree-${id}`, 'conflicting.uncertainKinship'), ...diseaseLinks]
  })

  const qualifyingPeople = relatives.filter(
    (person) =>
      positiveSite(model, person, 'breast').length > 0 || positiveSite(model, person, 'ovary').length > 0,
  )
  const breastOrOvarianIds = new Set(qualifyingPeople.map((person) => String(person.id)))

  const explicitNegativeAll = (site: 'breast' | 'ovary' | 'colorectal'): readonly EvidenceLink[] => {
    const links = relatives.map((person) => negativeSite(model, person, site))
    return links.length > 0 && links.every((link) => link !== undefined)
      ? links.filter((link): link is EvidenceLink => link !== undefined)
      : []
  }

  const bilateral = relatives.flatMap((person) => {
    const lateralityFact = model.effectiveFacts[factKey(person.id, 'cancer.laterality')]
    const links: EvidenceLink[] = model.cancerEvents
      .filter((event) => event.personId === person.id && event.site === 'breast' && event.laterality === 'bilateral')
      .map(eventLink)
    if (
      lateralityFact !== undefined &&
      lateralityFact.normalized?.kind === 'category' &&
      lateralityFact.normalized.value === 'bilateral'
    ) {
      links.push(assertionLink(lateralityFact.assertionId))
    }
    return links
  })

  const men = relatives.filter((person) => person.sexAssignedAtBirth === 'male')
  const women = relatives.filter((person) => person.sexAssignedAtBirth === 'female')
  const maleBreast = men.flatMap((person) => positiveSite(model, person, 'breast'))
  const bothInOneWoman = women.flatMap((person) => {
    const breast = positiveSite(model, person, 'breast')
    const ovary = positiveSite(model, person, 'ovary')
    return breast.length > 0 && ovary.length > 0 ? [...breast, ...ovary, personLink(person)] : []
  })
  const earlyBreast = women.flatMap((person) => breastAgeFinding(model, person).early)
  const ageUnresolved = women.flatMap((person) => breastAgeFinding(model, person).unresolved)
  const knownLaterBreast = women.flatMap((person) => breastAgeFinding(model, person).later)

  const colorectal = relatives.flatMap((person) => positiveSite(model, person, 'colorectal'))
  const bowelPeople = new Set<string>([
    ...relatives
      .filter((person) => positiveSite(model, person, 'colorectal').length > 0)
      .map((person) => String(person.id)),
  ])
  const breastPeople = relatives.filter((person) => positiveSite(model, person, 'breast').length > 0)
  const bowelRelatives = relatives.filter(
    (person) => positiveSite(model, person, 'colorectal').length > 0,
  )
  // FHS-7 item 7 is breast and/or bowel cancer. Ovarian cancer does not count.
  const breastOrBowelIds = new Set<string>([
    ...breastPeople.map((person) => String(person.id)),
    ...bowelPeople,
  ])
  const breastOrBowelPositive =
    breastOrBowelIds.size >= 2 ? [...breastPeople, ...bowelRelatives].map(personLink) : []

  const breastOrOvarianPositive =
    breastOrOvarianIds.size >= 2 ? qualifyingPeople.map(personLink) : []
  const positiveCode = {
    first: 'positive.firstDegreeBreastOrOvarian' as const,
    bilateral: 'positive.bilateralBreast' as const,
    male: 'positive.maleBreast' as const,
    both: 'positive.sameWomanBoth' as const,
    early: 'positive.breastBefore50' as const,
    two: 'positive.twoRelativesBreastOrOvarian' as const,
    bowel: 'positive.twoRelativesBreastOrBowel' as const,
  }

  const items: readonly Fhs7ItemResult[] = [
    {
      id: 'FHS7-01',
      ...decide({
        positives: positiveFirstDegree,
        negatives:
          firstDegreeRelatives.length > 0 && firstDegreeNegatives.length === firstDegreeRelatives.length * 2
            ? [...firstDegreeNegatives, ...firstDegreeRelatives.map(personLink)]
            : [],
        coverage: firstDegreeCoverage,
        conflicts: [
          ...relevantConflicts(model, [
            'history.priorBreastCancer',
            'history.priorOvarianCancer',
            'cancer.site',
          ]),
          ...kinshipConflicts,
          ...unresolvedSiblingEvidence,
        ],
        positiveCode: positiveCode.first,
        negativeCode: 'negative.explicitCoverage',
        unknownCode:
          firstDegreeRelatives.length === 0
            ? 'unknown.noFirstDegreeRecorded'
            : 'unknown.unsupportedNegative',
      }),
    },
    {
      id: 'FHS7-02',
      ...decide({
        positives: bilateral,
        negatives: explicitNegativeAll('breast'),
        coverage: branchCoverage,
        conflicts: [
          ...relevantConflicts(model, ['cancer.laterality', 'history.priorBreastCancer']),
          ...kinshipConflicts,
        ],
        positiveCode: positiveCode.bilateral,
        negativeCode: 'negative.explicitCoverage',
        unknownCode: 'unknown.unsupportedNegative',
      }),
    },
    {
      id: 'FHS7-03',
      ...decide({
        positives: maleBreast,
        negatives:
          men.length > 0 && men.every((person) => negativeSite(model, person, 'breast') !== undefined)
            ? men.map((person) => negativeSite(model, person, 'breast') as EvidenceLink)
            : [],
        coverage: [...branchCoverage, ...men.map(personLink)],
        conflicts: [
          ...relevantConflicts(model, ['person.sexAssignedAtBirth', 'history.priorBreastCancer']),
          ...kinshipConflicts,
        ],
        positiveCode: positiveCode.male,
        negativeCode: 'negative.explicitCoverage',
        unknownCode: men.length === 0 ? 'unknown.noCandidates' : 'unknown.missingSexOrSite',
      }),
    },
    {
      id: 'FHS7-04',
      ...decide({
        positives: bothInOneWoman,
        negatives:
          women.length > 0 &&
          women.every(
            (person) =>
              negativeSite(model, person, 'breast') !== undefined ||
              negativeSite(model, person, 'ovary') !== undefined,
          )
            ? women.flatMap((person) => [
                negativeSite(model, person, 'breast') ?? negativeSite(model, person, 'ovary'),
              ]).filter((link): link is EvidenceLink => link !== undefined)
            : [],
        coverage: [...branchCoverage, ...women.map(personLink)],
        conflicts: [
          ...relevantConflicts(model, ['history.priorBreastCancer', 'history.priorOvarianCancer']),
          ...kinshipConflicts,
        ],
        positiveCode: positiveCode.both,
        negativeCode: 'negative.explicitCoverage',
        unknownCode: 'unknown.unsupportedNegative',
      }),
    },
    {
      id: 'FHS7-05',
      ...decide({
        positives: earlyBreast,
        negatives:
          women.length > 0 &&
          women.every(
            (person) =>
              negativeSite(model, person, 'breast') !== undefined ||
              breastAgeFinding(model, person).later.length > 0,
          )
            ? [
                ...knownLaterBreast,
                ...women
                  .filter(
                    (person) =>
                      negativeSite(model, person, 'breast') !== undefined &&
                      breastAgeFinding(model, person).later.length === 0,
                  )
                  .map((person) => negativeSite(model, person, 'breast') as EvidenceLink),
              ]
            : [],
        coverage: [...branchCoverage, ...women.map(personLink)],
        conflicts: [
          ...relevantConflicts(model, ['cancer.diagnosisAge', 'history.priorBreastCancer']),
          ...ageUnresolved,
          ...kinshipConflicts,
        ],
        positiveCode: positiveCode.early,
        negativeCode: 'negative.explicitCoverage',
        conflictCode: 'unknown.ageCrossesCutoff',
        unknownCode: ageUnresolved.length > 0 ? 'unknown.ageNotPrecise' : 'unknown.unsupportedNegative',
      }),
    },
    {
      id: 'FHS7-06',
      ...decide({
        positives: breastOrOvarianPositive,
        negatives:
          relatives.length > 0 &&
          explicitNegativeAll('breast').length > 0 &&
          explicitNegativeAll('ovary').length > 0
            ? [...explicitNegativeAll('breast'), ...explicitNegativeAll('ovary')]
            : [],
        coverage: branchCoverage,
        conflicts: [
          ...relevantConflicts(model, ['history.priorBreastCancer', 'history.priorOvarianCancer']),
          ...kinshipConflicts,
        ],
        positiveCode: positiveCode.two,
        negativeCode: 'negative.explicitCoverage',
        unknownCode: 'unknown.unsupportedNegative',
      }),
    },
    {
      id: 'FHS7-07',
      ...decide({
        positives: breastOrBowelPositive,
        negatives:
          relatives.length > 0 &&
          explicitNegativeAll('breast').length > 0 &&
          explicitNegativeAll('colorectal').length > 0
            ? [...explicitNegativeAll('breast'), ...explicitNegativeAll('colorectal')]
            : [],
        coverage: [...branchCoverage, coverageLink('bowel-site', 'coverage.bowelSite')],
        conflicts: [
          ...relevantConflicts(model, ['history.priorColorectalCancer']),
          ...kinshipConflicts,
        ],
        positiveCode: positiveCode.bowel,
        negativeCode: 'negative.explicitCoverage',
        unknownCode: colorectal.length === 0 ? 'unknown.missingSexOrSite' : 'unknown.unsupportedNegative',
      }),
    },
  ]

  const outcome: Fhs7Outcome = items.some((item) => item.status === 'yes')
    ? 'positive'
    : items.every((item) => item.status === 'no')
      ? 'negative'
      : 'indeterminate'

  const evidenceSeen = new Set<string>()
  const evidence = items.flatMap((item) => item.evidence).filter((link) => {
    const key = `${link.kind}:${link.id}`
    if (evidenceSeen.has(key)) return false
    evidenceSeen.add(key)
    return true
  })

  return {
    instrument: FHS7_INSTRUMENT,
    version: FHS7_VERSION,
    sourceIds: [FHS7_SOURCE_ID],
    outcome,
    items,
    evidence,
    coverage: {
      relativeCount: relatives.length,
      firstDegreeCount: firstDegreeRelatives.length,
      halfSiblingCount: halfSiblingIds.size,
      familyBranchesComplete,
    },
    openQuestions: [
      'FHS7_ITEM7_WORDING',
      'FHS7_87_6_56_4_DISPLAY',
      'FHS7_BRAZIL_APPLICABILITY',
    ],
  }
}
