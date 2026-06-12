import { describe, expect, it } from 'vitest'
import { TddOrchestrator, type HarnessLike, type RunnerLike, type WorkspaceLike } from './orchestrator'
import type { ModelConfig } from '../harness/base'
import type { FileChange, TestRunResult } from '../../shared/types'

/* ---------- scripted fakes (see orchestrator.test.ts for the pattern) ---------- */

function run(over: Partial<TestRunResult>): TestRunResult {
  return {
    passed: false,
    noTests: false,
    total: 1,
    failed: 1,
    passedCount: 0,
    skipped: 0,
    failures: [{ name: 'todo > adds', message: 'expected undefined to be 1' }],
    output: 'FAIL',
    durationMs: 10,
    command: 'npx vitest run',
    ...over
  }
}

const FAIL = run({})
const PASS = run({ passed: true, failed: 0, passedCount: 1, failures: [], output: 'PASS' })
const BASELINE_OK = run({ passed: true, total: 3, failed: 0, passedCount: 3, failures: [] })

function planJson(steps: number): string {
  return JSON.stringify({
    summary: 'Build a todo list',
    steps: Array.from({ length: steps }, (_, i) => ({
      id: `s${i + 1}`,
      title: `behavior ${i + 1}`,
      testName: `behavior ${i + 1}`,
      rationale: 'core'
    }))
  })
}

const RED1_JSON = JSON.stringify({ testFile: 'src/one.test.ts', testName: 'behavior 1' })
const RED2_JSON = JSON.stringify({ testFile: 'src/two.test.ts', testName: 'behavior 2' })
const GREEN_JSON = JSON.stringify({ notes: 'implemented' })
const REFACTOR_JSON = JSON.stringify({ notes: 'tidied up' })

/** A reply of HANG blocks until abort() is called (simulates a long agent run). */
const HANG = '<HANG>'

class FakeHarness implements HarnessLike {
  id = 'claude'
  label = 'Fake Claude'
  modelConfig: ModelConfig = {}
  prompts: string[] = []
  private pendingReject: ((e: Error) => void) | null = null
  constructor(private replies: string[]) {}
  async run(prompt: string): Promise<{ text: string }> {
    this.prompts.push(prompt)
    const reply = this.replies.shift()
    if (reply === undefined) throw new Error('FakeHarness ran out of replies')
    if (reply === HANG) {
      await new Promise<never>((_resolve, reject) => {
        this.pendingReject = reject
      })
    }
    return { text: reply }
  }
  setModelConfig(next: ModelConfig): void {
    this.modelConfig = { ...this.modelConfig, ...next }
  }
  abort(): void {
    this.pendingReject?.(new Error('run aborted by user'))
    this.pendingReject = null
  }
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
  return { path, kind: 'created', before: '', after: 'content' }
}

class FakeWorkspace implements WorkspaceLike {
  reverted: string[][] = []
  constructor(public diffs: FileChange[][]) {}
  async snapshot(): Promise<void> {}
  async diff(): Promise<FileChange[]> {
    return this.diffs.shift() ?? []
  }
  async readFile(): Promise<string | null> {
    return 'test file contents'
  }
  async revert(changes: FileChange[]): Promise<void> {
    this.reverted.push(changes.map((c) => c.path))
  }
}

/** Drives a 2-step feature to the first green-review gate. */
async function driveToGreenReview(opts: {
  replies: string[]
  results: TestRunResult[]
  diffs: FileChange[][]
  parallel: boolean
}): Promise<{ orch: TddOrchestrator; harness: FakeHarness; runner: FakeRunner; ws: FakeWorkspace }> {
  const harness = new FakeHarness(opts.replies)
  const runner = new FakeRunner(opts.results)
  const ws = new FakeWorkspace(opts.diffs)
  const orch = new TddOrchestrator(harness, runner, ws, () => {}, null, { parallel: opts.parallel })
  await orch.startFeature('todo list')
  await orch.approvePlan()
  await orch.approveRed()
  return { orch, harness, runner, ws }
}

describe('parallel look-ahead mode', () => {
  it('is off by default: nothing runs in the background during review', async () => {
    const { orch, harness } = await driveToGreenReview({
      replies: [planJson(2), RED1_JSON, GREEN_JSON],
      results: [BASELINE_OK, FAIL, PASS, PASS],
      diffs: [[change('src/one.test.ts')], [change('src/one.ts')]],
      parallel: false
    })
    await orch.whenLookAheadSettled()
    const snap = orch.getSnapshot()
    expect(snap.phase).toBe('green-review')
    expect(snap.parallel).toEqual({ enabled: false, lookAhead: undefined })
    expect(harness.prompts).toHaveLength(3) // plan, red 1, green 1 — nothing more
  })

  it('writes the next failing test during green review and adopts it instantly on continue', async () => {
    const { orch, harness, runner } = await driveToGreenReview({
      replies: [planJson(2), RED1_JSON, GREEN_JSON, RED2_JSON],
      // baseline · red1 proof · green1 target · green1 suite · look-ahead red2 proof
      results: [BASELINE_OK, FAIL, PASS, PASS, FAIL],
      diffs: [[change('src/one.test.ts')], [change('src/one.ts')], [change('src/two.test.ts')]],
      parallel: true
    })
    await orch.whenLookAheadSettled()
    let snap = orch.getSnapshot()
    expect(snap.phase).toBe('green-review')
    expect(snap.parallel.lookAhead).toEqual({ index: 1, status: 'ready', title: 'behavior 2' })

    await orch.approveGreen()
    const runsBefore = runner.calls
    await orch.decideRefactor('continue')

    snap = orch.getSnapshot()
    expect(snap.phase).toBe('red-review') // no waiting — the test was prefetched
    expect(runner.calls).toBe(runsBefore) // and its proof was reused, not re-run
    expect(snap.cycles[1].testFile).toBe('src/two.test.ts')
    expect(snap.cycles[1].redRun?.passed).toBe(false)
    expect(snap.parallel.lookAhead).toBeUndefined()
    expect(harness.prompts).toHaveLength(4)
  })

  it('revising the implementation aborts the look-ahead and reverts its files', async () => {
    const { orch, ws } = await driveToGreenReview({
      replies: [planJson(2), RED1_JSON, GREEN_JSON, HANG, GREEN_JSON, RED2_JSON],
      // baseline · red1 · green1 target · green1 suite · revised target · revised suite · look-ahead red2
      results: [BASELINE_OK, FAIL, PASS, PASS, PASS, PASS, FAIL],
      diffs: [
        [change('src/one.test.ts')],
        [change('src/one.ts')],
        [change('src/two.test.ts')], // the hung look-ahead's partial work
        [change('src/one.ts')],
        [change('src/two.test.ts')]
      ],
      parallel: true
    })
    expect(orch.getSnapshot().parallel.lookAhead?.status).toBe('running')

    await orch.reviseGreen('make it cleaner')
    // The hung look-ahead was aborted and its partial test file reverted.
    expect(ws.reverted).toContainEqual(['src/two.test.ts'])
    expect(orch.getSnapshot().phase).toBe('green-review')

    // Back at the gate, a fresh look-ahead starts and completes.
    await orch.whenLookAheadSettled()
    expect(orch.getSnapshot().parallel.lookAhead?.status).toBe('ready')
  })

  it('choosing refactor sets a ready look-ahead aside (reverted) and retries after', async () => {
    const { orch, ws } = await driveToGreenReview({
      replies: [planJson(2), RED1_JSON, GREEN_JSON, RED2_JSON, REFACTOR_JSON, RED2_JSON],
      // baseline · red1 · green1 target · green1 suite · look-ahead red2 · refactor suite · look-ahead red2 again
      results: [BASELINE_OK, FAIL, PASS, PASS, FAIL, PASS, FAIL],
      diffs: [
        [change('src/one.test.ts')],
        [change('src/one.ts')],
        [change('src/two.test.ts')],
        [change('src/one.ts')], // refactor changes
        [change('src/two.test.ts')]
      ],
      parallel: true
    })
    await orch.whenLookAheadSettled()
    expect(orch.getSnapshot().parallel.lookAhead?.status).toBe('ready')

    await orch.approveGreen()
    await orch.decideRefactor('refactor')
    // The deliberately-failing prefetched test must not poison the refactor's
    // full-suite verification — it was reverted before the refactor began.
    expect(ws.reverted).toContainEqual(['src/two.test.ts'])
    expect(orch.getSnapshot().phase).toBe('refactor-review')

    // The refactor-review gate kicks off a fresh look-ahead.
    await orch.whenLookAheadSettled()
    expect(orch.getSnapshot().parallel.lookAhead?.status).toBe('ready')
  })

  it('falls back to writing the test normally when the look-ahead fails', async () => {
    const { orch, ws } = await driveToGreenReview({
      replies: [planJson(2), RED1_JSON, GREEN_JSON, RED2_JSON, RED2_JSON],
      // look-ahead red2 PASSES (invalid RED) · then the normal red2 proof fails properly
      results: [BASELINE_OK, FAIL, PASS, PASS, PASS, FAIL],
      diffs: [
        [change('src/one.test.ts')],
        [change('src/one.ts')],
        [change('src/two.test.ts')], // invalid look-ahead work — gets reverted
        [change('src/two.test.ts')]
      ],
      parallel: true
    })
    await orch.whenLookAheadSettled()
    expect(orch.getSnapshot().parallel.lookAhead?.status).toBe('failed')
    expect(ws.reverted).toContainEqual(['src/two.test.ts'])

    await orch.approveGreen()
    await orch.decideRefactor('continue')
    const snap = orch.getSnapshot()
    expect(snap.phase).toBe('red-review') // written normally instead
    expect(snap.cycles[1].redRun?.passed).toBe(false)
  })
})
