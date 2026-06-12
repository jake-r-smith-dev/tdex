import { CliHarness, type RunState } from './base'

/**
 * Adapter for the GitHub Copilot CLI (`@github/copilot`). Tier 2 / experimental:
 * the CLI prints plain text in -p mode, so activity is line-based and there is
 * no session resume. Flags can be overridden in ~/.tdex/config.json.
 */
export class CopilotHarness extends CliHarness {
  readonly id = 'copilot' as const
  protected readonly baseLabel = 'GitHub Copilot'
  protected promptVia = 'arg' as const

  protected buildArgs(opts: { resumeId: string | null; readOnly: boolean }): string[] {
    // In read-only (planning) mode we grant no tools; the CLI can still read.
    const args = opts.readOnly ? [] : ['--allow-all-tools']
    if (this.cfg.model) args.push('--model', this.cfg.model)
    args.push(...this.cfg.extraArgs)
    return args
  }

  protected promptArgs(prompt: string): string[] {
    return ['-p', prompt]
  }

  protected handleLine(line: string, state: RunState): void {
    state.texts.push(line)
    this.text(line)
  }
}
