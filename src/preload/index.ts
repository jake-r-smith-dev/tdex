import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type StartFeaturePayload, type TddCommand, type TddCommandPayload, type TdexApi } from '../shared/ipc'
import type { TddSnapshot } from '../shared/types'

const api: TdexApi = {
  platform: process.platform,
  openProjectDialog: () => ipcRenderer.invoke(IPC.openProjectDialog),
  openProjectPath: (dir: string) => ipcRenderer.invoke(IPC.openProjectPath, dir),
  refreshHarnesses: () => ipcRenderer.invoke(IPC.refreshHarnesses),
  getFileTree: () => ipcRenderer.invoke(IPC.fileTree),
  readFile: (path: string) => ipcRenderer.invoke(IPC.readFile, path),
  writeFile: (path: string, content: string) => ipcRenderer.invoke(IPC.writeFile, path, content),
  createPath: (relPath: string, kind: 'file' | 'dir') =>
    ipcRenderer.invoke(IPC.createPath, relPath, kind),
  renamePath: (from: string, to: string) => ipcRenderer.invoke(IPC.renamePath, from, to),
  deletePath: (relPath: string) => ipcRenderer.invoke(IPC.deletePath, relPath),
  pastePath: (source: string, targetDir: string, move: boolean) =>
    ipcRenderer.invoke(IPC.pastePath, source, targetDir, move),
  revealPath: (relPath: string) => ipcRenderer.invoke(IPC.revealPath, relPath),
  startFeature: (payload: StartFeaturePayload) => ipcRenderer.invoke(IPC.tddStart, payload),
  tddCommand: (cmd: TddCommand, payload?: TddCommandPayload) =>
    ipcRenderer.invoke(IPC.tddCommand, cmd, payload),
  onSnapshot: (cb: (snap: TddSnapshot) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, snap: TddSnapshot): void => cb(snap)
    ipcRenderer.on(IPC.tddSnapshot, listener)
    return () => {
      ipcRenderer.removeListener(IPC.tddSnapshot, listener)
    }
  },
  termCreate: (cols: number, rows: number) => ipcRenderer.invoke(IPC.termCreate, cols, rows),
  termInput: (id: number, data: string) => {
    ipcRenderer.send(IPC.termInput, id, data)
  },
  termResize: (id: number, cols: number, rows: number) => {
    ipcRenderer.send(IPC.termResize, id, cols, rows)
  },
  termDispose: (id: number) => {
    ipcRenderer.send(IPC.termDispose, id)
  },
  onTermData: (cb: (id: number, data: string) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, id: number, data: string): void => cb(id, data)
    ipcRenderer.on(IPC.termData, listener)
    return () => {
      ipcRenderer.removeListener(IPC.termData, listener)
    }
  },
  onTermExit: (cb: (id: number, exitCode: number) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, id: number, exitCode: number): void =>
      cb(id, exitCode)
    ipcRenderer.on(IPC.termExit, listener)
    return () => {
      ipcRenderer.removeListener(IPC.termExit, listener)
    }
  }
}

contextBridge.exposeInMainWorld('tdex', api)
