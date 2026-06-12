import type {
  ActivityEntry,
  CycleRecord,
  FeaturePlan,
  FileChange,
  HarnessId,
  RunnerId,
  TddPhase,
  TddSnapshot,
  TestRunResult
} from '../../shared/types'
import { BUSY_PHASES } from '../../shared/types'
import type { ModelConfig } from '../harness/base'
import { extractJson } from '../util/extractJson'
import {
  buildDevServerDebugPrompt,
  buildGreenPrompt,
  buildGreenRetryPrompt,
  buildPlanPrompt,
  buildRedPrompt,
  buildRefactorFixPrompt,
  buildRefactorPrompt,
  buildStrictJsonRetryPrompt,
  excerpt
} from '../harness/prompts'

/* Injected dependencies — kept minimal so the orchestrator is unit-testable
   without Electron, real CLIs or a real test runner. */

export interface HarnessLike {
  id: string
  label: string
  /** The live model settings; reflects mid-session changes. */
  modelConfig: ModelConfig
  setModelConfig(next: ModelConfig): void
  run(prompt: string, opts?: { readOnly?: boolean; freshSession?: boolean }): Promise<{ text: string }>
  abort(): void
}

export interface RunnerLike {
  id: RunnerId
  runTests(opts?: { file?: string; testName?: string }): Promise<TestRunResult>
  abort(): void
}

export interface WorkspaceLike {
  snapshot(): Promise<void>
  diff(): Promise<FileChange[]>
  readFile(relPath: string): Promise<string | null>
}

export interface ShotterLike {
  /** Hand over the dev-server details the harness discovered during planning. */
  configure(spec: { command?: string; url?: string } | null | undefined): void
  /** Starts the dev server and proves a frame can be captured; throws with the reason. */
  verify(): Promise<{ url: string }>
  /**
   * Captures the app preview (optionally navigated to a route / focused on a
   * selector); resolves to an image URL the renderer can load.
   */
  capture(target?: { path?: string; selector?: string }): Promise<string>
}

interface RedMeta {
  testFile?: string
  testName?: string
  notes?: string
}

interface NotesMeta {
  notes?: string
}

const MAX_GREEN_ATTEMPTS = 3
const MAX_ACTIVITY = 600

/**
 * The TDD state machine. Every transition that matters is gated on either
 * (a) a verification tdex performed itself, or (b) an explicit user approval.
 * The harness is never trusted to declare its own success.
 */
export class TddOrchestrator {
  private phase: TddPhase = 'idle'
  private busyMessage?: string
  private featureRequest = ''
  private plan?: FeaturePlan
  private cycles: CycleRecord[] = []
  private currentIndex = 0
  private errorMessage?: string
  private activity: ActivityEntry[] = []
  private locked = false
  private baselineRun?: TestRunResult
  private baselineFailureNames = new Set<string>()
  /** Session toggle: the user can skip screenshots without restarting the feature. */
  private uiShotsEnabled = true
  /** Why screenshots are off (user skip / plan reported no web UI), for the review card. */
  private uiShotsOffReason?: string
  /** Plan-stage dev-server + capture verification result, shown on the plan card. */
  private uiShotsCheck?: { ok: boolean; url?: string; error?: string }

  constructor(
    private readonly harness: HarnessLike,
    private readonly runner: RunnerLike,
    private readonly workspace: WorkspaceLike,
    private readonly emit: (snap: TddSnapshot) => void,
    private readonly shotter: ShotterLike | null = null
  ) {}

  /* ---------------- public commands (wired to IPC) ---------------- */

  async startFeature(feature: string): Promise<void> {
    this.ensurePhase('idle', 'complete', 'error')
    await this.withLock(async () => {
      this.featureRequest = feature
      this.plan = undefined
      this.cycles = []
      this.currentIndex = 0
      this.errorMessage = undefined
      this.baselineRun = undefined
      this.baselineFailureNames = new Set()
      await this.runBaseline()
    })
  }

  /** The user chose to proceed despite a red baseline: tolerate exactly these failures. */
  async acceptBaseline(): Promise<void> {
    this.ensurePhase('baseline-review')
    await this.withLock(async () => {
      for (const f of this.baselineRun?.failures ?? []) this.baselineFailureNames.add(f.name)
      this.note(
        `Proceeding with a red baseline — ${this.baselineFailureNames.size} pre-existing failure(s) will be tolerated; only NEW failures count as regressions.`
      )
      await this.runPlanning()
    })
  }

  /** Re-run the baseline after the user fixed the suite by hand. */
  async retryBaseline(): Promise<void> {
    this.ensurePhase('baseline-review')
    await this.withLock(() => this.runBaseline())
  }

  async approvePlan(): Promise<void> {
    this.ensurePhase('plan-review')
    await this.withLock(async () => {
      this.note('Plan approved by user.')
      await this.beginRed()
    })
  }

  async rejectPlan(feedback?: string): Promise<void> {
    this.ensurePhase('plan-review')
    await this.withLock(async () => {
      if (feedback && feedback.trim()) {
        this.note('Plan rejected with feedback — replanning.')
        await this.runPlanning(feedback)
      } else {
        this.note('Plan rejected. Returning to idle.')
        this.setPhase('idle')
      }
    })
  }

  async approveRed(): Promise<void> {
    this.ensurePhase('red-review')
    await this.withLock(async () => {
      this.currentCycle().status = 'red'
      this.note('Failing test approved by user — moving to GREEN.')
      await this.beginGreen()
    })
  }

  async reviseRed(feedback: string): Promise<void> {
    this.ensurePhase('red-review')
    await this.withLock(async () => {
      await this.beginRed(feedback || 'The user rejected this test. Write a better one.')
    })
  }

  /**
   * Re-run the failing-test proof without touching the test — for when the
   * user fixed something outside the loop (installed a dependency, repaired
   * the environment) and wants a fresh verdict on the same test.
   */
  async rerunRed(): Promise<void> {
    this.ensurePhase('red-review')
    await this.withLock(async () => {
      const cyc = this.currentCycle()
      this.note('Re-running the failing-test proof at the user’s request.')
      await this.verifyRed(cyc)
      this.setPhase('red-review')
    })
  }

  async skipStep(): Promise<void> {
    this.ensurePhase('red-review', 'green-review', 'refactor-decision')
    await this.withLock(async () => {
      this.currentCycle().status = 'skipped'
      this.note(`Step ${this.currentIndex + 1} skipped by user.`)
      await this.advance()
    })
  }

  async approveGreen(): Promise<void> {
    this.ensurePhase('green-review')
    const cyc = this.currentCycle()
    const suiteOk =
      !cyc.suiteRun || cyc.suiteRun.passed || cyc.suiteRun.toleratedByBaseline === true
    if (!cyc.greenRun?.passed || !suiteOk) {
      throw new Error('Cannot approve GREEN: tdex has not verified a passing run.')
    }
    cyc.status = 'green'
    this.note('Implementation approved by user.')
    this.setPhase('refactor-decision')
  }

  async reviseGreen(feedback: string): Promise<void> {
    this.ensurePhase('green-review')
    await this.withLock(async () => {
      await this.beginGreen(feedback || 'The user rejected this implementation. Improve it.')
    })
  }

  async decideRefactor(decision: 'refactor' | 'continue', notes?: string): Promise<void> {
    this.ensurePhase('refactor-decision')
    await this.withLock(async () => {
      if (decision === 'continue') {
        this.note('User chose to continue without refactoring.')
        await this.advance()
      } else {
        await this.beginRefactor(notes)
      }
    })
  }

  async approveRefactor(): Promise<void> {
    this.ensurePhase('refactor-review')
    const cyc = this.currentCycle()
    if (!cyc.refactorRun?.passed && cyc.refactorRun?.toleratedByBaseline !== true) {
      throw new Error('Cannot approve refactor: the suite is not green.')
    }
    await this.withLock(async () => {
      cyc.status = 'refactored'
      this.note('Refactor approved by user.')
      await this.advance()
    })
  }

  async reviseRefactor(feedback: string): Promise<void> {
    this.ensurePhase('refactor-review')
    await this.withLock(async () => {
      await this.beginRefactor(undefined, feedback || 'The user rejected this refactor. Revise it.')
    })
  }

  /** Swap the model and/or effort mid-feature; allowed only at a review gate. */
  async setModelConfig(next: ModelConfig): Promise<void> {
    if (this.locked || BUSY_PHASES.includes(this.phase)) {
      throw new Error(
        'Cannot change model settings while tdex is busy — wait for the current step to finish.'
      )
    }
    this.harness.setModelConfig(next)
    this.note(
      `Model settings changed: model ${next.model ?? 'unchanged'}, effort ${next.effort ?? 'unchanged'}.`
    )
  }

  /** Turn UI screenshot capture on/off for the rest of the session. Safe at any time. */
  setUiShots(enabled: boolean): void {
    this.uiShotsEnabled = enabled
    this.uiShotsOffReason = enabled ? undefined : 'You skipped screenshots for this session.'
    this.note(
      enabled
        ? 'UI screenshots re-enabled for this session.'
        : 'UI screenshots skipped for the rest of this session.'
    )
  }

  abort(): void {
    this.harness.abort()
    this.runner.abort()
    this.locked = false
    this.note('Aborted by user.')
    this.setPhase(this.plan ? 'error' : 'idle')
    this.errorMessage = this.plan ? 'Aborted by user.' : undefined
    this.emitSnapshot()
  }

  pushActivity(entry: ActivityEntry): void {
    this.activity.push(entry)
    if (this.activity.length > MAX_ACTIVITY) {
      this.activity.splice(0, this.activity.length - MAX_ACTIVITY)
    }
    this.emitSnapshot()
  }

  getSnapshot(): TddSnapshot {
    return {
      phase: this.phase,
      busy: BUSY_PHASES.includes(this.phase),
      busyMessage: this.busyMessage,
      featureRequest: this.featureRequest,
      harnessId: this.harness.id as HarnessId,
      harnessLabel: this.harness.label,
      model: this.harness.modelConfig.model,
      effort: this.harness.modelConfig.effort,
      runnerId: this.runner.id,
      baselineRun: this.baselineRun,
      plan: this.plan,
      cycles: this.cycles.map((c) => ({ ...c })),
      currentIndex: this.currentIndex,
      error: this.errorMessage,
      activity: [...this.activity],
      uiShots: {
        available: this.shotter !== null,
        enabled: this.uiShotsEnabled,
        checked: this.uiShotsCheck
      }
    }
  }

  /* ---------------- phases ---------------- */

  /**
   * Step zero of every feature: prove the existing suite is green. Without a
   * green starting point, "this test fails" and "the suite still passes"
   * prove nothing.
   */
  private async runBaseline(): Promise<void> {
    this.setPhase('verifying-baseline', 'Checking the existing test suite is green before starting…')
    try {
      const run = await this.runner.runTests({})
      this.baselineRun = run
      if (run.noTests) {
        this.note('No existing tests found — starting TDD from a clean slate.')
        await this.runPlanning()
      } else if (run.passed) {
        this.note(`Baseline verified: ${run.passedCount} test(s) green.`)
        await this.runPlanning()
      } else {
        this.note('The existing suite is RED. Fix it and re-check, or proceed tolerating these failures.')
        this.setPhase('baseline-review')
      }
    } catch (e) {
      this.fail(e)
    }
  }

  private async runPlanning(feedback?: string): Promise<void> {
    this.setPhase('planning', `${this.harness.label} is drafting a TDD plan…`)
    try {
      const prompt = buildPlanPrompt({
        feature: this.featureRequest,
        runner: this.runner.id,
        feedback,
        wantDevServer: this.shotter !== null && this.uiShotsEnabled
      })
      const plan = await this.askForJson<FeaturePlan>(prompt, {
        readOnly: true,
        freshSession: !feedback
      })
      if (!plan || !Array.isArray(plan.steps) || plan.steps.length === 0) {
        throw new Error(`${this.harness.label} did not return a usable plan.`)
      }
      plan.steps = plan.steps.map((s, i) => ({
        id: s.id || `step-${i + 1}`,
        title: s.title || `Step ${i + 1}`,
        testName: s.testName || s.title || `step ${i + 1}`,
        rationale: s.rationale || '',
        preview: normalizePreview(s.preview)
      }))
      this.plan = plan
      this.cycles = plan.steps.map((step) => ({ step, status: 'pending' as const }))
      this.currentIndex = 0
      await this.adoptDevServer(plan)
      this.setPhase('plan-review')
    } catch (e) {
      this.fail(e)
    }
  }

  private async beginRed(feedback?: string): Promise<void> {
    const cyc = this.currentCycle()
    const i = this.currentIndex
    this.setPhase(
      'writing-test',
      `Writing failing test ${i + 1}/${this.cycles.length}: ${cyc.step.title}`
    )
    try {
      await this.workspace.snapshot()
      const prompt = buildRedPrompt({
        step: cyc.step,
        index: i,
        total: this.cycles.length,
        runner: this.runner.id,
        feedback
      })
      const res = await this.harness.run(prompt)
      const meta = extractJson<RedMeta>(res.text)

      const changes = await this.workspace.diff()
      cyc.testChanges = changes
      cyc.testFile = normalizeRel(meta?.testFile) ?? guessTestFile(changes)
      cyc.testName = meta?.testName ?? cyc.step.testName
      cyc.redNotes = meta?.notes
      cyc.testCode = cyc.testFile
        ? ((await this.workspace.readFile(cyc.testFile)) ?? undefined)
        : undefined

      if (!cyc.testFile) {
        throw new Error(
          `${this.harness.label} reported no test file and tdex detected no test file changes.`
        )
      }

      await this.verifyRed(cyc)
      this.setPhase('red-review')
    } catch (e) {
      this.fail(e)
    }
  }

  private async verifyRed(cyc: CycleRecord): Promise<void> {
    this.setPhase('verifying-red', 'Proving the test fails…')
    cyc.redRun = await this.runner.runTests({ file: cyc.testFile, testName: cyc.testName })
    if (cyc.redRun.noTests && cyc.testName) {
      // Name filter may not match how the runner reports it — retry on file only.
      this.note('Test name filter matched nothing — re-running the whole test file.')
      cyc.redRun = await this.runner.runTests({ file: cyc.testFile })
    }
  }

  private async beginGreen(feedback?: string): Promise<void> {
    const cyc = this.currentCycle()
    this.setPhase('implementing', 'Making the smallest change that could possibly work…')
    try {
      await this.workspace.snapshot()
      const beforeShot = await this.captureShot('before', cyc.step.preview)
      let prompt = buildGreenPrompt({
        testFile: cyc.testFile ?? '(unknown)',
        testName: cyc.testName ?? cyc.step.testName,
        failureExcerpt: excerpt(failureText(cyc.redRun)),
        feedback
      })

      let attempt = 0
      for (;;) {
        attempt++
        cyc.greenAttempts = attempt
        const res = await this.harness.run(prompt)
        cyc.greenNotes = extractJson<NotesMeta>(res.text)?.notes ?? cyc.greenNotes

        this.setPhase('verifying-green', 'Proving the test now passes…')
        let target = await this.runner.runTests({ file: cyc.testFile, testName: cyc.testName })
        if (target.noTests && cyc.testName) {
          this.note('Test name filter matched nothing — re-running the whole test file.')
          target = await this.runner.runTests({ file: cyc.testFile })
        }
        cyc.greenRun = target

        if (target.passed) {
          this.setPhase('verifying-green', 'Target test passed — running the full suite…')
          const suite = await this.runner.runTests({})
          cyc.suiteRun = suite
          if (this.suiteIsAcceptable(suite)) break
          if (attempt >= MAX_GREEN_ATTEMPTS) break
          this.setPhase(
            'implementing',
            `Regression detected — asking ${this.harness.label} to fix (attempt ${attempt + 1}/${MAX_GREEN_ATTEMPTS})…`
          )
          prompt = buildGreenRetryPrompt({
            reason: 'regression',
            outputExcerpt: excerpt(failureText(suite))
          })
        } else {
          if (attempt >= MAX_GREEN_ATTEMPTS) break
          this.setPhase(
            'implementing',
            `Test still failing — asking ${this.harness.label} to fix (attempt ${attempt + 1}/${MAX_GREEN_ATTEMPTS})…`
          )
          prompt = buildGreenRetryPrompt({
            reason: 'still-failing',
            outputExcerpt: excerpt(failureText(target))
          })
        }
      }

      cyc.implementationChanges = await this.workspace.diff()
      await this.applyUiShots(cyc, 'greenShots', beforeShot, cyc.implementationChanges)
      this.setPhase('green-review')
    } catch (e) {
      this.fail(e)
    }
  }

  private async beginRefactor(notes?: string, feedback?: string): Promise<void> {
    const cyc = this.currentCycle()
    this.setPhase('refactoring', 'Refactoring while keeping the suite green…')
    try {
      if (!feedback) await this.workspace.snapshot()
      // Feedback rounds keep the original "before" — the workspace baseline
      // (and therefore the visual baseline) is still the pre-refactor state.
      const beforeShot: ShotAttempt = feedback
        ? { url: cyc.refactorShots?.before }
        : await this.captureShot('before', cyc.step.preview)
      const res = await this.harness.run(buildRefactorPrompt({ notes, feedback }))
      cyc.refactorNotes = extractJson<NotesMeta>(res.text)?.notes ?? cyc.refactorNotes

      this.setPhase('verifying-refactor', 'Running the full suite to prove behavior is unchanged…')
      cyc.refactorRun = await this.runner.runTests({})

      if (!this.suiteIsAcceptable(cyc.refactorRun)) {
        this.setPhase('refactoring', 'Refactor broke the suite — asking the harness to fix it…')
        const fix = await this.harness.run(buildRefactorFixPrompt(excerpt(failureText(cyc.refactorRun))))
        cyc.refactorNotes = extractJson<NotesMeta>(fix.text)?.notes ?? cyc.refactorNotes
        this.setPhase('verifying-refactor', 'Re-running the full suite…')
        cyc.refactorRun = await this.runner.runTests({})
        this.suiteIsAcceptable(cyc.refactorRun)
      }

      cyc.refactorChanges = await this.workspace.diff()
      await this.applyUiShots(cyc, 'refactorShots', beforeShot, cyc.refactorChanges)
      this.setPhase('refactor-review')
    } catch (e) {
      this.fail(e)
    }
  }

  private async advance(): Promise<void> {
    this.currentIndex++
    if (this.currentIndex >= this.cycles.length) {
      this.setPhase('complete')
    } else {
      await this.beginRed()
    }
  }

  /* ---------------- helpers ---------------- */

  /**
   * Wire the plan's dev-server discovery into the screenshotter and verify it
   * works END TO END (server starts, page loads, a frame actually paints) so
   * problems show up on the plan card, not mid-cycle. A plan that reports no
   * runnable web UI turns screenshots off for the session instead.
   */
  private async adoptDevServer(plan: FeaturePlan): Promise<void> {
    if (!this.shotter || !this.uiShotsEnabled) return
    const spec = plan.devServer
    if (!spec || !(spec.command || spec.url)) {
      this.uiShotsEnabled = false
      this.uiShotsOffReason = 'The harness reported no runnable web UI in its plan.'
      this.note('The harness reported no runnable web UI — screenshots are off for this session.')
      return
    }
    this.shotter.configure(spec)
    this.note(
      `UI screenshots: the harness says the app runs via ${spec.command ?? '(already running)'}${spec.url ? ` at ${spec.url}` : ''}.`
    )
    this.setPhase('planning', 'Verifying the dev server and a test screenshot…')
    const first = await this.tryVerify()
    if (first.ok) {
      this.uiShotsCheck = first
      this.note(`UI screenshots verified — dev server is serving at ${first.url} and a test frame captured.`)
      return
    }
    this.note(`UI screenshot check failed: ${first.error} — asking ${this.harness.label} to debug it.`)
    this.uiShotsCheck = await this.debugDevServer(first)
  }

  /**
   * One harness debugging round: hand over the failure (including page
   * evidence) and let the agent correct the dev-server details, then
   * re-verify. Falls back to the original failure — never throws.
   */
  private async debugDevServer(first: {
    ok: boolean
    url?: string
    error?: string
  }): Promise<{ ok: boolean; url?: string; error?: string }> {
    this.setPhase('planning', `${this.harness.label} is debugging the screenshot setup…`)
    try {
      const debug = await this.askForJson<{
        devServer?: { command?: string; url?: string } | null
        notes?: string
      }>(buildDevServerDebugPrompt(first.error ?? 'unknown failure'), { readOnly: true })
      if (debug?.notes) this.note(`Harness diagnosis: ${debug.notes}`)
      if (debug?.devServer === null) {
        this.uiShotsEnabled = false
        this.uiShotsOffReason =
          debug.notes ?? 'The harness concluded screenshots cannot work for this project.'
        this.note('The harness advised skipping screenshots for this session.')
        return { ok: false, error: this.uiShotsOffReason }
      }
      const fixed = debug?.devServer
      if (fixed && (fixed.command || fixed.url)) {
        this.shotter!.configure(fixed)
        this.setPhase('planning', 'Re-verifying the dev server with the harness’s fix…')
        const second = await this.tryVerify()
        this.note(
          second.ok
            ? `UI screenshots verified after debugging — serving at ${second.url}.`
            : `UI screenshot re-check still failing: ${second.error}.`
        )
        return second
      }
    } catch {
      /* debugging is best-effort — fall back to the original failure */
    }
    return first
  }

  private async tryVerify(): Promise<{ ok: boolean; url?: string; error?: string }> {
    try {
      const { url } = await this.shotter!.verify()
      return { ok: true, url }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }

  /**
   * Best-effort screenshot of the app preview. Never fails the cycle: a dead
   * dev server or a timeout becomes a reason on the review card.
   */
  private async captureShot(
    label: 'before' | 'after',
    target?: { path?: string; selector?: string }
  ): Promise<ShotAttempt> {
    if (!this.shotter || !this.uiShotsEnabled) return {}
    const prevMessage = this.busyMessage
    this.setPhase(this.phase, `Capturing the “${label}” UI screenshot…`)
    try {
      return { url: await this.shotter.capture(target) }
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      this.note(`Could not capture the “${label}” screenshot: ${error} — continuing without it.`)
      return { error }
    } finally {
      this.setPhase(this.phase, prevMessage)
    }
  }

  /**
   * Record the visual-review outcome for this phase. ALWAYS writes a report
   * when the feature opted into screenshots, so the review card can say why
   * images are missing (not a UI change, capture error, or turned off).
   */
  private async applyUiShots(
    cyc: CycleRecord,
    key: 'greenShots' | 'refactorShots',
    before: ShotAttempt,
    changes: FileChange[]
  ): Promise<void> {
    if (!this.shotter) return
    const uiFiles = detectUiFiles(changes)
    if (!this.uiShotsEnabled) {
      cyc[key] = {
        status: 'off',
        uiFiles,
        reason: this.uiShotsOffReason ?? 'UI screenshots are turned off for this session.'
      }
      return
    }
    if (uiFiles.length === 0) {
      cyc[key] = {
        status: 'no-ui-change',
        uiFiles,
        reason: 'No UI files (components, styles, markup) were changed in this step.'
      }
      return
    }
    const after = await this.captureShot('after', cyc.step.preview)
    const problems = [
      before.error && `before: ${before.error}`,
      after.error && `after: ${after.error}`
    ].filter(Boolean)
    cyc[key] = {
      status: before.url && after.url ? 'ok' : before.url || after.url ? 'partial' : 'error',
      before: before.url,
      after: after.url,
      uiFiles,
      reason: problems.length > 0 ? problems.join(' · ') : undefined
    }
    if (before.url || after.url) {
      this.note(`Looks like a UI change (${uiFiles.join(', ')}) — screenshots ready for visual review.`)
    }
  }

  /**
   * A full-suite run is acceptable when it passes outright, or when the user
   * accepted a red baseline and the failures are exactly (a subset of) those
   * pre-existing ones. Marks the run so the UI can explain itself.
   */
  private suiteIsAcceptable(run: TestRunResult): boolean {
    if (run.passed) return true
    if (run.noTests || this.baselineFailureNames.size === 0) return false
    const fresh = run.failures.filter((f) => !this.baselineFailureNames.has(f.name))
    if (fresh.length === 0) {
      run.toleratedByBaseline = true
      this.note('Suite failures match the pre-existing baseline — no new regressions.')
      return true
    }
    return false
  }

  private async askForJson<T>(
    prompt: string,
    opts: { readOnly?: boolean; freshSession?: boolean }
  ): Promise<T | null> {
    const first = await this.harness.run(prompt, opts)
    let parsed = extractJson<T>(first.text)
    if (parsed === null) {
      this.note('Reply was not valid JSON — asking the harness to restate it.')
      const second = await this.harness.run(buildStrictJsonRetryPrompt())
      parsed = extractJson<T>(second.text)
    }
    return parsed
  }

  private currentCycle(): CycleRecord {
    const cyc = this.cycles[this.currentIndex]
    if (!cyc) throw new Error(`No cycle at index ${this.currentIndex}`)
    return cyc
  }

  private ensurePhase(...allowed: TddPhase[]): void {
    if (!allowed.includes(this.phase)) {
      throw new Error(`Command not valid in phase "${this.phase}" (expected ${allowed.join(' | ')})`)
    }
    if (this.locked) throw new Error('tdex is busy — wait for the current step to finish.')
  }

  private async withLock(fn: () => Promise<void>): Promise<void> {
    this.locked = true
    try {
      await fn()
    } finally {
      this.locked = false
    }
  }

  private setPhase(phase: TddPhase, busyMessage?: string): void {
    this.phase = phase
    this.busyMessage = busyMessage
    this.emitSnapshot()
  }

  private note(text: string): void {
    this.pushActivity({ ts: Date.now(), source: 'tdex', kind: 'info', text })
  }

  private fail(e: unknown): void {
    const msg = e instanceof Error ? e.message : String(e)
    this.errorMessage = msg
    this.pushActivity({ ts: Date.now(), source: 'tdex', kind: 'error', text: msg })
    this.setPhase('error')
  }

  private emitSnapshot(): void {
    this.emit(this.getSnapshot())
  }
}

function failureText(run?: TestRunResult): string {
  if (!run) return '(no run recorded)'
  if (run.failures.length > 0) {
    return run.failures.map((f) => `✕ ${f.name}\n${f.message}`).join('\n\n')
  }
  return run.output || '(no output)'
}

/** One capture attempt: an image URL, or the reason there isn't one. */
interface ShotAttempt {
  url?: string
  error?: string
}

function normalizePreview(p: unknown): { path?: string; selector?: string } | undefined {
  if (typeof p !== 'object' || p === null) return undefined
  const o = p as Record<string, unknown>
  const path = typeof o.path === 'string' && o.path.trim() ? o.path.trim() : undefined
  const selector = typeof o.selector === 'string' && o.selector.trim() ? o.selector.trim() : undefined
  return path || selector ? { path, selector } : undefined
}

const UI_FILE_RE = /\.(tsx|jsx|vue|svelte|astro|html?|css|scss|sass|less|styl)$/i
const TEST_PATH_RE = /(\.(test|spec)\.[cm]?[jt]sx?$)|(^|\/)__tests__\//i

/** Heuristic: does this set of file changes look like it touched the UI? */
export function detectUiFiles(changes: FileChange[]): string[] {
  return changes.map((c) => c.path).filter((p) => UI_FILE_RE.test(p) && !TEST_PATH_RE.test(p))
}

function guessTestFile(changes: FileChange[]): string | undefined {
  const isTest = (p: string): boolean => /\.(test|spec)\.[cm]?[jt]sx?$/i.test(p)
  const created = changes.find((c) => c.kind === 'created' && isTest(c.path))
  if (created) return created.path
  const modified = changes.find((c) => c.kind === 'modified' && isTest(c.path))
  return modified?.path
}

function normalizeRel(p?: string): string | undefined {
  if (!p) return undefined
  return p.split('\\').join('/').replace(/^\.\//, '')
}
