/**
 * Deterministic pedigree-aware layout for ordinary three-generation families.
 * It uses only recorded people and relationships: missing branches are never
 * invented to make the picture symmetrical. No graph-layout dependency is
 * required, so no third-party rendering license is introduced.
 */

import {
  ancestorsOf,
  biologicalParentsOf,
  buildReadModel,
  compareById,
  isConfirmedEntity,
  probandOf,
} from '../../domain/assessment'
import type {
  Assessment,
  CancerSite,
  FamilyRelationship,
  Person,
  PersonId,
  RelationshipKind,
} from '../../domain/assessment'

export type Branch = 'maternal' | 'paternal' | 'proband' | 'other'

export interface PedigreeNodeLayout {
  readonly person: Person
  readonly x: number
  readonly y: number
  readonly generation: number
  readonly branch: Branch
  readonly cancerSites: readonly CancerSite[]
  readonly distinctPrimaryCount: number
  readonly deceased: boolean
  readonly uncertain: boolean
}

export interface PedigreeEdgeLayout {
  readonly relationship: FamilyRelationship
  readonly path: string
  readonly kind: RelationshipKind
  readonly dashed: boolean
  readonly dotted: boolean
  readonly label?: string
  readonly labelX: number
  readonly labelY: number
}

export interface PedigreeUnionLayout {
  readonly id: string
  readonly parentIds: readonly PersonId[]
  readonly childIds: readonly PersonId[]
  readonly x1: number
  readonly x2: number
  readonly y: number
}

/**
 * Presentation-only descent from a confirmed two-parent union to one child.
 * This is not a domain relationship: the canonical graph is unchanged.
 */
export interface PedigreeDescentLayout {
  readonly id: string
  readonly unionId: string
  readonly childId: PersonId
  readonly path: string
}

/** Bounds of the actually rendered marks, excluding the fixed layout padding. */
export interface PedigreeBounds {
  readonly minX: number
  readonly minY: number
  readonly maxX: number
  readonly maxY: number
}

export interface PedigreeLayout {
  readonly nodes: readonly PedigreeNodeLayout[]
  readonly edges: readonly PedigreeEdgeLayout[]
  readonly unions: readonly PedigreeUnionLayout[]
  readonly descents: readonly PedigreeDescentLayout[]
  readonly generations: readonly number[]
  /** Fixed drawing canvas, retained for the advanced studio's view behavior. */
  readonly width: number
  readonly height: number
  readonly bounds: PedigreeBounds
}

export const NODE_HALF_HEIGHT = 23
const GENERATION_GAP = 158
const SIBLING_GAP = 76
const LABEL_CHAR_WIDTH = 8

/** Approximate rendered label width so sibling nodes cannot overlap their names. */
function labelWidth(person: Person): number {
  const characters = person.displayName?.length ?? person.id.length
  return Math.max(72, characters * LABEL_CHAR_WIDTH + 20)
}

function generationOf(
  assessment: Assessment,
  person: Person,
  cache: Map<string, number>,
  visiting: Set<string>,
): number {
  const cached = cache.get(person.id)
  if (cached !== undefined) return cached
  if (visiting.has(person.id)) return 0
  visiting.add(person.id)
  const parents = biologicalParentsOf(assessment, person.id)
  const generation = parents.length === 0
    ? 0
    : Math.max(...parents.map((parent) => generationOf(assessment, parent, cache, visiting) + 1))
  visiting.delete(person.id)
  cache.set(person.id, generation)
  return generation
}

function branchOf(assessment: Assessment, person: Person): Branch {
  const proband = probandOf(assessment)
  if (person.id === proband?.id) return 'proband'
  const parents = proband ? biologicalParentsOf(assessment, proband.id) : []
  const mother = parents.find((parent) => parent.sexAssignedAtBirth === 'female')
  const father = parents.find((parent) => parent.sexAssignedAtBirth === 'male')
  const maternal = mother ? [mother, ...ancestorsOf(assessment, mother.id)] : []
  const paternal = father ? [father, ...ancestorsOf(assessment, father.id)] : []
  if (maternal.some((relative) => relative.id === person.id)) return 'maternal'
  if (paternal.some((relative) => relative.id === person.id)) return 'paternal'
  return 'other'
}

const branchRank: Record<Branch, number> = {
  maternal: 0,
  paternal: 1,
  proband: 2,
  other: 3,
}

/** Build stable coordinates and notation metadata from an assessment. */
export function layoutPedigree(assessment: Assessment): PedigreeLayout {
  const readModel = buildReadModel(assessment)
  const cache = new Map<string, number>()
  const people = readModel.persons.slice().sort(compareById)
  const generations = new Map<string, number>()
  const branches = new Map<string, Branch>()

  for (const person of people) {
    generations.set(person.id, generationOf(assessment, person, cache, new Set()))
    branches.set(person.id, branchOf(assessment, person))
  }

  const generationNumbers = [...new Set(generations.values())].sort((a, b) => a - b)
  const coordinates = new Map<string, { x: number; y: number }>()
  const orderedByGeneration = new Map<number, Person[]>()

  for (const generation of generationNumbers) {
    const group = people
      .filter((person) => generations.get(person.id) === generation)
      .slice()
      .sort((a, b) => {
        const branchDifference = branchRank[branches.get(a.id) ?? 'other'] - branchRank[branches.get(b.id) ?? 'other']
        return branchDifference !== 0 ? branchDifference : compareById(a, b)
      })
    orderedByGeneration.set(generation, group)
  }

  for (const generation of generationNumbers) {
    const group = orderedByGeneration.get(generation) ?? []
    group.forEach((person, index) => {
      const parents = biologicalParentsOf(assessment, person.id)
      const parentCoordinates = parents.map((parent) => coordinates.get(parent.id)?.x)
      const hasPositionedParents = parentCoordinates.length > 0 && parentCoordinates.every((x) => x !== undefined)
      let x: number
      if (hasPositionedParents) {
        x = (parentCoordinates as number[]).reduce((sum, value) => sum + value, 0) / parentCoordinates.length
        const key = parents.map((parent) => parent.id).sort().join('|')
        const siblings = group.filter((candidate) =>
          biologicalParentsOf(assessment, candidate.id)
            .map((parent) => parent.id)
            .sort()
            .join('|') === key,
        )
        const siblingIndex = siblings.findIndex((candidate) => candidate.id === person.id)
        x += (siblingIndex - (siblings.length - 1) / 2) * SIBLING_GAP
      } else {
        x = 130 + index * 172
      }
      coordinates.set(person.id, { x, y: 82 + generation * GENERATION_GAP })
    })
  }

  // Names are wider than the symbols. Space each generation by label extent so
  // long synthetic names never collide, while preserving the recorded order.
  for (const group of orderedByGeneration.values()) {
    let previousX: number | undefined
    let previousWidth = 0
    for (const person of group.slice().sort((a, b) => (coordinates.get(a.id)?.x ?? 0) - (coordinates.get(b.id)?.x ?? 0))) {
      const position = coordinates.get(person.id)
      if (position === undefined) continue
      const width = labelWidth(person)
      const x =
        previousX === undefined
          ? position.x
          : Math.max(position.x, previousX + (previousWidth + width) / 2 + 18)
      coordinates.set(person.id, { x, y: position.y })
      previousX = x
      previousWidth = width
    }
  }

  const nodes: PedigreeNodeLayout[] = people.map((person) => {
    const cancerEvents = readModel.cancerEvents.filter((event) => event.personId === person.id)
    return {
      person,
      x: coordinates.get(person.id)?.x ?? 130,
      y: coordinates.get(person.id)?.y ?? 82,
      generation: generations.get(person.id) ?? 0,
      branch: branches.get(person.id) ?? 'other',
      cancerSites: [...new Set(cancerEvents.map((event) => event.site))],
      distinctPrimaryCount: new Set(
        cancerEvents.map((event) => event.distinctPrimaryGroup ?? event.id),
      ).size,
      deceased: person.vitalStatus === 'deceased',
      uncertain: person.ambiguity !== 'none' || person.status !== 'confirmed',
    }
  })

  const unions: PedigreeUnionLayout[] = []
  const edges: PedigreeEdgeLayout[] = []
  const childGroups = new Map<string, Person[]>()

  for (const child of people) {
    const parents = biologicalParentsOf(assessment, child.id)
    if (parents.length !== 2) continue
    const key = parents.map((parent) => parent.id).sort().join('|')
    childGroups.set(key, [...(childGroups.get(key) ?? []), child])
  }

  for (const [key, children] of childGroups) {
    const parentIds = key.split('|') as PersonId[]
    const first = coordinates.get(parentIds[0] as PersonId)
    const second = coordinates.get(parentIds[1] as PersonId)
    if (first === undefined || second === undefined) continue
    const y = Math.max(first.y, second.y) + 34
    unions.push({
      id: `union_${key}`,
      parentIds,
      childIds: children.map((child) => child.id),
      x1: Math.min(first.x, second.x),
      x2: Math.max(first.x, second.x),
      y,
    })
  }

  const unionForChild = (childId: PersonId): PedigreeUnionLayout | undefined =>
    unions.find((union) => union.childIds.includes(childId))

  const descents: PedigreeDescentLayout[] = []
  for (const union of unions) {
    const unionX = (union.x1 + union.x2) / 2
    for (const childId of union.childIds) {
      const child = coordinates.get(childId)
      if (child === undefined) continue
      const childTop = child.y - NODE_HALF_HEIGHT
      descents.push({
        id: `descent_${union.id}_${childId}`,
        unionId: union.id,
        childId,
        path: `M ${unionX} ${union.y} L ${unionX} ${childTop} L ${child.x} ${childTop}`,
      })
    }
  }

  for (const relationship of Object.values(assessment.relationships).slice().sort(compareById)) {
    // A rejected link stays in the record for provenance, but must not be drawn
    // as an uncertain edge. Genuinely ambiguous links remain visible below.
    if (relationship.status === 'rejected') continue
    const from = coordinates.get(relationship.fromPersonId)
    const to = coordinates.get(relationship.toPersonId)
    if (from === undefined || to === undefined) continue
    const confirmed = isConfirmedEntity(relationship)
    const dotted = relationship.kind === 'adoptive_parent'
    const dashed = !confirmed || dotted || relationship.kind === 'uncertain'
    const label = dashed
      ? relationship.kind === 'adoptive_parent'
        ? 'A'
        : relationship.kind === 'uncertain' || relationship.ambiguity !== 'none'
          ? '?'
          : undefined
      : undefined

    let path: string
    if (
      relationship.kind === 'biological_parent' &&
      confirmed &&
      unionForChild(relationship.toPersonId) !== undefined
    ) {
      const union = unionForChild(relationship.toPersonId) as PedigreeUnionLayout
      const unionX = (union.x1 + union.x2) / 2
      path = `M ${from.x} ${from.y + NODE_HALF_HEIGHT} L ${from.x} ${union.y} L ${unionX} ${union.y}`
    } else if (relationship.kind === 'partner') {
      path = `M ${from.x} ${from.y} L ${to.x} ${to.y}`
    } else {
      const midY = (from.y + to.y) / 2
      path = `M ${from.x} ${from.y + NODE_HALF_HEIGHT} L ${from.x} ${midY} L ${to.x} ${midY} L ${to.x} ${to.y - NODE_HALF_HEIGHT}`
    }

    edges.push({
      relationship,
      path,
      kind: relationship.kind,
      dashed,
      dotted,
      ...(label ? { label } : {}),
      labelX: (from.x + to.x) / 2,
      labelY: (from.y + to.y) / 2,
    })
  }

  const allX = [...coordinates.values()].map((point) => point.x)
  const allY = [...coordinates.values()].map((point) => point.y)
  const rightEdge = Math.max(
    ...nodes.map((node) => node.x + Math.max(labelWidth(node.person) / 2, 24) + 24),
    ...allX.map((x) => x + 120),
  )

  // Generation captions sit at the content edge in the patient tree, and names
  // extend below the symbol. The SVG uses a 12.5px label font, so a tight
  // per-character estimate keeps the fitted frame on drawn marks, not on the
  // wider spacing reservation used by the advanced studio canvas.
  const boundHalfWidth = (node: PedigreeNodeLayout): number =>
    Math.max(24, (node.person.displayName?.length ?? node.person.id.length) * 3 + 6)
  const xs = [
    ...nodes.flatMap((node) => [node.x - boundHalfWidth(node), node.x + boundHalfWidth(node)]),
    ...edges.flatMap((edge) => [edge.labelX - 12, edge.labelX + 12]),
    ...unions.flatMap((union) => [union.x1, union.x2]),
  ]
  const ys = [
    ...generationNumbers.map((generation) => {
      const sample = nodes.find((node) => node.generation === generation)
      return sample === undefined ? 26 : sample.y - NODE_HALF_HEIGHT - 22
    }),
    ...nodes.flatMap((node) => [
      node.y - NODE_HALF_HEIGHT,
      node.y + NODE_HALF_HEIGHT + 42,
    ]),
    ...edges.flatMap((edge) => [edge.labelY - 12, edge.labelY + 12]),
    ...unions.map((union) => union.y),
  ]
  const bounds: PedigreeBounds = {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  }

  return {
    nodes,
    edges,
    unions,
    descents,
    generations: generationNumbers,
    width: Math.max(760, rightEdge),
    height: Math.max(420, ...allY.map((y) => y + 120)),
    bounds,
  }
}
