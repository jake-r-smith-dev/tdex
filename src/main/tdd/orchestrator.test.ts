import { describe, expect, it } from 'vitest'
import { TddOrchestrator, type HarnessLike, type RunnerLike, type WorkspaceLike } from './orchestrator'
import type { ModelConfig } from '../harness/base'
import type { FileChange, TddSnapshot, TestRunResult } from '../../shared/types'

/* ---------- scripted fakes ---------- */

function run(over: Partial<TestRunResult>): TestRunResult {
  return {
    passed: false,
    noTests: false,
    total: 1,
    failed: 1,
    passedCount: 0,
    skipped: 0,
    failures: [{ name: 'todo > adds', message: 'expected undefined to be 1' }],
    output: 'FAIL src/todo.test.ts',
    durationMs: 10,
    command: 'npx vitest run',
    ...over
  }
}

const FAIL = run({})
const PASS = run({ passed: true, failed: 0, passedCount: 1, failures: [], output: 'PASS' })
/** A green pre-existing suite — step zero of every feature. */
const BASELINE_OK = run({ passed: true, total: 3, failed: 0, passedCount: 3, failures: [] })

class FakeHarness implements HarnessLike {
  id = 'claude'
  label = 'Fake Claude'
  modelConfig: ModelConfig = {}
  prompts: string[] = []
  replies: string[] = []

  constructor(replies: string[]) {
    this.replies = replies
  }

  async run(prompt: string): Promise<{ text: string }> {
    this.prompts.push(prompt)
    const reply = this.replies.shift()
    if (reply === undefined) throw new Error(`FakeHarness ran out of replies (prompt: ${prompt.slice(0, 60)})`)
    return { text: reply }
  }

  setModelConfig(next: ModelConfig): void {
    this.modelConfig = { ...this.modelConfig, ...next }
  }

  abort(): void {}
}

class FakeRunner implements RunnerLike {
  id = 'vitest' as const
  results: TestRunResult[] = []
  calls: Array<{ file?: string; testName?: string }> = []

  constructor(results: TestRunResult[]) {
    this.results = results
  }

  async runTests(opts: { file?: string; testName?: string } = {}): Promise<TestRunResult> {
    this.calls.push(opts)
    const r = this.results.shift()
    if (!r) throw new Error('FakeRunner ran out of results')
    return { ...r, failures: [...r.failures] }
  }

  abort(): void {}
}

class FakeWorkspace implements WorkspaceLike {
  diffs: FileChange[][] = []
  async snapshot(): Promise<void> {}
  async diff(): Promise<FileChange[]> {
    return this.diffs.shift() ?? []
  }
  async readFile(): Promise<string | null> {
    return 'test file contents'
  }
}

const PLAN_JSON = JSON.stringify({
  summary: 'Build a todo list',
  steps: [
    { id: 's1', title: 'adds a todo', testName: 'adds a todo', rationale: 'core behavior' },
    { id: 's2', title: 'completes a todo', testName: 'completes a todo', rationale: 'next behavior' }
  ]
})
const RED_JSON = JSON.stringify({ testFile: 'src/todo.test.ts', testName: 'adds a todo', notes: 'asserts add' })
const GREEN_JSON = JSON.stringify({ notes: 'implemented add' })

function make(
  replies: string[],
  results: TestRunResult[],
  opts: { parallel?: boolean; vibe?: boolean; kind?: 'feature' | 'refactor'; skipPlanReview?: boolean } = {}
): {
  orch: TddOrchestrator
  harness: FakeHarness
  runner: FakeRunner
  ws: FakeWorkspace
  phases: string[]
  last: () => TddSnapshot
} {
  const harness = new FakeHarness(replies)
  const runner = new FakeRunner(results)
  const ws = new FakeWorkspace()
  const phases: string[] = []
  let lastSnap: TddSnapshot | undefined
  const orch = new TddOrchestrator(
    harness,
    runner,
    ws,
    (s) => {
      lastSnap = s
      if (phases[phases.length - 1] !== s.phase) phases.push(s.phase)
    },
    null,
    opts
  )
  return { orch, harness, runner, ws, phases, last: () => lastSnap! }
}

/* ---------- the spec ---------- */

describe('TddOrchestrator', () => {
  describe('baseline (step zero)', () => {
    it('proves the existing suite is green BEFORE the harness plans anything', async () => {
      const { orch, runner, phases, last } = make([PLAN_JSON], [BASELINE_OK])
      await orch.startFeature('todo list')
      expect(runner.calls[0]).toEqual({}) // full suite, no filter
      expect(phases.slice(0, 3)).toEqual(['verifying-baseline', 'planning', 'plan-review'])
      expect(last().baselineRun?.passed).toBe(true)
    })

    it('treats a project with no tests as a clean slate', async () => {
      const noTests = run({ passed: false, noTests: true, total: 0, failed: 0, failures: [] })
      const { orch, last } = make([PLAN_JSON], [noTests])
      await orch.startFeature('first feature ever')
      expect(last().phase).toBe('plan-review')
    })

    it('skipPlanReview: auto-approves the plan and goes straight into the first RED', async () => {
      const { orch, phases, last } = make([PLAN_JSON, RED_JSON], [BASELINE_OK, FAIL], {
        skipPlanReview: true
      })
      await orch.startFeature('todo list')
      // The plan gate appears but never waits — the next phase is writing the test.
      expect(phases).toContain('plan-review')
      expect(phases[phases.indexOf('plan-review') + 1]).toBe('writing-test')
      expect(last().phase).toBe('red-review')
      // Later gates still wait: red-review is parked for the user.
      expect(last().busy).toBe(false)
      const notes = last().activity.map((a) => a.text)
      expect(notes.join('\n')).toMatch(/Plan review skipped/)
    })

    it('stops for user review when the existing suite is red — no planning happens', async () => {
      const { orch, harness, last } = make([], [FAIL])
      await orch.startFeature('todo list')
      expect(last().phase).toBe('baseline-review')
      expect(harness.prompts).toHaveLength(0)
      expect(last().baselineRun?.passed).toBe(false)
    })

    it('re-checks the baseline after the user fixes the suite by hand', async () => {
      const { orch, last } = make([PLAN_JSON], [FAIL, BASELINE_OK])
      await orch.startFeature('todo list')
      await orch.retryBaseline()
      expect(last().phase).toBe('plan-review')
    })

    it('accept-baseline proceeds and tolerates exactly the pre-existing failures', async () => {
      const preExisting = run({
        failures: [{ name: 'legacy > old bug', message: 'was already broken' }]
      })
      const suiteWithSameFailure = run({
        passed: false,
        total: 5,
        failed: 1,
        passedCount: 4,
        failures: [{ name: 'legacy > old bug', message: 'was already broken' }]
      })
      const { orch, last } = make(
        [PLAN_JSON, RED_JSON, GREEN_JSON],
        [preExisting, FAIL, PASS, suiteWithSameFailure]
      )
      await orch.startFeature('todo list')
      await orch.acceptBaseline()
      await orch.approvePlan()
      await orch.approveRed()

      expect(last().phase).toBe('green-review')
      expect(last().cycles[0].suiteRun?.toleratedByBaseline).toBe(true)
      await orch.approveGreen() // does not throw — no NEW failures
      expect(last().phase).toBe('refactor-decision')
    })

    it('a NEW failure is still a regression even with a tolerated baseline', async () => {
      const preExisting = run({
        failures: [{ name: 'legacy > old bug', message: 'was already broken' }]
      })
      const suiteWithNewFailure = run({
        failures: [
          { name: 'legacy > old bug', message: 'was already broken' },
          { name: 'todo > something else', message: 'NEW breakage' }
        ]
      })
      const { orch, last } = make(
        [PLAN_JSON, RED_JSON, GREEN_JSON, GREEN_JSON, GREEN_JSON],
        [preExisting, FAIL, PASS, suiteWithNewFailure, PASS, suiteWithNewFailure, PASS, suiteWithNewFailure]
      )
      await orch.startFeature('todo list')
      await orch.acceptBaseline()
      await orch.approvePlan()
      await orch.approveRed()
      expect(last().cycles[0].suiteRun?.toleratedByBaseline).toBeUndefined()
      await expect(orch.approveGreen()).rejects.toThrow(/not verified a passing run/)
    })
  })

  it('asks the harness to plan, then stops for user approval', async () => {
    const { orch, last } = make([PLAN_JSON], [BASELINE_OK])
    await orch.startFeature('todo list')
    expect(last().phase).toBe('plan-review')
    expect(last().plan?.steps).toHaveLength(2)
    expect(last().busy).toBe(false)
  })

  it('snapshot reports the harness current model and effort', async () => {
    const { orch, harness, last } = make([PLAN_JSON], [BASELINE_OK])
    harness.modelConfig = { model: 'sonnet', effort: 'low' }
    await orch.startFeature('todo list')
    expect(last().model).toBe('sonnet')
    expect(last().effort).toBe('low')
  })

  it('changes model and effort at a review gate, updates the snapshot, and notes it in the activity feed', async () => {
    const { orch, harness, last } = make([PLAN_JSON], [BASELINE_OK])
    harness.modelConfig = { model: 'sonnet', effort: 'low' }
    await orch.startFeature('todo list')
    expect(last().phase).toBe('plan-review')

    await orch.setModelConfig({ model: 'opus', effort: 'high' })

    expect(harness.modelConfig).toEqual({ model: 'opus', effort: 'high' })
    expect(last().model).toBe('opus')
    expect(last().effort).toBe('high')
    const notes = last().activity.filter((a) => a.source === 'tdex').map((a) => a.text)
    expect(notes.join('\n')).toMatch(/opus/)
  })

  it('rejects a model or effort change while the orchestrator is busy', async () => {
    const { orch, harness, last } = make([], [BASELINE_OK])
    harness.modelConfig = { model: 'sonnet', effort: 'low' }
    let release = (): void => {}
    harness.run = (prompt: string) =>
      new Promise((resolve) => {
        harness.prompts.push(prompt)
        release = () => resolve({ text: PLAN_JSON })
      })

    const started = orch.startFeature('todo list')
    while (last().phase !== 'planning') await new Promise((r) => setTimeout(r, 0))

    await expect(orch.setModelConfig({ model: 'opus', effort: 'high' })).rejects.toThrow(
      /busy|not valid in phase/
    )
    expect(harness.modelConfig).toEqual({ model: 'sonnet', effort: 'low' })

    release()
    await started
    expect(last().phase).toBe('plan-review')
  })

  it('plans read-only — the harness must not edit during planning', async () => {
    const harness = new FakeHarness([PLAN_JSON])
    const opts: unknown[] = []
    const origRun = harness.run.bind(harness)
    harness.run = async (prompt: string, o?: unknown) => {
      opts.push(o)
      return origRun(prompt)
    }
    const orch = new TddOrchestrator(harness, new FakeRunner([BASELINE_OK]), new FakeWorkspace(), () => {})
    await orch.startFeature('todo list')
    expect(opts[0]).toMatchObject({ readOnly: true })
  })

  it('retries once with a strict-JSON prompt when the plan reply is prose', async () => {
    const { orch, harness, last } = make(['Sure! I will plan this for you.', PLAN_JSON], [BASELINE_OK])
    await orch.startFeature('todo list')
    expect(last().phase).toBe('plan-review')
    expect(harness.prompts[1]).toMatch(/ONLY the JSON/)
  })

  it('replans when the user rejects with feedback', async () => {
    const { orch, harness, last } = make([PLAN_JSON, PLAN_JSON], [BASELINE_OK])
    await orch.startFeature('todo list')
    await orch.rejectPlan('split step one into two')
    expect(last().phase).toBe('plan-review')
    expect(harness.prompts[1]).toContain('split step one into two')
  })

  it('RED: writes one test, runs it, and proves the failure before review', async () => {
    const { orch, runner, ws, last } = make([PLAN_JSON, RED_JSON], [BASELINE_OK, FAIL])
    ws.diffs = [[{ path: 'src/todo.test.ts', kind: 'created', before: '', after: 'test code' }]]
    await orch.startFeature('todo list')
    await orch.approvePlan()

    expect(last().phase).toBe('red-review')
    const cyc = last().cycles[0]
    expect(cyc.testFile).toBe('src/todo.test.ts')
    expect(cyc.redRun?.passed).toBe(false)
    expect(cyc.redRun?.failures[0].message).toContain('expected undefined to be 1')
    // Proof must come from running the single test, not the harness's word:
    expect(runner.calls[1]).toMatchObject({ file: 'src/todo.test.ts', testName: 'adds a todo' })
  })

  it('falls back to diff detection when the harness reply omits the test file', async () => {
    const { orch, ws, last } = make([PLAN_JSON, 'I wrote a great test, enjoy!'], [BASELINE_OK, FAIL])
    ws.diffs = [[{ path: 'src/todo.spec.ts', kind: 'created', before: '', after: 'x' }]]
    await orch.startFeature('todo list')
    await orch.approvePlan()
    expect(last().cycles[0].testFile).toBe('src/todo.spec.ts')
  })

  it('falls back to a whole-file run when the RED name filter matches nothing', async () => {
    const noMatch = run({ passed: false, noTests: true, total: 4, failed: 0, failures: [] })
    const { orch, runner, last } = make([PLAN_JSON, RED_JSON], [BASELINE_OK, noMatch, FAIL])
    await orch.startFeature('todo list')
    await orch.approvePlan()
    expect(runner.calls).toHaveLength(3)
    expect(runner.calls[2]).toEqual({ file: 'src/todo.test.ts' }) // retried without -t
    expect(last().cycles[0].redRun?.passed).toBe(false)
    expect(last().cycles[0].redRun?.noTests).toBe(false)
  })

  it('falls back to a whole-file run when the GREEN name filter matches nothing', async () => {
    const noMatch = run({ passed: false, noTests: true, total: 4, failed: 0, failures: [] })
    const { orch, runner, last } = make(
      [PLAN_JSON, RED_JSON, GREEN_JSON],
      [BASELINE_OK, FAIL, noMatch, PASS, PASS] // baseline, red, filter misses, file run passes, suite passes
    )
    await orch.startFeature('todo list')
    await orch.approvePlan()
    await orch.approveRed()
    expect(last().phase).toBe('green-review')
    expect(runner.calls[3]).toEqual({ file: 'src/todo.test.ts' })
    expect(last().cycles[0].greenRun?.passed).toBe(true)
  })

  it('rerun-red re-proves the same test without invoking the harness (e.g. after a dep install)', async () => {
    // First proof fails for the wrong reason (broken env); after the user
    // fixes the environment, re-running yields the honest assertion failure.
    const envBroken = run({
      failures: [{ name: 'src/app.test.ts', message: 'Cannot find package happy-dom' }]
    })
    const { orch, harness, runner, last } = make([PLAN_JSON, RED_JSON], [BASELINE_OK, envBroken, FAIL])
    await orch.startFeature('todo list')
    await orch.approvePlan()
    expect(last().cycles[0].redRun?.failures[0].message).toContain('happy-dom')

    const promptsBefore = harness.prompts.length
    await orch.rerunRed()
    expect(last().phase).toBe('red-review')
    expect(harness.prompts).toHaveLength(promptsBefore) // no harness call
    expect(runner.calls[2]).toMatchObject({ file: 'src/todo.test.ts' })
    expect(last().cycles[0].redRun?.failures[0].message).toContain('expected undefined to be 1')
  })

  it('surfaces a test that unexpectedly PASSES (invalid RED) to the user', async () => {
    const { orch, last } = make([PLAN_JSON, RED_JSON], [BASELINE_OK, PASS])
    await orch.startFeature('todo list')
    await orch.approvePlan()
    expect(last().phase).toBe('red-review')
    expect(last().cycles[0].redRun?.passed).toBe(true) // UI blocks approval on this
  })

  it('GREEN: implements, proves the target test passes, then proves the suite is green', async () => {
    const { orch, runner, last } = make(
      [PLAN_JSON, RED_JSON, GREEN_JSON],
      [BASELINE_OK, FAIL, PASS, run({ passed: true, total: 5, failed: 0, passedCount: 5, failures: [] })]
    )
    await orch.startFeature('todo list')
    await orch.approvePlan()
    await orch.approveRed()

    expect(last().phase).toBe('green-review')
    const cyc = last().cycles[0]
    expect(cyc.greenRun?.passed).toBe(true)
    expect(cyc.suiteRun?.passed).toBe(true)
    expect(runner.calls).toHaveLength(4) // baseline, red proof, green target, full suite
    expect(runner.calls[3]).toEqual({}) // full suite = no filter
  })

  it('GREEN: feeds failures back to the harness and retries up to the cap', async () => {
    const { orch, harness, last } = make(
      [PLAN_JSON, RED_JSON, GREEN_JSON, GREEN_JSON],
      [BASELINE_OK, FAIL, FAIL, PASS, PASS] // baseline, red, attempt1 still fails, attempt2 passes, suite passes
    )
    await orch.startFeature('todo list')
    await orch.approvePlan()
    await orch.approveRed()

    expect(last().phase).toBe('green-review')
    expect(last().cycles[0].greenAttempts).toBe(2)
    expect(harness.prompts[3]).toContain('STILL FAILS')
  })

  it('refuses to let the user approve a GREEN that is not actually green', async () => {
    const { orch } = make(
      [PLAN_JSON, RED_JSON, GREEN_JSON, GREEN_JSON, GREEN_JSON],
      [BASELINE_OK, FAIL, FAIL, FAIL, FAIL] // never goes green, exhausts 3 attempts
    )
    await orch.startFeature('todo list')
    await orch.approvePlan()
    await orch.approveRed()
    await expect(orch.approveGreen()).rejects.toThrow(/not verified a passing run/)
  })

  it('asks the user to refactor or continue after every green approval', async () => {
    const { orch, last } = make([PLAN_JSON, RED_JSON, GREEN_JSON], [BASELINE_OK, FAIL, PASS, PASS])
    await orch.startFeature('todo list')
    await orch.approvePlan()
    await orch.approveRed()
    await orch.approveGreen()
    expect(last().phase).toBe('refactor-decision')
  })

  it('REFACTOR: runs the harness, proves the suite stays green, then reviews', async () => {
    const { orch, last } = make(
      [PLAN_JSON, RED_JSON, GREEN_JSON, JSON.stringify({ notes: 'extracted helper' })],
      [BASELINE_OK, FAIL, PASS, PASS, PASS]
    )
    await orch.startFeature('todo list')
    await orch.approvePlan()
    await orch.approveRed()
    await orch.approveGreen()
    await orch.decideRefactor('refactor', 'extract a helper')
    expect(last().phase).toBe('refactor-review')
    expect(last().cycles[0].refactorRun?.passed).toBe(true)
    expect(last().cycles[0].refactorNotes).toBe('extracted helper')
  })

  it('continue → advances straight into the next RED cycle', async () => {
    const { orch, ws, last } = make(
      [PLAN_JSON, RED_JSON, GREEN_JSON, RED_JSON],
      [BASELINE_OK, FAIL, PASS, PASS, FAIL]
    )
    ws.diffs = [
      [{ path: 'src/todo.test.ts', kind: 'created', before: '', after: 'a' }],
      [],
      [{ path: 'src/todo.test.ts', kind: 'modified', before: 'a', after: 'b' }]
    ]
    await orch.startFeature('todo list')
    await orch.approvePlan()
    await orch.approveRed()
    await orch.approveGreen()
    await orch.decideRefactor('continue')
    expect(last().phase).toBe('red-review')
    expect(last().currentIndex).toBe(1)
    expect(last().cycles[0].status).toBe('green')
  })

  it('completes after the final cycle', async () => {
    const onePlan = JSON.stringify({
      summary: 's',
      steps: [{ id: 's1', title: 't', testName: 't', rationale: 'r' }]
    })
    const { orch, last } = make([onePlan, RED_JSON, GREEN_JSON], [BASELINE_OK, FAIL, PASS, PASS])
    await orch.startFeature('tiny feature')
    await orch.approvePlan()
    await orch.approveRed()
    await orch.approveGreen()
    await orch.decideRefactor('continue')
    expect(last().phase).toBe('complete')
  })

  it('rejects commands that are invalid for the current phase', async () => {
    const { orch } = make([PLAN_JSON], [BASELINE_OK])
    await orch.startFeature('todo list')
    await expect(orch.approveRed()).rejects.toThrow(/not valid in phase/)
  })

  it('moves to error (not a crash) when the harness fails', async () => {
    const harness = new FakeHarness([])
    harness.run = async () => {
      throw new Error('claude CLI not found')
    }
    const phases: string[] = []
    const orch = new TddOrchestrator(harness, new FakeRunner([BASELINE_OK]), new FakeWorkspace(), (s) =>
      phases.push(s.phase)
    )
    await orch.startFeature('todo list')
    expect(phases[phases.length - 1]).toBe('error')
  })
})
