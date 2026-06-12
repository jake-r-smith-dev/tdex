import { describe, expect, it } from 'vitest'
import { TddOrchestrator, type HarnessLike, type RunnerLike, type WorkspaceLike } from './orchestrator'
import type { ModelConfig } from '../harness/base'
import type { FileChange, TestRunResult } from '../../shared/types'

/* ---------- scripted fakes (see orchestrator.test.ts for the pattern) ---------- */

function run(over: Partial<TestRunResult>): TestRunResult {
  return {
    passed: false,
    noTests: false,
    total: 5,
    failed: 1,
    passedCount: 4,
    skipped: 0,
    failures: [{ name: 'todo > renders', message: 'boom' }],
    output: 'FAIL',
    durationMs: 10,
    command: 'npx vitest run',
    ...over
  }
}

const SUITE_PASS = run({ passed: true, failed: 0, passedCount: 5, failures: [], output: 'PASS' })
const SUITE_FAIL = run({})

function planJson(steps: number): string {
  return JSON.stringify({
    summary: 'Clean up the module structure',
    steps: Array.from({ length: steps }, (_, i) => ({
      id: `s${i + 1}`,
      title: `tidy thing ${i + 1}`,
      rationale: 'less duplication'
    }))
  })
}

const STEP_JSON = JSON.stringify({ notes: 'moved helpers into utils' })

class FakeHarness implements HarnessLike {
  id = 'claude'
  label = 'Fake Claude'
  modelConfig: ModelConfig = {}
  prompts: string[] = []
  constructor(private replies: string[]) {}
  async run(prompt: string): Promise<{ text: string }> {
    this.prompts.push(prompt)
    const reply = this.replies.shift()
    if (reply === undefined) throw new Error('FakeHarness ran out of replies')
    return { text: reply }
  }
  setModelConfig(next: ModelConfig): void {
    this.modelConfig = { ...this.modelConfig, ...next }
  }
  abort(): void {}
}

class FakeRunner implements RunnerLike {
  id = 'vitest' as const
  calls = 0
  constructor(private results: TestRunResult[]) {}
  async runTests(): Promise<TestRunResult> {
    this.calls++
    const r = this.results.shift()
    if (!r) throw new Error('FakeRunner ran out of results')
    return { ...r, failures: [...r.failures] }
  }
  abort(): void {}
}

function change(path: string): FileChange {
  return { path, kind: 'modified', before: 'old', after: 'new' }
}

class FakeWorkspace implements WorkspaceLike {
  reverted: string[][] = []
  constructor(public diffs: FileChange[][]) {}
  async snapshot(): Promise<void> {}
  async diff(): Promise<FileChange[]> {
    return this.diffs.shift() ?? []
  }
  async readFile(): Promise<string | null> {
    return 'contents'
  }
  async revert(changes: FileChange[]): Promise<void> {
    this.reverted.push(changes.map((c) => c.path))
  }
}

function make(opts: {
  replies: string[]
  results: TestRunResult[]
  diffs: FileChange[][]
  vibe?: boolean
}): { orch: TddOrchestrator; harness: FakeHarness; runner: FakeRunner; ws: FakeWorkspace } {
  const harness = new FakeHarness(opts.replies)
  const runner = new FakeRunner(opts.results)
  const ws = new FakeWorkspace(opts.diffs)
  const orch = new TddOrchestrator(harness, runner, ws, () => {}, null, {
    kind: 'refactor',
    vibe: opts.vibe === true
  })
  return { orch, harness, runner, ws }
}

describe('refactor-only sessions', () => {
  it('plans bite-size steps and proves the suite green after each one', async () => {
    const { orch, harness, runner } = make({
      replies: [planJson(2), STEP_JSON, STEP_JSON],
      // baseline · step 1 suite · step 2 suite
      results: [SUITE_PASS, SUITE_PASS, SUITE_PASS],
      diffs: [[change('src/utils.ts')], [change('src/app.ts')]]
    })
    await orch.startFeature('extract helpers, simplify rendering')
    expect(harness.prompts[0]).toContain('REFACTOR')
    expect(harness.prompts[0]).toContain('bite-size')
    expect(orch.getSnapshot().kind).toBe('refactor')
    expect(orch.getSnapshot().phase).toBe('plan-review')

    await orch.approvePlan()
    expect(orch.getSnapshot().phase).toBe('refactor-review')
    expect(harness.prompts[1]).toContain('step 1 of 2: "tidy thing 1"')
    expect(orch.getSnapshot().cycles[0].refactorRun?.passed).toBe(true)

    await orch.approveRefactor()
    expect(orch.getSnapshot().phase).toBe('refactor-review')
    expect(harness.prompts[2]).toContain('step 2 of 2')

    await orch.approveRefactor()
    const snap = orch.getSnapshot()
    expect(snap.phase).toBe('complete')
    expect(snap.cycles.map((c) => c.status)).toEqual(['refactored', 'refactored'])
    expect(runner.calls).toBe(3) // baseline + one full suite per step
  })

  it('gives a broken step one auto-fix round, then blocks approval', async () => {
    const { orch, harness } = make({
      replies: [planJson(1), STEP_JSON, JSON.stringify({ notes: 'tried to fix' })],
      // baseline · broken suite · still-broken suite after the fix attempt
      results: [SUITE_PASS, SUITE_FAIL, SUITE_FAIL],
      diffs: [[change('src/app.ts')]]
    })
    await orch.startFeature('tidy up')
    await orch.approvePlan()
    expect(orch.getSnapshot().phase).toBe('refactor-review')
    expect(harness.prompts).toHaveLength(3) // plan, step, fix attempt
    await expect(orch.approveRefactor()).rejects.toThrow(/suite is not green/)
  })

  it('skip at refactor-review reverts the step and moves on', async () => {
    const { orch, ws } = make({
      // plan · step 1 · step 1's failed fix attempt · step 2
      replies: [planJson(2), STEP_JSON, JSON.stringify({ notes: 'fix attempt' }), STEP_JSON],
      // baseline · step 1 suite ×2 (broken, still broken) · step 2 suite
      results: [SUITE_PASS, SUITE_FAIL, SUITE_FAIL, SUITE_PASS],
      diffs: [[change('src/broken.ts')], [change('src/ok.ts')]]
    })
    await orch.startFeature('tidy up')
    await orch.approvePlan() // step 1 breaks the suite (fix also fails)
    expect(orch.getSnapshot().phase).toBe('refactor-review')

    await orch.skipStep() // undo the bite, go to step 2
    expect(ws.reverted).toContainEqual(['src/broken.ts'])
    expect(orch.getSnapshot().cycles[0].status).toBe('skipped')
    expect(orch.getSnapshot().phase).toBe('refactor-review')
    expect(orch.getSnapshot().currentIndex).toBe(1)
  })

  it('vibe mode rides a fully green refactor to completion', async () => {
    const { orch } = make({
      replies: [planJson(2), STEP_JSON, STEP_JSON],
      results: [SUITE_PASS, SUITE_PASS, SUITE_PASS],
      diffs: [[change('src/utils.ts')], [change('src/app.ts')]],
      vibe: true
    })
    await orch.startFeature('tidy up')
    const snap = orch.getSnapshot()
    expect(snap.phase).toBe('complete')
    expect(snap.cycles.map((c) => c.status)).toEqual(['refactored', 'refactored'])
  })
})
