import { CliHarness, describeToolInput, type RunState } from './base'

/**
 * Adapter for the Cursor CLI (`cursor-agent`). Tier 2 / experimental.
 * cursor-agent's stream-json output closely mirrors Claude Code's, so the
 * parser handles that shape plus plain-text fallback.
 */
export class CursorHarness extends CliHarness {
  readonly id = 'cursor' as const
  protected readonly baseLabel = 'Cursor'
  protected promptVia = 'arg' as const

  protected buildArgs(opts: { resumeId: string | null; readOnly: boolean }): string[] {
    const args = ['-p', '--output-format', 'stream-json']
    if (this.cfg.model) args.push('--model', this.cfg.model)
    if (opts.resumeId) args.push('--resume', opts.resumeId)
    if (!opts.readOnly) args.push('--force')
    args.push(...this.cfg.extraArgs)
    return args
  }

  protected promptArgs(prompt: string): string[] {
    return [prompt]
  }

  protected handleLine(line: string, state: RunState): void {
    let obj: Record<string, unknown>
    try {
      obj = JSON.parse(line)
    } catch {
      // Plain-text fallback if the CLI isn't emitting JSON
      state.texts.push(line)
      this.text(line)
      return
    }

    switch (obj.type) {
      case 'system': {
        const id = obj.session_id ?? obj.sessionId
        if (typeof id === 'string') state.sessionId = id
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
        break
      }
    }
  }
}
