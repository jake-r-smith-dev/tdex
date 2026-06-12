import { useLayoutEffect, useRef, useState } from 'react'

export interface MenuEntry {
  /** Omit label to render a separator. */
  label?: string
  shortcut?: string
  disabled?: boolean
  danger?: boolean
  onClick?: () => void
}

interface ContextMenuProps {
  x: number
  y: number
  entries: MenuEntry[]
  onClose: () => void
}

/** A VS Code-style context menu, clamped to the viewport. The parent owns
 *  open-state; clicking anywhere outside (or Esc) closes it. */
export function ContextMenu({ x, y, entries, onClose }: ContextMenuProps): React.JSX.Element {
  const menuRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })

  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el) return
    const { innerWidth, innerHeight } = window
    const rect = el.getBoundingClientRect()
    setPos({
      x: Math.min(x, Math.max(0, innerWidth - rect.width - 4)),
      y: Math.min(y, Math.max(0, innerHeight - rect.height - 4))
    })
  }, [x, y])

  return (
    <div
      className="context-menu-overlay"
      onMouseDown={onClose}
      onContextMenu={(e) => {
        e.preventDefault()
        onClose()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
      }}
    >
      <div
        ref={menuRef}
        className="context-menu"
        style={{ left: pos.x, top: pos.y }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {entries.map((entry, i) =>
          entry.label === undefined ? (
            <div key={i} className="context-menu-separator" />
          ) : (
            <button
              key={i}
              className={`context-menu-item ${entry.danger ? 'danger' : ''}`}
              disabled={entry.disabled}
              autoFocus={i === entries.findIndex((m) => m.label !== undefined && !m.disabled)}
              onClick={() => {
                onClose()
                entry.onClick?.()
              }}
            >
              <span className="context-menu-label">{entry.label}</span>
              {entry.shortcut && <span className="context-menu-shortcut">{entry.shortcut}</span>}
            </button>
          )
        )}
      </div>
    </div>
  )
}
