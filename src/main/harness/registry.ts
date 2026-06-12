import spawn from 'cross-spawn'
import { promises as fs } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import type { HarnessId, HarnessInfo } from '../../shared/types'
import type { ActivitySink, CliHarnessConfig, Harness } from './base'
import { ClaudeHarness } from './claude'
import { CodexHarness } from './codex'
import { CopilotHarness } from './copilot'
import { CursorHarness } from './cursor'

interface Preset {
  id: HarnessId
  label: string
  command: string
  tier: 1 | 2
  /** Suggestions only — the UI also accepts free text, since model names drift. */
  models: string[]
}

const PRESETS: Preset[] = [
  {
    id: 'claude',
    label: 'Claude Code',
    command: 'claude',
    tier: 1,
    models: ['fable', 'opus', 'sonnet', 'haiku']
  },
  {
    id: 'codex',
    label: 'Codex',
    command: 'codex',
    tier: 1,
    models: ['gpt-5.5', 'gpt-5.5-codex', 'gpt-5.1-codex-max', 'gpt-5.1-codex-mini']
  },
  {
    id: 'copilot',
    label: 'GitHub Copilot',
    command: 'copilot',
    tier: 2,
    models: ['claude-sonnet-4.5', 'gpt-5.1']
  },
  {
    id: 'cursor',
    label: 'Cursor',
    command: 'cursor-agent',
    tier: 2,
    models: ['auto', 'sonnet-4.5', 'gpt-5.1']
  }
]

/** What the registry needs from an adapter class: CLI capabilities plus a constructor. */
interface HarnessAdapter {
  readonly efforts: string[]
  readonly effortProbeArgs: string[] | null
  new (cfg: CliHarnessConfig, projectDir: string, sink: ActivitySink): Harness
}

const ADAPTERS: Record<HarnessId, HarnessAdapter> = {
  claude: ClaudeHarness,
  codex: CodexHarness,
  copilot: CopilotHarness,
  cursor: CursorHarness
}

function presetFor(id: HarnessId): Preset {
  const preset = PRESETS.find((p) => p.id === id)
  if (!preset) throw new Error(`Unknown harness: ${id}`)
  return preset
}

const PROBE_TIMEOUT_MS = 8000

/** The allowed-values list in an invalid-argument error, per argv parser. */
const ALLOWED_VALUES_PATTERNS = [
  /valid values:\s*([^.\n]+)/i, // claude: "Valid values: low, medium, high, xhigh, max."
  /allowed choices are\s+([^.\n]+)/i, // commander: "Allowed choices are low, high."
  /possible values:\s*([^\]\n]+)/i, // clap: "[possible values: low, high]"
  /expected one of\s+([^.\n]+)/i // serde: "expected one of `low`, `high`"
]

function parseAllowedEfforts(output: string): string[] | null {
  for (const pattern of ALLOWED_VALUES_PATTERNS) {
    const list = pattern.exec(output)?.[1]
    if (!list) continue
    const levels = list
      .split(/[,|]|\s+or\s+/i)
      .map((s) => s.trim().replace(/^['"`]+|['"`]+$/g, '').toLowerCase())
      .filter((s) => /^[a-z][a-z-]*$/.test(s))
    if (levels.length > 0) return levels
  }
  return null
}

/**
 * Ask the installed CLI which effort levels it accepts by feeding it a
 * deliberately invalid one — it exits immediately, naming the real choices.
 * Null when the harness has no probe or the error names none.
 */
function probeAllowedEfforts(id: HarnessId): string[] | null {
  const probeArgs = ADAPTERS[id].effortProbeArgs
  if (!probeArgs) return null
  const res = spawn.sync(presetFor(id).command, probeArgs, {
    windowsHide: true,
    timeout: PROBE_TIMEOUT_MS,
    // Close stdin immediately — claude otherwise waits ~3s for piped input
    // before printing the error we're after.
    input: ''
  })
  return parseAllowedEfforts(`${res.stdout ?? ''}\n${res.stderr ?? ''}`)
}

const effortsCache = new Map<HarnessId, string[]>()

/**
 * Effort levels the harness accepts; empty = effort is not supported.
 * The installed CLI is the source of truth when it can be probed, since
 * levels drift across CLI versions; the adapter's declared list is the
 * fallback when the CLI is missing or its error doesn't enumerate them.
 */
export function supportedEfforts(id: HarnessId): string[] {
  const cached = effortsCache.get(id)
  if (cached) return cached
  const levels = probeAllowedEfforts(id) ?? ADAPTERS[id].efforts
  effortsCache.set(id, levels)
  return levels
}

export interface UserHarnessOverride {
  command?: string
  extraArgs?: string[]
  /** Extra model suggestions to show in the picker. */
  models?: string[]
}

interface UserConfig {
  harnesses?: Partial<Record<HarnessId, UserHarnessOverride>>
}

/** Optional overrides live in ~/.tdex/config.json so users can fix CLI flag drift without a tdex release. */
export async function loadUserConfig(): Promise<UserConfig> {
  try {
    const raw = await fs.readFile(join(homedir(), '.tdex', 'config.json'), 'utf8')
    return JSON.parse(raw) as UserConfig
  } catch {
    return {}
  }
}

async function resolveConfig(
  id: HarnessId
): Promise<CliHarnessConfig & { label: string; tier: 1 | 2; models: string[] }> {
  const preset = presetFor(id)
  const user = (await loadUserConfig()).harnesses?.[id] ?? {}
  return {
    command: user.command ?? preset.command,
    extraArgs: user.extraArgs ?? [],
    label: preset.label,
    tier: preset.tier,
    models: [...new Set([...preset.models, ...(user.models ?? [])])]
  }
}

function probeVersion(command: string): Promise<{ available: boolean; version?: string }> {
  return new Promise((resolve) => {
    let out = ''
    let settled = false
    const done = (r: { available: boolean; version?: string }): void => {
      if (!settled) {
        settled = true
        resolve(r)
      }
    }
    try {
      const child = spawn(command, ['--version'], { windowsHide: true })
      const timer = setTimeout(() => {
        child.kill()
        done({ available: false })
      }, PROBE_TIMEOUT_MS)
      child.stdout?.on('data', (c) => (out += c.toString()))
      child.on('error', () => {
        clearTimeout(timer)
        done({ available: false })
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        const version = out.trim().split('\n')[0]?.slice(0, 60)
        done(code === 0 ? { available: true, version } : { available: false })
      })
    } catch {
      done({ available: false })
    }
  })
}

let cachedList: HarnessInfo[] | null = null

export async function listHarnesses(forceRefresh = false): Promise<HarnessInfo[]> {
  if (cachedList && !forceRefresh) return cachedList
  if (forceRefresh) effortsCache.clear() // re-probe efforts too, not just versions
  const infos = await Promise.all(
    PRESETS.map(async (p): Promise<HarnessInfo> => {
      const cfg = await resolveConfig(p.id)
      const probe = await probeVersion(cfg.command)
      return {
        id: p.id,
        label: p.label,
        command: cfg.command,
        available: probe.available,
        version: probe.version,
        tier: p.tier,
        models: cfg.models,
        // Probes the installed CLI once (cached) when available; otherwise
        // falls back to the adapter's declared levels.
        efforts: supportedEfforts(p.id)
      }
    })
  )
  cachedList = infos
  return infos
}

export async function createHarness(
  id: HarnessId,
  projectDir: string,
  sink: ActivitySink,
  model?: string,
  effort?: string
): Promise<Harness> {
  const cfg = await resolveConfig(id)
  // The adapter's own label getter decorates the name with the model.
  return new ADAPTERS[id](
    { command: cfg.command, extraArgs: cfg.extraArgs, model, effort },
    projectDir,
    sink
  )
}
