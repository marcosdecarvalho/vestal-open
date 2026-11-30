/**
 * Browser-local studio state for one fixture instance.
 *
 * The aggregate is the canonical domain value; every mutation goes through
 * `applyCommand` with an expected revision. The demo stores the resulting
 * aggregate and in-progress form values in localStorage only. Nothing is sent
 * to a server or provider.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  applyCommand,
  asDerivedRunId,
  buildThreeGenerationFixture,
  confirmedInputIdentity,
  fixtureTimestamp,
  makeContext,
  validateAssessment,
} from '../../domain/assessment'
import type {
  Assessment,
  AssessmentCommand,
  CancerSite,
  CommandOutcome,
  PersonId,
  RelationshipKind,
  SexAssignedAtBirth,
  VitalStatus,
} from '../../domain/assessment'
import type { StudioMessageKey } from './messages'
import type { ProposalAdapterMode } from './proposals'

const STORAGE_KEY = 'vestal.pedigree-studio.v1.asm_wp04_three_gen'

export type RelationDraftKind = 'parent' | 'child' | 'partner'

export interface StudioDraft {
  /** Free-text family story from the guided narrative canvas. */
  readonly narrativeText: string
  readonly personName: string
  readonly personSex: SexAssignedAtBirth
  readonly personVital: VitalStatus
  readonly birthYear: string
  readonly relativeName: string
  readonly relativeSex: SexAssignedAtBirth
  readonly relationKind: RelationDraftKind
  readonly relationEditKind: RelationshipKind
  readonly eventSite: CancerSite
  readonly eventAge: string
  readonly clarification: string
  readonly reviewAge: string
  readonly reviewSymptomatic: 'yes' | 'no' | 'unknown'
  readonly reviewKnownRisk: 'yes' | 'no' | 'unknown'
}

export const INITIAL_DRAFT: StudioDraft = {
  narrativeText: '',
  personName: '',
  personSex: 'unknown',
  personVital: 'alive',
  birthYear: '',
  relativeName: '',
  relativeSex: 'unknown',
  relationKind: 'parent',
  relationEditKind: 'biological_parent',
  eventSite: 'breast',
  eventAge: '',
  clarification: '',
  reviewAge: '55',
  reviewSymptomatic: 'unknown',
  reviewKnownRisk: 'unknown',
}

export interface StudioFeedback {
  readonly kind: 'success' | 'error' | 'info'
  readonly key: StudioMessageKey
  readonly issues?: readonly string[]
  readonly detail?: string
}

/** A pure evaluation result recorded through the observed-input CAS boundary. */
export interface ReviewRunPlan {
  readonly instrument: string
  readonly version: string
  readonly payload: Readonly<Record<string, unknown>>
}

interface SavedStudio {
  readonly version: 1
  readonly assessment: Assessment
  /** Canonical commands since the last server save; legacy drafts default to empty. */
  readonly commands?: readonly AssessmentCommand[]
  readonly selectedId?: string
  readonly draft: StudioDraft
  readonly adapterMode: ProposalAdapterMode
  readonly proposalApplied: boolean
}

function isDraft(value: unknown): value is StudioDraft {
  if (value === null || typeof value !== 'object') return false
  const draft = value as Record<string, unknown>
  return (
    typeof draft.personName === 'string' &&
    typeof draft.relativeName === 'string' &&
    typeof draft.birthYear === 'string' &&
    typeof draft.eventAge === 'string' &&
    typeof draft.clarification === 'string'
  )
}

/** WP-05 fixture drafts and WP-09 server-owned drafts share one browser key. */
function isPersistedAssessmentId(value: unknown): boolean {
  return typeof value === 'string' && /^asm_[A-Za-z0-9_-]+$/.test(value)
}

function readSaved(storageKey: string): SavedStudio | undefined {
  if (typeof window === 'undefined') return undefined
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (raw === null) return undefined
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object') return undefined
    const saved = parsed as Partial<SavedStudio>
    if (
      saved.version !== 1 ||
      saved.assessment === undefined ||
      !isPersistedAssessmentId(saved.assessment.id) ||
      validateAssessment(saved.assessment).length > 0 ||
      !isDraft(saved.draft)
    ) {
      return undefined
    }
    return {
      version: 1,
      assessment: saved.assessment,
      commands: Array.isArray(saved.commands) ? saved.commands : [],
      selectedId: typeof saved.selectedId === 'string' ? saved.selectedId : undefined,
      draft: { ...INITIAL_DRAFT, ...saved.draft },
      adapterMode:
        saved.adapterMode === 'unavailable' || saved.adapterMode === 'invalid-output'
          ? saved.adapterMode
          : 'success',
      proposalApplied: saved.proposalApplied === true,
    }
  } catch {
    return undefined
  }
}

export interface StudioStateOptions {
  /** Isolate browser drafts when a different patient flow shares this hook. */
  readonly storageKey?: string
  /** Assessment used when no browser draft exists; defaults to the prepared case. */
  readonly seedAssessment?: Assessment
}

export function useStudioState(options: StudioStateOptions = {}) {
  const fixture = useRef(buildThreeGenerationFixture()).current
  const storageKey = options.storageKey ?? STORAGE_KEY
  const seed = options.seedAssessment ?? fixture.assessment
  const [assessment, setAssessment] = useState<Assessment>(seed)
  const assessmentRef = useRef(assessment)
  const commandsRef = useRef<readonly AssessmentCommand[]>([])
  const [selectedId, setSelectedId] = useState<PersonId | undefined>(
    Object.values(seed.persons).find((person) => person.isProband)?.id,
  )
  const [draft, setDraftState] = useState<StudioDraft>(INITIAL_DRAFT)
  const [adapterMode, setAdapterMode] = useState<ProposalAdapterMode>('success')
  const [proposalApplied, setProposalApplied] = useState(false)
  const [feedback, setFeedback] = useState<StudioFeedback>({
    kind: 'info',
    key: 'studio.feedback.ready',
  })
  const [hydrated, setHydrated] = useState(false)
  const counter = useRef(0)

  useEffect(() => {
    const saved = readSaved(storageKey)
    if (saved !== undefined) {
      assessmentRef.current = saved.assessment
      commandsRef.current = saved.commands ?? []
      setAssessment(saved.assessment)
      setSelectedId(saved.selectedId as PersonId | undefined)
      setDraftState(saved.draft)
      setAdapterMode(saved.adapterMode)
      setProposalApplied(saved.proposalApplied)
    }
    setHydrated(true)
  }, [storageKey])

  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') return
    const saved: SavedStudio = {
      version: 1,
      assessment,
      commands: commandsRef.current,
      ...(selectedId ? { selectedId } : {}),
      draft,
      adapterMode,
      proposalApplied,
    }
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(saved))
    } catch {
      // The demo remains usable when storage is blocked or full.
    }
  }, [assessment, selectedId, draft, adapterMode, proposalApplied, hydrated])

  const updateDraft = useCallback((changes: Partial<StudioDraft>): void => {
    setDraftState((current) => ({ ...current, ...changes }))
  }, [])

  const commit = useCallback(
    (build: (current: Assessment) => AssessmentCommand): CommandOutcome => {
      const current = assessmentRef.current
      const command = build(current)
      counter.current += 1
      const outcome = applyCommand(
        current,
        command,
        makeContext(
          undefined,
          `wp05-browser-${current.revision}-${command.type}-${counter.current}`,
          fixtureTimestamp(100 + counter.current),
        ),
      )
      if (outcome.ok) {
        assessmentRef.current = outcome.assessment
        commandsRef.current = [...commandsRef.current, command]
        setAssessment(outcome.assessment)
        setFeedback({ kind: 'success', key: 'studio.feedback.success', detail: command.type })
      } else {
        const issues =
          outcome.error.code === 'INVALID'
            ? outcome.error.issues.map((issue) => `${issue.code}${issue.path ? `:${issue.path}` : ''}`)
            : undefined
        setFeedback({
          kind: 'error',
          key:
            outcome.error.code === 'STALE_REVISION'
              ? 'studio.feedback.stale'
              : 'studio.feedback.error',
          ...(issues ? { issues } : {}),
          detail:
            'message' in outcome.error
              ? `${outcome.error.code}: ${outcome.error.message}`
              : `${outcome.error.code}: ${outcome.error.issues.map((issue) => issue.message).join('; ')}`,
        })
      }
      return outcome
    },
    [],
  )

  /**
   * Capture one confirmed-input identity per instrument before any write, then
   * record each result. Recording a run advances storage revision but does not
   * change the identity, so independent runs from one snapshot stay current.
   */
  const recordRuns = useCallback(
    (plans: readonly ReviewRunPlan[]): readonly CommandOutcome[] => {
      const start = assessmentRef.current
      const identities = new Map<string, ReturnType<typeof confirmedInputIdentity>>()
      for (const plan of plans) {
        if (!identities.has(plan.instrument)) {
          identities.set(plan.instrument, confirmedInputIdentity(start, plan.instrument))
        }
      }
      const outcomes: CommandOutcome[] = []
      plans.forEach((plan, index) => {
        const identity = identities.get(plan.instrument)
        if (identity === undefined) return
        const prefix = `run_wp06_${start.revision}_${counter.current + 1}`
        const createdAt = fixtureTimestamp(300 + counter.current + index + 1)
        const outcome = commit((current) => ({
          type: 'recordDerivedRun',
          expectedRevision: current.revision,
          assessmentId: current.id,
          expectedInputIdentity: identity,
          run: {
            id: asDerivedRunId(`${prefix}_${index + 1}`),
            assessmentId: current.id,
            instrument: plan.instrument,
            version: plan.version,
            inputRevision: current.revision,
            inputIdentity: identity,
            createdAt,
            payload: plan.payload,
          },
        }))
        outcomes.push(outcome)
      })
      return outcomes
    },
    [commit],
  )

  /** Adopt the server's authoritative snapshot without losing browser drafts. */
  const replaceAssessment = useCallback((next: Assessment): void => {
    assessmentRef.current = next
    // The server snapshot is the new save point; local commands before it are
    // already authoritative and must not be replayed again.
    commandsRef.current = []
    setAssessment(next)
    setSelectedId(Object.values(next.persons).find((person) => person.isProband)?.id)
  }, [])

  const reset = useCallback((): void => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(storageKey)
      } catch {
        // Ignore blocked storage; in-memory state is still reset.
      }
    }
    assessmentRef.current = seed
    commandsRef.current = []
    setAssessment(seed)
    setSelectedId(Object.values(seed.persons).find((person) => person.isProband)?.id)
    setDraftState(INITIAL_DRAFT)
    setAdapterMode('success')
    setProposalApplied(false)
    setFeedback({ kind: 'info', key: 'studio.feedback.ready' })
  }, [fixture, seed, storageKey])

  return {
    fixture,
    assessment,
    commands: commandsRef.current,
    selectedId,
    setSelectedId,
    draft,
    updateDraft,
    adapterMode,
    setAdapterMode,
    proposalApplied,
    setProposalApplied,
    feedback,
    setFeedback,
    commit,
    recordRuns,
    replaceAssessment,
    reset,
  }
}

export type StudioState = ReturnType<typeof useStudioState>
