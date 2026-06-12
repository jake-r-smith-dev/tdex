import { useEffect, useState } from 'react'
import { useStore } from './store'
import { EditorPane } from './components/EditorPane'
import { FileTree } from './components/FileTree'
import { TddPanel } from './components/TddPanel'
import { TerminalPanel } from './components/TerminalPanel'
import { Welcome } from './components/Welcome'

const PANE_LIMITS = {
  left: { min: 150, max: () => Math.round(window.innerWidth * 0.4), fallback: 230 },
  right: { min: 320, max: () => Math.round(window.innerWidth * 0.6), fallback: 500 }
} as const

function loadPaneWidth(side: 'left' | 'right'): number {
  const limits = PANE_LIMITS[side]
  const stored = Number(localStorage.getItem(`tdex:pane-${side}`))
  if (!Number.isFinite(stored) || stored <= 0) return limits.fallback
  return Math.min(Math.max(stored, limits.min), limits.max())
}

export function App(): React.JSX.Element {
  const project = useStore((s) => s.project)
  const snapshot = useStore((s) => s.snapshot)
  const toast = useStore((s) => s.toast)
  const openProjectDialog = useStore((s) => s.openProjectDialog)
  const [termOpen, setTermOpen] = useState(false)
  const [leftWidth, setLeftWidth] = useState(() => loadPaneWidth('left'))
  const [rightWidth, setRightWidth] = useState(() => loadPaneWidth('right'))
  const [explorerOpen, setExplorerOpen] = useState(
    () => localStorage.getItem('tdex:explorer-open') !== 'false'
  )
  const [agentMode, setAgentMode] = useState(
    () => localStorage.getItem('tdex:agent-mode') === 'true'
  )

  useEffect(() => {
    localStorage.setItem('tdex:pane-left', String(leftWidth))
    localStorage.setItem('tdex:pane-right', String(rightWidth))
    localStorage.setItem('tdex:explorer-open', String(explorerOpen))
    localStorage.setItem('tdex:agent-mode', String(agentMode))
  }, [leftWidth, rightWidth, explorerOpen, agentMode])

  const startPaneDrag =
    (side: 'left' | 'right') =>
    (e: React.MouseEvent): void => {
      e.preventDefault()
      const startX = e.clientX
      const startWidth = side === 'left' ? leftWidth : rightWidth
      const limits = PANE_LIMITS[side]
      const set = side === 'left' ? setLeftWidth : setRightWidth
      document.body.classList.add('resizing-ew')

      const onMove = (ev: MouseEvent): void => {
        // Dragging the right pane's handle leftwards makes it wider.
        const delta = side === 'left' ? ev.clientX - startX : startX - ev.clientX
        set(Math.min(Math.max(startWidth + delta, limits.min), limits.max()))
      }
      const onUp = (): void => {
        document.body.classList.remove('resizing-ew')
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    }

  // VS Code-style shortcuts: Ctrl+` terminal, Ctrl/Cmd+B explorer,
  // Ctrl/Cmd+Shift+A toggles TDD Agent Mode (the cycle takes the full window).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey && e.key === '`') {
        e.preventDefault()
        setTermOpen((v) => !v)
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        setAgentMode((v) => !v)
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        setExplorerOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!project) return <Welcome />

  return (
    <div className="app">
      <header className="titlebar">
        <span className="titlebar-brand">
          <span className="logo-t">t</span>
          <span className="logo-d">d</span>
          <span className="logo-ex">ex</span>
        </span>
        <button className="titlebar-project" onClick={() => void openProjectDialog()} title={project.dir}>
          {project.name} ▾
        </button>
        <div className="titlebar-spacer" />
        <button
          className={`titlebar-button ${agentMode ? 'active' : ''}`}
          title="TDD Agent Mode — the cycle takes the full window (Ctrl+Shift+A)"
          onClick={() => setAgentMode((v) => !v)}
        >
          ⛶
        </button>
        {!agentMode && (
          <button
            className={`titlebar-button ${explorerOpen ? 'active' : ''}`}
            title="Toggle file explorer (Ctrl+B)"
            onClick={() => setExplorerOpen((v) => !v)}
          >
            ◧
          </button>
        )}
        <button
          className={`titlebar-button ${termOpen ? 'active' : ''}`}
          title="Toggle terminal (Ctrl+`)"
          onClick={() => setTermOpen((v) => !v)}
        >
          &gt;_
        </button>
        {snapshot?.harnessLabel && (
          <span className="titlebar-chip">🤖 {snapshot.harnessLabel}</span>
        )}
        {snapshot?.effort && <span className="titlebar-chip">⚡ {snapshot.effort}</span>}
        {snapshot?.runnerId && <span className="titlebar-chip">🧪 {snapshot.runnerId}</span>}
      </header>

      {agentMode ? (
        <div className="workbench workbench-agent">
          <TddPanel />
          {termOpen && <TerminalPanel onClose={() => setTermOpen(false)} />}
        </div>
      ) : (
        <div
          className="workbench"
          style={{
            gridTemplateColumns: `${explorerOpen ? `${leftWidth}px 5px ` : ''}minmax(280px, 1fr) 5px ${rightWidth}px`
          }}
        >
          {explorerOpen && <FileTree />}
          {explorerOpen && <div className="pane-resizer" onMouseDown={startPaneDrag('left')} />}
          <div className="center-col">
            <EditorPane />
            {termOpen && <TerminalPanel onClose={() => setTermOpen(false)} />}
          </div>
          <div className="pane-resizer" onMouseDown={startPaneDrag('right')} />
          <TddPanel />
        </div>
      )}

      <footer className="statusbar">
        <span>{project.dir}</span>
        <div className="statusbar-spacer" />
        {snapshot && (
          <span className="statusbar-phase">
            {snapshot.busy && <span className="pulse-dot" />}
            {snapshot.busyMessage ?? snapshot.phase}
            {snapshot.plan ? ` · step ${Math.min(snapshot.currentIndex + 1, snapshot.cycles.length)}/${snapshot.cycles.length}` : ''}
          </span>
        )}
      </footer>

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
