import spawn from 'cross-spawn'
import type { ChildProcess } from 'child_process'
import type { ActivityEntry, HarnessId } from '../../shared/types'
import { capOutput, createLineSplitter, stripAnsi } from '../util/stream'
import { killTree } from '../util/killTree'

export type ActivitySink = (entry: ActivityEntry) => void

export interface HarnessRunOptions {
  /** Restrict the agent to read-only exploration (planning phase). */
  readOnly?: boolean
  /** Start a brand new agent session instead of resuming the feature's session. */
  freshSession?: boolean
}

export interface HarnessRunResult {
  text: string
}

export interface Harness {
  readonly id: HarnessId
  readonly label: string
  /** The live model settings; reflects mid-session changes. */
  readonly modelConfig: ModelConfig
  /** Swap the model and/or effort used by subsequent runs, keeping the session. */
  setModelConfig(next: ModelConfig): void
  run(prompt: string, opts?: HarnessRunOptions): Promise<HarnessRunResult>
  abort(): void
}

/**
 * The user-tunable model settings. Each adapter places its own CLI flags for
 * these, and either may change mid-session via setModelConfig.
 */
export interface ModelConfig {
  /** Model override; omitted = the CLI's default. */
  model?: string
  /** Effort level; omitted = the CLI's default. Not every CLI supports one. */
  effort?: string
}

export interface CliHarnessConfig extends ModelConfig {
  command: string
  extraArgs: string[]
}

/** Mutable state for a single harness invocation, fed by handleLine. */
export interface RunState {
  texts: string[]
  result?: string
  sessionId?: string
}

const HARNESS_TIMEOUT_MS = 15 * 60 * 1000

/**
 * Base class for CLI agent adapters. The contract with subclasses:
 *  - buildArgs() returns the argv (without the prompt)
 *  - promptVia says whether the prompt goes to stdin or is appended as an arg
 *  - handleLine() parses one stdout line into activity + result state
 */
export abstract class CliHarness implements Harness {
  /** Effort levels this CLI accepts; empty = effort is not supported. */
  static readonly efforts: string[] = []
  /**
   * Argv that makes the CLI reject an invalid effort value and print the
   * allowed ones in its error message; null = no way to ask the CLI.
   */
  static readonly effortProbeArgs: string[] | null = null
  abstract readonly id: HarnessId
  /** The bare harness name; `label` decorates it with the active model. */
  protected abstract readonly baseLabel: string
  protected promptVia: 'stdin' | 'arg' = 'stdin'
  protected sessionId: string | null = null
  private child: ChildProcess | null = null
  private aborted = false

  protected readonly cfg: CliHarnessConfig

  constructor(
    cfg: CliHarnessConfig,
    protected readonly projectDir: string,
    protected readonly sink: ActivitySink
  ) {
    // Own copy: setModelConfig mutates it, and callers may share one config.
    this.cfg = { ...cfg }
  }

  /** Surfaces the active model everywhere the harness is named (titlebar chip, busy messages). */
  get label(): string {
    return this.cfg.model ? `${this.baseLabel} · ${this.cfg.model}` : this.baseLabel
  }

  /** The live model settings; reflects mid-session changes. */
  get modelConfig(): ModelConfig {
    return { model: this.cfg.model, effort: this.cfg.effort }
  }

  protected abstract buildArgs(opts: { resumeId: string | null; readOnly: boolean }): string[]
  protected abstract handleLine(line: string, state: RunState): void

  /** How the prompt is appended when promptVia === 'arg'. */
  protected promptArgs(prompt: string): string[] {
    return [prompt]
  }

  /** Swap the model and/or effort used by subsequent runs, keeping the session. */
  setModelConfig(next: ModelConfig): void {
    if (next.model !== undefined) this.cfg.model = next.model
    if (next.effort !== undefined) this.cfg.effort = next.effort
  }

  async run(prompt: string, opts: HarnessRunOptions = {}): Promise<HarnessRunResult> {
    if (opts.freshSession) this.sessionId = null
    // buildArgs is responsible for placing cfg.model and cfg.extraArgs so
    // adapters with positional arguments (codex's `-`) keep them in order.
    const args = [
      ...this.buildArgs({ resumeId: this.sessionId, readOnly: opts.readOnly === true }),
      ...(this.promptVia === 'arg' ? this.promptArgs(prompt) : [])
    ]
    this.aborted = false
    this.info(`Launching ${this.label}: ${this.cfg.command} ${args.slice(0, 8).join(' ')}…`)

    const state: RunState = { texts: [] }
    let stderrTail = ''

    const exitCode = await new Promise<number | null>((resolve, reject) => {
      const child = spawn(this.cfg.command, args, {
        cwd: this.projectDir,
        env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
        windowsHide: true
      })
      this.child = child

      const timer = setTimeout(() => {
        this.error(`${this.label} exceeded ${HARNESS_TIMEOUT_MS / 60000} minutes — killed.`)
        killTree(child)
      }, HARNESS_TIMEOUT_MS)

      const splitter = createLineSplitter((line) => {
        try {
          this.handleLine(stripAnsi(line), state)
        } catch {
          /* a single bad line never aborts the run */
        }
      })

      child.stdout?.on('data', (c) => splitter.push(c))
      child.stderr?.on('data', (c) => {
        stderrTail = (stderrTail + stripAnsi(c.toString())).slice(-4000)
      })
      child.on('error', (err) => {
        clearTimeout(timer)
        reject(new Error(`Failed to launch ${this.label} (${this.cfg.command}): ${err.message}`))
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        splitter.flush()
        resolve(code)
      })

      if (this.promptVia === 'stdin' && child.stdin) {
        child.stdin.write(prompt)
        child.stdin.end()
      } else {
        child.stdin?.end()
      }
    })
    this.child = null

    if (state.sessionId) this.sessionId = state.sessionId

    if (this.aborted) throw new Error(`${this.label} run aborted by user`)

    const text = state.result ?? state.texts.join('\n').trim()
    if (exitCode !== 0 && text.length === 0) {
      throw new Error(
        `${this.label} exited with code ${exitCode} and produced no result.` +
          (stderrTail ? `\nstderr:\n${capOutput(stderrTail, 2000)}` : '')
      )
    }
    return { text }
  }

  abort(): void {
    this.aborted = true
    killTree(this.child)
  }

  protected text(t: string): void {
    const trimmed = t.trim()
    if (trimmed) this.sink({ ts: Date.now(), source: 'harness', kind: 'text', text: trimmed })
  }

  protected tool(name: string, detail: string): void {
    this.sink({ ts: Date.now(), source: 'harness', kind: 'tool', text: `${name} ${detail}`.trim() })
  }

  protected info(t: string): void {
    this.sink({ ts: Date.now(), source: 'tdex', kind: 'info', text: t })
  }

  protected error(t: string): void {
    this.sink({ ts: Date.now(), source: 'harness', kind: 'error', text: t })
  }
}

/** Short human description of a tool call's input, for the activity feed. */
export function describeToolInput(input: unknown): string {
  if (typeof input !== 'object' || input === null) return ''
  const o = input as Record<string, unknown>
  const v = o.file_path ?? o.path ?? o.command ?? o.pattern ?? o.query ?? o.url
  if (typeof v === 'string') return v.length > 120 ? v.slice(0, 120) + '…' : v
  const json = JSON.stringify(o)
  return json.length > 120 ? json.slice(0, 120) + '…' : json
}
