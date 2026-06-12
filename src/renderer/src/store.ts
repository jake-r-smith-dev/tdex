import { create } from 'zustand'
import type { ProjectInfo, TddSnapshot, TreeNode } from '@shared/types'

export interface OpenFile {
  path: string
  content: string
  dirty: boolean
  binary: boolean
}

interface TdexState {
  project: ProjectInfo | null
  tree: TreeNode[]
  snapshot: TddSnapshot | null
  openFiles: OpenFile[]
  activePath: string | null
  toast: string | null

  setSnapshot(snap: TddSnapshot): void
  setToast(msg: string | null): void
  clearSession(): void
  openProjectDialog(): Promise<void>
  openProjectPath(dir: string): Promise<boolean>
  refreshTree(): Promise<void>
  refreshHarnesses(): Promise<void>
  openFile(path: string): Promise<void>
  closeFile(path: string): void
  closeFiles(paths: string[]): void
  setActive(path: string): void
  editFile(path: string, content: string): void
  saveFile(path: string): Promise<void>
  /** Explorer operations; errors surface as toasts. */
  createEntry(path: string, kind: 'file' | 'dir'): Promise<string | null>
  renameEntry(from: string, to: string): Promise<boolean>
  deleteEntry(path: string): Promise<void>
  pasteEntry(source: string, targetDir: string, move: boolean): Promise<boolean>
}

const LAST_PROJECT_KEY = 'tdex:last-project'

export const useStore = create<TdexState>((set, get) => ({
  project: null,
  tree: [],
  snapshot: null,
  openFiles: [],
  activePath: null,
  toast: null,

  setSnapshot(snapshot) {
    set({ snapshot })
    // Review phases change files on disk — refresh any open editors lazily.
    if (!snapshot.busy) void get().refreshTree()
  },

  clearSession() {
    set({ snapshot: null })
  },

  setToast(toast) {
    set({ toast })
    if (toast) {
      setTimeout(() => {
        if (get().toast === toast) set({ toast: null })
      }, 6000)
    }
  },

  async openProjectDialog() {
    const project = await window.tdex.openProjectDialog()
    if (project) {
      localStorage.setItem(LAST_PROJECT_KEY, project.dir)
      set({ project, openFiles: [], activePath: null, snapshot: null })
      await get().refreshTree()
    }
  },

  async openProjectPath(dir: string) {
    const project = await window.tdex.openProjectPath(dir)
    if (project) {
      localStorage.setItem(LAST_PROJECT_KEY, project.dir)
      set({ project, openFiles: [], activePath: null, snapshot: null })
      await get().refreshTree()
      return true
    }
    return false
  },

  async refreshTree() {
    if (!get().project) return
    const tree = await window.tdex.getFileTree()
    set({ tree })
  },

  async refreshHarnesses() {
    const project = get().project
    if (!project) return
    const harnesses = await window.tdex.refreshHarnesses()
    set({ project: { ...project, harnesses } })
  },

  async openFile(path: string) {
    const existing = get().openFiles.find((f) => f.path === path)
    if (existing) {
      set({ activePath: path })
      return
    }
    const payload = await window.tdex.readFile(path)
    if (!payload) return
    set((s) => ({
      openFiles: [...s.openFiles, { path, content: payload.content, dirty: false, binary: payload.binary }],
      activePath: path
    }))
  },

  closeFile(path: string) {
    get().closeFiles([path])
  },

  closeFiles(paths: string[]) {
    set((s) => {
      const closing = new Set(paths)
      const openFiles = s.openFiles.filter((f) => !closing.has(f.path))
      const activePath =
        s.activePath && closing.has(s.activePath)
          ? (openFiles[openFiles.length - 1]?.path ?? null)
          : s.activePath
      return { openFiles, activePath }
    })
  },

  setActive(path: string) {
    set({ activePath: path })
  },

  editFile(path: string, content: string) {
    set((s) => ({
      openFiles: s.openFiles.map((f) => (f.path === path ? { ...f, content, dirty: true } : f))
    }))
  },

  async saveFile(path: string) {
    const file = get().openFiles.find((f) => f.path === path)
    if (!file || !file.dirty) return
    const ok = await window.tdex.writeFile(path, file.content)
    if (ok) {
      set((s) => ({
        openFiles: s.openFiles.map((f) => (f.path === path ? { ...f, dirty: false } : f))
      }))
    }
  },

  async createEntry(path: string, kind: 'file' | 'dir') {
    const result = await window.tdex.createPath(path, kind)
    if (!result.ok) {
      get().setToast(result.error ?? 'Could not create the entry.')
      return null
    }
    await get().refreshTree()
    if (kind === 'file' && result.path) await get().openFile(result.path)
    return result.path ?? null
  },

  async renameEntry(from: string, to: string) {
    const result = await window.tdex.renamePath(from, to)
    if (!result.ok || !result.path) {
      get().setToast(result.error ?? 'Could not rename the entry.')
      return false
    }
    const newPath = result.path
    // Re-point open editors at the renamed file (or files under the renamed folder).
    const rebase = (p: string): string =>
      p === from ? newPath : p.startsWith(from + '/') ? newPath + p.slice(from.length) : p
    set((s) => ({
      openFiles: s.openFiles.map((f) => (rebase(f.path) === f.path ? f : { ...f, path: rebase(f.path) })),
      activePath: s.activePath ? rebase(s.activePath) : s.activePath
    }))
    await get().refreshTree()
    return true
  },

  async deleteEntry(path: string) {
    const result = await window.tdex.deletePath(path)
    if (!result.ok) {
      get().setToast(result.error ?? 'Could not delete the entry.')
      return
    }
    const doomed = get()
      .openFiles.filter((f) => f.path === path || f.path.startsWith(path + '/'))
      .map((f) => f.path)
    if (doomed.length > 0) get().closeFiles(doomed)
    await get().refreshTree()
  },

  async pasteEntry(source: string, targetDir: string, move: boolean) {
    const result = await window.tdex.pastePath(source, targetDir, move)
    if (!result.ok) {
      get().setToast(result.error ?? 'Could not paste here.')
      return false
    }
    if (move && result.path && result.path !== source) {
      const newPath = result.path
      const rebase = (p: string): string =>
        p === source ? newPath : p.startsWith(source + '/') ? newPath + p.slice(source.length) : p
      set((s) => ({
        openFiles: s.openFiles.map((f) =>
          rebase(f.path) === f.path ? f : { ...f, path: rebase(f.path) }
        ),
        activePath: s.activePath ? rebase(s.activePath) : s.activePath
      }))
    }
    await get().refreshTree()
    return true
  }
}))

export function lastProjectDir(): string | null {
  return localStorage.getItem(LAST_PROJECT_KEY)
}
