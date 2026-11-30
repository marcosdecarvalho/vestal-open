/**
 * Pure navigation state for the guided patient journey.
 *
 * The browser keeps only a compact, versioned pointer to the current step and
 * the choices already made. Clinical facts remain in the studio aggregate and
 * on the server; this record never holds clinical content.
 */

export const JOURNEY_STEPS = ['start', 'story', 'family', 'results', 'finish'] as const
export type JourneyStep = (typeof JOURNEY_STEPS)[number]

export const JOURNEY_PATHS = ['prepared', 'new'] as const
export type JourneyPath = (typeof JOURNEY_PATHS)[number]

export const STORY_MODES = ['narrative', 'visual', 'hybrid'] as const
export type StoryMode = (typeof STORY_MODES)[number]

export interface JourneyState {
  readonly version: 1
  readonly step: JourneyStep
  readonly path?: JourneyPath
  readonly storyMode?: StoryMode
  /** Local alias for a manually created profile; never displayed as an ID. */
  readonly profileSuffix?: string
}

export const JOURNEY_STORAGE_KEY = 'vestal.patient-journey.v1'

export function initialJourneyState(): JourneyState {
  return { version: 1, step: 'start' }
}

const isStep = (value: unknown): value is JourneyStep =>
  typeof value === 'string' && (JOURNEY_STEPS as readonly string[]).includes(value)

const isPath = (value: unknown): value is JourneyPath =>
  typeof value === 'string' && (JOURNEY_PATHS as readonly string[]).includes(value)

const isStoryMode = (value: unknown): value is StoryMode =>
  typeof value === 'string' && (STORY_MODES as readonly string[]).includes(value)

/** Reject malformed, stale or unknown state instead of guessing a step. */
export function readJourneyState(raw: string | null | undefined): JourneyState | undefined {
  if (raw == null) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  const record = parsed as Record<string, unknown>
  if (record.version !== 1 || !isStep(record.step)) return undefined
  return {
    version: 1,
    step: record.step,
    ...(isPath(record.path) ? { path: record.path } : {}),
    ...(isStoryMode(record.storyMode) ? { storyMode: record.storyMode } : {}),
    ...(isSuffix(record.profileSuffix) ? { profileSuffix: record.profileSuffix } : {}),
  }
}

const isSuffix = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{4,32}$/.test(value)

export function writeJourneyState(state: JourneyState): string {
  return JSON.stringify({
    version: 1,
    step: state.step,
    ...(state.path === undefined ? {} : { path: state.path }),
    ...(state.storyMode === undefined ? {} : { storyMode: state.storyMode }),
    ...(!isSuffix(state.profileSuffix) ? {} : { profileSuffix: state.profileSuffix }),
  })
}

export function stepNumber(step: JourneyStep): number {
  return JOURNEY_STEPS.indexOf(step) + 1
}

/**
 * A progress action is legal only after the choice owned by that step is made.
 * Both the per-stage primary button and the global Continue use this same
 * decision, so neither can skip profile path or story mode.
 */
export function canAdvance(state: JourneyState): boolean {
  if (state.step === 'start') return state.path !== undefined
  if (state.step === 'story') return state.storyMode !== undefined
  return true
}

export function nextStep(step: JourneyStep): JourneyStep | undefined {
  return JOURNEY_STEPS[JOURNEY_STEPS.indexOf(step) + 1]
}

/** The single forward transition; returns no change when a choice is missing. */
export function advance(state: JourneyState): JourneyState | undefined {
  const step = nextStep(state.step)
  return step !== undefined && canAdvance(state) ? withStep(state, step) : undefined
}

export function previousStep(step: JourneyStep): JourneyStep | undefined {
  const index = JOURNEY_STEPS.indexOf(step)
  return index <= 0 ? undefined : JOURNEY_STEPS[index - 1]
}

export function withStep(state: JourneyState, step: JourneyStep): JourneyState {
  return { ...state, step }
}

export function withPath(state: JourneyState, path: JourneyPath): JourneyState {
  return { ...state, path }
}

export function withStoryMode(state: JourneyState, storyMode: StoryMode): JourneyState {
  return { ...state, storyMode }
}

/**
 * Restore progress without ever implying a choice. A saved pointer past a
 * choice step is walked back to the step that owns the missing choice; the
 * recorded draft choices themselves are preserved.
 */
export function resumedJourneyState(state: JourneyState): JourneyState {
  if (state.path === undefined) return state.step === 'start' ? state : withStep(state, 'start')
  if (state.step !== 'start' && state.storyMode === undefined && stepNumber(state.step) > stepNumber('story')) {
    return withStep(state, 'story')
  }
  return state
}

export function resumedStep(state: JourneyState): JourneyStep {
  return resumedJourneyState(state).step
}
