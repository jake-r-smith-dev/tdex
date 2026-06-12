import { BrowserWindow, dialog, ipcMain } from 'electron'
import { promises as fs } from 'fs'
import { IPC, type StartFeaturePayload, type TddCommand, type TddCommandPayload } from '../shared/ipc'
import type { ActivityEntry, ProjectInfo } from '../shared/types'
import { createHarness, listHarnesses } from './harness/registry'
import {
  buildFileTree,
  createProjectPath,
  deleteProjectPath,
  pasteProjectPath,
  projectName,
  readProjectFile,
  renameProjectPath,
  revealProjectPath,
  writeProjectFile
} from './project'
import { PreviewShotter } from './screenshot'
import { detectRunners } from './testrunner/detect'
import { createRunner } from './testrunner/runner'
import { TddOrchestrator } from './tdd/orchestrator'
import { WorkspaceSnapshotter } from './workspace/snapshot'

interface Session {
  dir: string
  orch: TddOrchestrator | null
  shotter: PreviewShotter | null
}

const session: Session = { dir: '', orch: null, shotter: null }

/** Phases where the user must act — worth a taskbar flash when unfocused. */
const ATTENTION_PHASES = new Set([
  'baseline-review',
  'plan-review',
  'red-review',
  'green-review',
  'refactor-decision',
  'refactor-review',
  'complete',
  'error'
])

export function currentProjectDir(): string {
  return session.dir
}

/** Tears down the capture window and any dev server tdex started. */
export function disposeUiShots(): void {
  session.shotter?.dispose()
  session.shotter = null
}

function sendSnapshot(win: BrowserWindow | null): void {
  if (win && !win.isDestroyed() && session.orch) {
    win.webContents.send(IPC.tddSnapshot, session.orch.getSnapshot())
  }
}

async function openProject(dir: string): Promise<ProjectInfo> {
  session.dir = dir
  session.orch = null
  disposeUiShots()
  const [runners, harnesses] = await Promise.all([detectRunners(dir), listHarnesses()])
  return { dir, name: projectName(dir), runners, harnesses }
}

export function registerIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle(IPC.openProjectDialog, async () => {
    const win = getWindow()
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      title: 'Open a project in tdex',
      properties: ['openDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return openProject(result.filePaths[0])
  })

  ipcMain.handle(IPC.openProjectPath, async (_e, dir: string) => {
    try {
      const stat = await fs.stat(dir)
      if (!stat.isDirectory()) return null
    } catch {
      return null
    }
    return openProject(dir)
  })

  ipcMain.handle(IPC.refreshHarnesses, () => listHarnesses(true))

  ipcMain.handle(IPC.fileTree, () => (session.dir ? buildFileTree(session.dir) : []))

  ipcMain.handle(IPC.readFile, (_e, relPath: string) =>
    session.dir ? readProjectFile(session.dir, relPath) : null
  )

  ipcMain.handle(IPC.writeFile, (_e, relPath: string, content: string) =>
    session.dir ? writeProjectFile(session.dir, relPath, content) : false
  )

  const noProject = { ok: false, error: 'No project is open.' }

  ipcMain.handle(IPC.createPath, (_e, relPath: string, kind: 'file' | 'dir') =>
    session.dir ? createProjectPath(session.dir, relPath, kind) : noProject
  )

  ipcMain.handle(IPC.renamePath, (_e, from: string, to: string) =>
    session.dir ? renameProjectPath(session.dir, from, to) : noProject
  )

  ipcMain.handle(IPC.deletePath, (_e, relPath: string) =>
    session.dir ? deleteProjectPath(session.dir, relPath) : noProject
  )

  ipcMain.handle(IPC.pastePath, (_e, source: string, targetDir: string, move: boolean) =>
    session.dir ? pasteProjectPath(session.dir, source, targetDir, move) : noProject
  )

  ipcMain.handle(IPC.revealPath, (_e, relPath: string) =>
    session.dir ? revealProjectPath(session.dir, relPath) : undefined
  )

  ipcMain.handle(IPC.tddStart, async (_e, payload: StartFeaturePayload) => {
    if (!session.dir) throw new Error('Open a project first.')

    // The sink forwards harness/runner chatter into the orchestrator's
    // activity feed; the orchestrator may not exist yet while constructing.
    const sink = (entry: ActivityEntry): void => {
      session.orch?.pushActivity(entry)
    }

    const harness = await createHarness(
      payload.harnessId,
      session.dir,
      sink,
      payload.model,
      payload.effort
    )
    const runner = createRunner(payload.runnerId, session.dir, sink)
    const workspace = new WorkspaceSnapshotter(session.dir)
    disposeUiShots()
    const shotter = payload.uiShots
      ? new PreviewShotter(session.dir, (text) =>
          sink({ ts: Date.now(), source: 'tdex', kind: 'info', text })
        )
      : null
    session.shotter = shotter
    // Nudge the taskbar/dock when a review gate appears while tdex is in the
    // background — long harness runs mean the user has usually tabbed away.
    let prevPhase: string | undefined
    session.orch = new TddOrchestrator(
      harness,
      runner,
      workspace,
      (snap) => {
        const win = getWindow()
        if (!win || win.isDestroyed()) return
        win.webContents.send(IPC.tddSnapshot, snap)
        if (snap.phase !== prevPhase && ATTENTION_PHASES.has(snap.phase) && !win.isFocused()) {
          win.flashFrame(true)
        }
        prevPhase = snap.phase
      },
      shotter,
      {
        parallel: payload.parallel === true,
        vibe: payload.vibe === true,
        kind: payload.kind === 'refactor' ? 'refactor' : 'feature',
        skipPlanReview: payload.skipPlanReview === true
      }
    )

    await session.orch.startFeature(payload.feature)
  })

  ipcMain.handle(IPC.tddCommand, async (_e, cmd: TddCommand, payload?: TddCommandPayload) => {
    const orch = session.orch
    if (!orch) throw new Error('No TDD session is running.')

    switch (cmd) {
      case 'set-model-config':
        return orch.setModelConfig({ model: payload?.model, effort: payload?.effort })
      case 'set-ui-shots':
        return orch.setUiShots(payload?.enabled ?? true)
      case 'set-parallel':
        return orch.setParallel(payload?.enabled ?? false)
      case 'set-vibe':
        return orch.setVibe(payload?.enabled ?? false)
      case 'accept-baseline':
        return orch.acceptBaseline()
      case 'retry-baseline':
        return orch.retryBaseline()
      case 'approve-plan':
        return orch.approvePlan()
      case 'reject-plan':
        return orch.rejectPlan(payload?.feedback)
      case 'approve-red':
        return orch.approveRed()
      case 'revise-red':
        return orch.reviseRed(payload?.feedback ?? '')
      case 'rerun-red':
        return orch.rerunRed()
      case 'skip-step':
        return orch.skipStep()
      case 'approve-green':
        return orch.approveGreen()
      case 'revise-green':
        return orch.reviseGreen(payload?.feedback ?? '')
      case 'refactor-decision':
        return orch.decideRefactor(payload?.decision ?? 'continue', payload?.notes)
      case 'approve-refactor':
        return orch.approveRefactor()
      case 'revise-refactor':
        return orch.reviseRefactor(payload?.feedback ?? '')
      case 'abort':
        orch.abort()
        sendSnapshot(getWindow())
        return
      default:
        throw new Error(`Unknown TDD command: ${cmd as string}`)
    }
  })
}
