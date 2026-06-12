import { CliHarness, describeToolInput, type RunState } from './base'

/**
 * Adapter for the Claude Code CLI.
 * Uses `claude -p --output-format stream-json` and resumes the same session
 * across the RED/GREEN/REFACTOR phases of a feature so context carries over.
 */
export class ClaudeHarness extends CliHarness {
  // Fallback only — the registry probes the installed CLI for the live list.
  static readonly efforts = ['low', 'medium', 'high', 'xhigh', 'max']
  // An invalid value makes the CLI exit immediately, listing the real choices.
  static readonly effortProbeArgs = ['--effort', 'tdex-effort-probe']
  readonly id = 'claude' as const
  protected readonly baseLabel = 'Claude Code'

  protected buildArgs(opts: { resumeId: string | null; readOnly: boolean }): string[] {
    const args = ['-p', '--output-format', 'stream-json', '--verbose']
    if (this.cfg.model) args.push('--model', this.cfg.model)
    if (this.cfg.effort) args.push('--effort', this.cfg.effort)
    if (opts.resumeId) args.push('--resume', opts.resumeId)
    if (opts.readOnly) {
      args.push('--allowedTools', 'Read,Glob,Grep')
    } else {
      // Package managers are allowed so the agent can install test deps it
      // declares (e.g. happy-dom); general shell access stays off — tdex runs
      // the tests itself. Patterns avoid spaces to survive list splitting.
      args.push(
        '--permission-mode',
        'acceptEdits',
        '--allowedTools',
        'Read,Glob,Grep,Edit,Write,MultiEdit,NotebookEdit,Bash(npm:*),Bash(pnpm:*),Bash(yarn:*),Bash(bun:*)'
      )
    }
    args.push(...this.cfg.extraArgs)
    return args
  }

  protected handleLine(line: string, state: RunState): void {
    let obj: Record<string, unknown>
    try {
      obj = JSON.parse(line)
    } catch {
      return // progress noise, not JSON
    }

    switch (obj.type) {
      case 'system': {
        if (obj.subtype === 'init' && typeof obj.session_id === 'string') {
          state.sessionId = obj.session_id
        }
        break
      }
      case 'assistant': {
        const message = obj.message as { content?: Array<Record<string, unknown>> } | undefined
        for (const c of message?.content ?? []) {
          if (c.type === 'text' && typeof c.text === 'string') {
            state.texts.push(c.text)
            this.text(c.text)
          } else if (c.type === 'tool_use' && typeof c.name === 'string') {
            this.tool(c.name, describeToolInput(c.input))
          }
        }
        break
      }
      case 'result': {
        if (typeof obj.result === 'string') state.result = obj.result
        if (typeof obj.session_id === 'string') state.sessionId = obj.session_id
        break
      }
    }
  }
}
