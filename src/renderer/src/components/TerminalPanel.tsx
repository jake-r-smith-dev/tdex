import { useCallback, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { ContextMenu, type ContextMenuItem } from './common'
import { useEffect } from 'react'

interface Tab {
  key: number
  title: string
}

let nextKey = 1

export function TerminalPanel({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [tabs, setTabs] = useState<Tab[]>(() => [{ key: nextKey++, title: 'terminal' }])
  const [activeKey, setActiveKey] = useState(tabs[0].key)
  const [height, setHeight] = useState(260)
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; key: number } | null>(null)

  const addTab = (): void => {
    const tab = { key: nextKey++, title: 'terminal' }
    setTabs((t) => [...t, tab])
    setActiveKey(tab.key)
  }

  const closeTab = (key: number): void => {
    setTabs((t) => {
      const remaining = t.filter((x) => x.key !== key)
      if (remaining.length === 0) {
        onClose()
        return t // parent unmounts the whole panel; keep state consistent
      }
      if (key === activeKey) setActiveKey(remaining[remaining.length - 1].key)
      return remaining
    })
  }

  const closeOthers = (key: number): void => {
    setTabs((t) => t.filter((x) => x.key === key))
    setActiveKey(key)
  }

  const retitle = useCallback((key: number, title: string): void => {
    setTabs((t) => t.map((x) => (x.key === key ? { ...x, title } : x)))
  }, [])

  // Drag the top edge to resize, VS Code style.
  const onDragStart = (e: React.MouseEvent): void => {
    e.preventDefault()
    const startY = e.clientY
    const startHeight = height
    const onMove = (ev: MouseEvent): void => {
      const next = startHeight + (startY - ev.clientY)
      setHeight(Math.min(Math.max(next, 120), Math.round(window.innerHeight * 0.7)))
    }
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const tabMenuItems = (key: number): ContextMenuItem[] => [
    { label: 'New terminal', action: addTab },
    { type: 'separator' },
    { label: 'Close', action: () => closeTab(key) },
    { label: 'Close others', disabled: tabs.length < 2, action: () => closeOthers(key) },
    { label: 'Close all', action: onClose }
  ]

  return (
    <div className="terminal-panel" style={{ height }}>
      <div className="terminal-resizer" onMouseDown={onDragStart} />
      <div className="terminal-header">
        <span className="terminal-title">Terminal</span>
        <div className="terminal-tabs">
          {tabs.map((tab, i) => (
            <button
              key={tab.key}
              className={`terminal-tab ${tab.key === activeKey ? 'active' : ''}`}
              onClick={() => setActiveKey(tab.key)}
              onContextMenu={(e) => {
                e.preventDefault()
                setTabMenu({ x: e.clientX, y: e.clientY, key: tab.key })
              }}
            >
              {tab.title} {tabs.length > 1 ? i + 1 : ''}
              <span
                className="terminal-tab-close"
                onClick={(e) => {
                  e.stopPropagation()
                  closeTab(tab.key)
                }}
              >
                ×
              </span>
            </button>
          ))}
        </div>
        <button className="terminal-action" title="New terminal" onClick={addTab}>
          +
        </button>
        <button className="terminal-action" title="Close panel (Ctrl+`)" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="terminal-body">
        {tabs.map((tab) => (
          <XtermHost
            key={tab.key}
            visible={tab.key === activeKey}
            onShell={(shell) => retitle(tab.key, shell)}
            onExited={() => closeTab(tab.key)}
          />
        ))}
      </div>
      {tabMenu && (
        <ContextMenu
          x={tabMenu.x}
          y={tabMenu.y}
          items={tabMenuItems(tabMenu.key)}
          onClose={() => setTabMenu(null)}
        />
      )}
    </div>
  )
}

const XTERM_THEME = {
  background: '#0c1017',
  foreground: '#e6edf3',
  cursor: '#3fb950',
  cursorAccent: '#0c1017',
  selectionBackground: '#264f78',
  black: '#1c2330',
  red: '#f85149',
  green: '#3fb950',
  yellow: '#d29922',
  blue: '#58a6ff',
  magenta: '#a371f7',
  cyan: '#39c5cf',
  white: '#b1bac4',
  brightBlack: '#5c6773',
  brightRed: '#ff7b72',
  brightGreen: '#56d364',
  brightYellow: '#e3b341',
  brightBlue: '#79c0ff',
  brightMagenta: '#bc8cff',
  brightCyan: '#56d4dd',
  brightWhite: '#f0f6fc'
}

function XtermHost({
  visible,
  onShell,
  onExited
}: {
  visible: boolean
  onShell: (shell: string) => void
  onExited: () => void
}): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const callbacks = useRef({ onShell, onExited })
  callbacks.current = { onShell, onExited }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const term = new Terminal({
      theme: XTERM_THEME,
      fontFamily: "'Cascadia Code', 'JetBrains Mono', Consolas, 'SF Mono', monospace",
      fontSize: 12.5,
      cursorBlink: true,
      scrollback: 8000,
      allowProposedApi: true
    })
    termRef.current = term
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(host)
    fit.fit()

    // Clipboard keys. Plain Ctrl+C is sacred — it ALWAYS reaches the PTY as
    // an interrupt, selection or not. Copy has its own keys:
    //  - Ctrl+Shift+C / Ctrl+Insert (and Cmd+C on macOS, where interrupt is Ctrl+C)
    //  - Ctrl+Shift+V / Shift+Insert paste (plain Ctrl+V / Cmd+V paste natively)
    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type !== 'keydown') return true
      const key = ev.key.toLowerCase()
      const copyCombo =
        (ev.ctrlKey && ev.shiftKey && key === 'c') ||
        (ev.ctrlKey && !ev.shiftKey && ev.key === 'Insert') ||
        (ev.metaKey && !ev.ctrlKey && key === 'c')
      if (copyCombo) {
        if (term.hasSelection()) void navigator.clipboard.writeText(term.getSelection())
        return false
      }
      if ((ev.ctrlKey && ev.shiftKey && key === 'v') || (ev.shiftKey && ev.key === 'Insert')) {
        void navigator.clipboard.readText().then((t) => {
          if (t) term.paste(t)
        })
        return false
      }
      return true
    })

    let ptyId: number | null = null
    let disposed = false
    const cleanups: Array<() => void> = []

    void window.tdex.termCreate(term.cols, term.rows).then(({ id, shell }) => {
      if (disposed) {
        window.tdex.termDispose(id)
        return
      }
      ptyId = id
      callbacks.current.onShell(shell)

      cleanups.push(
        window.tdex.onTermData((dataId, data) => {
          if (dataId === id) term.write(data)
        }),
        window.tdex.onTermExit((exitId) => {
          if (exitId === id) {
            ptyId = null
            term.writeln('\r\n\x1b[90m[process exited — closing]\x1b[0m')
            setTimeout(() => callbacks.current.onExited(), 800)
          }
        })
      )

      term.onData((data) => {
        if (ptyId !== null) window.tdex.termInput(ptyId, data)
      })
      term.onResize(({ cols, rows }) => {
        if (ptyId !== null) window.tdex.termResize(ptyId, cols, rows)
      })
    })

    const observer = new ResizeObserver(() => {
      if (host.clientHeight > 0 && host.clientWidth > 0) fit.fit()
    })
    observer.observe(host)

    return () => {
      disposed = true
      observer.disconnect()
      cleanups.forEach((c) => c())
      if (ptyId !== null) window.tdex.termDispose(ptyId)
      term.dispose()
      termRef.current = null
    }
  }, [])

  const menuItems = (): ContextMenuItem[] => {
    const term = termRef.current
    return [
      {
        label: 'Copy',
        disabled: !term?.hasSelection(),
        action: () => {
          if (term?.hasSelection()) void navigator.clipboard.writeText(term.getSelection())
        }
      },
      {
        label: 'Paste',
        action: () => {
          void navigator.clipboard.readText().then((t) => {
            const t2 = termRef.current
            if (t && t2) {
              t2.paste(t)
              t2.focus()
            }
          })
        }
      },
      { type: 'separator' },
      { label: 'Select all', action: () => term?.selectAll() },
      {
        label: 'Clear',
        action: () => {
          term?.clear()
          term?.focus()
        }
      }
    ]
  }

  // Becoming visible changes the host from 0×0 to real size, which the
  // ResizeObserver picks up and refits automatically.
  return (
    <>
      <div
        ref={hostRef}
        className="xterm-host"
        style={{ display: visible ? 'block' : 'none' }}
        onContextMenu={(e) => {
          e.preventDefault()
          setMenu({ x: e.clientX, y: e.clientY })
        }}
      />
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems()} onClose={() => setMenu(null)} />}
    </>
  )
}
