import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import type { TestRunResult } from '@shared/types'

export type ContextMenuItem =
  | { type: 'separator' }
  | { label: string; disabled?: boolean; action: () => void }

/** Right-click menu. Renders at (x, y), clamped to the viewport; any
    click-away, Escape or window blur dismisses it. */
export function ContextMenu({
  x,
  y,
  items,
  onClose
}: {
  x: number
  y: number
  items: ContextMenuItem[]
  onClose: () => void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setPos({
      x: Math.max(0, Math.min(x, window.innerWidth - el.offsetWidth - 6)),
      y: Math.max(0, Math.min(y, window.innerHeight - el.offsetHeight - 6))
    })
  }, [x, y])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])

  return (
    <div
      className="context-menu-overlay"
      onMouseDown={onClose}
      onContextMenu={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div
        ref={ref}
        className="context-menu"
        style={{ left: pos.x, top: pos.y }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {items.map((item, i) =>
          'type' in item ? (
            <div key={i} className="context-menu-sep" />
          ) : (
            <button
              key={i}
              className="context-menu-item"
              disabled={item.disabled}
              onClick={() => {
                item.action()
                onClose()
              }}
            >
              {item.label}
            </button>
          )
        )}
      </div>
    </div>
  )
}

export function Markdown({ source }: { source: string }): React.JSX.Element {
  const html = DOMPurify.sanitize(marked.parse(source, { async: false }))
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />
}

export function Spinner({ label }: { label?: string }): React.JSX.Element {
  return (
    <div className="spinner-row">
      <span className="spinner" />
      {label && <span className="spinner-label">{label}</span>}
    </div>
  )
}

export function PhaseBadge({
  tone,
  children
}: {
  tone: 'red' | 'green' | 'blue' | 'purple' | 'gray' | 'amber'
  children: React.ReactNode
}): React.JSX.Element {
  return <span className={`badge badge-${tone}`}>{children}</span>
}

/** Terminal-style proof panel: the runner's verdict plus raw output on demand. */
export function TestProof({
  title,
  run,
  expect
}: {
  title: string
  run: TestRunResult
  expect: 'fail' | 'pass'
}): React.JSX.Element {
  const [showRaw, setShowRaw] = useState(false)
  const asExpected =
    expect === 'fail'
      ? !run.passed && !run.noTests
      : run.passed || run.toleratedByBaseline === true

  return (
    <div className={`proof ${asExpected ? 'proof-ok' : 'proof-warn'}`}>
      <div className="proof-header">
        <span className="proof-icon">{asExpected ? (expect === 'fail' ? '✕' : '✓') : '⚠'}</span>
        <span className="proof-title">{title}</span>
        <span className="proof-stats">
          {run.noTests
            ? 'no tests matched'
            : `${run.passedCount} passed · ${run.failed} failed · ${(run.durationMs / 1000).toFixed(1)}s`}
        </span>
      </div>
      <div className="proof-command">$ {run.command}</div>
      {run.failures.length > 0 && (
        <div className="proof-failures">
          {run.failures.slice(0, 5).map((f, i) => (
            <div key={i} className="proof-failure">
              <div className="proof-failure-name">✕ {f.name}</div>
              <pre className="proof-failure-msg">{f.message.trim()}</pre>
            </div>
          ))}
          {run.failures.length > 5 && (
            <div className="proof-more">…and {run.failures.length - 5} more failures</div>
          )}
        </div>
      )}
      <button className="link-button" onClick={() => setShowRaw((v) => !v)}>
        {showRaw ? 'Hide raw runner output' : 'Show raw runner output'}
      </button>
      {showRaw && <pre className="proof-raw">{run.output || '(no output captured)'}</pre>}
    </div>
  )
}

/** Feedback box used by every "request changes" action. */
export function FeedbackActions({
  busy,
  approveLabel,
  reviseLabel,
  onApprove,
  onRevise,
  approveDisabled,
  approveDisabledReason,
  extra
}: {
  busy: boolean
  approveLabel: string
  reviseLabel: string
  onApprove: () => void
  onRevise: (feedback: string) => void
  approveDisabled?: boolean
  approveDisabledReason?: string
  extra?: React.ReactNode
}): React.JSX.Element {
  const [feedback, setFeedback] = useState('')
  const [showFeedback, setShowFeedback] = useState(false)

  return (
    <div className="actions">
      {approveDisabled && approveDisabledReason && (
        <div className="approve-blocked">⚠ {approveDisabledReason}</div>
      )}
      {showFeedback && (
        <textarea
          className="feedback-input"
          placeholder="Tell the harness what to change…"
          value={feedback}
          autoFocus
          onChange={(e) => setFeedback(e.target.value)}
        />
      )}
      <div className="actions-row">
        {!showFeedback ? (
          <>
            <button
              className="btn btn-primary"
              disabled={busy || approveDisabled}
              onClick={onApprove}
              title={approveDisabled ? approveDisabledReason : undefined}
            >
              {approveLabel}
            </button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => setShowFeedback(true)}>
              {reviseLabel}
            </button>
            {extra}
          </>
        ) : (
          <>
            <button
              className="btn btn-primary"
              disabled={busy || feedback.trim().length === 0}
              onClick={() => {
                onRevise(feedback.trim())
                setShowFeedback(false)
                setFeedback('')
              }}
            >
              Send feedback
            </button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => setShowFeedback(false)}>
              Cancel
            </button>
          </>
        )}
      </div>
    </div>
  )
}
