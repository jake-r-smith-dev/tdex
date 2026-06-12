import { describe, expect, it } from 'vitest'
import { ClaudeHarness } from './claude'
import { CodexHarness } from './codex'
import type { CliHarnessConfig } from './base'

const sink = (): void => undefined

interface ArgOpts {
  resumeId: string | null
  readOnly: boolean
}

/** Subclassing (rather than casting) opens the protected internals under test. */
class TestableClaudeHarness extends ClaudeHarness {
  args(opts: ArgOpts): string[] {
    return this.buildArgs(opts)
  }

  get session(): string | null {
    return this.sessionId
  }

  set session(id: string | null) {
    this.sessionId = id
  }
}

class TestableCodexHarness extends CodexHarness {
  args(opts: ArgOpts): string[] {
    return this.buildArgs(opts)
  }
}

describe('harness argument construction', () => {
  const cfg: CliHarnessConfig = { command: 'x', extraArgs: ['--extra-flag'], model: 'test-model' }

  it('claude: places --model and extraArgs, read-only restricts tools', () => {
    const h = new TestableClaudeHarness(cfg, 'C:/p', sink)
    const args = h.args({ resumeId: null, readOnly: true })
    expect(args).toContain('--model')
    expect(args[args.indexOf('--model') + 1]).toBe('test-model')
    expect(args).toContain('--extra-flag')
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('Read,Glob,Grep')
    expect(args).not.toContain('--permission-mode')
  })

  it('claude: edit phases get acceptEdits, write tools and package managers only', () => {
    const h = new TestableClaudeHarness({ ...cfg, model: undefined }, 'C:/p', sink)
    const args = h.args({ resumeId: 'session-1', readOnly: false })
    expect(args).not.toContain('--model')
    expect(args[args.indexOf('--resume') + 1]).toBe('session-1')
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('acceptEdits')
    const allowed = args[args.indexOf('--allowedTools') + 1]
    expect(allowed).toContain('Bash(npm:*)')
    expect(allowed).not.toContain('Bash,') // never unrestricted shell
    expect(allowed.split(',')).not.toContain('Bash')
  })

  it('claude: adds --effort when effort is set and omits it otherwise', () => {
    const withEffort = new TestableClaudeHarness({ ...cfg, effort: 'high' }, 'C:/p', sink)
    const args = withEffort.args({ resumeId: null, readOnly: false })
    expect(args).toContain('--effort')
    expect(args[args.indexOf('--effort') + 1]).toBe('high')

    const withoutEffort = new TestableClaudeHarness(cfg, 'C:/p', sink)
    expect(withoutEffort.args({ resumeId: null, readOnly: false })).not.toContain('--effort')
  })

  it('applies a mid-session model and effort change to subsequent args without dropping the session id', () => {
    const h = new TestableClaudeHarness(cfg, 'C:/p', sink)
    h.session = 'session-42'

    h.setModelConfig({ model: 'fable', effort: 'high' })

    expect(h.session).toBe('session-42')
    const args = h.args({ resumeId: h.session, readOnly: false })
    expect(args[args.indexOf('--model') + 1]).toBe('fable')
    expect(args[args.indexOf('--effort') + 1]).toBe('high')
    expect(args[args.indexOf('--resume') + 1]).toBe('session-42')
  })

  it('codex: the stdin marker "-" stays last, after model and extraArgs', () => {
    const h = new TestableCodexHarness(cfg, 'C:/p', sink)
    const args = h.args({ resumeId: null, readOnly: false })
    expect(args[args.length - 1]).toBe('-')
    expect(args[args.indexOf('--model') + 1]).toBe('test-model')
    expect(args.indexOf('--extra-flag')).toBeLessThan(args.indexOf('-'))
    expect(args[args.indexOf('--sandbox') + 1]).toBe('workspace-write')
  })

  it('codex: passes -c model_reasoning_effort when effort is set', () => {
    const withEffort = new TestableCodexHarness({ ...cfg, effort: 'high' }, 'C:/p', sink)
    const args = withEffort.args({ resumeId: null, readOnly: false })
    const i = args.indexOf('model_reasoning_effort=high')
    expect(i).toBeGreaterThan(0)
    expect(args[i - 1]).toBe('-c')

    const withoutEffort = new TestableCodexHarness(cfg, 'C:/p', sink)
    expect(withoutEffort.args({ resumeId: null, readOnly: false }).join(' ')).not.toContain(
      'model_reasoning_effort'
    )
  })

  it('codex: planning runs read-only sandboxed, without network opt-in', () => {
    const h = new TestableCodexHarness({ ...cfg, model: undefined }, 'C:/p', sink)
    const args = h.args({ resumeId: null, readOnly: true })
    expect(args[args.indexOf('--sandbox') + 1]).toBe('read-only')
    expect(args).not.toContain('--model')
    expect(args).not.toContain('sandbox_workspace_write.network_access=true')
  })

  it('codex: edit phases enable network so package installs work', () => {
    const h = new TestableCodexHarness({ ...cfg, model: undefined }, 'C:/p', sink)
    const args = h.args({ resumeId: null, readOnly: false })
    expect(args).toContain('sandbox_workspace_write.network_access=true')
  })
})
