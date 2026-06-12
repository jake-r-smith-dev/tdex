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
const BASELINE_RED = run({ total: 3, failed: 1, passedCount: 2 })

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

const RED_JSON = JSON.stringify({ testFile: 'src/todo.test.ts', testName: 'adds a todo' })
const GREEN_JSON = JSON.stringify({ notes: 'implemented' })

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
  constructor(private results: TestRunResult[]) {}
  async runTests(): Promise<TestRunResult> {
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
  constructor(public diffs: FileChange[][]) {}
  async snapshot(): Promise<void> {}
  async diff(): Promise<FileChange[]> {
    return this.diffs.shift() ?? []
  }
  async readFile(): Promise<string | null> {
    return 'test file contents'
  }
}

function make(opts: {
  replies: string[]
  results: TestRunResult[]
  diffs: FileChange[][]
  vibe?: boolean
  parallel?: boolean
}): { orch: TddOrchestrator; harness: FakeHarness } {
  const harness = new FakeHarness(opts.replies)
  const orch = new TddOrchestrator(
    harness,
    new FakeRunner(opts.results),
    new FakeWorkspace(opts.diffs),
    () => {},
    null,
    { vibe: opts.vibe === true, parallel: opts.parallel === true }
  )
  return { orch, harness }
}

describe('vibe mode (auto-approve proven gates)', () => {
  it('runs a whole proven feature to completion from a single start', async () => {
    const { orch } = make({
      replies: [planJson(2), RED_JSON, GREEN_JSON, RED_JSON, GREEN_JSON],
      // baseline · red1 · green1 target · green1 suite · red2 · green2 target · green2 suite
      results: [BASELINE_OK, FAIL, PASS, PASS, FAIL, PASS, PASS],
      diffs: [
        [change('src/todo.test.ts')],
        [change('src/todo.ts')],
        [change('src/todo.test.ts')],
        [change('src/todo.ts')]
      ],
      vibe: true
    })
    await orch.startFeature('todo list')

    const snap = orch.getSnapshot()
    expect(snap.phase).toBe('complete')
    expect(snap.vibe).toBe(true)
    expect(snap.cycles.map((c) => c.status)).toEqual(['green', 'green'])
    expect(snap.activity.filter((a) => a.text.startsWith('Vibe:')).length).toBeGreaterThanOrEqual(5)
  })

  it('is off by default — the plan gate still waits', async () => {
    const { orch } = make({
      replies: [planJson(1)],
      results: [BASELINE_OK],
      diffs: []
    })
    await orch.startFeature('todo list')
    expect(orch.getSnapshot().phase).toBe('plan-review')
    expect(orch.getSnapshot().vibe).toBe(false)
  })

  it('pauses at red-review when the RED proof is invalid', async () => {
    const { orch } = make({
      replies: [planJson(1), RED_JSON],
      results: [BASELINE_OK, PASS], // the "failing" test passes — invalid RED
      diffs: [[change('src/todo.test.ts')]],
      vibe: true
    })
    await orch.startFeature('todo list')
    const snap = orch.getSnapshot()
    expect(snap.phase).toBe('red-review')
    expect(snap.activity.some((a) => a.text.includes('Vibe paused'))).toBe(true)
  })

  it('pauses at green-review when the run cannot be proven green', async () => {
    const { orch } = make({
      replies: [planJson(1), RED_JSON, GREEN_JSON, GREEN_JSON, GREEN_JSON],
      // baseline · red proof · three failing green attempts
      results: [BASELINE_OK, FAIL, FAIL, FAIL, FAIL],
      diffs: [[change('src/todo.test.ts')], [change('src/todo.ts')]],
      vibe: true
    })
    await orch.startFeature('todo list')
    expect(orch.getSnapshot().phase).toBe('green-review')
    expect(orch.getSnapshot().activity.some((a) => a.text.includes('Vibe paused'))).toBe(true)
  })

  it('never auto-accepts a red baseline', async () => {
    const { orch } = make({
      replies: [planJson(1)],
      results: [BASELINE_RED],
      diffs: [],
      vibe: true
    })
    await orch.startFeature('todo list')
    const snap = orch.getSnapshot()
    expect(snap.phase).toBe('baseline-review')
    expect(snap.activity.some((a) => a.text.includes('never auto-accepts a red baseline'))).toBe(true)
  })

  it('switching vibe on at a parked gate acts on it immediately', async () => {
    const { orch } = make({
      replies: [planJson(1), RED_JSON, GREEN_JSON],
      results: [BASELINE_OK, FAIL, PASS, PASS],
      diffs: [[change('src/todo.test.ts')], [change('src/todo.ts')]]
    })
    await orch.startFeature('todo list')
    await orch.approvePlan()
    await orch.approveRed()
    expect(orch.getSnapshot().phase).toBe('green-review')

    await orch.setVibe(true)
    expect(orch.getSnapshot().phase).toBe('complete') // green auto-approved, feature done
  })
})
