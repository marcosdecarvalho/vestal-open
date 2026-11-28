/**
 * Versioned, jurisdiction-scoped care-navigation catalogs.
 *
 * These rules provide routine-screening information and routing, never a
 * diagnosis or an individual risk percentage. Interface locale and BCRAT model
 * population are deliberately not inputs. Source metadata and unresolved
 * clinical questions travel with every catalog so the UI can show them.
 */

import { buildReadModel, effectiveNormalized, FACT_CONCEPTS } from '../assessment'
import type { Assessment, FactConcept, GuidanceJurisdiction, TriState } from '../assessment'
import type { Fhs7Evaluation } from './fhs7'

export const GUIDANCE_CATALOG_VERSION = '2026-11-26' as const

export type SourceStatus = 'current' | 'superseded'
export type GuidancePath =
  | 'symptomatic-evaluation'
  | 'routine-screening-information'
  | 'familial-risk-review'
  | 'incomplete-inputs'
  | 'out-of-scope'

export interface GuidanceSource {
  readonly id: string
  readonly title: string
  readonly authority: string
  readonly published: string
  readonly url: string
  readonly status: SourceStatus
  readonly note: string
}

export interface GuidanceRule {
  readonly id: string
  readonly summary: string
  readonly sourceIds: readonly string[]
  readonly applicability: string
  readonly exceptions: readonly string[]
  readonly reviewRequired: boolean
}

export interface GuidanceCatalog {
  readonly id: string
  readonly jurisdiction: Exclude<GuidanceJurisdiction, 'UNSPECIFIED'>
  readonly version: typeof GUIDANCE_CATALOG_VERSION
  readonly authority: string
  readonly adopted: string
  readonly sources: readonly GuidanceSource[]
  readonly rules: readonly GuidanceRule[]
  readonly organizedBand?: { readonly min: number; readonly max: number; readonly intervalYears: number }
  readonly requestBand?: { readonly min: number; readonly max: number }
  readonly openQuestions: readonly string[]
}

const BRAZIL: GuidanceCatalog = {
  id: 'BR-MS-INCA-2026-11',
  jurisdiction: 'BR',
  version: GUIDANCE_CATALOG_VERSION,
  authority: 'Ministério da Saúde / INCA',
  adopted: '2026-11-26',
  sources: [
    {
      id: 'BR-NT-626-2025',
      title: 'Nota Técnica nº 626/2025-CGCAN/DECAN/SAES/MS',
      authority: 'Ministério da Saúde, SAES/DECAN/CGCAN, com INCA',
      published: '2025-09-26',
      url: 'https://www.gov.br/saude/pt-br/centrais-de-conteudo/publicacoes/notas-tecnicas/2025/nota-tecnica-no-626-2025-cgcan-decan-saes-ms.pdf',
      status: 'current',
      note: 'Organized biennial screening 50–74. Access is not restricted for 40–49 or >74 without suspicious signs, on request after professional risk/benefit orientation. Prior conflicting guidance has no effect until new national guidelines.',
    },
    {
      id: 'BR-INCA-2025-09',
      title: 'INCA — mama, versão para profissionais de saúde',
      authority: 'INCA',
      published: '2025-09',
      url: 'https://www.gov.br/inca/pt-br/assuntos/cancer/tipos/mama/versao-para-profissionais-de-saude',
      status: 'current',
      note: 'Body text records the September 2025 update: priority band 50–74 biennial; outside the band by request with orientation; high-risk follow-up is individualized. Page metadata still says 2025-06-05 and is not used as the effective date.',
    },
    {
      id: 'BR-MS-ACCESS-2026-10',
      title: 'SUS amplia acesso à mamografia e ao tratamento do câncer de mama',
      authority: 'Ministério da Saúde',
      published: '2026-10-29',
      url: 'https://www.gov.br/saude/pt-br/assuntos/noticias/2026/outubro/sus-amplia-acesso-a-mamografia-e-ao-tratamento-do-cancer-de-mama',
      status: 'current',
      note: 'Access communication: any age with medical indication; 40–74 without signs or symptoms. Entry through primary care; personal/family history must be given for individualized follow-up; symptomatic people must not wait for routine mammography. Update recorded 2026-11-10.',
    },
    {
      id: 'BR-LAW-15284-2025',
      title: 'Lei nº 15.284, de 18 de dezembro de 2025',
      authority: 'Presidência da República',
      published: '2025-12-19',
      url: 'https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15284.htm',
      status: 'current',
      note: 'Legal entitlement to mammography from age 40, conforme diretrizes do Ministério da Saúde. It does not redefine the organized screening band.',
    },
    {
      id: 'BR-INCA-50-69-SUPERSEDED',
      title: 'INCA — posicionamento sobre faixa etária 50–69',
      authority: 'INCA',
      published: '2025-01-27',
      url: 'https://www.inca.gov.br/publicacoes/notas-tecnicas/posicionamento-do-inca-sobre-faixa-etaria-para-rastreamento-do-cancer-de',
      status: 'superseded',
      note: 'Superseded by Technical Note 626/2025 and the September 2025 update; retained only to document the change.',
    },
  ],
  rules: [
    {
      id: 'BR-ORGANIZED-50-74',
      summary: 'Organized population mammography every two years from 50 to 74.',
      sourceIds: ['BR-NT-626-2025', 'BR-INCA-2025-09'],
      applicability: 'Asymptomatic people in the organized screening band.',
      exceptions: ['Suspicious signs or symptoms', 'High-risk individualized follow-up'],
      reviewRequired: false,
    },
    {
      id: 'BR-ACCESS-BY-REQUEST',
      summary: 'Access is not restricted from 40 and above 74; outside the organized band this is access by request, not organized screening.',
      sourceIds: ['BR-NT-626-2025', 'BR-INCA-2025-09', 'BR-LAW-15284-2025', 'BR-MS-ACCESS-2026-10'],
      applicability: '40–49 and over 74 without suspicious signs, after professional orientation on risks and benefits.',
      exceptions: ['Suspicious signs or symptoms', 'Any age with medical indication'],
      reviewRequired: true,
    },
    {
      id: 'BR-SYMPTOMATIC-DIAGNOSTIC',
      summary: 'Suspicious signs or symptoms follow diagnostic evaluation and priority scheduling, not routine screening.',
      sourceIds: ['BR-NT-626-2025', 'BR-MS-ACCESS-2026-10'],
      applicability: 'Any age with a suspicious sign or symptom.',
      exceptions: ['No suspicious sign recorded'],
      reviewRequired: true,
    },
    {
      id: 'BR-HIGH-RISK-INDIVIDUALIZED',
      summary: 'Familial or genetic high risk and prior disease require individualized clinical follow-up.',
      sourceIds: ['BR-INCA-2025-09', 'BR-MS-ACCESS-2026-10'],
      applicability: 'Known variant, prior breast cancer/high-risk lesion, or familial-risk review signal.',
      exceptions: ['No high-risk factor recorded'],
      reviewRequired: true,
    },
  ],
  organizedBand: { min: 50, max: 74, intervalYears: 2 },
  requestBand: { min: 40, max: 200 },
  openQuestions: [
    'BR_REQUEST_BAND_LABEL',
    'BR_INCA_PAGE_METADATA_DATE',
    'DCIS_LCIS_MAPPING',
    'FHS7_BRAZIL_APPLICABILITY',
  ],
}

const UNITED_STATES: GuidanceCatalog = {
  id: 'US-USPSTF-2026-11',
  jurisdiction: 'US',
  version: GUIDANCE_CATALOG_VERSION,
  authority: 'USPSTF',
  adopted: '2026-11-26',
  sources: [
    {
      id: 'US-USPSTF-BREAST-2024',
      title: 'Breast Cancer: Screening — final recommendation statement',
      authority: 'USPSTF',
      published: '2024-04-30',
      url: 'https://www.uspreventiveservicestaskforce.org/uspstf/recommendation/breast-cancer-screening',
      status: 'current',
      note: 'Grade B: biennial mammography for women and other people assigned female at birth aged 40–74 at average risk. Grade I for age 75 and older. Applies to people without obvious related signs or symptoms; excludes high-risk variants, high-dose chest radiation, prior breast cancer or high-risk lesion.',
    },
    {
      id: 'US-JAMA-2024-5534',
      title: 'JAMA 2024;331(22):1918–1930, doi:10.1001/jama.2024.5534',
      authority: 'USPSTF / JAMA',
      published: '2024-04-30',
      url: 'https://jamanetwork.com/journals/jama/fullarticle/2818283',
      status: 'current',
      note: 'Corrections on 2024-09-30 and 2026-04-15 changed participant counts and a benefit figure reference but not grades, ages or interval. Do not quote benefit numbers from an uncorrected copy.',
    },
    {
      id: 'US-USPSTF-BRCA-2019',
      title: 'BRCA-related cancer risk assessment, genetic counseling and genetic testing',
      authority: 'USPSTF',
      published: '2019',
      url: 'https://www.uspreventiveservicestaskforce.org/uspstf/recommendation/brca-related-cancer-risk-assessment-genetic-counseling-and-genetic-testing',
      status: 'current',
      note: 'Table 5 reproduces FHS-7: one positive response initiates referral. Grade B for brief familial risk assessment in women with personal/family history or BRCA-associated ancestry; Grade D without those factors. Gail-based general-risk models are not for BRCA identification.',
    },
    {
      id: 'US-AHRQ-ES182-TABLE5',
      title: 'AHRQ Evidence Synthesis No. 182, August 2019, Table 5',
      authority: 'AHRQ / USPSTF',
      published: '2019-08',
      url: 'https://www.ncbi.nlm.nih.gov/books/NBK545866/table/appc.tab5/',
      status: 'current',
      note: 'Reproduces the seven questions and the one-positive referral rule. Direct automated retrieval encountered a reCAPTCHA interstitial; the USPSTF statement PDF was used as the primary verified reproduction.',
    },
  ],
  rules: [
    {
      id: 'US-BIENNIAL-40-74',
      summary: 'Biennial mammography for average-risk people aged 40–74.',
      sourceIds: ['US-USPSTF-BREAST-2024', 'US-JAMA-2024-5534'],
      applicability: 'Cisgender women and all other people assigned female at birth, 40–74, at average risk, without obvious related signs or symptoms.',
      exceptions: [
        'Known BRCA1/2 variant or high-risk syndrome',
        'High-dose chest radiation at a young age',
        'Previous breast cancer or high-risk lesion',
      ],
      reviewRequired: false,
    },
    {
      id: 'US-INSUFFICIENT-75+',
      summary: 'Insufficient evidence to assess benefits and harms of screening at 75 and older.',
      sourceIds: ['US-USPSTF-BREAST-2024'],
      applicability: 'People 75 or older at average risk.',
      exceptions: ['Individual clinical judgement'],
      reviewRequired: true,
    },
    {
      id: 'US-SYMPTOMATIC-EVALUATION',
      summary: 'Symptomatic people follow diagnostic evaluation rather than routine screening information.',
      sourceIds: ['US-USPSTF-BREAST-2024'],
      applicability: 'Any age with obvious related signs or symptoms.',
      exceptions: ['No sign or symptom recorded'],
      reviewRequired: true,
    },
    {
      id: 'US-FAMILIAL-RISK-REFERRAL',
      summary: 'A positive familial-risk screen initiates referral for risk assessment, not a diagnosis or mutation probability.',
      sourceIds: ['US-USPSTF-BRCA-2019', 'US-AHRQ-ES182-TABLE5'],
      applicability: 'Personal or family history, or BRCA-associated ancestry, with a positive brief familial-risk screen.',
      exceptions: ['Gail-based general-risk models are not used to identify BRCA-related risk'],
      reviewRequired: true,
    },
  ],
  organizedBand: { min: 40, max: 74, intervalYears: 2 },
  openQuestions: [
    'DCIS_LCIS_MAPPING',
    'FHS7_ITEM7_WORDING',
    'USPSTF_SYMPTOM_PREAMBLE',
    'AHRQ_TABLE5_DIRECT_RETRIEVAL',
  ],
}

const CATALOGS: Readonly<Record<Exclude<GuidanceJurisdiction, 'UNSPECIFIED'>, GuidanceCatalog>> = {
  BR: BRAZIL,
  US: UNITED_STATES,
}

export function guidanceCatalog(jurisdiction: GuidanceJurisdiction): GuidanceCatalog | undefined {
  return jurisdiction === 'UNSPECIFIED' ? undefined : CATALOGS[jurisdiction]
}

export const guidanceCatalogs = (): readonly GuidanceCatalog[] => [BRAZIL, UNITED_STATES]

export interface GuidanceInput {
  readonly assessment: Assessment
  readonly ageYears?: number
  readonly symptomatic?: boolean
  readonly knownHighRisk?: boolean
  readonly fhs7?: Fhs7Evaluation
}

export interface GuidanceOutcome {
  readonly catalogId: string
  readonly catalogVersion: typeof GUIDANCE_CATALOG_VERSION
  readonly jurisdiction: GuidanceJurisdiction
  readonly path: GuidancePath
  readonly reasonCodes: readonly string[]
  readonly ruleIds: readonly string[]
  readonly sourceIds: readonly string[]
  readonly reviewRequired: boolean
  readonly ageBand?: { readonly min: number; readonly max: number; readonly intervalYears: number }
  readonly openQuestions: readonly string[]
  readonly bcrat: { readonly available: false; readonly reasonCode: 'bcrat.unavailable' }
}

/**
 * Routing is independent of display language and uses only confirmed clinical
 * inputs plus the explicitly supplied age/symptom context. Symptoms and known
 * high risk are resolved before any age requirement; a routine pathway is
 * reached only after both have been explicitly answered in the negative, so an
 * unknown answer never becomes assumed average-risk screening.
 */
export function evaluateGuidance(input: GuidanceInput): GuidanceOutcome {
  const { assessment } = input
  const catalog = guidanceCatalog(assessment.guidanceJurisdiction)
  const model = buildReadModel(assessment)
  const bcrat = { available: false as const, reasonCode: 'bcrat.unavailable' as const }
  const base = {
    catalogId: catalog?.id ?? 'UNSPECIFIED',
    catalogVersion: GUIDANCE_CATALOG_VERSION,
    jurisdiction: assessment.guidanceJurisdiction,
    sourceIds: catalog?.sources.filter((source) => source.status === 'current').map((source) => source.id) ?? [],
    openQuestions: catalog?.openQuestions ?? [],
    bcrat,
  }

  const finish = (
    path: GuidancePath,
    reasonCodes: readonly string[],
    ruleIds: readonly string[],
    reviewRequired: boolean,
    ageBand?: GuidanceOutcome['ageBand'],
  ): GuidanceOutcome => ({
    ...base,
    path,
    reasonCodes,
    ruleIds,
    reviewRequired,
    ...(ageBand === undefined ? {} : { ageBand }),
  })

  if (catalog === undefined) {
    return finish('incomplete-inputs', ['context.jurisdictionMissing'], [], true)
  }
  const context = assessment.guidanceContext
  const probandId = model.persons.find((person) => person.isProband)?.id
  const confirmedSymptoms =
    probandId === undefined
      ? undefined
      : effectiveNormalized(model, probandId, FACT_CONCEPTS.HISTORY_SYMPTOMS)
  const symptomsConfirmed = confirmedSymptoms?.kind === 'boolean' && confirmedSymptoms.value === true
  const unresolvedSymptoms = model.reviewQueue.some(
    (item) => item.concept === FACT_CONCEPTS.HISTORY_SYMPTOMS && item.status !== 'rejected',
  )
  const symptomValues: readonly (TriState | undefined)[] = [
    input.symptomatic,
    context?.symptomatic,
    confirmedSymptoms?.kind === 'boolean' ? confirmedSymptoms.value : undefined,
  ]

  // Symptoms are evaluated before any age requirement: a confirmed or reported
  // symptom routes to diagnostic evaluation even when age is not yet recorded.
  if (symptomsConfirmed || input.symptomatic === true || context?.symptomatic === true || unresolvedSymptoms) {
    const confirmed = symptomsConfirmed || input.symptomatic === true || context?.symptomatic === true
    return finish(
      'symptomatic-evaluation',
      [confirmed ? 'symptoms.confirmed' : 'symptoms.reported', 'symptoms.beforeAgeBand'],
      catalog.jurisdiction === 'BR' ? ['BR-SYMPTOMATIC-DIAGNOSTIC'] : ['US-SYMPTOMATIC-EVALUATION'],
      true,
    )
  }

  const isConfirmedTrue = (concept: FactConcept): boolean => {
    if (probandId === undefined) return false
    const normalized = effectiveNormalized(model, probandId, concept)
    return normalized?.kind === 'boolean' && normalized.value === true
  }
  const highRiskFact =
    isConfirmedTrue(FACT_CONCEPTS.HISTORY_KNOWN_VARIANT) ||
    isConfirmedTrue(FACT_CONCEPTS.HISTORY_CHEST_IRRADIATION) ||
    isConfirmedTrue(FACT_CONCEPTS.HISTORY_PRIOR_BREAST_CANCER)
  const priorDisease =
    probandId !== undefined && model.cancerEvents.some((event) => event.personId === probandId)
  const highRiskValues: readonly (TriState | undefined)[] = [input.knownHighRisk, context?.knownHighRisk]
  const highRisk =
    highRiskFact || priorDisease || highRiskValues.some((value) => value === true)
  if (highRisk) {
    return finish(
      'familial-risk-review',
      ['risk.highRiskExcludedFromRoutineScreening'],
      catalog.jurisdiction === 'BR'
        ? ['BR-HIGH-RISK-INDIVIDUALIZED']
        : ['US-FAMILIAL-RISK-REFERRAL'],
      true,
    )
  }

  const ageYears = input.ageYears ?? context?.ageYears
  if (ageYears === undefined || !Number.isFinite(ageYears) || ageYears < 0) {
    return finish('incomplete-inputs', ['context.ageMissing'], [], true)
  }

  if (input.fhs7?.outcome === 'positive') {
    return finish(
      'familial-risk-review',
      ['risk.fhs7PositiveReferral'],
      catalog.jurisdiction === 'BR'
        ? ['BR-HIGH-RISK-INDIVIDUALIZED']
        : ['US-FAMILIAL-RISK-REFERRAL'],
      true,
    )
  }

  // A routine pathway is only available after symptoms and high risk have been
  // explicitly answered in the negative. Unknown, missing or conflicting
  // answers stop here instead of silently becoming average-risk screening.
  const explicitNegative = (values: readonly (TriState | undefined)[]): boolean =>
    values.some((value) => value === false) && values.every((value) => value === undefined || value === false)
  if (!explicitNegative(symptomValues)) {
    return finish('incomplete-inputs', ['context.symptomsUnknown'], [], true)
  }
  if (!explicitNegative(highRiskValues)) {
    return finish('incomplete-inputs', ['context.highRiskUnknown'], [], true)
  }

  const band = catalog.organizedBand
  if (band !== undefined && ageYears >= band.min && ageYears <= band.max) {
    return finish(
      'routine-screening-information',
      ['screening.inOrganizedBand', `screening.interval.${band.intervalYears}years`],
      [catalog.jurisdiction === 'BR' ? 'BR-ORGANIZED-50-74' : 'US-BIENNIAL-40-74'],
      false,
      band,
    )
  }

  if (catalog.requestBand !== undefined && ageYears >= catalog.requestBand.min) {
    return finish(
      'out-of-scope',
      ['screening.outsideOrganizedBand', 'screening.accessByRequestWithOrientation'],
      ['BR-ACCESS-BY-REQUEST'],
      true,
    )
  }
  return finish(
    'out-of-scope',
    ageYears >= 75 ? ['screening.insufficientEvidenceAt75Plus'] : ['screening.belowRoutineBand'],
    ageYears >= 75 ? ['US-INSUFFICIENT-75+'] : [],
    true,
  )
}
