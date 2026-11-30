import { describe, expect, it } from 'vitest'
import {
  applyCommand,
  asPersonId,
  buildThreeGenerationFixture,
  fixtureTimestamp,
  makeContext,
} from '../../src/domain/assessment'
import type { Assessment, AssessmentCommand } from '../../src/domain/assessment'
import {
  buildIntakeProposalBundle,
  resolveIntakeAssist,
  screenSyntheticStory,
  validateIntakeProposalBundle,
} from '../../src/server/ai/intake-proposals'
import { buildPatientSubmitMessage } from '../../src/server/cases/requests'
import { createEmptyState, seedState } from '../../src/server/cases/seed'
import {
  applyOperation,
  patientReportIdFor,
  type StoreMessage,
} from '../../src/server/cases/state'
import type { SavedAssessment } from '../../src/server/cases/types'
import { createNewProfileAssessment } from '../../src/features/patient-journey/new-profile'
import { buildProposalReviewCommands } from '../../src/features/patient-intake/assist-review'
import {
  buildDetailsCommands,
  buildRelativeCommands,
  hasUnknownCancerHistory,
  validateDetails,
  validateRelative,
} from '../../src/features/patient-intake/intake-commands'
import { cancerAnswerKey, relativeRows } from '../../src/features/patient-intake/intake-view'
import type { IntakeRelativeRow } from '../../src/features/patient-intake/intake-view'
import { intakeMessages } from '../../src/features/patient-intake/messages'
import {
  chartFit,
  contentFit,
  contentFitView,
  containContentView,
  contentFocusView,
  focusView,
} from '../../src/features/pedigree-studio/PedigreeChart'
import { layoutPedigree } from '../../src/features/pedigree-studio/layout'
import {
  INITIAL_DETAILS,
  INITIAL_RELATIVE,
  initialIntakeState,
  nextStep,
  previousStep,
  readIntakeState,
  stepNumber,
  withStep,
  writeIntakeState,
} from '../../src/features/patient-intake/steps'

const NOW = '2026-11-29T12:00:00.000Z'
const PATIENT = 'actor_patient_wp14intakec'
const ASSESSMENT = 'asm_patient_wp14intakec'
let eventSequence = 0

function applyAll(
  assessment: Assessment,
  commands: readonly AssessmentCommand[],
): Assessment {
  let current = assessment
  commands.forEach((command, index) => {
    eventSequence += 1
    const outcome = applyCommand(
      current,
      { ...command, expectedRevision: current.revision },
      makeContext(undefined, `wp14c-test-${eventSequence}`, fixtureTimestamp(eventSequence)),
    )
    expect(outcome.ok, `${command.type} #${index}: ${outcome.ok ? '' : outcome.error.code}`).toBe(true)
    if (outcome.ok) current = outcome.assessment
  })
  return current
}

function emptyCase(): Assessment {
  return createNewProfileAssessment({
    locale: 'pt-BR',
    suffix: 'wp14intake',
    displayName: 'Fictional patient',
  })
}

function aboutComplete(): Assessment {
  return applyAll(
    emptyCase(),
    buildDetailsCommands(
      { ...INITIAL_DETAILS, displayName: 'Maria', jurisdiction: 'BR', age: '40', symptoms: 'unknown' },
      emptyCase(),
    ),
  )
}

function run(state: ReturnType<typeof seedState>, message: StoreMessage) {
  const applied = applyOperation(state, message)
  return { ...applied.result, state: applied.state }
}

describe('WP-14C three-step state', () => {
  it('starts on about and preserves a valid draft through reload', () => {
    const initial = initialIntakeState('wp14intake')
    expect(initial.step).toBe('about')
    expect(initial.relative).toMatchObject({ relation: '', cancer: '', site: '' })
    expect(stepNumber(initial.step)).toBe(1)
    const edited = withStep(
      { ...initial, story: 'Minha mãe teve câncer de mama.' },
      'family',
    )
    const restored = readIntakeState(writeIntakeState(edited))
    expect(restored).toEqual(edited)
    expect(nextStep(restored?.step ?? 'about')).toBe('review')
    expect(previousStep('family')).toBe('about')
  })

  it('rejects malformed or unknown state', () => {
    expect(readIntakeState('not json')).toBeUndefined()
    expect(readIntakeState('{"version":1}')).toBeUndefined()
    expect(
      readIntakeState(
        JSON.stringify({ ...initialIntakeState('wp14intake'), version: 2, step: 'results' }),
      ),
    ).toBeUndefined()
  })
})

describe('WP-14C field validation', () => {
  it('requires a name and jurisdiction and rejects malformed supplied numbers', () => {
    expect(validateDetails(INITIAL_DETAILS)).toMatchObject({
      name: 'intake.about.error.name',
      jurisdiction: 'intake.about.error.jurisdiction',
    })
    const errors = validateDetails({
      ...INITIAL_DETAILS,
      displayName: 'Maria',
      jurisdiction: 'BR',
      birthYear: '1800',
      age: '121',
    })
    expect(errors.birthYear).toBe('intake.about.error.birthYear')
    expect(errors.age).toBe('intake.about.error.age')
    expect(
      validateDetails({
        ...INITIAL_DETAILS,
        displayName: 'Maria',
        jurisdiction: 'BR',
        birthYear: 'nineteen eighty-four',
        age: 'forty-two',
      }),
    ).toMatchObject({
      birthYear: 'intake.about.error.birthYear',
      age: 'intake.about.error.age',
    })
    expect(
      validateDetails({ ...INITIAL_DETAILS, displayName: 'Maria', jurisdiction: 'BR' }),
    ).toEqual({})
  })

  it('requires a deliberate relationship and cancer answer and tolerates an unknown site', () => {
    expect(INITIAL_RELATIVE).toMatchObject({ relation: '', cancer: '', site: '' })
    expect(validateRelative({ ...INITIAL_RELATIVE, name: 'Ana' })).toMatchObject({
      relation: 'intake.family.error.relation',
      cancer: 'intake.family.error.cancer',
    })
    expect(
      validateRelative({ ...INITIAL_RELATIVE, name: 'Ana', relation: 'parent', cancer: 'yes' }),
    ).toEqual({})
    expect(
      validateRelative({
        ...INITIAL_RELATIVE,
        name: 'Ana',
        relation: 'parent',
        cancer: 'yes',
        site: 'unknown',
      }),
    ).toEqual({})
    expect(
      validateRelative({
        ...INITIAL_RELATIVE,
        name: 'Ana',
        relation: 'parent',
        cancer: 'yes',
        diagnosisAge: '52 years',
      }).diagnosisAge,
    ).toBe('intake.family.error.age')
  })
})

describe('WP-14C manual relative entry', () => {
  it('adds one relevant cancer fact and corrects it without replacing identity', () => {
    const seed = aboutComplete()
    const added = applyAll(
      seed,
      buildRelativeCommands({
        assessment: seed,
        form: {
          ...INITIAL_RELATIVE,
          name: 'Ana',
          relation: 'parent',
          sex: 'female',
          cancer: 'yes',
          site: 'breast',
          diagnosisAge: '52',
        },
      }),
    )
    const person = Object.values(added.persons).find((entry) => entry.displayName === 'Ana')
    const event = Object.values(added.cancerEvents).find(
      (entry) => entry.personId === person?.id && entry.status !== 'rejected',
    )
    expect(person).toBeDefined()
    expect(event?.site).toBe('breast')
    expect(event?.diagnosisAge?.years).toBe(52)
    expect(relativeRows(added)).toHaveLength(1)

    const corrected = applyAll(
      added,
      buildRelativeCommands({
        assessment: added,
        editingPersonId: person?.id === undefined ? undefined : asPersonId(person.id),
        form: {
          ...INITIAL_RELATIVE,
          name: 'Ana',
          relation: 'parent',
          sex: 'female',
          cancer: 'yes',
          site: 'ovary',
          diagnosisAge: '54',
        },
      }),
    )
    const updated = Object.values(corrected.cancerEvents).find(
      (entry) => entry.personId === person?.id && entry.status !== 'rejected',
    )
    expect(updated?.id).toBe(event?.id)
    expect(updated?.site).toBe('ovary')
    expect(updated?.diagnosisAge?.years).toBe(54)
    expect(Object.values(corrected.cancerEvents).filter((entry) => entry.personId === person?.id)).toHaveLength(1)
  })

  it('records “I do not know” as explicit missing evidence, not a false negative', () => {
    const seed = aboutComplete()
    const added = applyAll(
      seed,
      buildRelativeCommands({
        assessment: seed,
        form: {
          ...INITIAL_RELATIVE,
          name: 'Unknown father',
          relation: 'parent',
          cancer: 'unknown',
        },
      }),
    )
    const person = Object.values(added.persons).find(
      (entry) => entry.displayName === 'Unknown father',
    )
    expect(person).toBeDefined()
    expect(
      Object.values(added.cancerEvents).filter(
        (entry) => entry.personId === person?.id && entry.status !== 'rejected',
      ),
    ).toHaveLength(0)
    expect(hasUnknownCancerHistory(added, person!.id)).toBe(true)
    expect(relativeRows(added)[0]?.cancer).toBe('unknown')
  })

  it('reports cancer with an unspecified site as a confirmed event', () => {
    const seed = aboutComplete()
    const added = applyAll(
      seed,
      buildRelativeCommands({
        assessment: seed,
        form: {
          ...INITIAL_RELATIVE,
          name: 'Rui',
          relation: 'parent',
          cancer: 'yes',
        },
      }),
    )
    const person = Object.values(added.persons).find((entry) => entry.displayName === 'Rui')
    const event = Object.values(added.cancerEvents).find(
      (entry) => entry.personId === person?.id && entry.status !== 'rejected',
    )
    expect(event?.site).toBe('unknown')
    expect(hasUnknownCancerHistory(added, person!.id)).toBe(false)
    expect(relativeRows(added)[0]).toMatchObject({ cancer: 'yes', site: 'unknown' })
    expect(
      Object.values(added.assertions).some(
        (assertion) =>
          assertion.subjectId === person?.id &&
          assertion.value.original === 'Rui: cancer reported, site unknown',
      ),
    ).toBe(true)
  })

  it('supersedes an unknown answer when it is corrected to a definite no', () => {
    const seed = aboutComplete()
    const added = applyAll(
      seed,
      buildRelativeCommands({
        assessment: seed,
        form: {
          ...INITIAL_RELATIVE,
          name: 'Tio',
          relation: 'other',
          cancer: 'unknown',
        },
      }),
    )
    const person = Object.values(added.persons).find((entry) => entry.displayName === 'Tio')!
    const unknown = Object.values(added.assertions).find(
      (assertion) =>
        assertion.subjectId === person.id &&
        assertion.status === 'confirmed' &&
        assertion.value.normalized?.kind === 'missing',
    )!
    const corrected = applyAll(
      added,
      buildRelativeCommands({
        assessment: added,
        editingPersonId: person.id,
        form: {
          ...INITIAL_RELATIVE,
          name: 'Tio',
          relation: 'other',
          cancer: 'no',
        },
      }),
    )
    expect(relativeRows(corrected)[0]?.cancer).toBe('no')
    expect(corrected.assertions[unknown.id]?.status).toBe('superseded')
    const definiteNo = Object.values(corrected.assertions).find(
      (assertion) =>
        assertion.subjectId === person.id &&
        assertion.status === 'confirmed' &&
        assertion.value.normalized?.kind === 'boolean' &&
        assertion.value.normalized.value === false,
    )
    expect(definiteNo?.supersedes).toBe(unknown.id)
    expect(definiteNo?.value.original).toContain('Tio')
  })

  it('corrects a relationship and cancer answer without duplicating the person', () => {
    const seed = aboutComplete()
    const withAna = applyAll(
      seed,
      buildRelativeCommands({
        assessment: seed,
        form: {
          ...INITIAL_RELATIVE,
          name: 'Ana',
          relation: 'parent',
          cancer: 'unknown',
        },
      }),
    )
    const ana = Object.values(withAna.persons).find((entry) => entry.displayName === 'Ana')!
    const withBruno = applyAll(
      withAna,
      buildRelativeCommands({
        assessment: withAna,
        form: {
          ...INITIAL_RELATIVE,
          name: 'Bruno',
          relation: 'other',
          cancer: 'no',
        },
      }),
    )
    const bruno = Object.values(withBruno.persons).find((entry) => entry.displayName === 'Bruno')!
    const corrected = applyAll(
      withBruno,
      buildRelativeCommands({
        assessment: withBruno,
        editingPersonId: ana.id,
        form: {
          ...INITIAL_RELATIVE,
          name: 'Ana',
          connectedTo: bruno.id,
          relation: 'child',
          cancer: 'no',
        },
      }),
    )
    const names = Object.values(corrected.persons)
      .filter((person) => !person.isProband && person.status !== 'rejected')
      .map((person) => person.displayName)
    expect(names.sort()).toEqual(['Ana', 'Bruno'])
    const edges = Object.values(corrected.relationships).filter(
      (edge) =>
        edge.status !== 'rejected' &&
        (edge.fromPersonId === ana.id || edge.toPersonId === ana.id),
    )
    expect(edges).toHaveLength(1)
    expect(edges[0]).toMatchObject({
      fromPersonId: bruno.id,
      toPersonId: ana.id,
      kind: 'biological_parent',
    })
    const rejectedEdges = Object.values(corrected.relationships).filter(
      (edge) =>
        edge.status === 'rejected' &&
        (edge.fromPersonId === ana.id || edge.toPersonId === ana.id),
    )
    expect(rejectedEdges).toHaveLength(1)
    expect(corrected.relationships[rejectedEdges[0]!.id]?.status).toBe('rejected')
    const chartEdges = layoutPedigree(corrected).edges
    expect(chartEdges.some((edge) => edge.relationship.id === rejectedEdges[0]!.id)).toBe(false)
    expect(chartEdges.some((edge) => edge.relationship.id === edges[0]!.id)).toBe(true)
    expect(relativeRows(corrected).find((row) => row.id === ana.id)).toMatchObject({
      relation: 'child',
      connectedTo: bruno.id,
      cancer: 'no',
    })
  })

  it('keeps uncertain relationships visible after rejecting a corrected edge', () => {
    const assessment = buildThreeGenerationFixture().assessment
    const chartEdges = layoutPedigree(assessment).edges
    const uncertain = chartEdges.find((edge) => edge.relationship.id === 'rel_possible_aunt')
    expect(uncertain).toMatchObject({
      dashed: true,
      label: '?',
      kind: 'uncertain',
    })
    expect(uncertain?.relationship.status).toBe('proposed')
    expect(chartEdges.every((edge) => edge.relationship.status !== 'rejected')).toBe(true)
  })
})

describe('WP-14C server-side fixture assistance', () => {
  const story = 'My mother had breast cancer at 52.'

  it('returns span-exact proposals and only confirms after explicit review', () => {
    const seed = aboutComplete()
    const bundle = buildIntakeProposalBundle({
      assessmentId: seed.id,
      probandId: Object.values(seed.persons).find((person) => person.isProband)!.id,
      locale: 'en-US',
      story,
      proposalKey: 'wp14c_fixture_1',
      mode: 'fixture',
    })
    expect(bundle).toBeDefined()
    expect(validateIntakeProposalBundle(bundle, seed)).toEqual([])
    expect(bundle!.items[0]?.span.quote).toBe('mother')

    const confirmed = applyAll(
      seed,
      buildProposalReviewCommands({ assessment: seed, bundle: bundle!, decision: 'confirm' }),
    )
    const proposedPerson = bundle!.persons[0]!
    const proposedEvent = bundle!.cancerEvents[0]!
    expect(confirmed.persons[proposedPerson.id]?.status).toBe('confirmed')
    expect(confirmed.cancerEvents[proposedEvent.id]?.status).toBe('confirmed')
    expect(confirmed.cancerEvents[proposedEvent.id]?.site).toBe('breast')
    expect(confirmed.cancerEvents[proposedEvent.id]?.diagnosisAge?.years).toBe(52)
  })

  it('keeps corrected facts attributed and ignored proposals rejected', () => {
    const seed = aboutComplete()
    const bundle = buildIntakeProposalBundle({
      assessmentId: seed.id,
      probandId: Object.values(seed.persons).find((person) => person.isProband)!.id,
      locale: 'en-US',
      story,
      proposalKey: 'wp14c_fixture_2',
      mode: 'fixture',
    })!
    const corrected = applyAll(
      seed,
      buildProposalReviewCommands({
        assessment: seed,
        bundle,
        decision: 'correct',
        correctedSite: 'ovary',
      }),
    )
    const eventId = bundle.cancerEvents[0]!.id
    expect(corrected.cancerEvents[eventId]?.site).toBe('ovary')
    expect(
      Object.values(corrected.assertions).filter(
        (assertion) => assertion.value.normalized?.kind === 'category',
      ).length,
    ).toBeGreaterThan(0)

    const ignored = applyAll(
      seed,
      buildProposalReviewCommands({ assessment: seed, bundle, decision: 'ignore' }),
    )
    expect(ignored.persons[bundle.persons[0]!.id]?.status).toBe('rejected')
    expect(ignored.cancerEvents[eventId]?.status).toBe('rejected')
  })

  it('offers a manual fallback for unavailable or unclear paths', () => {
    const base = {
      assessmentId: emptyCase().id,
      probandId: Object.values(emptyCase().persons).find((person) => person.isProband)!.id,
      locale: 'pt-BR' as const,
      story: 'Minha mãe teve câncer de mama aos 52.',
      proposalKey: 'wp14c_fixture_3',
    }
    expect(resolveIntakeAssist({ ...base, mode: 'unavailable' })).toMatchObject({
      status: 'unavailable',
    })
    expect(resolveIntakeAssist({ ...base, mode: 'fixture', story: 'Sem informação.' })).toMatchObject({
      status: 'no-proposals',
    })
    expect(screenSyntheticStory('Contact me at name@example.com')).toBe(false)
    expect(resolveIntakeAssist({ ...base, mode: 'fixture' }).status).toBe('proposed')
  })
})

describe('WP-14C explicit submission receipt', () => {
  it('freezes the exact submitted revision and reports it without substitution', () => {
    const assessment = aboutComplete()
    let state = seedState(createEmptyState())
    const session = run(state, {
      op: 'patientSession',
      actorId: PATIENT,
      alias: 'Paciente fictício',
      locale: 'pt-BR',
      now: NOW,
    })
    expect(session.status).toBe(200)
    state = session.state
    const adopted = run(state, {
      op: 'patientAdopt',
      actorId: PATIENT,
      now: NOW,
      assessmentId: '',
      idempotencyKey: 'wp14c_adopt_000000000001',
      payload: assessment,
      locale: 'pt-BR',
    })
    expect(adopted.status).toBe(200)
    state = adopted.state
    const record = state.assessments[ASSESSMENT] as SavedAssessment
    const submitKey = 'wp14c_submit_000000000001'
    const submitted = run(
      state,
      buildPatientSubmitMessage(
        {
          assessmentId: record.assessmentId,
          expectedRevision: record.revision,
          jurisdiction: 'BR',
          idempotencyKey: submitKey,
        },
        PATIENT,
        NOW,
      ),
    )
    expect(submitted.status).toBe(200)
    const body = submitted.body as { submittedReportRevision?: number; caseId?: string }
    const caseRecord =
      (body.caseId === undefined ? undefined : submitted.state.cases[body.caseId]) ??
      Object.values(submitted.state.cases).find((entry) => entry.patientLink !== undefined)!
    const submittedRevision = caseRecord.patientLink?.submittedRevision
    expect(submittedRevision).toBe(record.revision)
    expect(body.submittedReportRevision).toBe(record.revision)
    expect(body.caseId).toBe(caseRecord.id)

    const report = run(submitted.state, {
      op: 'patientReport',
      actorId: PATIENT,
      now: NOW,
      assessmentId: ASSESSMENT,
      renderLocale: 'pt-BR',
      reportId: patientReportIdFor('submit', submitKey),
      revision: submittedRevision,
    })
    expect(report.status).toBe(200)
    const frozen = report.body as { source: string; revision: number }
    expect(frozen.source).toBe('submitted')
    expect(frozen.revision).toBe(record.revision)
    const substituted = run(submitted.state, {
      op: 'patientReport',
      actorId: PATIENT,
      now: NOW,
      assessmentId: ASSESSMENT,
      renderLocale: 'pt-BR',
      reportId: patientReportIdFor('submit', submitKey),
      revision: record.revision + 1,
    })
    expect(substituted.status).toBe(410)
  })
})

describe('ACT-0074 presentation', () => {
  const row = (overrides: Partial<IntakeRelativeRow> = {}): IntakeRelativeRow => ({
    id: asPersonId('person_intake_test'),
    name: 'Rui',
    relation: 'parent',
    connectedTo: asPersonId('person_proband'),
    sex: '',
    cancer: 'yes',
    site: 'unknown',
    diagnosisAge: '',
    ...overrides,
  })

  it('labels confirmed cancer with unknown site apart from unknown history', () => {
    for (const context of ['family', 'review'] as const) {
      expect(cancerAnswerKey(row(), context)).toBe('intake.family.cancerUnknownSite')
      expect(cancerAnswerKey(row({ cancer: 'unknown' }), context)).toBe(
        context === 'review' ? 'intake.review.unknown' : 'intake.family.unknown',
      )
      expect(cancerAnswerKey(row({ cancer: 'no' }), context)).toBe('intake.family.no')
      expect(cancerAnswerKey(row({ cancer: '' }), context)).toBe(
        context === 'review' ? 'intake.review.unanswered' : 'intake.family.unanswered',
      )
      expect(cancerAnswerKey(row({ site: 'breast' }), context)).toBe('intake.family.breast')
    }
    expect(intakeMessages['pt-BR']['intake.family.cancerUnknownSite']).toBe(
      'Câncer, local desconhecido',
    )
    expect(intakeMessages['en-US']['intake.family.cancerUnknownSite']).toBe(
      'Cancer, site unknown',
    )
    expect(intakeMessages['pt-BR']['intake.family.unknown']).toBe('Não sei')
    expect(intakeMessages['en-US']['intake.family.unknown']).toBe('I do not know')
  })

  it('uses the distinct label for a real relative rows projection', () => {
    const seed = aboutComplete()
    const added = applyAll(
      seed,
      buildRelativeCommands({
        assessment: seed,
        form: { ...INITIAL_RELATIVE, name: 'Rui', relation: 'parent', cancer: 'yes' },
      }),
    )
    const projected = relativeRows(added)[0]
    expect(projected).toMatchObject({ cancer: 'yes', site: 'unknown' })
    expect(cancerAnswerKey(projected!)).toBe('intake.family.cancerUnknownSite')
  })

  it('fits rendered family content at a readable scale and centers it', () => {
    const seed = aboutComplete()
    const small = applyAll(
      seed,
      buildRelativeCommands({
        assessment: seed,
        form: {
          ...INITIAL_RELATIVE,
          name: 'Ana',
          relation: 'parent',
          cancer: 'yes',
          site: 'breast',
          diagnosisAge: '52',
        },
      }),
    )
    const layout = layoutPedigree(small)
    const viewport = { width: 350, height: 360 }
    const bounds = layout.bounds
    expect(bounds.maxX - bounds.minX).toBeLessThan(layout.width / 2)
    expect(contentFit(layout, viewport)).toBeGreaterThan(chartFit(layout, viewport))

    const view = contentFitView(layout, viewport)
    expect(chartFit(layout, viewport) * view.scale).toBeGreaterThanOrEqual(0.8)
    const centerX = (bounds.minX + bounds.maxX) / 2
    const centerY = (bounds.minY + bounds.maxY) / 2
    expect(layout.width / 2 + view.x + view.scale * (centerX - layout.width / 2)).toBeCloseTo(
      layout.width / 2,
      4,
    )
    expect(layout.height / 2 + view.y + view.scale * (centerY - layout.height / 2)).toBeCloseTo(
      layout.height / 2,
      4,
    )

    const zoomed = containContentView(layout, viewport, { ...view, scale: view.scale * 1.2 })
    expect(zoomed.scale).toBeGreaterThan(view.scale)
    const focused = contentFocusView(layout, viewport, layout.nodes[0]?.person.id)
    expect(focused.scale).toBeGreaterThan(0)
    expect(focusView(layout, viewport, layout.nodes[0]?.person.id).scale).toBeGreaterThan(1)

    const full = layoutPedigree(buildThreeGenerationFixture().assessment)
    expect(full.width).toBeGreaterThanOrEqual(760)
    expect(full.height).toBeGreaterThanOrEqual(420)
    expect(full.bounds.maxX - full.bounds.minX).toBeLessThanOrEqual(full.width)
  })
})
