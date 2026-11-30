/**
 * WP-13B: confirmed assessment facts to typed BCRAT calculation input.
 *
 * This adapter is pure. It reads only the canonical read model, never the
 * interface locale, a client-drafted result, or a guessed fact inferred from a
 * name, pedigree or Brazilian race/color category. Calculability is kept
 * separate from both clinical eligibility and parameter approval: this module
 * decides whether confirmed facts can be mapped; the server decides whether an
 * injected, approved bundle may be used.
 *
 * Clinical choices that remain open for Work are recorded in
 * docs/domain/bcrat-numerical-core.md and surfaced here as reason codes rather
 * than silently resolved.
 */

import { buildReadModel, factKey } from '../assessment/read-model'
import { FACT_CONCEPTS } from '../assessment/types'
import type { ConfirmedFactView } from '../assessment/read-model'
import type { Assessment, FactConcept, PersonId, ReadModel } from '../assessment'
import type {
  BcratCalculationInput,
  BcratFirstLiveBirth,
  BcratReferenceGroup,
  BcratValue,
} from './bcrat-core/types'

export const BCRAT_INSTRUMENT = 'BCRAT-v1'
export const BCRAT_MAPPING_VERSION = '1.0.0'

export type BcratMappingStatus =
  | 'eligible'
  | 'ineligible'
  | 'incomplete'
  | 'unsupported-population'
  | 'conflict'

type Resolution<T> =
  | { readonly state: 'value'; readonly value: T; readonly assertionId: string }
  | { readonly state: 'unknown'; readonly reasonCode: string }
  | { readonly state: 'absent'; readonly reasonCode: string }
  | { readonly state: 'conflict'; readonly reasonCode: string }

export interface BcratFamilyCount {
  readonly state: 'value' | 'unknown' | 'conflict'
  readonly count: number | undefined
  readonly source: 'pedigree' | 'direct' | 'pedigree-and-direct' | 'unresolved'
  readonly reasonCodes: readonly string[]
}

export interface BcratMappedAssessment {
  readonly status: BcratMappingStatus
  readonly reasonCodes: readonly string[]
  /** Present only for `eligible`; callers must never calculate otherwise. */
  readonly input: Omit<BcratCalculationInput, 'horizonEndAgeYears'> | undefined
  readonly exactAgeYears: number | undefined
  readonly referenceGroup: BcratReferenceGroup | undefined
  readonly family: BcratFamilyCount
}

/**
 * Resolve one confirmed fact together with its review queue. A pending,
 * contradicted or rejected assertion about the same fact is an evaluator
 * input: using the confirmed value anyway could change a mapped input while a
 * later review changed the outcome, so it is reported as a conflict.
 */
function resolveFact(
  model: ReadModel,
  subjectId: PersonId,
  concept: FactConcept,
  prefix: string,
): Resolution<ConfirmedFactView> {
  const disputed = model.reviewQueue.some(
    (item) => item.subjectId === subjectId && item.concept === concept,
  )
  const view = model.effectiveFacts[factKey(subjectId, concept)]
  if (view === undefined) {
    return disputed
      ? { state: 'conflict', reasonCode: `${prefix}.conflicting` }
      : { state: 'absent', reasonCode: `${prefix}.absent` }
  }
  if (disputed) return { state: 'conflict', reasonCode: `${prefix}.conflicting` }
  const normalized = view.normalized
  if (normalized === undefined) return { state: 'unknown', reasonCode: `${prefix}.unnormalized` }
  if (normalized.kind === 'missing') {
    return normalized.reason === 'conflicting'
      ? { state: 'conflict', reasonCode: `${prefix}.conflicting` }
      : { state: 'unknown', reasonCode: `${prefix}.${normalized.reason}` }
  }
  return { state: 'value', value: view, assertionId: view.assertionId }
}

function resolveInteger(
  model: ReadModel,
  subjectId: PersonId,
  concept: FactConcept,
  prefix: string,
): Resolution<number> {
  const resolved = resolveFact(model, subjectId, concept, prefix)
  if (resolved.state !== 'value') return resolved
  const normalized = resolved.value.normalized
  if (normalized?.kind !== 'integer' || !Number.isFinite(normalized.value)) {
    return { state: 'unknown', reasonCode: `${prefix}.invalid` }
  }
  return { state: 'value', value: normalized.value, assertionId: resolved.assertionId }
}

function resolveCategory(
  model: ReadModel,
  subjectId: PersonId,
  concept: FactConcept,
  prefix: string,
): Resolution<string> {
  const resolved = resolveFact(model, subjectId, concept, prefix)
  if (resolved.state !== 'value') return resolved
  const normalized = resolved.value.normalized
  if (normalized?.kind !== 'category' || normalized.value.trim().length === 0) {
    return { state: 'unknown', reasonCode: `${prefix}.invalid` }
  }
  return { state: 'value', value: normalized.value, assertionId: resolved.assertionId }
}

type ExclusionState = 'excluded' | 'clear' | 'unknown' | 'conflict'

function resolveExclusion(
  model: ReadModel,
  subjectId: PersonId,
  concept: FactConcept,
  field: string,
): { readonly state: ExclusionState; readonly reasonCode: string | undefined } {
  const resolved = resolveFact(model, subjectId, concept, `context.${field}`)
  if (resolved.state === 'conflict') {
    return { state: 'conflict', reasonCode: `context.${field}.conflicting` }
  }
  if (resolved.state !== 'value') return { state: 'unknown', reasonCode: `context.${field}.unknown` }
  const normalized = resolved.value.normalized
  if (normalized?.kind === 'boolean' && typeof normalized.value === 'boolean') {
    return normalized.value
      ? { state: 'excluded', reasonCode: `context.${field}.excluded` }
      : { state: 'clear', reasonCode: undefined }
  }
  if (normalized?.kind === 'category') {
    const code = normalized.value.trim().toLowerCase()
    if (['true', 'yes', 'present', 'positive', 'breast'].includes(code)) {
      return { state: 'excluded', reasonCode: `context.${field}.excluded` }
    }
    if (['false', 'no', 'absent', 'negative', 'none'].includes(code)) {
      return { state: 'clear', reasonCode: undefined }
    }
  }
  return { state: 'unknown', reasonCode: `context.${field}.unknown` }
}

const EXCLUSIONS: readonly { readonly field: string; readonly concept: FactConcept }[] = [
  { field: 'priorInvasiveBreastCancer', concept: FACT_CONCEPTS.HISTORY_PRIOR_BREAST_CANCER },
  { field: 'dcisOrLcis', concept: FACT_CONCEPTS.HISTORY_DCIS_OR_LCIS },
  { field: 'chestRadiationForHodgkin', concept: FACT_CONCEPTS.HISTORY_CHEST_IRRADIATION },
  { field: 'brca1OrBrca2Mutation', concept: FACT_CONCEPTS.HISTORY_BRCA1_OR_BRCA2_VARIANT },
  { field: 'rareBreastCancerSyndrome', concept: FACT_CONCEPTS.HISTORY_RARE_BREAST_CANCER_SYNDROME },
]

function biologicalParentsOf(model: ReadModel, personId: PersonId): readonly PersonId[] {
  return model.relationships
    .filter(
      (relationship) =>
        relationship.kind === 'biological_parent' && relationship.toPersonId === personId,
    )
    .map((relationship) => relationship.fromPersonId)
}

function biologicalChildrenOf(model: ReadModel, personId: PersonId): readonly PersonId[] {
  return model.relationships
    .filter(
      (relationship) =>
        relationship.kind === 'biological_parent' && relationship.fromPersonId === personId,
    )
    .map((relationship) => relationship.toPersonId)
}

/** `undefined` means sex is absent or explicitly unknown, never male. */
function isFemale(model: ReadModel, personId: PersonId): boolean | undefined {
  const person = model.persons.find((entry) => entry.id === personId)
  if (person?.sexAssignedAtBirth === 'female') return true
  if (
    person?.sexAssignedAtBirth === 'male' ||
    person?.sexAssignedAtBirth === 'intersex'
  ) {
    return false
  }
  return undefined
}

function hasConfirmedBreastCancer(model: ReadModel, personId: PersonId): boolean {
  const event = model.cancerEvents.some(
    (entry) =>
      entry.personId === personId &&
      entry.site === 'breast' &&
      entry.confirmation !== 'unknown' &&
      entry.status === 'confirmed' &&
      entry.ambiguity === 'none',
  )
  if (event) return true
  const resolved = resolveFact(
    model,
    personId,
    FACT_CONCEPTS.HISTORY_PRIOR_BREAST_CANCER,
    'history.priorBreastCancer',
  )
  const normalized = resolved.state === 'value' ? resolved.value.normalized : undefined
  return normalized?.kind === 'boolean' && normalized.value === true
}

/**
 * Count each affected biological mother, full sister and daughter once.
 * Partners, adoptive relatives, half-siblings and second-degree relatives
 * never enter the set. Zero is emitted only after explicit coverage
 * confirmation; an absent or disputed relative is never read as unaffected.
 */
export function countFirstDegreeBreastCancer(model: ReadModel): BcratFamilyCount {
  const proband = model.proband
  if (proband === undefined) {
    return {
      state: 'unknown',
      count: undefined,
      source: 'unresolved',
      reasonCodes: ['family.probandMissing'],
    }
  }
  const coverage = resolveFact(
    model,
    proband.id,
    FACT_CONCEPTS.BCRAT_FAMILY_COVERAGE_COMPLETE,
    'family.coverage',
  )
  if (coverage.state === 'conflict') {
    return {
      state: 'conflict',
      count: undefined,
      source: 'unresolved',
      reasonCodes: ['family.coverageConflicting'],
    }
  }
  const coverageValue = coverage.state === 'value' ? coverage.value.normalized : undefined
  if (coverageValue?.kind !== 'boolean' || coverageValue.value !== true) {
    return {
      state: 'unknown',
      count: undefined,
      source: 'unresolved',
      reasonCodes: ['family.coverageIncomplete'],
    }
  }

  const parents = biologicalParentsOf(model, proband.id)
  const mothers = parents.filter((id) => isFemale(model, id) === true)
  if (mothers.length !== 1 || parents.length !== 2) {
    return {
      state: 'unknown',
      count: undefined,
      source: 'unresolved',
      reasonCodes: ['family.parentageUnresolved'],
    }
  }
  const [firstParent, secondParent] = parents as readonly [PersonId, PersonId]
  const firstChildren = new Set(biologicalChildrenOf(model, firstParent))
  const secondChildren = new Set(biologicalChildrenOf(model, secondParent))
  const fullSisters = [...firstChildren].filter(
    (id) => id !== proband.id && secondChildren.has(id) && isFemale(model, id) === true,
  )
  const daughters = biologicalChildrenOf(model, proband.id).filter(
    (id) => isFemale(model, id) === true,
  )
  const unresolvedSex =
    [...firstChildren].some(
      (id) => id !== proband.id && secondChildren.has(id) && isFemale(model, id) === undefined,
    ) || biologicalChildrenOf(model, proband.id).some((id) => isFemale(model, id) === undefined)
  if (unresolvedSex) {
    return {
      state: 'unknown',
      count: undefined,
      source: 'unresolved',
      reasonCodes: ['family.relativeSexUnresolved'],
    }
  }

  const relatives = new Set<PersonId>([mothers[0]!, ...fullSisters, ...daughters])
  const relevant = new Set<PersonId>([proband.id, ...relatives])
  const disputedFamilyEvidence = model.reviewQueue.some(
    (item) =>
      relevant.has(item.subjectId) &&
      ([
        FACT_CONCEPTS.RELATIONSHIP_BIOLOGICAL_PARENT,
        FACT_CONCEPTS.PERSON_SEX_ASSIGNED_AT_BIRTH,
        FACT_CONCEPTS.CANCER_SITE,
        FACT_CONCEPTS.BCRAT_FIRST_DEGREE_BREAST_CANCER_COUNT,
      ] as readonly FactConcept[]).includes(item.concept),
  )
  if (disputedFamilyEvidence) {
    return {
      state: 'conflict',
      count: undefined,
      source: 'unresolved',
      reasonCodes: ['family.evidenceConflicting'],
    }
  }

  const pedigreeCount = [...relatives].filter((id) => hasConfirmedBreastCancer(model, id)).length
  const direct = resolveFact(
    model,
    proband.id,
    FACT_CONCEPTS.BCRAT_FIRST_DEGREE_BREAST_CANCER_COUNT,
    'family.directCount',
  )
  if (direct.state === 'conflict') {
    return {
      state: 'conflict',
      count: undefined,
      source: 'unresolved',
      reasonCodes: ['family.directCountConflicting'],
    }
  }
  if (direct.state === 'value') {
    const normalized = direct.value.normalized
    if (
      normalized?.kind !== 'integer' ||
      !Number.isInteger(normalized.value) ||
      normalized.value < 0 ||
      normalized.value > 98
    ) {
      return {
        state: 'conflict',
        count: undefined,
        source: 'unresolved',
        reasonCodes: ['family.directCountInvalid'],
      }
    }
    if (normalized.value !== pedigreeCount) {
      return {
        state: 'conflict',
        count: undefined,
        source: 'unresolved',
        reasonCodes: ['family.countConflict'],
      }
    }
    return { state: 'value', count: normalized.value, source: 'pedigree-and-direct', reasonCodes: [] }
  }
  return { state: 'value', count: pedigreeCount, source: 'pedigree', reasonCodes: [] }
}

function knownValue<T>(value: number): BcratValue<T> {
  return Number.isFinite(value)
    ? { kind: 'value', value: value as T }
    : { kind: 'unknown' }
}

/**
 * Map one authoritative assessment revision. The returned input is defined
 * only for `eligible`; callers must not calculate on any other status even
 * when an approved bundle is available.
 */
export function mapAssessmentToBcrat(assessment: Assessment): BcratMappedAssessment {
  const model = buildReadModel(assessment)
  const family = countFirstDegreeBreastCancer(model)
  const reasonCodes: string[] = [...family.reasonCodes]
  const proband = model.proband
  if (proband === undefined) {
    return {
      status: 'incomplete',
      reasonCodes: [...reasonCodes, 'proband.missing'],
      input: undefined,
      exactAgeYears: undefined,
      referenceGroup: undefined,
      family,
    }
  }

  const exclusions = EXCLUSIONS.map((specification) => ({
    field: specification.field,
    ...resolveExclusion(model, proband.id, specification.concept, specification.field),
  }))
  for (const exclusion of exclusions) {
    if (exclusion.reasonCode !== undefined) reasonCodes.push(exclusion.reasonCode)
  }

  const age = resolveInteger(
    model,
    proband.id,
    FACT_CONCEPTS.ASSESSMENT_EXACT_AGE_YEARS,
    'context.age',
  )
  let exactAgeYears: number | undefined
  if (age.state === 'value' && age.value > 0) exactAgeYears = age.value
  if (age.state === 'value') {
    const normalized = model.effectiveFacts[factKey(proband.id, FACT_CONCEPTS.ASSESSMENT_EXACT_AGE_YEARS)]
      ?.normalized
    if (
      normalized?.kind !== 'integer' ||
      normalized.lowerBound !== undefined ||
      normalized.upperBound !== undefined ||
      normalized.approximate === true
    ) {
      exactAgeYears = undefined
      reasonCodes.push('context.ageNotExact')
    }
  } else if (age.state === 'conflict') {
    reasonCodes.push('context.age.conflicting')
  } else {
    reasonCodes.push('context.ageMissing')
  }

  const populationCategory = resolveCategory(
    model,
    proband.id,
    FACT_CONCEPTS.MODEL_POPULATION_CATEGORY,
    'population.category',
  )
  const usOrigin = resolveFact(
    model,
    proband.id,
    FACT_CONCEPTS.MODEL_US_ORIGIN,
    'population.usOrigin',
  )
  const subgroup = resolveFact(
    model,
    proband.id,
    FACT_CONCEPTS.MODEL_US_REFERENCE_SUBGROUP,
    'population.subgroup',
  )
  const usOriginValue = usOrigin.state === 'value' ? usOrigin.value.normalized : undefined
  let referenceGroup: BcratReferenceGroup | undefined
  if (subgroup.state === 'value') {
    const normalized = subgroup.value.normalized
    const code =
      normalized?.kind === 'integer'
        ? normalized.value
        : normalized?.kind === 'category'
          ? Number(normalized.value)
          : Number.NaN
    if (Number.isInteger(code) && code >= 1 && code <= 11) {
      referenceGroup = code as BcratReferenceGroup
    } else {
      reasonCodes.push('population.subgroupUnsupported')
    }
  } else if (subgroup.state === 'conflict') {
    reasonCodes.push('population.subgroup.conflicting')
  } else {
    reasonCodes.push('population.subgroupUnmapped')
  }

  const populationCategoryValue =
    populationCategory.state === 'value' ? populationCategory.value : undefined
  const populationConfirmed =
    assessment.modelReferencePopulation === 'US_SEER_CANCER_STATISTICS' &&
    populationCategoryValue === 'US_SEER_CANCER_STATISTICS' &&
    usOriginValue?.kind === 'boolean' &&
    usOriginValue.value === true &&
    referenceGroup !== undefined
  if (!populationConfirmed) reasonCodes.push('population.unsupported')

  const menarche = resolveInteger(
    model,
    proband.id,
    FACT_CONCEPTS.REPRODUCTIVE_MENARCHE_AGE,
    'reproductive.menarcheAge',
  )
  const biopsy = resolveInteger(
    model,
    proband.id,
    FACT_CONCEPTS.REPRODUCTIVE_BIOPSY_COUNT,
    'reproductive.biopsyCount',
  )
  const liveBirth = resolveInteger(
    model,
    proband.id,
    FACT_CONCEPTS.REPRODUCTIVE_FIRST_LIVE_BIRTH_AGE,
    'reproductive.firstLiveBirthAge',
  )
  const nulliparous = resolveFact(
    model,
    proband.id,
    FACT_CONCEPTS.REPRODUCTIVE_NULLIPARITY,
    'reproductive.nulliparity',
  )
  const atypia = resolveCategory(
    model,
    proband.id,
    FACT_CONCEPTS.REPRODUCTIVE_ATYPIA,
    'reproductive.atypia',
  )
  for (const resolved of [menarche, biopsy, liveBirth, nulliparous, atypia]) {
    if (resolved.state === 'absent' || resolved.state === 'unknown' || resolved.state === 'conflict') {
      reasonCodes.push(resolved.reasonCode)
    }
  }

  const hasConflict =
    exclusions.some((entry) => entry.state === 'conflict') ||
    age.state === 'conflict' ||
    populationCategory.state === 'conflict' ||
    usOrigin.state === 'conflict' ||
    subgroup.state === 'conflict' ||
    family.state === 'conflict' ||
    [menarche, biopsy, liveBirth, nulliparous, atypia].some(
      (entry) => entry.state === 'conflict',
    )
  const hasExclusion = exclusions.some((entry) => entry.state === 'excluded')
  const hasUnknownExclusion = exclusions.some((entry) => entry.state === 'unknown')
  const outsidePublicRange =
    exactAgeYears !== undefined && (exactAgeYears < 35 || exactAgeYears > 85)
  if (outsidePublicRange) reasonCodes.push('context.ageOutsidePublicApplicability')

  const reproductiveAbsent =
    menarche.state === 'absent' ||
    biopsy.state === 'absent' ||
    atypia.state === 'absent' ||
    (nulliparous.state === 'absent' && liveBirth.state === 'absent')

  let status: BcratMappingStatus
  if (hasConflict) status = 'conflict'
  else if (hasExclusion || outsidePublicRange) status = 'ineligible'
  else if (!populationConfirmed) status = 'unsupported-population'
  else if (
    exactAgeYears === undefined ||
    hasUnknownExclusion ||
    family.state !== 'value' ||
    reproductiveAbsent
  ) {
    status = 'incomplete'
  } else {
    status = 'eligible'
  }

  if (status !== 'eligible' || exactAgeYears === undefined || referenceGroup === undefined) {
    return {
      status,
      reasonCodes,
      input: undefined,
      exactAgeYears,
      referenceGroup,
      family,
    }
  }

  const nulliparousValue = nulliparous.state === 'value' ? nulliparous.value.normalized : undefined
  const firstLiveBirth: BcratFirstLiveBirth =
    nulliparousValue?.kind === 'boolean' && nulliparousValue.value === true
      ? { kind: 'nulliparous' }
      : liveBirth.state === 'value'
        ? { kind: 'age', ageYears: liveBirth.value }
        : { kind: 'unknown' }

  const biopsyValue = biopsy.state === 'value' ? biopsy.value : undefined
  const atypiaValue = atypia.state === 'value' ? atypia.value : undefined
  const atypicalHyperplasia =
    biopsyValue === undefined || biopsyValue === 0 || atypiaValue === undefined
      ? 'unknown'
      : atypiaValue === 'present'
        ? 'present'
        : atypiaValue === 'absent'
          ? 'absent'
          : 'unknown'
  if ((biopsyValue === undefined || biopsyValue === 0) && atypiaValue !== undefined) {
    reasonCodes.push('reproductive.atypiaHeldUnknownWithoutBiopsy')
  }

  return {
    status,
    reasonCodes,
    exactAgeYears,
    referenceGroup,
    family,
    input: {
      referencePopulation: 'US_SEER_CANCER_STATISTICS',
      referenceGroup,
      assessmentAgeYears: exactAgeYears,
      ageAtMenarche: knownValue(menarche.state === 'value' ? menarche.value : Number.NaN),
      ageAtFirstLiveBirth: firstLiveBirth,
      biopsyCount: knownValue(biopsyValue ?? Number.NaN),
      atypicalHyperplasia,
      firstDegreeBreastCancerCount: knownValue(
        family.state === 'value' && family.count !== undefined ? family.count : Number.NaN,
      ),
    },
  }
}
