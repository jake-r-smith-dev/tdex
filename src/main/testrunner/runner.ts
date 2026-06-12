import spawn from 'cross-spawn'
import type { ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { randomBytes } from 'crypto'
import type { ActivityEntry, RunnerId, TestRunResult } from '../../shared/types'
import { capOutput, createLineSplitter, stripAnsi } from '../util/stream'
import { killTree } from '../util/killTree'
import { normalizeJestJson, resultFromRawOutput, type JestShapedJson } from './parse'

export type ActivitySink = (entry: ActivityEntry) => void

export interface RunTestsOptions {
  file?: string
  testName?: string
}

export interface TestRunner {
  readonly id: RunnerId
  runTests(opts?: RunTestsOptions): Promise<TestRunResult>
  abort(): void
}

const RUN_TIMEOUT_MS = 240_000

abstract class JsonReporterRunner implements TestRunner {
  abstract readonly id: RunnerId
  private child: ChildProcess | null = null
  private aborted = false

  constructor(
    protected readonly projectDir: string,
    protected readonly sink: ActivitySink
  ) {}

  protected abstract buildArgs(opts: RunTestsOptions, outFile: string): string[]

  async runTests(opts: RunTestsOptions = {}): Promise<TestRunResult> {
    const outFile = join(tmpdir(), `tdex-${this.id}-${randomBytes(6).toString('hex')}.json`)
    const args = this.buildArgs(opts, outFile)
    const command = `npx ${args.join(' ')}`
    const started = Date.now()
    this.aborted = false

    this.sink({ ts: Date.now(), source: 'runner', kind: 'info', text: `$ ${command}` })

    let output = ''
    const splitter = createLineSplitter((line) => {
      output += stripAnsi(line) + '\n'
    })

    const exitCode = await new Promise<number | null>((resolve) => {
      const child = spawn('npx', args, {
        cwd: this.projectDir,
        env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', CI: 'true' },
        windowsHide: true
      })
      this.child = child

      const timer = setTimeout(() => {
        this.sink({
          ts: Date.now(),
          source: 'runner',
          kind: 'error',
          text: `Test run exceeded ${RUN_TIMEOUT_MS / 1000}s — killed.`
        })
        killTree(child)
      }, RUN_TIMEOUT_MS)

      child.stdout?.on('data', (c) => splitter.push(c))
      child.stderr?.on('data', (c) => splitter.push(c))
      child.on('error', (err) => {
        clearTimeout(timer)
        output += `\n[tdex] failed to launch runner: ${err.message}\n`
        resolve(null)
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        splitter.flush()
        resolve(code)
      })
    })
    this.child = null

    const durationMs = Date.now() - started
    const capped = capOutput(output.trim())

    let result: TestRunResult
    try {
      const rawJson = await fs.readFile(outFile, 'utf8')
      result = normalizeJestJson(JSON.parse(rawJson) as JestShapedJson, capped, durationMs, command)
    } catch {
      result = resultFromRawOutput(capped, exitCode, durationMs, command)
    } finally {
      fs.unlink(outFile).catch(() => undefined)
    }

    if (this.aborted) {
      result.passed = false
      result.output += '\n[tdex] run aborted by user'
    }

    this.sink({
      ts: Date.now(),
      source: 'runner',
      kind: result.passed ? 'info' : 'error',
      text: result.noTests
        ? 'Runner finished: no tests matched the filter.'
        : `Runner finished in ${(durationMs / 1000).toFixed(1)}s — ${result.passedCount} passed, ${result.failed} failed (of ${result.total}).`
    })
    return result
  }

  abort(): void {
    this.aborted = true
    killTree(this.child)
  }

  protected toPosix(p: string): string {
    return p.split('\\').join('/')
  }

  /**
   * Harnesses report test names in display form ("suite > test name"), but
   * -t is a regex matched against a runner-specific join of the name parts
   * (jest uses spaces, vitest differs by version). Escape each part and join
   * with a wildcard so either convention matches.
   */
  protected namePattern(name: string): string {
    return name
      .split(/\s*>\s*/)
      .filter((part) => part.length > 0)
      .map(escapeRegex)
      .join('.*')
  }
}

const VITEST_CONFIGS = [
  'vitest.config.ts',
  'vitest.config.js',
  'vitest.config.mts',
  'vitest.config.mjs',
  'vitest.config.cts',
  'vitest.config.cjs',
  'vite.config.ts',
  'vite.config.js',
  'vite.config.mts',
  'vite.config.mjs'
]

export class VitestRunner extends JsonReporterRunner {
  readonly id = 'vitest' as const

  protected buildArgs(opts: RunTestsOptions, outFile: string): string[] {
    const args = ['--no-install', 'vitest', 'run']
    // Without an explicit --config, vitest can resolve a config from a parent
    // directory and silently match zero tests — pin it to the project's own.
    const config = VITEST_CONFIGS.find((c) => existsSync(join(this.projectDir, c)))
    if (config) args.push('--config', config)
    if (opts.file) args.push(this.toPosix(opts.file))
    if (opts.testName) args.push('-t', this.namePattern(opts.testName))
    args.push('--reporter=default', '--reporter=json', `--outputFile.json=${outFile}`)
    return args
  }
}

export class JestRunner extends JsonReporterRunner {
  readonly id = 'jest' as const

  protected buildArgs(opts: RunTestsOptions, outFile: string): string[] {
    const args = ['--no-install', 'jest', '--ci']
    if (opts.file) args.push(escapeRegex(this.toPosix(opts.file)))
    if (opts.testName) args.push('-t', this.namePattern(opts.testName))
    args.push('--json', `--outputFile=${outFile}`)
    return args
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function createRunner(id: RunnerId, projectDir: string, sink: ActivitySink): TestRunner {
  return id === 'vitest' ? new VitestRunner(projectDir, sink) : new JestRunner(projectDir, sink)
}
