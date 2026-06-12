import { spawn } from 'child_process'
import type { ChildProcess } from 'child_process'

/**
 * Kills a child process and its descendants. On Windows `child.kill()` only
 * kills the shim (npx/cmd), leaving the real runner alive — taskkill /T
 * takes the whole tree down.
 */
export function killTree(child: ChildProcess | null): void {
  if (!child || child.killed || child.exitCode !== null || typeof child.pid !== 'number') return
  if (process.platform === 'win32') {
    try {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
    } catch {
      child.kill()
    }
  } else {
    try {
      child.kill('SIGTERM')
      const pid = child.pid
      setTimeout(() => {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {
          /* already gone */
        }
      }, 3000).unref()
    } catch {
      /* already gone */
    }
  }
}
