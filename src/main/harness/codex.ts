import { CliHarness, type RunState } from './base'

/**
 * Adapter for the OpenAI Codex CLI.
 * Uses `codex exec --json` (JSONL events) with the prompt on stdin via `-`.
 * The parser duck-types both the classic `{id, msg:{type:...}}` event shape
 * and the newer `{type:"item.completed", item:{...}}` shape, so it survives
 * CLI version drift.
 */
export class CodexHarness extends CliHarness {
  // Codex has no effort argv to probe (effort rides on model_reasoning_effort
  // config), so the declared list is the source of truth.
  static readonly efforts = ['low', 'medium', 'high', 'xhigh']
  readonly id = 'codex' as const
  protected readonly baseLabel = 'Codex'

  protected buildArgs(opts: { resumeId: string | null; readOnly: boolean }): string[] {
    const args = ['exec']
    if (opts.resumeId) args.push('resume', opts.resumeId)
    args.push(
      '--json',
      '--skip-git-repo-check',
      '--sandbox',
      opts.readOnly ? 'read-only' : 'workspace-write'
    )
    if (!opts.readOnly) {
      // workspace-write blocks network by default, which silently breaks
      // `npm install` for declared test deps — opt in for edit phases.
      args.push('-c', 'sandbox_workspace_write.network_access=true')
    }
    if (this.cfg.model) args.push('--model', this.cfg.model)
    if (this.cfg.effort) args.push('-c', `model_reasoning_effort=${this.cfg.effort}`)
    args.push(...this.cfg.extraArgs)
    args.push('-') // read the prompt from stdin; must stay last
    return args
  }

  protected handleLine(line: string, state: RunState): void {
    let obj: Record<string, unknown>
    try {
      obj = JSON.parse(line)
    } catch {
      return
    }

    // Classic protocol: { id, msg: { type, ... } }
    const msg = obj.msg as Record<string, unknown> | undefined
    if (msg && typeof msg.type === 'string') {
      switch (msg.type) {
        case 'session_configured':
          if (typeof msg.session_id === 'string') state.sessionId = msg.session_id
          break
        case 'agent_message':
          if (typeof msg.message === 'string') {
            state.texts.push(msg.message)
            this.text(msg.message)
          }
          break
        case 'exec_command_begin': {
          const cmd = Array.isArray(msg.command) ? msg.command.join(' ') : String(msg.command ?? '')
          this.tool('exec', cmd.slice(0, 120))
          break
        }
        case 'patch_apply_begin':
          this.tool('patch', 'applying file changes')
          break
        case 'task_complete':
          if (typeof msg.last_agent_message === 'string') state.result = msg.last_agent_message
          break
        case 'error':
          if (typeof msg.message === 'string') this.error(msg.message)
          break
      }
      return
    }

    // Newer protocol: { type: "...", item?: {...} }
    if (typeof obj.type === 'string') {
      const item = obj.item as Record<string, unknown> | undefined
      if (obj.type === 'session.created' || obj.type === 'thread.started') {
        const id = obj.session_id ?? obj.thread_id
        if (typeof id === 'string') state.sessionId = id
      } else if (obj.type === 'item.completed' && item) {
        if (item.type === 'agent_message' && typeof item.text === 'string') {
          state.texts.push(item.text)
          state.result = item.text
          this.text(item.text)
        } else if (item.type === 'command_execution' && typeof item.command === 'string') {
          this.tool('exec', item.command.slice(0, 120))
        } else if (item.type === 'file_change') {
          this.tool('patch', 'applying file changes')
        }
      } else if (obj.type === 'error' && typeof obj.message === 'string') {
        this.error(obj.message)
      }
    }
  }
}
