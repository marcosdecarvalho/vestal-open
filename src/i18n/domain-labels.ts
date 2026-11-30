/**
 * Presentation-only labels for stable domain codes.
 *
 * These helpers localize UI-generated field names and enum values. They never
 * touch identifiers, stored values, source quotations or frozen report
 * snapshots. A code without a known label is returned unchanged so audit
 * output can never be silently invented or reinterpreted.
 */

import type { Locale } from './locale'
import { patientT } from '../features/patient-workspace/messages'
import { studioT } from '../features/pedigree-studio/messages'
import { reviewT } from '../features/pedigree-studio/review-messages'

type ByLocale = Record<Locale, string>

const lookup = (dictionary: Record<string, ByLocale>, code: string, locale: Locale): string =>
  dictionary[code]?.[locale] ?? code

const translate = (
  dictionary: (locale: Locale) => (key: string) => string,
  locale: Locale,
  key: string,
): string => {
  const value = dictionary(locale)(key)
  return typeof value === 'string' && value.length > 0 ? value : key
}

const asStrings = (
  dictionary: (locale: Locale) => (key: never) => string,
): ((locale: Locale) => (key: string) => string) => dictionary as unknown as (
  locale: Locale,
) => (key: string) => string

const studio = asStrings(studioT)
const patient = asStrings(patientT)
const review = asStrings(reviewT)

const CONCEPTS: Record<string, ByLocale> = {
  'history.priorBreastCancer': {
    'pt-BR': 'Câncer de mama prévio',
    'en-US': 'Previous breast cancer',
  },
  'history.priorOvarianCancer': {
    'pt-BR': 'Câncer de ovário prévio',
    'en-US': 'Previous ovarian cancer',
  },
  'history.priorColorectalCancer': {
    'pt-BR': 'Câncer colorretal prévio',
    'en-US': 'Previous colorectal cancer',
  },
  'history.chestIrradiation': {
    'pt-BR': 'Irradiação torácica',
    'en-US': 'Chest irradiation',
  },
  'history.knownVariant': {
    'pt-BR': 'Variante conhecida',
    'en-US': 'Known variant',
  },
  'history.symptoms': {
    'pt-BR': 'Sinais ou sintomas',
    'en-US': 'Signs or symptoms',
  },
  'person.sexAssignedAtBirth': {
    'pt-BR': 'Sexo atribuído ao nascer',
    'en-US': 'Sex assigned at birth',
  },
  'person.vitalStatus': {
    'pt-BR': 'Situação vital',
    'en-US': 'Vital status',
  },
  'person.birthYear': {
    'pt-BR': 'Ano de nascimento',
    'en-US': 'Birth year',
  },
  'person.ageAtDeath': {
    'pt-BR': 'Idade ao falecimento',
    'en-US': 'Age at death',
  },
  'relationship.biologicalParent': {
    'pt-BR': 'Progenitor biológico',
    'en-US': 'Biological parent',
  },
  'relationship.adoptiveParent': {
    'pt-BR': 'Progenitor adotivo',
    'en-US': 'Adoptive parent',
  },
  'relationship.partner': {
    'pt-BR': 'Parceiro(a)',
    'en-US': 'Partner',
  },
  'cancer.site': {
    'pt-BR': 'Local do câncer',
    'en-US': 'Cancer site',
  },
  'cancer.laterality': {
    'pt-BR': 'Lateralidade',
    'en-US': 'Laterality',
  },
  'cancer.diagnosisAge': {
    'pt-BR': 'Idade no diagnóstico',
    'en-US': 'Age at diagnosis',
  },
  'cancer.distinctPrimary': {
    'pt-BR': 'Primário distinto',
    'en-US': 'Distinct primary',
  },
  'reproductive.menarcheAge': {
    'pt-BR': 'Idade da menarca',
    'en-US': 'Age at menarche',
  },
  'reproductive.firstLiveBirthAge': {
    'pt-BR': 'Idade no primeiro parto',
    'en-US': 'Age at first live birth',
  },
  'reproductive.nulliparity': {
    'pt-BR': 'Nuliparidade',
    'en-US': 'Nulliparity',
  },
  'reproductive.biopsyCount': {
    'pt-BR': 'Número de biópsias',
    'en-US': 'Biopsy count',
  },
  'reproductive.atypia': {
    'pt-BR': 'Atipia',
    'en-US': 'Atypia',
  },
  'model.populationCategory': {
    'pt-BR': 'Categoria populacional do modelo',
    'en-US': 'Model population category',
  },
  'model.usOrigin': {
    'pt-BR': 'Origem nos Estados Unidos',
    'en-US': 'US origin',
  },
  'model.usReferenceSubgroup': {
    'pt-BR': 'Subgrupo de referência nos EUA',
    'en-US': 'U.S. reference subgroup',
  },
  'assessment.exactAgeYears': {
    'pt-BR': 'Idade exata na avaliação',
    'en-US': 'Exact age at assessment',
  },
  'history.dcisOrLcis': {
    'pt-BR': 'DCIS ou LCIS prévio',
    'en-US': 'Prior DCIS or LCIS',
  },
  'history.brca1OrBrca2Variant': {
    'pt-BR': 'Variante patogênica BRCA1/BRCA2',
    'en-US': 'BRCA1/BRCA2 pathogenic variant',
  },
  'history.rareBreastCancerSyndrome': {
    'pt-BR': 'Síndrome rara de câncer de mama',
    'en-US': 'Rare breast cancer syndrome',
  },
  'bcrat.familyCoverageComplete': {
    'pt-BR': 'Cobertura familiar confirmada',
    'en-US': 'Family coverage confirmed',
  },
  'bcrat.firstDegreeBreastCancerCount': {
    'pt-BR': 'Contagem de câncer de mama em primeiro grau',
    'en-US': 'First-degree breast cancer count',
  },
}

const RELATIONSHIP_KINDS: Record<string, ByLocale> = {
  biological_parent: { 'pt-BR': 'Progenitor biológico', 'en-US': 'Biological parent' },
  adoptive_parent: { 'pt-BR': 'Progenitor adotivo', 'en-US': 'Adoptive parent' },
  partner: { 'pt-BR': 'Parceiro(a)', 'en-US': 'Partner' },
  other: { 'pt-BR': 'Outra relação', 'en-US': 'Other relationship' },
  uncertain: { 'pt-BR': 'Relação incerta', 'en-US': 'Uncertain relationship' },
}

const LATERALITY: Record<string, ByLocale> = {
  left: { 'pt-BR': 'Esquerda', 'en-US': 'Left' },
  right: { 'pt-BR': 'Direita', 'en-US': 'Right' },
  bilateral: { 'pt-BR': 'Bilateral', 'en-US': 'Bilateral' },
  unknown: { 'pt-BR': 'Desconhecida', 'en-US': 'Unknown' },
}

const SOURCE_KINDS: Record<string, ByLocale> = {
  manual: { 'pt-BR': 'Registro manual', 'en-US': 'Manual entry' },
  importedExample: { 'pt-BR': 'Exemplo importado', 'en-US': 'Imported example' },
  aiProposal: { 'pt-BR': 'Proposta sintética de IA', 'en-US': 'Synthetic AI proposal' },
  physicianCorrection: { 'pt-BR': 'Correção profissional', 'en-US': 'Physician correction' },
  inferred: { 'pt-BR': 'Inferido', 'en-US': 'Inferred' },
}

const CONFIRMATION_TIERS: Record<string, ByLocale> = {
  synthetic: { 'pt-BR': 'Sintético', 'en-US': 'Synthetic' },
  user: { 'pt-BR': 'Do visitante', 'en-US': 'Visitor' },
  physician: { 'pt-BR': 'Profissional', 'en-US': 'Physician' },
}

const POPULATIONS: Record<string, ByLocale> = {
  US_SEER_CANCER_STATISTICS: {
    'pt-BR': 'Estatísticas SEER dos Estados Unidos',
    'en-US': 'US SEER cancer statistics',
  },
  UNSPECIFIED: { 'pt-BR': 'Não especificada', 'en-US': 'Unspecified' },
}

export const conceptLabel = (code: string, locale: Locale): string => lookup(CONCEPTS, code, locale)

export const relationshipKindLabel = (code: string, locale: Locale): string =>
  lookup(RELATIONSHIP_KINDS, code, locale)

export const sexLabel = (code: string | undefined, locale: Locale): string =>
  code === undefined ? translate(studio, locale, 'studio.editor.sex.unknown') : translate(studio, locale, `studio.editor.sex.${code}`)

export const vitalStatusLabel = (code: string, locale: Locale): string =>
  translate(studio, locale, `studio.editor.vital.${code}`)

export const personAttributesLabel = (
  sex: string | undefined,
  vitalStatus: string,
  locale: Locale,
): string => `${sexLabel(sex, locale)} · ${vitalStatusLabel(vitalStatus, locale)}`

export const siteLabel = (code: string, locale: Locale): string =>
  translate(studio, locale, `studio.editor.site.${code}`)

export const lateralityLabel = (code: string, locale: Locale): string => lookup(LATERALITY, code, locale)

export const sourceKindLabel = (code: string, locale: Locale): string => lookup(SOURCE_KINDS, code, locale)

export const confirmationTierLabel = (code: string, locale: Locale): string =>
  lookup(CONFIRMATION_TIERS, code, locale)

export const fhsItemLabel = (code: string, locale: Locale): string =>
  translate(review, locale, `review.fhs.item.${code}`)

export const fhsStatusLabel = (code: string, locale: Locale): string =>
  translate(patient, locale, `patient.fhs7Item.${code}`)

export const fhsOutcomeLabel = (code: string, locale: Locale): string =>
  translate(review, locale, `review.fhs.outcome.${code}`)

export const rationaleLabel = (code: string, locale: Locale): string =>
  translate(review, locale, `review.rationale.${code}`)

export const guidancePathLabel = (code: string, locale: Locale): string =>
  translate(review, locale, `review.guidance.path.${code}`)

export const guidanceReasonLabel = (code: string, locale: Locale): string =>
  translate(review, locale, `review.guidance.reason.${code}`)

export const jurisdictionLabel = (code: string, locale: Locale): string =>
  translate(review, locale, `review.context.jurisdiction.${code}`)

export const populationLabel = (code: string, locale: Locale): string => lookup(POPULATIONS, code, locale)
