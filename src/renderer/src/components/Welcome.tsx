import { useEffect, useState } from 'react'
import type { HarnessInfo } from '@shared/types'
import { lastProjectDir, useStore } from '../store'

export function Welcome(): React.JSX.Element {
  const openProjectDialog = useStore((s) => s.openProjectDialog)
  const openProjectPath = useStore((s) => s.openProjectPath)
  const [harnesses, setHarnesses] = useState<HarnessInfo[] | null>(null)
  const last = lastProjectDir()

  useEffect(() => {
    void window.tdex.refreshHarnesses().then(setHarnesses)
  }, [])

  return (
    <div className="welcome">
      <div className="welcome-dragbar" />
      <div className="welcome-inner">
        <div className="welcome-logo">
          <span className="logo-t">t</span>
          <span className="logo-d">d</span>
          <span className="logo-ex">ex</span>
        </div>
        <p className="welcome-tagline">
          The test-driven agentic IDE. <span className="tag-red">Red.</span>{' '}
          <span className="tag-green">Green.</span> <span className="tag-purple">Refactor.</span>{' '}
          Approved.
        </p>

        <div className="welcome-actions">
          <button className="btn btn-primary btn-lg" onClick={() => void openProjectDialog()}>
            Open a project…
          </button>
          {last && (
            <button className="btn btn-ghost btn-lg" onClick={() => void openProjectPath(last)}>
              Reopen {last.split(/[\\/]/).pop()}
            </button>
          )}
        </div>

        <div className="welcome-harnesses">
          <h4>Detected harnesses</h4>
          {!harnesses ? (
            <p className="muted">Probing CLIs…</p>
          ) : (
            <ul>
              {harnesses.map((h) => (
                <li key={h.id} className={h.available ? 'h-ok' : 'h-missing'}>
                  <span className="h-dot" />
                  <span className="h-label">{h.label}</span>
                  <span className="h-meta">
                    {h.available ? (h.version ?? 'available') : `not found (${h.command})`}
                    {h.tier === 2 && h.available ? ' · experimental' : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="muted welcome-note">
            tdex drives the CLI each vendor ships — your existing logins, plans and terms apply
            unchanged.
          </p>
        </div>
      </div>
    </div>
  )
}
