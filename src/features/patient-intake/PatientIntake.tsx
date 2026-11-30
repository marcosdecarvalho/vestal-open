/** Form-first, three-step patient intake. Empty case is the default entry. */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { asPersonId, buildReadModel } from '../../domain/assessment'
import type { AssessmentCommand, CancerSite, PersonId } from '../../domain/assessment'
import { useLocale } from '../../i18n/use-locale'
import { PedigreeChart } from '../pedigree-studio/PedigreeChart'
import { PedigreeStudio } from '../pedigree-studio/PedigreeStudio'
import { studioT } from '../pedigree-studio/messages'
import { useStudioState } from '../pedigree-studio/state'
import { PatientWorkspace } from '../patient-workspace/PatientWorkspace'
import type { PatientWorkspaceHandle } from '../patient-workspace/PatientWorkspace'
import { createNewProfileAssessment } from '../patient-journey/new-profile'
import { requestFamilyAssist } from './assist-api'
import { buildProposalReviewCommands } from './assist-review'
import type { ProposalDecision } from './assist-review'
import {
  buildDetailsCommands,
  buildRelativeCommands,
  validateDetails,
  validateRelative,
} from './intake-commands'
import type { DetailsErrors, RelativeValidation } from './intake-commands'
import { cancerAnswerKey, relativeRows, relationKey, siteKey } from './intake-view'
import type { IntakeRelativeRow } from './intake-view'
import { intakeT, nextKey, stepTitleKey } from './messages'
import type { IntakeMessageKey } from './messages'
import {
  INTAKE_STEPS,
  INTAKE_STORAGE_KEY,
  INITIAL_RELATIVE,
  initialIntakeState,
  readIntakeState,
  stepNumber,
  withStep,
  writeIntakeState,
} from './steps'
import type { IntakeAnswer, IntakeDetails, IntakeRelation, IntakeState, IntakeStep } from './steps'
import { validateIntakeProposalBundle } from '../../server/ai/intake-proposals'
import type { IntakeProposalBundle } from '../../server/ai/intake-proposals'

const PROFILE_SUFFIX = 'wp14intake'
const AGGREGATE_STORAGE_KEY = 'vestal.patient-intake.aggregate.v2'
const EMPTY_ASSESSMENT = createNewProfileAssessment({
  locale: 'pt-BR',
  suffix: PROFILE_SUFFIX,
  displayName: 'Fictional patient',
})
const SITE_OPTIONS: readonly CancerSite[] = ['breast', 'ovary', 'colorectal', 'other', 'unknown']
const TRI_OPTIONS: readonly IntakeAnswer[] = ['yes', 'no', 'unknown']
const RELATION_OPTIONS: readonly IntakeRelation[] = ['parent', 'child', 'partner', 'other']
const SEX_OPTIONS = ['female', 'male', 'intersex', 'unknown'] as const

type Snapshot = ReturnType<PatientWorkspaceHandle['snapshot']>

type AssistState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'proposed'; readonly bundle: IntakeProposalBundle }
  | { readonly status: 'message'; readonly key: IntakeMessageKey }

function Field({
  label,
  help,
  error,
  children,
}: {
  readonly label: string
  readonly help?: string
  readonly error?: string
  readonly children: ReactNode
}) {
  return (
    <label className="intake-field">
      <span className="intake-field__label">{label}</span>
      {children}
      {help === undefined ? null : <small className="intake-field__help">{help}</small>}
      {error === undefined ? null : (
        <small className="intake-field__error" role="alert">
          {error}
        </small>
      )}
    </label>
  )
}

function TriChoice({
  name,
  legend,
  value,
  onChange,
  labels,
  error,
}: {
  readonly name: string
  readonly legend: string
  readonly value: IntakeAnswer | ''
  readonly onChange: (next: IntakeAnswer) => void
  readonly labels: Record<IntakeAnswer, string>
  readonly error?: string
}) {
  return (
    <fieldset className="intake-choice">
      <legend>{legend}</legend>
      <div className="intake-choice__options">
        {TRI_OPTIONS.map((option) => (
          <label key={option} className="intake-choice__option">
            <input
              type="radio"
              name={name}
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
            />
            <span>{labels[option]}</span>
          </label>
        ))}
      </div>
      {error === undefined ? null : (
        <small className="intake-field__error" role="alert">
          {error}
        </small>
      )}
    </fieldset>
  )
}

export function PatientIntake() {
  const { locale } = useLocale()
  const t = intakeT(locale)
  const studio = useStudioState({
    storageKey: AGGREGATE_STORAGE_KEY,
    seedAssessment: EMPTY_ASSESSMENT,
  })
  const [intake, setIntake] = useState<IntakeState>(() => initialIntakeState(PROFILE_SUFFIX))
  const [hydrated, setHydrated] = useState(false)
  const [detailsErrors, setDetailsErrors] = useState<DetailsErrors>({})
  const [relativeErrors, setRelativeErrors] = useState<RelativeValidation>({})
  const [actionError, setActionError] = useState<IntakeMessageKey | undefined>()
  const [snapshot, setSnapshot] = useState<Snapshot | undefined>()
  const [busy, setBusy] = useState<'send' | 'assist' | undefined>()
  const [assist, setAssist] = useState<AssistState>({ status: 'idle' })
  const [assistMode, setAssistMode] = useState<'fixture' | 'unavailable'>('fixture')
  const [correctionSite, setCorrectionSite] = useState<CancerSite | ''>('')
  const [selectedPersonId, setSelectedPersonId] = useState<PersonId | undefined>()
  const handleRef = useRef<PatientWorkspaceHandle>(null)

  useEffect(() => {
    const stored = readIntakeState(window.localStorage.getItem(INTAKE_STORAGE_KEY))
    setIntake(stored ?? initialIntakeState(PROFILE_SUFFIX))
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    window.localStorage.setItem(INTAKE_STORAGE_KEY, writeIntakeState(intake))
  }, [intake, hydrated])

  useEffect(() => {
    if (!hydrated || studio.assessment.interfaceLocale === locale) return
    studio.commit((current) => ({
      type: 'setAssessmentContext',
      expectedRevision: current.revision,
      assessmentId: current.id,
      interfaceLocale: locale,
    }))
  }, [hydrated, locale, studio])

  useEffect(() => {
    const sync = (): void => {
      const next = handleRef.current?.snapshot()
      setSnapshot((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
    }
    sync()
    const timer = window.setInterval(sync, 400)
    return () => window.clearInterval(timer)
  }, [])

  const readModel = useMemo(() => buildReadModel(studio.assessment), [studio.assessment])
  const rows = useMemo(() => relativeRows(studio.assessment), [studio.assessment])
  const proband = readModel.persons.find((person) => person.isProband)
  const currentIndex = stepNumber(intake.step)
  const triLabels: Record<IntakeAnswer, string> = {
    yes: t('intake.about.yes'),
    no: t('intake.about.no'),
    unknown: t('intake.about.unknown'),
  }

  function commitAll(commands: readonly AssessmentCommand[]): boolean {
    for (const command of commands) {
      const outcome = studio.commit((current) => ({
        ...command,
        expectedRevision: current.revision,
      }))
      if (!outcome.ok) return false
    }
    return true
  }

  function goStep(step: IntakeStep): void {
    setActionError(undefined)
    setIntake((current) => withStep(current, step))
  }

  function updateDetails<K extends keyof IntakeDetails>(key: K, value: IntakeDetails[K]): void {
    setIntake((current) => ({ ...current, details: { ...current.details, [key]: value } }))
    const errorKey = key as string
    if (['name', 'birthYear', 'age', 'jurisdiction'].includes(errorKey)) {
      setDetailsErrors((current) => ({ ...current, [errorKey]: undefined }))
    }
  }

  function updateRelative<K extends keyof IntakeState['relative']>(
    key: K,
    value: IntakeState['relative'][K],
  ): void {
    setIntake((current) => ({ ...current, relative: { ...current.relative, [key]: value } }))
    const errorKey = key as string
    if (['name', 'relation', 'cancer', 'site', 'diagnosisAge'].includes(errorKey)) {
      setRelativeErrors((current) => ({ ...current, [errorKey]: undefined }))
    }
  }

  function editRelative(row: IntakeRelativeRow): void {
    setIntake((current) =>
      withStep(
        {
          ...current,
          editingPersonId: row.id,
          relative: {
            name: row.name,
            connectedTo: row.connectedTo === proband?.id ? '' : row.connectedTo,
            relation: row.relation,
            sex: row.sex,
            cancer: row.cancer,
            site: row.site,
            diagnosisAge: row.diagnosisAge,
          },
        },
        'family',
      ),
    )
  }

  function submitAbout(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const errors = validateDetails(intake.details)
    setDetailsErrors(errors)
    if (Object.keys(errors).length > 0) return
    if (!commitAll(buildDetailsCommands(intake.details, studio.assessment))) {
      setActionError('intake.family.commandError')
      return
    }
    goStep('family')
  }

  function submitRelative(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const errors = validateRelative(intake.relative)
    setRelativeErrors(errors)
    if (Object.keys(errors).length > 0) return
    const editingPersonId =
      intake.editingPersonId === '' ? undefined : asPersonId(intake.editingPersonId)
    const commands = buildRelativeCommands({
      form: intake.relative,
      assessment: studio.assessment,
      editingPersonId,
    })
    if (commands.length === 0 || !commitAll(commands)) {
      setActionError('intake.family.commandError')
      return
    }
    setIntake((current) => ({
      ...current,
      relative: INITIAL_RELATIVE,
      editingPersonId: '',
    }))
    setRelativeErrors({})
  }

  async function runAssist(): Promise<void> {
    setAssist({ status: 'loading' })
    const result = await requestFamilyAssist({
      assessmentId: studio.assessment.id,
      probandId: proband?.id ?? '',
      locale,
      story: intake.story,
      proposalKey: `${studio.assessment.revision}${Date.now().toString(36)}fixture`,
      mode: assistMode,
    })
    if (!result.ok) {
      setAssist({ status: 'message', key: 'intake.assist.unavailable' })
      return
    }
    if (result.data.status !== 'proposed') {
      setAssist({
        status: 'message',
        key:
          result.data.status === 'unavailable'
            ? 'intake.assist.unavailable'
            : 'intake.assist.noProposals',
      })
      return
    }
    const issues = validateIntakeProposalBundle(result.data.bundle, studio.assessment)
    if (issues.length > 0) {
      setAssist({ status: 'message', key: 'intake.assist.invalid' })
      return
    }
    setAssist({ status: 'proposed', bundle: result.data.bundle })
  }

  async function resolveAssist(decision: ProposalDecision): Promise<void> {
    if (assist.status !== 'proposed') return
    setBusy('assist')
    const commands = buildProposalReviewCommands({
      assessment: studio.assessment,
      bundle: assist.bundle,
      decision,
      correctedSite:
        decision === 'correct' && correctionSite !== '' ? correctionSite : undefined,
    })
    const applied = commitAll(commands)
    setAssist({
      status: 'message',
      key: !applied
        ? 'intake.assist.invalid'
        : decision === 'ignore'
          ? 'intake.assist.rejected'
          : 'intake.assist.confirmed',
    })
    setBusy(undefined)
  }

  async function sendToClinician(): Promise<void> {
    const handle = handleRef.current
    if (handle === null) return
    setBusy('send')
    setActionError(undefined)
    const ready = await handle.ensureSession()
    if (!ready) {
      setActionError('intake.family.commandError')
      setBusy(undefined)
      return
    }
    const saved = await handle.save()
    if (!saved) {
      setActionError('intake.family.commandError')
      setBusy(undefined)
      return
    }
    const submitted = await handle.submit()
    if (!submitted) {
      setActionError('intake.family.commandError')
    }
    setSnapshot(handle.snapshot())
    setBusy(undefined)
  }

  async function openPreparedCase(): Promise<void> {
    if (snapshot?.session !== undefined || snapshot?.saved != null) {
      await handleRef.current?.reset()
    }
    studio.replaceAssessment(studio.fixture.assessment)
    setIntake((current) => withStep({ ...current, relative: INITIAL_RELATIVE, editingPersonId: '' }, 'family'))
  }

  async function viewSubmitted(): Promise<void> {
    await handleRef.current?.showSubmitted(snapshot?.caseState?.submittedRevision)
  }

  const stepHelpKey: IntakeMessageKey =
    intake.step === 'about'
      ? 'intake.about.help'
      : intake.step === 'family'
        ? 'intake.family.help'
        : 'intake.review.help'

  return (
    <div className="intake" data-step={intake.step} data-hydrated={hydrated ? 'true' : 'false'}>
      <header className="intake__header">
        <p className="eyebrow">{t('intake.eyebrow')}</p>
        <h1>{t(stepTitleKey(intake.step))}</h1>
        <p className="lede">{t(stepHelpKey)}</p>
        {intake.step === 'about' ? (
          <p className="intake__notice" role="note">
            {t('intake.notice')}
          </p>
        ) : null}
      </header>

      <nav className="intake__steps" aria-label={t('intake.eyebrow')}>
        <ol>
          {INTAKE_STEPS.map((step) => (
            <li
              key={step}
              data-state={step === intake.step ? 'current' : stepNumber(step) < currentIndex ? 'done' : 'upcoming'}
              aria-current={step === intake.step ? 'step' : undefined}
            >
              <span>{stepNumber(step)}</span>
              {t(stepTitleKey(step))}
            </li>
          ))}
        </ol>
      </nav>

      {actionError === undefined ? null : (
        <p className="intake__alert" role="alert">
          {t(actionError)}
        </p>
      )}

      {intake.step === 'about' ? (
        <form className="intake__stage" onSubmit={submitAbout} noValidate data-step-form="about">
          <section className="intake-card">
            <h2>{t('intake.about.title')}</h2>
            <div className="intake__grid">
              <Field
                label={t('intake.about.name')}
                help={t('intake.about.nameHelp')}
                error={detailsErrors.name === undefined ? undefined : t(detailsErrors.name)}
              >
                <input
                  type="text"
                  autoComplete="off"
                  value={intake.details.displayName}
                  aria-invalid={detailsErrors.name !== undefined}
                  onChange={(event) => updateDetails('displayName', event.target.value)}
                />
              </Field>
              <Field label={t('intake.about.sex')}>
                <select
                  value={intake.details.sex}
                  onChange={(event) =>
                    updateDetails('sex', event.target.value as IntakeDetails['sex'])
                  }
                >
                  <option value="">{t('intake.about.choose')}</option>
                  {SEX_OPTIONS.map((sex) => (
                    <option key={sex} value={sex}>
                      {t(`intake.about.${sex}` as IntakeMessageKey)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label={t('intake.about.birthYear')}
                error={detailsErrors.birthYear === undefined ? undefined : t(detailsErrors.birthYear)}
              >
                <input
                  type="text"
                  inputMode="numeric"
                  value={intake.details.birthYear}
                  aria-invalid={detailsErrors.birthYear !== undefined}
                  onChange={(event) => updateDetails('birthYear', event.target.value)}
                />
              </Field>
              <Field
                label={t('intake.about.age')}
                help={t('intake.about.ageHelp')}
                error={detailsErrors.age === undefined ? undefined : t(detailsErrors.age)}
              >
                <input
                  type="text"
                  inputMode="numeric"
                  value={intake.details.age}
                  aria-invalid={detailsErrors.age !== undefined}
                  onChange={(event) => updateDetails('age', event.target.value)}
                />
              </Field>
              <Field
                label={t('intake.about.jurisdiction')}
                help={t('intake.about.jurisdictionHelp')}
                error={
                  detailsErrors.jurisdiction === undefined
                    ? undefined
                    : t(detailsErrors.jurisdiction)
                }
              >
                <select
                  value={intake.details.jurisdiction}
                  aria-invalid={detailsErrors.jurisdiction !== undefined}
                  onChange={(event) =>
                    updateDetails('jurisdiction', event.target.value as IntakeDetails['jurisdiction'])
                  }
                >
                  <option value="UNSPECIFIED">{t('intake.about.choose')}</option>
                  <option value="BR">Brasil</option>
                  <option value="US">United States</option>
                </select>
              </Field>
            </div>
            <div className="intake__grid intake__grid--choices">
              <TriChoice
                name="symptoms"
                legend={t('intake.about.symptoms')}
                value={intake.details.symptoms}
                labels={triLabels}
                onChange={(value) => updateDetails('symptoms', value)}
              />
              <TriChoice
                name="highRisk"
                legend={t('intake.about.highRisk')}
                value={intake.details.highRisk}
                labels={triLabels}
                onChange={(value) => updateDetails('highRisk', value)}
              />
            </div>
          </section>
          <div className="intake__footer">
            <button type="submit" className="button button--primary" data-action="about-next">
              {t(nextKey('about'))}
            </button>
          </div>
        </form>
      ) : null}

      {intake.step === 'family' ? (
        <div className="intake__stage">
          <section className="intake-card" aria-label={t('intake.family.list')}>
            <div className="intake-card__heading">
              <h2>{t('intake.family.list')}</h2>
              <span>{rows.length}</span>
            </div>
            {rows.length === 0 ? <p className="intake__empty">{t('intake.family.empty')}</p> : null}
            <ul className="intake-list">
              {rows.map((row) => (
                <li key={row.id} data-person-id={row.id}>
                  <div>
                    <strong>{row.name}</strong>
                    <span>{t(relationKey(row.relation) as IntakeMessageKey)}</span>
                    <span>
                      {t(cancerAnswerKey(row))}
                      {row.cancer === 'yes' && row.diagnosisAge !== ''
                        ? ` · ${row.diagnosisAge}`
                        : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="button button--ghost"
                    data-action={`edit-relative-${row.id}`}
                    onClick={() => editRelative(row)}
                  >
                    {t('intake.family.edit')}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <form className="intake-card" onSubmit={submitRelative} noValidate data-step-form="relative">
            <h2>
              {intake.editingPersonId === ''
                ? t('intake.family.add')
                : t('intake.family.save')}
            </h2>
            <div className="intake__grid">
              <Field
                label={t('intake.family.relative')}
                error={relativeErrors.name === undefined ? undefined : t(relativeErrors.name)}
              >
                <input
                  type="text"
                  autoComplete="off"
                  value={intake.relative.name}
                  aria-invalid={relativeErrors.name !== undefined}
                  onChange={(event) => updateRelative('name', event.target.value)}
                />
              </Field>
              <button
                type="button"
                className="button button--ghost intake__unknown"
                data-action="relative-unknown-name"
                onClick={() => updateRelative('name', 'unknown')}
              >
                {t('intake.family.unknown')}
              </button>
              <Field
                label={t('intake.family.connected')}
                help={intake.editingPersonId === '' ? undefined : t('intake.family.connectedHelp')}
              >
                <select
                  value={intake.relative.connectedTo}
                  onChange={(event) => updateRelative('connectedTo', event.target.value)}
                >
                  <option value="">{t('intake.family.me')}</option>
                  {rows
                    .filter((row) => row.id !== intake.editingPersonId)
                    .map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field
                label={t('intake.family.relation')}
                error={
                  relativeErrors.relation === undefined ? undefined : t(relativeErrors.relation)
                }
              >
                <select
                  value={intake.relative.relation}
                  aria-invalid={relativeErrors.relation !== undefined}
                  onChange={(event) =>
                    updateRelative('relation', event.target.value as IntakeRelation | '')
                  }
                >
                  <option value="">{t('intake.about.choose')}</option>
                  {RELATION_OPTIONS.map((relation) => (
                    <option key={relation} value={relation}>
                      {t(relationKey(relation) as IntakeMessageKey)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('intake.family.sex')}>
                <select
                  value={intake.relative.sex}
                  onChange={(event) =>
                    updateRelative('sex', event.target.value as IntakeState['relative']['sex'])
                  }
                >
                  <option value="">{t('intake.about.choose')}</option>
                  {SEX_OPTIONS.map((sex) => (
                    <option key={sex} value={sex}>
                      {t(`intake.about.${sex}` as IntakeMessageKey)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <TriChoice
              name="relative-cancer"
              legend={t('intake.family.cancer')}
              value={intake.relative.cancer}
              labels={{
                yes: t('intake.family.yes'),
                no: t('intake.family.no'),
                unknown: t('intake.family.unknown'),
              }}
              error={relativeErrors.cancer === undefined ? undefined : t(relativeErrors.cancer)}
              onChange={(value) => updateRelative('cancer', value)}
            />
            {intake.relative.cancer === 'yes' ? (
              <div className="intake__grid intake__grid--followup">
                <Field label={t('intake.family.site')} help={t('intake.family.siteHelp')}>
                  <select
                    value={intake.relative.site}
                    onChange={(event) =>
                      updateRelative('site', event.target.value as CancerSite | '')
                    }
                  >
                    <option value="">{t('intake.about.choose')}</option>
                    {SITE_OPTIONS.map((site) => (
                      <option key={site} value={site}>
                        {site === 'unknown'
                          ? t('intake.family.unknown')
                          : t(siteKey(site) as IntakeMessageKey)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label={t('intake.family.diagnosisAge')}
                  error={
                    relativeErrors.diagnosisAge === undefined
                      ? undefined
                      : t(relativeErrors.diagnosisAge)
                  }
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    value={intake.relative.diagnosisAge}
                    aria-invalid={relativeErrors.diagnosisAge !== undefined}
                    onChange={(event) => updateRelative('diagnosisAge', event.target.value)}
                  />
                </Field>
              </div>
            ) : null}
            <div className="intake__footer intake__footer--form">
              <button type="submit" className="button button--primary" data-action="relative-add">
                {intake.editingPersonId === ''
                  ? t('intake.family.add')
                  : t('intake.family.save')}
              </button>
              {intake.editingPersonId === '' ? null : (
                <button
                  type="button"
                  className="button button--ghost"
                  data-action="relative-cancel"
                  onClick={() =>
                    setIntake((current) => ({
                      ...current,
                      relative: INITIAL_RELATIVE,
                      editingPersonId: '',
                    }))
                  }
                >
                  {t('intake.family.cancel')}
                </button>
              )}
            </div>
          </form>

          <details className="intake-card intake-assist" data-section="assist">
            <summary>{t('intake.assist.title')}</summary>
            <p className="intake__inline-help">{t('intake.assist.description')}</p>
            <p className="intake__inline-help intake__inline-help--fixture">{t('intake.assist.fixture')}</p>
            <textarea
              aria-label={t('intake.assist.title')}
              placeholder={t('intake.assist.placeholder')}
              rows={3}
              value={intake.story}
              onChange={(event) => setIntake((current) => ({ ...current, story: event.target.value }))}
            />
            <div className="intake-assist__controls">
              <select
                aria-label={t('intake.assist.mode.fixture')}
                value={assistMode}
                onChange={(event) => setAssistMode(event.target.value as 'fixture' | 'unavailable')}
              >
                <option value="fixture">{t('intake.assist.mode.fixture')}</option>
                <option value="unavailable">{t('intake.assist.mode.unavailable')}</option>
              </select>
              <button
                type="button"
                className="button button--secondary"
                data-action="assist-run"
                disabled={busy === 'assist' || assist.status === 'loading'}
                onClick={() => void runAssist()}
              >
                {assist.status === 'loading' ? t('intake.assist.loading') : t('intake.assist.action')}
              </button>
            </div>
            {assist.status === 'message' ? (
              <p className="intake-assist__message" role="status">
                {t(assist.key)}
              </p>
            ) : null}
            {assist.status === 'proposed' ? (
              <div className="intake-assist__proposals" data-assist="proposed">
                {assist.bundle.items.map((item) => (
                  <article key={item.id} className="intake-proposal">
                    <h3>{item.phrase}</h3>
                    <p>{item.proposedValue}</p>
                    <blockquote>
                      <cite>{t('intake.assist.blockquote')}</cite>
                      {item.span.quote}
                    </blockquote>
                  </article>
                ))}
                <label className="intake-field">
                  <span className="intake-field__label">{t('intake.assist.correctionLabel')}</span>
                  <select
                    value={correctionSite}
                    onChange={(event) => setCorrectionSite(event.target.value as CancerSite | '')}
                  >
                    <option value="">{t('intake.about.choose')}</option>
                    {SITE_OPTIONS.map((site) => (
                      <option key={site} value={site}>
                        {site === 'unknown'
                          ? t('intake.family.unknown')
                          : t(siteKey(site) as IntakeMessageKey)}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="intake-assist__controls">
                  <button
                    type="button"
                    className="button button--primary"
                    data-action="assist-confirm"
                    disabled={busy === 'assist'}
                    onClick={() => void resolveAssist('confirm')}
                  >
                    {t('intake.assist.confirm')}
                  </button>
                  <button
                    type="button"
                    className="button button--secondary"
                    data-action="assist-correct"
                    disabled={busy === 'assist' || correctionSite === ''}
                    onClick={() => void resolveAssist('correct')}
                  >
                    {t('intake.assist.correct')}
                  </button>
                  <button
                    type="button"
                    className="button button--ghost"
                    data-action="assist-ignore"
                    disabled={busy === 'assist'}
                    onClick={() => void resolveAssist('ignore')}
                  >
                    {t('intake.assist.ignore')}
                  </button>
                </div>
              </div>
            ) : null}
          </details>

          <section className="intake-card intake-tree" aria-label={t('intake.family.tree')}>
            <h2>{t('intake.family.tree')}</h2>
            <p className="intake__inline-help">{t('intake.family.treeHelp')}</p>
            <div className="intake-tree__viewport">
              <PedigreeChart
                assessment={studio.assessment}
                locale={locale}
                selectedId={selectedPersonId}
                onSelect={setSelectedPersonId}
                t={studioT(locale)}
                autoFit
              />
            </div>
          </section>

          <details className="intake-card intake-advanced" data-section="advanced">
            <summary>{t('intake.family.advanced')}</summary>
            <p className="intake__inline-help">{t('intake.family.advancedHelp')}</p>
            <PedigreeStudio state={studio} guided editing reviewing />
          </details>

          <div className="intake__footer">
            <button
              type="button"
              className="button button--secondary"
              data-action="family-back"
              onClick={() => goStep('about')}
            >
              {t('intake.back')}
            </button>
            <button
              type="button"
              className="button button--primary"
              data-action="family-next"
              onClick={() => goStep('review')}
            >
              {t(nextKey('family'))}
            </button>
          </div>
        </div>
      ) : null}

      {intake.step === 'review' ? (
        <div className="intake__stage">
          <section className="intake-card" aria-label={t('intake.review.about')}>
            <div className="intake-card__heading">
              <h2>{t('intake.review.about')}</h2>
              <button
                type="button"
                className="button button--ghost"
                data-action="edit-about"
                onClick={() => goStep('about')}
              >
                {t('intake.review.edit')}
              </button>
            </div>
            <dl className="intake-summary">
              <dt>{t('intake.about.name')}</dt>
              <dd>{intake.details.displayName}</dd>
              <dt>{t('intake.about.age')}</dt>
              <dd>{intake.details.age === '' ? t('intake.review.unknown') : intake.details.age}</dd>
              <dt>{t('intake.about.jurisdiction')}</dt>
              <dd>{intake.details.jurisdiction}</dd>
              <dt>{t('intake.about.symptoms')}</dt>
              <dd>{triLabels[intake.details.symptoms]}</dd>
              <dt>{t('intake.about.highRisk')}</dt>
              <dd>{triLabels[intake.details.highRisk]}</dd>
            </dl>
          </section>

          <section className="intake-card" aria-label={t('intake.review.family')}>
            <div className="intake-card__heading">
              <h2>{t('intake.review.family')}</h2>
              <button
                type="button"
                className="button button--ghost"
                data-action="edit-family"
                onClick={() => goStep('family')}
              >
                {t('intake.review.edit')}
              </button>
            </div>
            {rows.length === 0 ? (
              <p className="intake__empty">{t('intake.review.noRelatives')}</p>
            ) : (
              <ul className="intake-list">
                {rows.map((row) => (
                  <li key={row.id}>
                    <div>
                      <strong>{row.name}</strong>
                      <span>{t(relationKey(row.relation) as IntakeMessageKey)}</span>
                      <span>{t(cancerAnswerKey(row, 'review'))}</span>
                    </div>
                    <button
                      type="button"
                      className="button button--ghost"
                      data-action={`review-edit-relative-${row.id}`}
                      onClick={() => editRelative(row)}
                    >
                      {t('intake.review.edit')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <details className="intake-card intake-tree" data-section="review-tree">
            <summary>{t('intake.review.tree')}</summary>
            <div className="intake-tree__viewport">
              <PedigreeChart
                assessment={studio.assessment}
                locale={locale}
                selectedId={selectedPersonId}
                onSelect={setSelectedPersonId}
                t={studioT(locale)}
                autoFit
              />
            </div>
          </details>

          <section className="intake-card" aria-label={t('intake.review.report')}>
            <h2>{t('intake.review.report')}</h2>
            <p className="intake__inline-help">{t('intake.review.reportHelp')}</p>
            <p className="intake__inline-help">{t('intake.review.sendHelp')}</p>
          </section>

          {snapshot?.caseState === undefined ? null : (
            <section className="intake-card intake-confirmation" role="status" data-action="submission-receipt">
              <h2>{t('intake.review.confirmTitle')}</h2>
              <p>{t('intake.review.confirmBody')}</p>
              <dl className="intake-summary">
                <dt>{t('intake.review.reference')}</dt>
                <dd>{`PT-${snapshot.caseState.caseId.slice(-8).toUpperCase()}`}</dd>
                <dt>{t('intake.review.report')}</dt>
                <dd>{`#${snapshot.caseState.submittedRevision}`}</dd>
              </dl>
              <button
                type="button"
                className="button button--secondary"
                data-action="view-submitted"
                onClick={() => void viewSubmitted()}
              >
                {t('intake.review.viewReport')}
              </button>
              {snapshot.report === undefined ? (
                <p className="intake__inline-help">{t('intake.review.reportUnavailable')}</p>
              ) : null}
            </section>
          )}

          <PatientWorkspace
            studio={studio}
            handleRef={handleRef}
            sections={{ header: false, feedback: true, session: false, inbox: false, report: true, reset: false }}
          />

          <div className="intake__footer">
            <button
              type="button"
              className="button button--secondary"
              data-action="review-back"
              onClick={() => goStep('family')}
            >
              {t('intake.back')}
            </button>
            <button
              type="button"
              className="button button--primary"
              data-action="send"
              disabled={busy === 'send' || snapshot?.busy !== undefined}
              onClick={() => void sendToClinician()}
            >
              {busy === 'send' ? t('intake.review.preparing') : t('intake.send')}
            </button>
          </div>

          <details className="intake-card intake-secondary" data-section="prepared">
            <summary>{t('intake.prepared')}</summary>
            <p className="intake__inline-help">{t('intake.preparedHelp')}</p>
            <button
              type="button"
              className="button button--ghost"
              data-action="open-prepared"
              onClick={() => void openPreparedCase()}
            >
              {t('intake.prepared')}
            </button>
          </details>
        </div>
      ) : null}
    </div>
  )
}
