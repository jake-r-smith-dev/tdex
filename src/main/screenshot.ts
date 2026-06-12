import { app, BrowserWindow, nativeImage, protocol, screen, type NativeImage } from 'electron'
import { DevServerManager, type DevServerSpec } from './devserver'

/**
 * UI screenshots for the TDD cycle: a capture window loads the project's dev
 * server and captures a PNG. Images are kept in main-process memory and
 * served to the renderer via the tdex-shot:// protocol, so the (potentially
 * large) bitmaps never ride along inside TddSnapshot IPC events.
 *
 * Hard-won constraints (all verified empirically on Electron 35/win32):
 *  - Capture goes through the DevTools protocol (Page.captureScreenshot,
 *    what Puppeteer uses): it explicitly requests a compositor readback, where
 *    BrowserWindow.capturePage() returns blank surfaces on some GPU drivers.
 *    capturePage() remains as a fallback rung only.
 *  - NOT offscreen: offscreen rendering returns blank frames on
 *    GPU-accelerated machines and ERR_FAILEDs on repeated loads.
 *  - NOT hidden either: Chromium's native occlusion tracking stops painting
 *    hidden windows. Instead the window is SHOWN but parked beyond every
 *    display (and occlusion calculation is disabled below so off-screen
 *    still counts as visible).
 *  - Created once and reused for the whole session: repeatedly
 *    creating/destroying capture windows crashes the second load.
 */

// Without this, Chromium declares covered/off-screen windows occluded and
// stops painting them — the root cause of blank captures on real machines.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

const SCHEME = 'tdex-shot'
const VIEWPORT = { width: 1280, height: 800 }
const LOAD_TIMEOUT_MS = 15_000
const CAPTURE_TIMEOUT_MS = 5_000
/** Give SPAs a beat to fetch data / settle fonts after `did-finish-load`. */
const SETTLE_MS = 800
/** Padding around a targeted element when cropping the capture to it. */
const CROP_PAD = 24
/** How long to wait for the user to finish signing in. */
const LOGIN_TIMEOUT_MS = 180_000
const MAX_STORED = 60

const store = new Map<string, Buffer>()
let nextId = 1

// Must run before app ready; this module is imported during startup.
protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
  }
])

/** Call once after app ready. */
export function registerShotProtocol(): void {
  protocol.handle(SCHEME, (req) => {
    const id = req.url.slice(`${SCHEME}://`.length).replace(/[/?#].*$/, '')
    const png = store.get(id)
    if (!png) return new Response('screenshot not found', { status: 404 })
    return new Response(new Uint8Array(png), {
      headers: {
        'content-type': 'image/png',
        // The renderer fetches these cross-origin to pixel-diff them on a canvas.
        'access-control-allow-origin': '*'
      }
    })
  })
}

export interface ShotTarget {
  /** Route to navigate to before capturing (e.g. "/settings"). */
  path?: string
  /** CSS selector to scroll into view and crop the capture to. */
  selector?: string
}

export class PreviewShotter {
  private readonly server: DevServerManager
  private spec: DevServerSpec | null = null
  private win: BrowserWindow | null = null
  private loginWin: BrowserWindow | null = null
  /** Prompt for credentials at most once per session. */
  private loginPrompted = false
  /** Console errors from the current page load, for failure evidence. */
  private readonly consoleErrors: string[] = []

  constructor(
    projectDir: string,
    private readonly note: (text: string) => void = () => {}
  ) {
    this.server = new DevServerManager(projectDir, note)
  }

  /** Hand over the dev-server details the harness discovered during planning. */
  configure(spec: DevServerSpec | null | undefined): void {
    if (spec && (spec.command || spec.url)) this.spec = spec
  }

  /**
   * Plan-stage check: starts the dev server and proves a real frame can be
   * captured, so problems surface at plan review instead of mid-cycle.
   * Throws with the reason on failure.
   */
  async verify(): Promise<{ url: string }> {
    if (!this.spec) {
      throw new Error('the plan did not include dev-server details, so there is nothing to capture')
    }
    const url = await this.server.ensure(this.spec)
    await this.capture() // full pipeline test — server, navigation, paint
    return { url }
  }

  /** Captures the app preview; resolves to a tdex-shot:// image URL. Throws on failure. */
  async capture(target?: ShotTarget): Promise<string> {
    if (!this.spec) {
      throw new Error('the plan did not include dev-server details, so there is nothing to capture')
    }
    const baseUrl = await this.server.ensure(this.spec)
    const pageUrl = target?.path ? new URL(target.path, baseUrl).toString() : baseUrl
    const win = this.ensureWindow()
    await this.loadAndSettle(win, pageUrl)

    // A login wall would make every screenshot a picture of the login form —
    // hand the keyboard to the user once, then carry on with their session.
    if (!this.loginPrompted && (await pageNeedsLogin(win))) {
      this.loginPrompted = true
      this.note('The app preview looks login-protected — opening a sign-in window for you…')
      await this.promptLogin(pageUrl)
      this.note('Sign-in window closed — continuing with the capture.')
      await this.loadAndSettle(win, pageUrl)
    }

    const rect = target?.selector ? await focusElement(win, target.selector) : null

    // Prove the page actually painted before trusting any capture: a uniform
    // full-page frame means a blank shot, which is worse than a clear error.
    let full = await this.grabFrame(win)
    if (looksBlank(full)) {
      await delay(700) // slow SPA paint — give it one more beat and retry
      full = await this.grabFrame(win)
    }
    if (looksBlank(full)) {
      // Last resort: a truly on-screen window always paints. The window is
      // non-focusable, so this flashes briefly without stealing the keyboard.
      this.note('The parked capture window is not painting — showing it briefly to take the shot.')
      full = await this.flashAndGrab(win)
    }
    if (looksBlank(full)) {
      throw new Error(
        `the capture rendered blank — the page may be empty, still loading, or not painting${await this.pageEvidence(win)}`
      )
    }
    const image = rect ? cropToViewportRect(full, rect) : full
    const png = image.toPNG()
    if (png.length === 0) throw new Error('the capture came back empty')

    const id = `shot-${nextId++}`
    store.set(id, png)
    if (store.size > MAX_STORED) {
      const oldest = store.keys().next().value
      if (oldest) store.delete(oldest)
    }
    return `${SCHEME}://${id}`
  }

  private async loadAndSettle(win: BrowserWindow, url: string): Promise<void> {
    this.consoleErrors.length = 0 // evidence should describe the current load
    try {
      await withTimeout(win.loadURL(url), LOAD_TIMEOUT_MS, `loading ${url}`)
    } catch (e) {
      throw new Error(`could not load ${url} (${e instanceof Error ? e.message : String(e)})`)
    }
    await delay(SETTLE_MS)
  }

  /**
   * What is actually on the page right now — appended to capture errors so
   * the review card (and the harness's debug round) can reason about the
   * failure: wrong server on the port, app crash, empty shell, etc.
   */
  private async pageEvidence(win: BrowserWindow): Promise<string> {
    try {
      const info = (await win.webContents.executeJavaScript(
        `({
          url: location.href,
          title: document.title,
          elements: document.querySelectorAll('*').length,
          textChars: (document.body && document.body.innerText ? document.body.innerText : '').length
        })`,
        true
      )) as { url: string; title: string; elements: number; textChars: number }
      const consoleTail = this.consoleErrors.slice(-3).join(' | ')
      return (
        ` [page evidence: ${info.url} · title "${info.title}" · ${info.elements} DOM elements · ` +
        `${info.textChars} chars of text${consoleTail ? ` · console errors: ${consoleTail}` : ''}]`
      )
    } catch {
      return ''
    }
  }

  /** One long-lived window, shown but parked off-screen — see header comment. */
  private ensureWindow(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win
    this.win = new BrowserWindow({
      show: false,
      ...VIEWPORT,
      useContentSize: true,
      frame: false,
      skipTaskbar: true,
      focusable: false,
      webPreferences: {
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        backgroundThrottling: false
      }
    })
    this.win.webContents.setAudioMuted(true)
    this.win.webContents.on('console-message', (_e, level, message) => {
      if (level >= 2) {
        // warnings + errors
        this.consoleErrors.push(message.slice(0, 200))
        if (this.consoleErrors.length > 10) this.consoleErrors.shift()
      }
    })
    this.parkOffscreen(this.win)
    this.win.showInactive()
    return this.win
  }

  /** Move the window beyond every display so it paints without being seen. */
  private parkOffscreen(win: BrowserWindow): void {
    const minX = Math.min(...screen.getAllDisplays().map((d) => d.bounds.x))
    win.setPosition(minX - VIEWPORT.width - 200, 0)
  }

  /** Which capture method delivered last; spares re-paying a dead rung's timeout. */
  private captureVia: 'cdp' | 'native' | null = null

  /** DevTools-protocol screenshot first; capturePage only as a fallback. */
  private async grabFrame(win: BrowserWindow): Promise<NativeImage> {
    if (this.captureVia !== 'native') {
      try {
        const dbg = win.webContents.debugger
        if (!dbg.isAttached()) dbg.attach('1.3')
        const { data } = (await withTimeout(
          dbg.sendCommand('Page.captureScreenshot', { format: 'png', fromSurface: true }),
          CAPTURE_TIMEOUT_MS,
          'capturing via devtools'
        )) as { data: string }
        const img = nativeImage.createFromBuffer(Buffer.from(data, 'base64'))
        if (!img.isEmpty() && !looksBlank(img)) {
          this.captureVia = 'cdp'
          return img
        }
      } catch {
        // CDP hangs/errors on this machine — don't pay its timeout again.
        this.captureVia = 'native'
      }
    }
    return withTimeout(win.webContents.capturePage(), CAPTURE_TIMEOUT_MS, 'capturing the page')
  }

  /** Bring the window on-screen for one beat, capture, and park it again. */
  private async flashAndGrab(win: BrowserWindow): Promise<NativeImage> {
    const area = screen.getPrimaryDisplay().workArea
    try {
      win.setPosition(
        Math.max(area.x, area.x + area.width - VIEWPORT.width),
        Math.max(area.y, area.y + area.height - VIEWPORT.height)
      )
      await delay(600)
      return await this.grabFrame(win)
    } finally {
      this.parkOffscreen(win)
    }
  }

  /**
   * Visible window for the user to sign in; it shares the capture window's
   * session, so cookies carry over. Resolves when the login form disappears,
   * the user closes the window, or the timeout passes — never rejects.
   */
  private promptLogin(url: string): Promise<void> {
    return new Promise<void>((resolve) => {
      const loginWin = new BrowserWindow({
        width: 1000,
        height: 760,
        title: 'Sign in — tdex app preview',
        webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true }
      })
      this.loginWin = loginWin
      void loginWin.loadURL(url)

      const deadline = Date.now() + LOGIN_TIMEOUT_MS
      const timer = setInterval(() => {
        void (async () => {
          if (loginWin.isDestroyed()) return finish()
          if (Date.now() > deadline) return finish()
          try {
            if (!(await pageNeedsLogin(loginWin))) finish()
          } catch {
            /* mid-navigation — check again next tick */
          }
        })()
      }, 2000)

      const finish = (): void => {
        clearInterval(timer)
        if (!loginWin.isDestroyed()) loginWin.destroy()
        this.loginWin = null
        resolve()
      }
      loginWin.on('closed', finish)
    })
  }

  /** Tears down the capture/login windows and any dev server tdex started. */
  dispose(): void {
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
    if (this.loginWin && !this.loginWin.isDestroyed()) this.loginWin.destroy()
    this.loginWin = null
    this.server.dispose()
  }
}

/** Heuristic: a visible password field, or an auth-looking route. */
async function pageNeedsLogin(win: BrowserWindow): Promise<boolean> {
  try {
    return Boolean(
      await win.webContents.executeJavaScript(
        `(() => {
          const pw = document.querySelector('input[type="password"]')
          const visible = pw && (pw.offsetParent !== null || getComputedStyle(pw).position === 'fixed')
          return Boolean(visible) || /(^|\\/)(login|log-in|signin|sign-in|auth)(\\/|$)/i.test(location.pathname)
        })()`,
        true
      )
    )
  } catch {
    return false
  }
}

/**
 * Scrolls the selector into view and returns a padded viewport rect to crop
 * the capture to; null = element not found (callers fall back to full page).
 */
async function focusElement(
  win: BrowserWindow,
  selector: string
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  try {
    const rect = (await win.webContents.executeJavaScript(
      `(() => {
        const el = document.querySelector(${JSON.stringify(selector)})
        if (!el) return null
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
        const r = el.getBoundingClientRect()
        return { x: r.x, y: r.y, width: r.width, height: r.height }
      })()`,
      true
    )) as { x: number; y: number; width: number; height: number } | null
    if (!rect || rect.width < 4 || rect.height < 4) return null
    await delay(150) // let the scroll paint
    const x = Math.max(0, Math.floor(rect.x - CROP_PAD))
    const y = Math.max(0, Math.floor(rect.y - CROP_PAD))
    return {
      x,
      y,
      width: Math.min(VIEWPORT.width - x, Math.ceil(rect.width + CROP_PAD * 2)),
      height: Math.min(VIEWPORT.height - y, Math.ceil(rect.height + CROP_PAD * 2))
    }
  } catch {
    return null
  }
}

/** Crop a full-frame capture to a viewport-CSS-pixel rect, DPI-scale aware. */
function cropToViewportRect(
  image: NativeImage,
  rect: { x: number; y: number; width: number; height: number }
): NativeImage {
  const size = image.getSize()
  const scale = size.width / VIEWPORT.width
  const x = Math.max(0, Math.round(rect.x * scale))
  const y = Math.max(0, Math.round(rect.y * scale))
  const cropped = image.crop({
    x,
    y,
    width: Math.min(size.width - x, Math.round(rect.width * scale)),
    height: Math.min(size.height - y, Math.round(rect.height * scale))
  })
  return cropped.isEmpty() ? image : cropped
}

/** True when every sampled pixel is identical — an unpainted/blank frame. */
function looksBlank(image: NativeImage): boolean {
  const bmp = image.toBitmap()
  if (bmp.length === 0) return true
  // Sample ~every 199th pixel; a real page always has SOME variation.
  for (let i = 4; i < bmp.length; i += 4 * 199) {
    if (bmp[i] !== bmp[0] || bmp[i + 1] !== bmp[1] || bmp[i + 2] !== bmp[2]) return false
  }
  return true
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out ${what} after ${ms / 1000}s`)), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e: unknown) => {
        clearTimeout(t)
        reject(e instanceof Error ? e : new Error(String(e)))
      }
    )
  })
}
