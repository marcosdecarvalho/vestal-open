/**
 * Pedigree invariants and deterministic graph queries.
 *
 * Only confirmed, unambiguous biological-parent edges participate in ancestry
 * and cycle detection. Adoptive, partner, uncertain and merely proposed edges
 * are preserved but never upgraded into biological ancestry. Functions here
 * are pure and return stably ordered results so WP-05 can render them directly.
 */

import type {
  AgeValue,
  Assessment,
  CancerEvent,
  DomainIssue,
  FamilyRelationship,
  Person,
  PersonId,
  SourceAssertion,
  YearValue,
} from './types'

export const isConfirmed = (status: string): boolean => status === 'confirmed'

export const isConfirmedEntity = (
  entity: { readonly status: string; readonly ambiguity: string },
): boolean => entity.status === 'confirmed' && entity.ambiguity === 'none'

export const compareById = <T extends { readonly id: string }>(a: T, b: T): number =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0

const issue = (code: DomainIssue['code'], message: string, path?: string): DomainIssue => ({
  code,
  message,
  ...(path ? { path } : {}),
})

const finiteNonNegative = (n: unknown): boolean =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0

export function validateAge(age: AgeValue | undefined, path?: string): DomainIssue[] {
  if (age === undefined) return []
  const issues: DomainIssue[] = []
  if (!finiteNonNegative(age.years)) {
    issues.push(issue('INVALID_AGE_BOUNDS', 'Diagnosis age must be a finite non-negative number', path))
  }
  if (age.lowerBound !== undefined && !finiteNonNegative(age.lowerBound)) {
    issues.push(issue('INVALID_AGE_BOUNDS', 'Age lower bound must be finite and non-negative', path))
  }
  if (age.upperBound !== undefined && !finiteNonNegative(age.upperBound)) {
    issues.push(issue('INVALID_AGE_BOUNDS', 'Age upper bound must be finite and non-negative', path))
  }
  if (age.lowerBound !== undefined && age.lowerBound > age.years) {
    issues.push(issue('INVALID_AGE_BOUNDS', 'Age lower bound exceeds the point value', path))
  }
  if (age.upperBound !== undefined && age.upperBound < age.years) {
    issues.push(issue('INVALID_AGE_BOUNDS', 'Age upper bound is below the point value', path))
  }
  if (
    age.lowerBound !== undefined &&
    age.upperBound !== undefined &&
    age.lowerBound > age.upperBound
  ) {
    issues.push(issue('INVALID_AGE_BOUNDS', 'Age lower bound exceeds upper bound', path))
  }
  return issues
}

export function validateYear(year: YearValue | undefined, path?: string): DomainIssue[] {
  if (year === undefined) return []
  const issues: DomainIssue[] = []
  if (!Number.isInteger(year.year)) {
    issues.push(issue('INVALID_AGE_BOUNDS', 'Birth year must be an integer', path))
  }
  if (year.lowerBound !== undefined && year.lowerBound > year.year) {
    issues.push(issue('INVALID_AGE_BOUNDS', 'Birth-year lower bound exceeds the point value', path))
  }
  if (year.upperBound !== undefined && year.upperBound < year.year) {
    issues.push(issue('INVALID_AGE_BOUNDS', 'Birth-year upper bound is below the point value', path))
  }
  return issues
}

/** Canonical key for duplicate detection. Non-parent edges are undirected. */
export function relationshipKey(relationship: FamilyRelationship): string {
  const directed =
    relationship.kind === 'biological_parent' || relationship.kind === 'adoptive_parent'
  const [a, b] = directed
    ? [relationship.fromPersonId, relationship.toPersonId]
    : [relationship.fromPersonId, relationship.toPersonId].sort()
  return `${a}|${b}|${relationship.kind}`
}

export function cancerEventKey(event: CancerEvent): string {
  return [
    event.personId,
    event.site,
    event.siteDetail ?? '',
    event.laterality ?? '',
    event.diagnosisAge?.years ?? '',
    event.distinctPrimaryGroup ?? '',
  ].join('|')
}

/** Person identities referenced by every confirmed, unambiguous relationship. */
export function biologicalEdges(assessment: Assessment): Array<[PersonId, PersonId]> {
  return Object.values(assessment.relationships)
    .filter((r) => isConfirmedEntity(r) && r.kind === 'biological_parent')
    .map((r) => [r.fromPersonId, r.toPersonId] as [PersonId, PersonId])
}

/** Returns the node ids involved in a biological-parent cycle, or an empty list. */
export function findBiologicalCycle(assessment: Assessment): PersonId[] {
  const adjacency = new Map<string, string[]>()
  for (const [parent, child] of biologicalEdges(assessment)) {
    const list = adjacency.get(parent) ?? []
    list.push(child)
    adjacency.set(parent, list)
  }
  for (const list of adjacency.values()) list.sort()

  const WHITE = 0
  const GRAY = 1
  const BLACK = 2
  const color = new Map<string, number>()
  const stack: string[] = []
  const nodes = [...new Set([...adjacency.keys(), ...[...adjacency.values()].flat()])].sort()

  const visit = (node: string): string[] | undefined => {
    color.set(node, GRAY)
    stack.push(node)
    for (const next of adjacency.get(node) ?? []) {
      const state = color.get(next) ?? WHITE
      if (state === GRAY) {
        const start = stack.indexOf(next)
        return [...stack.slice(start), next]
      }
      if (state === WHITE) {
        const found = visit(next)
        if (found) return found
      }
    }
    stack.pop()
    color.set(node, BLACK)
    return undefined
  }

  for (const node of nodes) {
    if ((color.get(node) ?? WHITE) === WHITE) {
      const found = visit(node)
      if (found) return found as PersonId[]
    }
  }
  return []
}

/** Validate an assertion's provenance spans against recorded sources. */
export function validateAssertionSpans(
  assertion: SourceAssertion,
  assessment: Assessment,
): DomainIssue[] {
  const issues: DomainIssue[] = []
  for (const span of assertion.spans) {
    const source = assessment.sources[span.sourceId]
    if (source === undefined) {
      issues.push(issue('INVALID_SPAN', 'Source span references an unknown source', 'spans'))
      continue
    }
    if (
      !Number.isInteger(span.start) ||
      !Number.isInteger(span.end) ||
      span.start < 0 ||
      span.end <= span.start ||
      span.end > source.text.length
    ) {
      issues.push(issue('INVALID_SPAN', 'Source span is not a valid half-open range', 'spans'))
      continue
    }
    if (span.quote !== undefined && span.quote !== source.text.slice(span.start, span.end)) {
      issues.push(issue('INVALID_SPAN', 'Source span quote does not match the source text', 'spans'))
    }
  }
  return issues
}

function validateEntityStatus(
  entity: { readonly status: string; readonly ambiguity: string },
  path: string,
): DomainIssue[] {
  if (entity.status === 'confirmed' && entity.ambiguity !== 'none') {
    return [
      issue(
        'AMBIGUOUS_REPORT',
        'An ambiguous report cannot create a confirmed relationship or diagnosis',
        path,
      ),
    ]
  }
  return []
}

/**
 * Evidence references must be local, subject-matched and relevant to the
 * entity that displays them. The editor links directly from nodes, edges and
 * cancer events to these assertions, so a dangling or foreign reference would
 * otherwise look like confirmed provenance.
 */
export function validateEvidenceReferences(assessment: Assessment): DomainIssue[] {
  const issues: DomainIssue[] = []

  const checkReference = (
    assertionId: string,
    expectedSubjectIds: readonly string[],
    conceptMatches: (concept: string) => boolean,
    path: string,
  ): void => {
    const assertion = assessment.assertions[assertionId]
    if (assertion === undefined) {
      issues.push(
        issue('INVALID_EVIDENCE_REFERENCE', 'Evidence assertion does not exist', path),
      )
      return
    }
    if (assertion.assessmentId !== assessment.id) {
      issues.push(
        issue('INVALID_EVIDENCE_REFERENCE', 'Evidence belongs to another assessment', path),
      )
    }
    if (!expectedSubjectIds.includes(assertion.subjectId)) {
      issues.push(
        issue('INVALID_EVIDENCE_REFERENCE', 'Evidence describes a different person', path),
      )
    }
    if (!conceptMatches(assertion.concept)) {
      issues.push(
        issue('INVALID_EVIDENCE_REFERENCE', 'Evidence concept does not describe this entity', path),
      )
    }
  }

  const personConcept = (concept: string): boolean => concept.startsWith('person.')
  const relationshipConcept = (concept: string): boolean => concept.startsWith('relationship.')
  const eventConcept = (concept: string): boolean =>
    concept.startsWith('cancer.') ||
    concept === 'history.priorBreastCancer' ||
    concept === 'history.priorOvarianCancer'

  for (const person of Object.values(assessment.persons)) {
    for (const assertionId of person.sourceAssertionIds) {
      checkReference(assertionId, [person.id], personConcept, person.id)
    }
  }

  for (const relationship of Object.values(assessment.relationships)) {
    for (const assertionId of relationship.sourceAssertionIds) {
      checkReference(
        assertionId,
        [relationship.fromPersonId, relationship.toPersonId],
        relationshipConcept,
        relationship.id,
      )
    }
  }

  for (const event of Object.values(assessment.cancerEvents)) {
    for (const assertionId of event.sourceAssertionIds) {
      checkReference(assertionId, [event.personId], eventConcept, event.id)
    }
  }

  return issues
}

/**
 * Check every aggregate-wide invariant. This is run against each candidate
 * produced by a command so an invalid command leaves the stored state intact.
 */
export function validateAssessment(assessment: Assessment): DomainIssue[] {
  const issues: DomainIssue[] = []

  const personIds = new Set(Object.keys(assessment.persons))

  for (const person of Object.values(assessment.persons)) {
    if (person.assessmentId !== assessment.id) {
      issues.push(issue('CROSS_ASSESSMENT_REFERENCE', 'Person belongs to another assessment', person.id))
    }
    issues.push(...validateYear(person.birthYear, person.id))
    issues.push(...validateAge(person.ageAtDeath, person.id))
    issues.push(...validateEntityStatus(person, person.id))
  }

  const probands = Object.values(assessment.persons).filter((p) => p.isProband)
  if (probands.length > 1) {
    issues.push(issue('MULTIPLE_PROBANDS', 'An assessment has exactly one proband', 'proband'))
  }
  if (personIds.size > 0 && probands.length === 0) {
    issues.push(issue('NO_PROBAND', 'An assessment with people must have one proband', 'proband'))
  }

  const seenRelationships = new Map<string, string>()
  for (const relationship of Object.values(assessment.relationships)) {
    if (relationship.assessmentId !== assessment.id) {
      issues.push(
        issue('CROSS_ASSESSMENT_REFERENCE', 'Relationship belongs to another assessment', relationship.id),
      )
    }
    if (!personIds.has(relationship.fromPersonId) || !personIds.has(relationship.toPersonId)) {
      issues.push(
        issue('UNKNOWN_ENTITY', 'Relationship endpoint is not a person in this assessment', relationship.id),
      )
    }
    if (relationship.fromPersonId === relationship.toPersonId) {
      issues.push(issue('SELF_LINK', 'A relationship cannot reference the same person twice', relationship.id))
    }
    const key = relationshipKey(relationship)
    const previous = seenRelationships.get(key)
    if (previous !== undefined) {
      issues.push(
        issue('DUPLICATE_LINK', `Duplicate relationship of kind ${relationship.kind}`, relationship.id),
      )
    } else {
      seenRelationships.set(key, relationship.id)
    }
    issues.push(...validateEntityStatus(relationship, relationship.id))
  }

  const cycle = findBiologicalCycle(assessment)
  if (cycle.length > 0) {
    issues.push(
      issue('BIOLOGICAL_CYCLE', `Biological ancestry cycle: ${cycle.join(' -> ')}`, 'relationships'),
    )
  }

  const seenEvents = new Map<string, string>()
  for (const event of Object.values(assessment.cancerEvents)) {
    if (event.assessmentId !== assessment.id) {
      issues.push(
        issue('CROSS_ASSESSMENT_REFERENCE', 'Cancer event belongs to another assessment', event.id),
      )
    }
    if (!personIds.has(event.personId)) {
      issues.push(issue('UNKNOWN_ENTITY', 'Cancer event subject is not a person in this assessment', event.id))
    }
    issues.push(...validateAge(event.diagnosisAge, event.id))
    issues.push(...validateEntityStatus(event, event.id))
    if (isConfirmedEntity(event)) {
      const key = cancerEventKey(event)
      const previous = seenEvents.get(key)
      if (previous !== undefined) {
        issues.push(issue('DUPLICATE_ENTITY', 'Duplicate confirmed cancer event', event.id))
      } else {
        seenEvents.set(key, event.id)
      }
    }
  }

  for (const assertion of Object.values(assessment.assertions)) {
    if (assertion.assessmentId !== assessment.id) {
      issues.push(
        issue('CROSS_ASSESSMENT_REFERENCE', 'Assertion belongs to another assessment', assertion.id),
      )
    }
    if (!personIds.has(assertion.subjectId)) {
      issues.push(issue('UNKNOWN_ENTITY', 'Assertion subject is not a person in this assessment', assertion.id))
    }
    issues.push(...validateEntityStatus(assertion, assertion.id))
    issues.push(...validateAssertionSpans(assertion, assessment))
  }

  for (const source of Object.values(assessment.sources)) {
    if (source.assessmentId !== assessment.id) {
      issues.push(issue('CROSS_ASSESSMENT_REFERENCE', 'Source belongs to another assessment', source.id))
    }
  }

  issues.push(...validateEvidenceReferences(assessment))
  return issues
}

// ---------------------------------------------------------------------------
// Deterministic queries for downstream adapters (WP-05, instruments).
// ---------------------------------------------------------------------------

export const probandOf = (assessment: Assessment): Person | undefined =>
  Object.values(assessment.persons).filter((p) => p.isProband).sort(compareById)[0]

export function biologicalParentsOf(assessment: Assessment, personId: PersonId): Person[] {
  const parentIds = biologicalEdges(assessment)
    .filter(([, child]) => child === personId)
    .map(([parent]) => parent)
  return [...new Set(parentIds)]
    .map((id) => assessment.persons[id])
    .filter((p): p is Person => p !== undefined)
    .sort(compareById)
}

export function biologicalChildrenOf(assessment: Assessment, personId: PersonId): Person[] {
  const childIds = biologicalEdges(assessment)
    .filter(([parent]) => parent === personId)
    .map(([, child]) => child)
  return [...new Set(childIds)]
    .map((id) => assessment.persons[id])
    .filter((p): p is Person => p !== undefined)
    .sort(compareById)
}

function walk(
  assessment: Assessment,
  start: PersonId,
  direction: 'ancestors' | 'descendants',
): Person[] {
  const seen = new Set<PersonId>()
  const queue: PersonId[] = [start]
  while (queue.length > 0) {
    const current = queue.shift() as PersonId
    const neighbours =
      direction === 'ancestors'
        ? biologicalParentsOf(assessment, current)
        : biologicalChildrenOf(assessment, current)
    for (const neighbour of neighbours) {
      if (neighbour.id === start || seen.has(neighbour.id)) continue
      seen.add(neighbour.id)
      queue.push(neighbour.id)
    }
  }
  return [...seen]
    .map((id) => assessment.persons[id])
    .filter((p): p is Person => p !== undefined)
    .sort(compareById)
}

export const ancestorsOf = (assessment: Assessment, personId: PersonId): Person[] =>
  walk(assessment, personId, 'ancestors')

export const descendantsOf = (assessment: Assessment, personId: PersonId): Person[] =>
  walk(assessment, personId, 'descendants')

/**
 * Blood relatives of `personId` established through confirmed common ancestry
 * or direct descent. The starting person and every confirmed ancestor are the
 * roots; only confirmed biological descendants of those roots are added.
 *
 * This retains ancestors, descendants and collateral blood relatives (a
 * parent's sibling, a cousin, a niece) while excluding an unrelated co-parent
 * reached through the person's child, because that co-parent is not a
 * descendant of any ancestor of the person. Partners, adoptive links, proposed
 * edges and uncertain kinship never create membership. Results are stably
 * ordered and exclude the starting person.
 */
export function biologicalFamilyOf(assessment: Assessment, personId: PersonId): Person[] {
  const roots = new Set<PersonId>([personId, ...ancestorsOf(assessment, personId).map((person) => person.id)])
  const seen = new Set<PersonId>(roots)
  const queue: PersonId[] = [...roots]
  while (queue.length > 0) {
    const current = queue.shift() as PersonId
    for (const child of biologicalChildrenOf(assessment, current)) {
      if (seen.has(child.id)) continue
      seen.add(child.id)
      queue.push(child.id)
    }
  }
  return [...seen]
    .filter((id) => id !== personId)
    .map((id) => assessment.persons[id])
    .filter((person): person is Person => person !== undefined)
    .sort(compareById)
}

/** How a putative parent link is recorded, preserving uncertainty. */
export function lineageStatus(
  assessment: Assessment,
  parentId: PersonId,
  childId: PersonId,
): 'confirmed' | 'proposed' | 'uncertain' | 'absent' {
  const matches = Object.values(assessment.relationships).filter(
    (r) => r.fromPersonId === parentId && r.toPersonId === childId,
  )
  if (matches.some((r) => isConfirmedEntity(r) && r.kind === 'biological_parent')) return 'confirmed'
  if (matches.some((r) => r.kind === 'uncertain' || r.ambiguity !== 'none')) return 'uncertain'
  if (matches.some((r) => r.kind === 'biological_parent')) return 'proposed'
  return 'absent'
}

/** Confirmed, unambiguous cancer events grouped into distinct primaries. */
export function findDistinctPrimaries(assessment: Assessment, personId: PersonId): CancerEvent[] {
  return Object.values(assessment.cancerEvents)
    .filter((event) => event.personId === personId && isConfirmedEntity(event))
    .sort(compareById)
}
