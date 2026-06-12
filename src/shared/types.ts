/**
 * Shared types between main, preload and renderer.
 * These define the whole tdex TDD protocol.
 */

export type HarnessId = 'claude' | 'codex' | 'copilot' | 'cursor'
export type RunnerId = 'vitest' | 'jest'

/**
 * 'feature' = classic red/green/refactor TDD on new behavior.
 * 'refactor' = bite-size behavior-preserving steps; no new tests — the
 * existing suite is the safety net and must stay green after every step.
 */
export type SessionKind = 'feature' | 'refactor'

/** The TDD state machine phases. */
export type TddPhase =
  | 'idle'
  | 'verifying-baseline'
  | 'baseline-review'
  | 'planning'
  | 'plan-review'
  | 'writing-test'
  | 'verifying-red'
  | 'red-review'
  | 'implementing'
  | 'verifying-green'
  | 'green-review'
  | 'refactor-decision'
  | 'refactoring'
  | 'verifying-refactor'
  | 'refactor-review'
  | 'complete'
  | 'error'

export const BUSY_PHASES: TddPhase[] = [
  'verifying-baseline',
  'planning',
  'writing-test',
  'verifying-red',
  'implementing',
  'verifying-green',
  'refactoring',
  'verifying-refactor'
]

export interface PlanStep {
  id: string
  /** The single observable behavior this step delivers. */
  title: string
  /** Suggested name for the test that proves the behavior. */
  testName: string
  /** Why this step exists / why now. */
  rationale: string
  /**
   * Where this step's change shows up in the running app, for screenshot
   * targeting: route to navigate to and/or CSS selector to focus on.
   */
  preview?: { path?: string; selector?: string }
}

export interface FeaturePlan {
  /** Markdown overview of the approach, rendered in the plan card. */
  summary: string
  steps: PlanStep[]
  /**
   * How to view this project in a browser, discovered by the harness during
   * planning (only requested when UI screenshots are enabled). null = the
   * harness says there is no browser-viewable UI.
   */
  devServer?: { command?: string; url?: string } | null
}

export interface TestFailure {
  name: string
  message: string
}

export interface TestRunResult {
  passed: boolean
  /** True when the filter matched zero tests — never a valid RED or GREEN. */
  noTests: boolean
  total: number
  failed: number
  passedCount: number
  skipped: number
  failures: TestFailure[]
  /** Raw (ANSI-stripped, size-capped) runner output for the proof panel. */
  output: string
  durationMs: number
  /** The exact command tdex ran, shown to the user as part of the proof. */
  command: string
  /**
   * Set when the user knowingly proceeded with a red baseline and this run's
   * failures are exactly those pre-existing ones — no NEW regressions.
   */
  toleratedByBaseline?: boolean
}

export type ChangeKind = 'created' | 'modified' | 'deleted'

export interface FileChange {
  path: string
  kind: ChangeKind
  before: string
  after: string
}

/**
 * 'ok' = both captures landed · 'partial' = one failed · 'error' = both failed
 * 'no-ui-change' = this step touched no UI files · 'off' = capture was disabled.
 */
export type UiShotStatus = 'ok' | 'partial' | 'error' | 'no-ui-change' | 'off'

/**
 * The visual-review outcome of a UI-touching phase. Recorded for EVERY
 * green/refactor phase when the feature opted into screenshots, so the UI can
 * always say why images are absent. The image strings are tdex-shot:// URLs
 * the renderer can use directly as image sources.
 */
export interface UiShotReport {
  status: UiShotStatus
  before?: string
  after?: string
  /** The changed files that triggered the UI-change heuristic. */
  uiFiles: string[]
  /** Human-readable explanation when status is not 'ok'. */
  reason?: string
}

export type CycleStatus = 'pending' | 'red' | 'green' | 'refactored' | 'skipped'

export interface CycleRecord {
  step: PlanStep
  status: CycleStatus
  testFile?: string
  testName?: string
  /** Full content of the test file after the RED phase wrote it. */
  testCode?: string
  /** Everything the harness touched while writing the test (incl. stubs). */
  testChanges?: FileChange[]
  redNotes?: string
  greenNotes?: string
  refactorNotes?: string
  /** Proof of failure. */
  redRun?: TestRunResult
  /** Proof the target test now passes. */
  greenRun?: TestRunResult
  /** Proof the whole suite stayed green after implementing. */
  suiteRun?: TestRunResult
  /** Proof the whole suite stayed green after refactoring. */
  refactorRun?: TestRunResult
  implementationChanges?: FileChange[]
  refactorChanges?: FileChange[]
  greenAttempts?: number
  /** Visual review outcome; absent only when the feature didn't opt in. */
  greenShots?: UiShotReport
  refactorShots?: UiShotReport
}

export type ActivitySource = 'harness' | 'runner' | 'tdex'
export type ActivityKind = 'text' | 'tool' | 'info' | 'error'

export interface ActivityEntry {
  ts: number
  source: ActivitySource
  kind: ActivityKind
  text: string
}

export interface TddSnapshot {
  phase: TddPhase
  busy: boolean
  busyMessage?: string
  kind: SessionKind
  featureRequest: string
  harnessId: HarnessId | null
  harnessLabel?: string
  /** The live model settings; reflect mid-session changes. */
  model?: string
  effort?: string
  runnerId: RunnerId | null
  /** The pre-feature suite run proving (or disproving) a green starting point. */
  baselineRun?: TestRunResult
  plan?: FeaturePlan
  cycles: CycleRecord[]
  currentIndex: number
  error?: string
  activity: ActivityEntry[]
  /**
   * Vibe mode: auto-approve every gate whose proof passed (plan, valid red,
   * fully green, green refactor), pausing only when human judgment is needed.
   * The proofs themselves are never skipped.
   */
  vibe: boolean
  /**
   * Parallel look-ahead: while the user reviews a step, the next failing test
   * is written and proven in the background, ready to adopt on advance.
   */
  parallel: {
    enabled: boolean
    lookAhead?: { index: number; status: 'running' | 'ready' | 'failed'; title: string }
  }
  /** UI screenshot capture: configured for this session, and still turned on? */
  uiShots: {
    available: boolean
    enabled: boolean
    /** Plan-stage verification: dev server started and a test frame captured. */
    checked?: { ok: boolean; url?: string; error?: string }
  }
}

/* ---------- Project / workspace ---------- */

export interface TreeNode {
  name: string
  /** Path relative to the project root, using forward slashes. */
  path: string
  type: 'dir' | 'file'
  children?: TreeNode[]
}

export interface FilePayload {
  path: string
  content: string
  truncated: boolean
  binary: boolean
}

/** Result of an explorer file operation (create/rename/delete/paste). */
export interface FileOpResult {
  ok: boolean
  /** Relative path of the created/renamed/pasted entry, forward slashes. */
  path?: string
  error?: string
}

export interface HarnessInfo {
  id: HarnessId
  label: string
  command: string
  available: boolean
  version?: string
  /** Tier 1 = fully supported, Tier 2 = experimental/best-effort. */
  tier: 1 | 2
  /** Suggested model names for this harness (free text is also allowed). */
  models: string[]
  /** Effort levels this harness accepts; empty = effort is not supported. */
  efforts: string[]
}

export interface RunnerDetection {
  available: RunnerId[]
  detected: RunnerId | null
}

export interface ProjectInfo {
  dir: string
  name: string
  runners: RunnerDetection
  harnesses: HarnessInfo[]
}
