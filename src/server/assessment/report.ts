/**
 * Server-side patient report builder.
 *
 * The report recomputes FHS-7 and care navigation from one authoritative
 * assessment before formatting. Recorded runs supply provenance and freshness;
 * their client-supplied payloads are never displayed as evidence. Locale is
 * presentation-only and never enters an instrument. BCRAT numbers stay disabled.
 */

import {
  buildReadModel,
  runFreshness,
  type Assessment,
  type DerivedRun,
  type InterfaceLocale,
  type ReadModel,
} from '../../domain/assessment'
import {
  evaluateFhs7,
  evaluateGuidance,
  FHS7_INSTRUMENT,
  FHS7_VERSION,
  GUIDANCE_CATALOG_VERSION,
  guidanceInstrumentId,
} from '../../domain/instruments'
import type {
  PatientFactRow,
  PatientPersonRow,
  PatientReportSnapshot,
  ReportEvidenceLink,
  ReportFhs7Item,
  ReportInstrumentState,
} from '../../features/patient-workspace/types'

function latestRun(assessment: Assessment, instrument: string): DerivedRun | undefined {
  return Object.values(assessment.derivedRuns)
    .filter((run) => run.instrument === instrument)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))[0]
}

function stateOf(run: DerivedRun | undefined, assessment: Assessment): ReportInstrumentState {
  return run === undefined ? 'not_recorded' : runFreshness(run, assessment)
}

function pedigreeRows(model: ReadModel): readonly PatientPersonRow[] {
  const relations = new Map<string, string[]>()
  for (const relationship of model.relationships) {
    for (const endpoint of [relationship.fromPersonId, relationship.toPersonId]) {
      relations.set(endpoint, [...(relations.get(endpoint) ?? []), relationship.kind])
    }
  }
  const events = new Map<string, string[]>()
  for (const event of model.cancerEvents) {
    events.set(event.personId, [...(events.get(event.personId) ?? []), event.site])
  }
  return model.persons.map((person) => ({
    id: person.id,
    displayName: person.displayName ?? person.id,
    isProband: person.isProband,
    vitalStatus: person.vitalStatus,
    relationshipCodes: [...new Set(relations.get(person.id) ?? [])],
    eventCodes: [...new Set(events.get(person.id) ?? [])],
  }))
}

function factRows(model: ReadModel): readonly PatientFactRow[] {
  return model.facts.map((fact) => ({
    concept: fact.concept,
    original: fact.value.original,
    source: fact.source,
    confirmationTier: fact.confirmationTier,
    actorId: fact.actorId,
    revision: fact.revision,
    spanQuotes: [...fact.spanQuotes],
  }))
}

/** Build one report snapshot from the authoritative stored aggregate. */
export function buildPatientReport(
  assessment: Assessment,
  reportId: string,
  generatedAt: string,
  renderLocale: InterfaceLocale,
  source: PatientReportSnapshot['source'] = 'draft',
): PatientReportSnapshot {
  const model = buildReadModel(assessment)
  const evaluated = evaluateFhs7(assessment)
  const navigated = evaluateGuidance({ assessment, fhs7: evaluated })
  const fhsRun = latestRun(assessment, FHS7_INSTRUMENT)
  const guidanceRun = latestRun(assessment, guidanceInstrumentId(assessment.guidanceJurisdiction))
  const fhsState = stateOf(fhsRun, assessment)
  const guidanceState = stateOf(guidanceRun, assessment)
  const fhsVisible = fhsState === 'current'
  const guidanceVisible = guidanceState === 'current'
  const evidence: readonly ReportEvidenceLink[] = evaluated.evidence.map((link) => ({ ...link }))

  const items: readonly ReportFhs7Item[] = fhsVisible
    ? evaluated.items.map((item) => ({
        id: item.id,
        status: item.status,
        rationaleCode: item.rationaleCode,
        evidence: item.evidence.map((link) => ({ ...link })),
      }))
    : []

  return {
    reportId,
    reportVersion: '1.0.0',
    source,
    generatedAt,
    watermarkCode: 'report.watermark',
    assessmentId: assessment.id,
    revision: assessment.revision,
    // Presentation context is recorded for traceability; no instrument reads it.
    interfaceLocale: renderLocale,
    guidanceJurisdiction: assessment.guidanceJurisdiction,
    modelReferencePopulation: assessment.modelReferencePopulation,
    summary: {
      personCount: model.persons.length,
      relationshipCount: model.relationships.length,
      eventCount: model.cancerEvents.length,
      factCount: model.facts.length,
      reviewQueueCount: model.reviewQueue.length,
    },
    pedigree: pedigreeRows(model),
    facts: factRows(model),
    reviewQueue: model.reviewQueue.map((item) => ({
      concept: item.concept,
      status: item.status,
      original: item.value.original,
      subjectId: item.subjectId,
    })),
    fhs7: {
      state: fhsState,
      instrument: FHS7_INSTRUMENT,
      version: fhsRun?.version ?? FHS7_VERSION,
      outcome: fhsVisible ? evaluated.outcome : 'indeterminate',
      items,
      evidence: fhsVisible ? evidence : [],
      coverage: fhsVisible
        ? { ...evaluated.coverage }
        : {
            relativeCount: 0,
            firstDegreeCount: 0,
            halfSiblingCount: 0,
            familyBranchesComplete: false,
          },
      openQuestions: fhsVisible ? [...evaluated.openQuestions] : [],
      inputIdentity: fhsVisible ? fhsRun?.inputIdentity : undefined,
      runId: fhsVisible ? fhsRun?.id : undefined,
      createdAt: fhsVisible ? fhsRun?.createdAt : undefined,
    },
    guidance: {
      state: guidanceState,
      catalogId: guidanceVisible ? navigated.catalogId : 'UNSPECIFIED',
      catalogVersion: guidanceVisible ? navigated.catalogVersion : GUIDANCE_CATALOG_VERSION,
      jurisdiction: assessment.guidanceJurisdiction,
      path: guidanceVisible ? navigated.path : 'incomplete-inputs',
      reasonCodes: guidanceVisible ? [...navigated.reasonCodes] : [],
      ruleIds: guidanceVisible ? [...navigated.ruleIds] : [],
      sourceIds: guidanceVisible ? [...navigated.sourceIds] : [],
      reviewRequired: guidanceVisible ? navigated.reviewRequired : true,
      ageBand: guidanceVisible && navigated.ageBand !== undefined ? { ...navigated.ageBand } : undefined,
    },
    bcrat: {
      available: false,
      reasonCode: 'bcrat.unavailable',
      stateCode: 'report.bcratUnavailable',
    },
    runs: Object.values(assessment.derivedRuns)
      .slice()
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map((run) => ({
        instrument: run.instrument,
        version: run.version,
        inputIdentity: run.inputIdentity,
        state: stateOf(run, assessment),
        createdAt: run.createdAt,
      })),
  }
}

export type { InterfaceLocale }
