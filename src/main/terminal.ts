import { ipcMain, type BrowserWindow } from 'electron'
import * as pty from '@lydell/node-pty'
import { homedir } from 'os'
import { IPC } from '../shared/ipc'

interface ShellChoice {
  command: string
  args: string[]
  label: string
}

function pickShell(): ShellChoice {
  if (process.platform === 'win32') {
    return { command: 'powershell.exe', args: ['-NoLogo'], label: 'powershell' }
  }
  const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
  return { command: shell, args: ['-l'], label: shell.split('/').pop() ?? 'shell' }
}

const terminals = new Map<number, pty.IPty>()
let nextId = 1

export function registerTerminalIpc(
  getWindow: () => BrowserWindow | null,
  getCwd: () => string
): void {
  ipcMain.handle(IPC.termCreate, (_e, cols: number, rows: number) => {
    const shell = pickShell()
    const id = nextId++
    const proc = pty.spawn(shell.command, shell.args, {
      name: 'xterm-256color',
      cols: Math.max(2, cols || 80),
      rows: Math.max(1, rows || 24),
      cwd: getCwd() || homedir(),
      env: process.env as Record<string, string>
    })

    proc.onData((data) => {
      const win = getWindow()
      if (win && !win.isDestroyed()) win.webContents.send(IPC.termData, id, data)
    })
    proc.onExit(({ exitCode }) => {
      terminals.delete(id)
      const win = getWindow()
      if (win && !win.isDestroyed()) win.webContents.send(IPC.termExit, id, exitCode)
    })

    terminals.set(id, proc)
    return { id, shell: shell.label }
  })

  ipcMain.on(IPC.termInput, (_e, id: number, data: string) => {
    terminals.get(id)?.write(data)
  })

  ipcMain.on(IPC.termResize, (_e, id: number, cols: number, rows: number) => {
    if (cols >= 2 && rows >= 1) terminals.get(id)?.resize(cols, rows)
  })

  ipcMain.on(IPC.termDispose, (_e, id: number) => {
    terminals.get(id)?.kill()
    terminals.delete(id)
  })
}

export function disposeAllTerminals(): void {
  for (const proc of terminals.values()) {
    try {
      proc.kill()
    } catch {
      /* already dead */
    }
  }
  terminals.clear()
}
