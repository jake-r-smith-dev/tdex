import { useEffect, useRef, useState } from 'react'
import type { UiShotReport } from '@shared/types'

/**
 * Visual review of a TDD phase. Shows before/after thumbnails (expanding to a
 * full-screen lightbox with side-by-side, swipe-slider and pixel-diff modes)
 * when captures landed — and ALWAYS says why when they didn't: not a UI
 * change, capture error, or screenshots turned off.
 */
export function ShotCompare({
  report,
  onSkipSession
}: {
  report: UiShotReport
  /** When set, shows a "skip for this session" link (hidden once disabled). */
  onSkipSession?: () => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)

  // Nothing was (or should have been) captured — one quiet line says why.
  if (report.status === 'no-ui-change' || report.status === 'off') {
    return (
      <p className="muted shots-note">
        📸 No screenshots — {report.reason ?? 'nothing was captured for this step.'}
      </p>
    )
  }

  const hasImages = Boolean(report.before || report.after)
  return (
    <div className="shots">
      <div className="shots-header">
        <h4 className="section-label">Visual review — looks like a UI change</h4>
        {hasImages && (
          <button className="link-button" onClick={() => setOpen(true)}>
            ⛶ Maximize
          </button>
        )}
        {onSkipSession && (
          <button
            className="link-button"
            title="Stop capturing screenshots for the rest of this session"
            onClick={onSkipSession}
          >
            Skip for this session
          </button>
        )}
      </div>
      <p className="muted shots-files">{report.uiFiles.join(' · ')}</p>
      {report.reason && (
        <div className="approve-blocked">
          ⚠ {report.status === 'error' ? 'Screenshots failed' : 'One capture failed'} —{' '}
          {report.reason}
        </div>
      )}
      {hasImages && (
        <div className="shots-thumbs">
          <Shot url={report.before} label="Before" onClick={() => setOpen(true)} />
          <Shot url={report.after} label="After" onClick={() => setOpen(true)} />
        </div>
      )}
      {open && <ShotLightbox report={report} onClose={() => setOpen(false)} />}
    </div>
  )
}

function Shot({
  url,
  label,
  onClick
}: {
  url?: string
  label: string
  onClick?: () => void
}): React.JSX.Element {
  return (
    <figure className="shot" onClick={onClick}>
      {url ? (
        <img src={url} alt={`${label} screenshot`} draggable={false} />
      ) : (
        <div className="shot-missing">capture failed</div>
      )}
      <figcaption>{label}</figcaption>
    </figure>
  )
}

/* ---------------- lightbox ---------------- */

type Mode = 'side' | 'slide' | 'diff'

function ShotLightbox({
  report,
  onClose
}: {
  report: UiShotReport
  onClose: () => void
}): React.JSX.Element {
  const [mode, setMode] = useState<Mode>('side')
  const both = Boolean(report.before && report.after)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const tab = (m: Mode, label: string, disabled = false): React.JSX.Element => (
    <button
      className={mode === m ? 'tab active' : 'tab'}
      disabled={disabled}
      title={disabled ? 'Needs both a before and an after capture' : undefined}
      onClick={() => setMode(m)}
    >
      {label}
    </button>
  )

  return (
    <div
      className="shots-lightbox"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="shots-lightbox-inner">
        <div className="shots-lightbox-header">
          <div className="tabs">
            {tab('side', 'Side by side')}
            {tab('slide', 'Slider', !both)}
            {tab('diff', 'Pixel diff', !both)}
          </div>
          <span className="muted shots-files">{report.uiFiles.join(' · ')}</span>
          <button className="terminal-action" title="Close (Esc)" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="shots-stage">
          {mode === 'side' && (
            <div className="shots-side">
              <Shot url={report.before} label="Before" />
              <Shot url={report.after} label="After" />
            </div>
          )}
          {mode === 'slide' && both && <SlideCompare before={report.before!} after={report.after!} />}
          {mode === 'diff' && both && <DiffCanvas before={report.before!} after={report.after!} />}
        </div>
      </div>
    </div>
  )
}

/** Drag the divider: "after" is revealed on the left, "before" stays on the right. */
function SlideCompare({ before, after }: { before: string; after: string }): React.JSX.Element {
  const [pos, setPos] = useState(50)
  const ref = useRef<HTMLDivElement>(null)

  const setFromEvent = (e: React.PointerEvent): void => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    setPos(Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100)))
  }

  return (
    <div
      ref={ref}
      className="shots-slide"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        setFromEvent(e)
      }}
      onPointerMove={(e) => {
        if (e.buttons & 1) setFromEvent(e)
      }}
    >
      <img src={before} alt="Before screenshot" draggable={false} />
      <img
        src={after}
        alt="After screenshot"
        draggable={false}
        className="shots-slide-after"
        style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
      />
      <div className="shots-slide-divider" style={{ left: `${pos}%` }} />
      <span className="shot-tag" style={{ left: 10 }}>
        after
      </span>
      <span className="shot-tag" style={{ right: 10 }}>
        before
      </span>
    </div>
  )
}

/** Pixel diff: unchanged pixels dimmed to grayscale, changed pixels in red. */
function DiffCanvas({ before, after }: { before: string; after: string }): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [stats, setStats] = useState('Computing pixel diff…')

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [a, b] = await Promise.all([loadBitmap(before), loadBitmap(after)])
        if (cancelled) return
        const w = Math.max(a.width, b.width)
        const h = Math.max(a.height, b.height)
        const canvas = canvasRef.current
        if (!canvas) return
        canvas.width = w
        canvas.height = h
        const da = rasterize(a, w, h)
        const db = rasterize(b, w, h)
        const ctx = canvas.getContext('2d')!
        const out = ctx.createImageData(w, h)
        let changed = 0
        for (let i = 0; i < out.data.length; i += 4) {
          const delta =
            Math.abs(da.data[i] - db.data[i]) +
            Math.abs(da.data[i + 1] - db.data[i + 1]) +
            Math.abs(da.data[i + 2] - db.data[i + 2])
          if (delta > 24) {
            changed++
            out.data[i] = 248
            out.data[i + 1] = 81
            out.data[i + 2] = 73
          } else {
            const gray = (db.data[i] + db.data[i + 1] + db.data[i + 2]) / 3
            out.data[i] = out.data[i + 1] = out.data[i + 2] = gray * 0.35
          }
          out.data[i + 3] = 255
        }
        ctx.putImageData(out, 0, 0)
        setStats(`${((changed / (w * h)) * 100).toFixed(2)}% of pixels differ`)
      } catch {
        if (!cancelled) setStats('Could not compute the pixel diff.')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [before, after])

  return (
    <div className="shots-diff">
      <canvas ref={canvasRef} />
      <p className="muted">{stats}</p>
    </div>
  )
}

/** Fetch as a blob so canvas reads stay origin-clean (plain <img> would taint). */
async function loadBitmap(url: string): Promise<ImageBitmap> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`)
  return createImageBitmap(await res.blob())
}

function rasterize(bmp: ImageBitmap, w: number, h: number): ImageData {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  ctx.drawImage(bmp, 0, 0)
  return ctx.getImageData(0, 0, w, h)
}
