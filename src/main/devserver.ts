import spawn from 'cross-spawn'
import type { ChildProcess } from 'child_process'
import { killTree } from './util/killTree'
import { capOutput, createLineSplitter, stripAnsi } from './util/stream'

/**
 * Runs the project's dev server so UI screenshots have something to capture.
 * The harness discovers HOW (command + URL) during planning; tdex owns the
 * process: spawn once per session, wait until the URL responds, kill on dispose.
 */

export interface DevServerSpec {
  /** Shell command that starts the dev server, run from the project root. */
  command?: string
  /** The local URL it serves; also used alone when a server is already running. */
  url?: string
}

const READY_TIMEOUT_MS = 90_000
const POLL_INTERVAL_MS = 500
const REACHABLE_TIMEOUT_MS = 3_000
/** How long to trust only URLs printed by the spawned server before falling
    back to the plan's URL (which might point at someone else's server). */
const SPEC_URL_GRACE_MS = 10_000

const URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d+)?(?:\/[^\s"'`)\]]*)?/i

/** First local URL printed by a dev server ("Local: http://localhost:5173/"). */
export function extractPreviewUrl(line: string): string | null {
  const m = URL_RE.exec(line)
  if (!m) return null
  return m[0].replace('0.0.0.0', 'localhost').replace(/\[::1?\]/, 'localhost')
}

/**
 * Is this tdex's OWN renderer dev server? In development, electron-vite serves
 * tdex's UI on Vite's default port (5173) — the very port most Vite projects
 * report. Capturing it would photograph tdex itself (whose renderer crashes
 * outside Electron), so it must never be mistaken for the project's app.
 */
export function isTdexOwnServer(url: string): boolean {
  const own = process.env['ELECTRON_RENDERER_URL']
  if (!own) return false
  try {
    const norm = (u: string): string => {
      const p = new URL(u)
      const host = p.hostname === '127.0.0.1' || p.hostname === '[::1]' ? 'localhost' : p.hostname
      return `${p.protocol}//${host}:${p.port}`
    }
    return norm(url) === norm(own)
  } catch {
    return false
  }
}

/** Any HTTP response (even an error page) means something is listening. */
async function reachable(url: string): Promise<boolean> {
  try {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), REACHABLE_TIMEOUT_MS)
    await fetch(url, { signal: ctl.signal })
    clearTimeout(t)
    return true
  } catch {
    return false
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export class DevServerManager {
  private child: ChildProcess | null = null
  private url: string | null = null
  private starting: Promise<string> | null = null
  private disposed = false

  constructor(
    private readonly projectDir: string,
    private readonly note: (text: string) => void = () => {}
  ) {}

  /** Returns the server URL, starting the server on first use (or after a crash). */
  async ensure(spec: DevServerSpec): Promise<string> {
    if (this.disposed) throw new Error('the dev server manager was disposed')
    const childAlive = this.child !== null && this.child.exitCode === null && !this.child.killed
    if (this.url && (this.child === null || childAlive)) return this.url
    if (this.url && !childAlive) {
      this.note('The dev server exited — restarting it…')
      this.url = null
      this.child = null
    }
    this.starting ??= this.start(spec).finally(() => {
      this.starting = null
    })
    return this.starting
  }

  private async start(spec: DevServerSpec): Promise<string> {
    // The plan's URL is only a HINT: with two apps running (tdex's own dev
    // server included), "something responds on that port" proves nothing about
    // WHICH app responds. So when we have a command, we always start the
    // project's own server and trust the URL it prints (port managers like
    // Vite bump to a free port automatically). The hint is used only as a
    // fallback — and never when it points at tdex's own renderer dev server.
    let hintUrl = spec.url
    if (hintUrl && isTdexOwnServer(hintUrl)) {
      this.note(
        `UI screenshots: ignoring ${hintUrl} — that is tdex's own dev server, not this project's app.`
      )
      hintUrl = undefined
    }
    if (!spec.command) {
      if (hintUrl && (await reachable(hintUrl))) {
        this.note(`UI screenshots: using the already-running server at ${hintUrl}.`)
        this.url = hintUrl
        return hintUrl
      }
      throw new Error(
        hintUrl
          ? `nothing is responding at ${hintUrl} and the plan gave no command to start it`
          : spec.url
            ? `${spec.url} is tdex's own dev server — the plan must provide the project's own dev-server command`
            : 'the plan provided no dev-server command or URL'
      )
    }

    this.note(`UI screenshots: starting the dev server — ${spec.command}`)
    // Mutable box: the listeners below write from "outside" the polling loop.
    const state: { outputTail: string; detectedUrl: string | null; exit: { code: number | null } | null } = {
      outputTail: '',
      detectedUrl: null,
      exit: null
    }

    const child = spawn(spec.command, [], {
      cwd: this.projectDir,
      shell: true,
      env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
      windowsHide: true
    })
    this.child = child

    const splitter = createLineSplitter((line) => {
      state.detectedUrl ??= extractPreviewUrl(line)
    })
    const collect = (chunk: Buffer | string): void => {
      const text = stripAnsi(chunk.toString())
      state.outputTail = (state.outputTail + text).slice(-4000)
      splitter.push(text)
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)
    child.on('error', (err) => {
      state.exit = { code: null }
      state.outputTail += `\n${err.message}`
    })
    child.on('close', (code) => {
      state.exit = { code }
    })

    const deadline = Date.now() + READY_TIMEOUT_MS
    // Trust only the URL the spawned server prints (that's OUR instance, on
    // whatever port it actually got); resort to the plan's hint late, in case
    // the server prints nothing recognizable.
    const hintFallbackAt = Date.now() + SPEC_URL_GRACE_MS
    while (Date.now() < deadline) {
      const exit = state.exit
      if (exit) {
        // e.g. strictPort projects: the command dies because the user already
        // runs the server — then (and only then) the reachable hint wins.
        if (hintUrl && (await reachable(hintUrl))) {
          this.note(
            `UI screenshots: the dev-server command exited (code ${exit.code}), but ${hintUrl} is already serving — using it.`
          )
          this.child = null
          this.url = hintUrl
          return hintUrl
        }
        throw new Error(
          `the dev server exited (code ${exit.code}) before serving anything.\n${capOutput(state.outputTail, 1500)}`
        )
      }
      const candidate =
        state.detectedUrl && !isTdexOwnServer(state.detectedUrl)
          ? state.detectedUrl
          : Date.now() >= hintFallbackAt
            ? hintUrl
            : undefined
      if (candidate && (await reachable(candidate))) {
        this.url = candidate
        this.note(`UI screenshots: dev server is up at ${candidate}.`)
        return candidate
      }
      await delay(POLL_INTERVAL_MS)
    }
    killTree(child)
    this.child = null
    throw new Error(
      `the dev server did not become reachable within ${READY_TIMEOUT_MS / 1000}s.\n${capOutput(state.outputTail, 1500)}`
    )
  }

  dispose(): void {
    this.disposed = true
    if (this.child) {
      this.note('Stopping the dev server tdex started.')
      killTree(this.child)
      this.child = null
    }
    this.url = null
  }
}
