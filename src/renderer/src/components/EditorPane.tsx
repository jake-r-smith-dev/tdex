import { useState } from 'react'
import { useStore } from '../store'
import { ContextMenu, type ContextMenuItem } from './common'
import { MonacoView } from './Monaco'

export function EditorPane(): React.JSX.Element {
  const openFiles = useStore((s) => s.openFiles)
  const activePath = useStore((s) => s.activePath)
  const setActive = useStore((s) => s.setActive)
  const closeFile = useStore((s) => s.closeFile)
  const closeFiles = useStore((s) => s.closeFiles)
  const editFile = useStore((s) => s.editFile)
  const saveFile = useStore((s) => s.saveFile)
  const [menu, setMenu] = useState<{ x: number; y: number; path: string } | null>(null)

  const active = openFiles.find((f) => f.path === activePath)

  const tabMenuItems = (path: string): ContextMenuItem[] => {
    const paths = openFiles.map((f) => f.path)
    const others = paths.filter((p) => p !== path)
    const right = paths.slice(paths.indexOf(path) + 1)
    const saved = openFiles.filter((f) => !f.dirty).map((f) => f.path)
    return [
      { label: 'Close', action: () => closeFile(path) },
      { label: 'Close Others', disabled: others.length === 0, action: () => closeFiles(others) },
      { label: 'Close to the Right', disabled: right.length === 0, action: () => closeFiles(right) },
      { label: 'Close Saved', disabled: saved.length === 0, action: () => closeFiles(saved) },
      { type: 'separator' },
      { label: 'Close All', action: () => closeFiles(paths) }
    ]
  }

  return (
    <div className="editor-pane">
      <div className="editor-tabs">
        {openFiles.map((f) => (
          <div
            key={f.path}
            className={`editor-tab ${f.path === activePath ? 'active' : ''}`}
            onClick={() => setActive(f.path)}
            onContextMenu={(e) => {
              e.preventDefault()
              setMenu({ x: e.clientX, y: e.clientY, path: f.path })
            }}
            onMouseDown={(e) => {
              // Middle-click closes the tab, VS Code style.
              if (e.button === 1) {
                e.preventDefault()
                closeFile(f.path)
              }
            }}
          >
            <span>{f.path.split('/').pop()}</span>
            {f.dirty && <span className="dirty-dot" title="Unsaved changes (Ctrl+S to save)" />}
            <button
              className="tab-close"
              onClick={(e) => {
                e.stopPropagation()
                closeFile(f.path)
              }}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      {menu && (
        <ContextMenu x={menu.x} y={menu.y} items={tabMenuItems(menu.path)} onClose={() => setMenu(null)} />
      )}
      <div className="editor-body">
        {active ? (
          active.binary ? (
            <div className="editor-empty">Binary file — not displayed.</div>
          ) : (
            <MonacoView
              path={active.path}
              value={active.content}
              onChange={(v) => editFile(active.path, v)}
              onSave={() => void saveFile(active.path)}
            />
          )
        ) : (
          <div className="editor-empty">
            <div className="editor-empty-logo">
              <span className="logo-t">t</span>
              <span className="logo-d">d</span>
              <span className="logo-ex">ex</span>
            </div>
            <p>Select a file, or start a TDD cycle on the right.</p>
            <p className="muted">red → green → refactor, with proof at every step.</p>
          </div>
        )}
      </div>
    </div>
  )
}
