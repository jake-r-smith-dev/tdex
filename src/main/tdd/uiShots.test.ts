import { describe, expect, it } from 'vitest'
import {
  TddOrchestrator,
  detectUiFiles,
  type HarnessLike,
  type RunnerLike,
  type ShotterLike,
  type WorkspaceLike
} from './orchestrator'
import type { ModelConfig } from '../harness/base'
import type { FileChange, TestRunResult } from '../../shared/types'

/* ---------- the heuristic ---------- */

function change(path: string, kind: FileChange['kind'] = 'modified'): FileChange {
  return { path, kind, before: '', after: '' }
}

describe('detectUiFiles', () => {
  it('flags component and style files', () => {
    const changes = [
      change('src/components/TodoList.tsx'),
      change('src/styles.css'),
      change('src/widget.vue'),
      change('index.html')
    ]
    expect(detectUiFiles(changes)).toEqual([
      'src/components/TodoList.tsx',
      'src/styles.css',
      'src/widget.vue',
      'index.html'
    ])
  })

  it('ignores logic, config and test files', () => {
    const changes = [
      change('src/todo.ts'),
      change('src/api/server.js'),
      change('src/components/TodoList.test.tsx'),
      change('src/__tests__/snapshot.jsx'),
      change('package.json')
    ]
    expect(detectUiFiles(changes)).toEqual([])
  })
})

/* ---------- orchestrator wiring (scripted fakes, as in orchestrator.test.ts) ---------- */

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
const BASELINE_OK = run({ passed: true, total: 3, failed: 0, passedCount: 3, failures: [] })

const DEV_SERVER = { command: 'npm run dev', url: 'http://localhost:5173' }

function planJson(steps: number, devServer?: unknown): string {
  return JSON.stringify({
    summary: 'Build a todo list',
    steps: Array.from({ length: steps }, (_, i) => ({
      id: `s${i + 1}`,
      title: `behavior ${i + 1}`,
      testName: `behavior ${i + 1}`,
      rationale: 'core'
    })),
    ...(devServer === undefined ? {} : { devServer })
  })
}

const RED_JSON = JSON.stringify({ testFile: 'src/todo.test.ts', testName: 'adds a todo' })
const GREEN_JSON = JSON.stringify({ notes: 'implemented add' })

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

class FakeShotter implements ShotterLike {
  calls = 0
  verifies = 0
  spec: { command?: string; url?: string } | null | undefined
  targets: Array<{ path?: string; selector?: string } | undefined> = []
  configure(spec: { command?: string; url?: string } | null | undefined): void {
    this.spec = spec
  }
  async verify(): Promise<{ url: string }> {
    this.verifies++
    return { url: this.spec?.url ?? 'http://localhost:0' }
  }
  async capture(target?: { path?: string; selector?: string }): Promise<string> {
    this.calls++
    this.targets.push(target)
    return `tdex-shot://shot-${this.calls}`
  }
}

/** Drives one full step to green-review: baseline → plan → red → green. */
async function driveToGreenReview(
  implementationDiff: FileChange[],
  opts: { plan?: string; configure?: (orch: TddOrchestrator) => void } = {}
): Promise<{ orch: TddOrchestrator; shotter: FakeShotter; harness: FakeHarness }> {
  const harness = new FakeHarness([opts.plan ?? planJson(1, DEV_SERVER), RED_JSON, GREEN_JSON])
  // baseline OK · red proof fails · green target passes · suite passes
  const runner = new FakeRunner([BASELINE_OK, FAIL, PASS, PASS])
  const ws = new FakeWorkspace([[change('src/todo.test.ts', 'created')], implementationDiff])
  const shotter = new FakeShotter()
  const orch = new TddOrchestrator(harness, runner, ws, () => {}, shotter)
  opts.configure?.(orch)
  await orch.startFeature('todo list')
  await orch.approvePlan()
  await orch.approveRed()
  return { orch, shotter, harness }
}

describe('UI screenshots in the TDD cycle', () => {
  it('asks the harness for the dev server in the plan and configures the shotter', async () => {
    const { shotter, harness } = await driveToGreenReview([change('src/App.tsx')])
    expect(harness.prompts[0]).toContain('devServer')
    expect(shotter.spec).toEqual(DEV_SERVER)
  })

  it('verifies the dev server at the plan stage and reports success', async () => {
    const { orch, shotter } = await driveToGreenReview([change('src/App.tsx')])
    expect(shotter.verifies).toBe(1)
    expect(orch.getSnapshot().uiShots.checked).toEqual({ ok: true, url: DEV_SERVER.url })
  })

  it('lets the harness debug a failed check and re-verifies with its fix', async () => {
    const debugReply = JSON.stringify({
      devServer: { command: 'npm run dev', url: 'http://localhost:4444' },
      notes: 'port 5173 is taken by another app; this project pins 4444'
    })
    const harness = new FakeHarness([planJson(1, DEV_SERVER), debugReply])
    const runner = new FakeRunner([BASELINE_OK])
    const shotter = new FakeShotter()
    shotter.verify = async () => {
      shotter.verifies++
      if (shotter.spec?.url !== 'http://localhost:4444') {
        throw new Error('connection refused at http://localhost:5173')
      }
      return { url: shotter.spec.url }
    }
    const orch = new TddOrchestrator(harness, runner, new FakeWorkspace([]), () => {}, shotter)
    await orch.startFeature('todo list')

    const snap = orch.getSnapshot()
    expect(snap.phase).toBe('plan-review')
    expect(shotter.verifies).toBe(2)
    expect(shotter.spec).toEqual({ command: 'npm run dev', url: 'http://localhost:4444' })
    expect(snap.uiShots.checked).toEqual({ ok: true, url: 'http://localhost:4444' })
    expect(snap.activity.some((a) => a.text.includes('port 5173 is taken'))).toBe(true)
  })

  it('disables screenshots when the harness debug round advises null', async () => {
    const debugReply = JSON.stringify({
      devServer: null,
      notes: 'This is an API-only service with no browser UI.'
    })
    const harness = new FakeHarness([planJson(1, DEV_SERVER), debugReply])
    const runner = new FakeRunner([BASELINE_OK])
    const shotter = new FakeShotter()
    shotter.verify = async () => {
      throw new Error('the capture rendered blank')
    }
    const orch = new TddOrchestrator(harness, runner, new FakeWorkspace([]), () => {}, shotter)
    await orch.startFeature('todo list')

    const snap = orch.getSnapshot()
    expect(snap.phase).toBe('plan-review')
    expect(snap.uiShots.enabled).toBe(false)
    expect(snap.uiShots.checked).toEqual({
      ok: false,
      error: 'This is an API-only service with no browser UI.'
    })
  })

  it('surfaces a failed plan-stage check but keeps the session going', async () => {
    const debugReply = JSON.stringify({ notes: 'could not determine a fix' })
    const harness = new FakeHarness([planJson(1, DEV_SERVER), debugReply, RED_JSON, GREEN_JSON])
    const runner = new FakeRunner([BASELINE_OK, FAIL, PASS, PASS])
    const ws = new FakeWorkspace([
      [change('src/todo.test.ts', 'created')],
      [change('src/todo.ts')]
    ])
    const shotter = new FakeShotter()
    shotter.verify = async () => {
      throw new Error('npm run dev exited (code 1)')
    }
    const orch = new TddOrchestrator(harness, runner, ws, () => {}, shotter)
    await orch.startFeature('todo list')
    expect(orch.getSnapshot().phase).toBe('plan-review')
    expect(orch.getSnapshot().uiShots.checked).toEqual({
      ok: false,
      error: 'npm run dev exited (code 1)'
    })
    // The session continues; captures still get attempted later.
    await orch.approvePlan()
    await orch.approveRed()
    expect(orch.getSnapshot().phase).toBe('green-review')
  })

  it('captures a before/after pair when the green changes look like UI', async () => {
    const { orch, shotter } = await driveToGreenReview([
      change('src/components/TodoList.tsx'),
      change('src/todo.ts')
    ])
    const snap = orch.getSnapshot()
    expect(snap.phase).toBe('green-review')
    expect(shotter.calls).toBe(2)
    expect(snap.cycles[0].greenShots).toEqual({
      status: 'ok',
      before: 'tdex-shot://shot-1',
      after: 'tdex-shot://shot-2',
      uiFiles: ['src/components/TodoList.tsx']
    })
    expect(snap.uiShots).toEqual({
      available: true,
      enabled: true,
      checked: { ok: true, url: DEV_SERVER.url }
    })
  })

  it('passes the step preview target (route + selector) to every capture', async () => {
    const plan = JSON.stringify({
      summary: 'Build a todo list',
      steps: [
        {
          id: 's1',
          title: 'adds a todo',
          testName: 'adds a todo',
          rationale: 'core',
          preview: { path: '/todos', selector: '#todo-list' }
        }
      ],
      devServer: DEV_SERVER
    })
    const { shotter } = await driveToGreenReview([change('src/App.tsx')], { plan })
    expect(shotter.targets).toEqual([
      { path: '/todos', selector: '#todo-list' },
      { path: '/todos', selector: '#todo-list' }
    ])
  })

  it('captures pairs for EVERY UI step, not just the first', async () => {
    const harness = new FakeHarness([planJson(2, DEV_SERVER), RED_JSON, GREEN_JSON, RED_JSON, GREEN_JSON])
    const runner = new FakeRunner([BASELINE_OK, FAIL, PASS, PASS, FAIL, PASS, PASS])
    const ws = new FakeWorkspace([
      [change('src/todo.test.ts', 'created')],
      [change('src/components/TodoList.tsx')],
      [change('src/todo.test.ts')],
      [change('src/components/TodoList.tsx')]
    ])
    const shotter = new FakeShotter()
    const orch = new TddOrchestrator(harness, runner, ws, () => {}, shotter)
    await orch.startFeature('todo list')
    await orch.approvePlan()
    await orch.approveRed()
    await orch.approveGreen()
    await orch.decideRefactor('continue')
    await orch.approveRed()

    const snap = orch.getSnapshot()
    expect(snap.phase).toBe('green-review')
    expect(shotter.calls).toBe(4)
    expect(snap.cycles[0].greenShots?.before).toBe('tdex-shot://shot-1')
    expect(snap.cycles[0].greenShots?.after).toBe('tdex-shot://shot-2')
    expect(snap.cycles[1].greenShots?.before).toBe('tdex-shot://shot-3')
    expect(snap.cycles[1].greenShots?.after).toBe('tdex-shot://shot-4')
  })

  it('reports "no-ui-change" (with no after-shot) for a non-UI change', async () => {
    const { orch, shotter } = await driveToGreenReview([change('src/todo.ts')])
    expect(shotter.calls).toBe(1) // only the speculative "before"
    const report = orch.getSnapshot().cycles[0].greenShots
    expect(report?.status).toBe('no-ui-change')
    expect(report?.before).toBeUndefined()
    expect(report?.reason).toMatch(/No UI files/)
  })

  it('reports "off" when the plan says there is no web UI', async () => {
    const { orch, shotter } = await driveToGreenReview([change('src/App.tsx')], {
      plan: planJson(1, null)
    })
    expect(shotter.calls).toBe(0)
    const report = orch.getSnapshot().cycles[0].greenShots
    expect(report?.status).toBe('off')
    expect(report?.reason).toMatch(/no runnable web UI/)
    expect(orch.getSnapshot().uiShots).toEqual({ available: true, enabled: false })
  })

  it('reports "off" once screenshots are skipped for the session', async () => {
    const { orch, shotter } = await driveToGreenReview([change('src/components/TodoList.tsx')], {
      configure: (o) => o.setUiShots(false)
    })
    expect(shotter.calls).toBe(0)
    const report = orch.getSnapshot().cycles[0].greenShots
    expect(report?.status).toBe('off')
    expect(report?.reason).toMatch(/skipped/)
    expect(orch.getSnapshot().uiShots).toEqual({ available: true, enabled: false })
  })

  it('keeps the cycle alive and reports the error when captures fail', async () => {
    const debugReply = JSON.stringify({ notes: 'could not determine a fix' })
    const harness = new FakeHarness([planJson(1, DEV_SERVER), debugReply, RED_JSON, GREEN_JSON])
    const runner = new FakeRunner([BASELINE_OK, FAIL, PASS, PASS])
    const ws = new FakeWorkspace([
      [change('src/todo.test.ts', 'created')],
      [change('src/components/TodoList.tsx')]
    ])
    const broken: ShotterLike = {
      configure() {},
      async verify() {
        throw new Error('dev server is down')
      },
      async capture() {
        throw new Error('dev server is down')
      }
    }
    const orch = new TddOrchestrator(harness, runner, ws, () => {}, broken)
    await orch.startFeature('todo list')
    await orch.approvePlan()
    await orch.approveRed()
    const snap = orch.getSnapshot()
    expect(snap.phase).toBe('green-review')
    const report = snap.cycles[0].greenShots
    expect(report?.status).toBe('error')
    expect(report?.reason).toContain('dev server is down')
    expect(snap.activity.some((a) => a.text.includes('dev server is down'))).toBe(true)
  })

  it('reports screenshots as unavailable when they were not enabled', async () => {
    const harness = new FakeHarness([planJson(1)])
    const runner = new FakeRunner([BASELINE_OK])
    const orch = new TddOrchestrator(harness, runner, new FakeWorkspace([]), () => {})
    await orch.startFeature('todo list')
    expect(harness.prompts[0]).not.toContain('devServer')
    expect(orch.getSnapshot().uiShots).toEqual({ available: false, enabled: true })
  })
})
