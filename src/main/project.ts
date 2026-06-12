import { promises as fs } from 'fs'
import { basename, dirname, extname, join, resolve, sep } from 'path'
import type { FileOpResult, FilePayload, TreeNode } from '../shared/types'

const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  '.cache',
  '.turbo',
  '.idea',
  'release',
  '.tdex'
])

const MAX_TREE_DEPTH = 10
const MAX_READ_BYTES = 1024 * 1024

export async function buildFileTree(root: string, dir = root, depth = 0): Promise<TreeNode[]> {
  if (depth > MAX_TREE_DEPTH) return []
  let dirents
  try {
    dirents = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }

  const nodes: TreeNode[] = []
  for (const d of dirents) {
    if (d.name.startsWith('.') && d.name !== '.env.example') continue
    const full = join(dir, d.name)
    const rel = full.slice(root.length + 1).split(sep).join('/')
    if (d.isDirectory()) {
      if (IGNORE_DIRS.has(d.name)) continue
      nodes.push({
        name: d.name,
        path: rel,
        type: 'dir',
        children: await buildFileTree(root, full, depth + 1)
      })
    } else if (d.isFile()) {
      nodes.push({ name: d.name, path: rel, type: 'file' })
    }
  }
  nodes.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1))
  return nodes
}

/** Resolves a relative path inside the project, refusing traversal outside it. */
export function safeJoin(root: string, relPath: string): string {
  const full = resolve(root, relPath)
  const normalRoot = resolve(root)
  if (full !== normalRoot && !full.startsWith(normalRoot + sep)) {
    throw new Error(`Path escapes the project root: ${relPath}`)
  }
  return full
}

export async function readProjectFile(root: string, relPath: string): Promise<FilePayload | null> {
  try {
    const full = safeJoin(root, relPath)
    const buf = await fs.readFile(full)
    const binary = buf.subarray(0, 8192).includes(0)
    const truncated = buf.length > MAX_READ_BYTES
    return {
      path: relPath,
      content: binary ? '' : buf.subarray(0, MAX_READ_BYTES).toString('utf8'),
      truncated,
      binary
    }
  } catch {
    return null
  }
}

export async function writeProjectFile(root: string, relPath: string, content: string): Promise<boolean> {
  const full = safeJoin(root, relPath)
  await fs.writeFile(full, content, 'utf8')
  return true
}

export function projectName(dir: string): string {
  return basename(dir)
}

/* ---------- explorer file operations ---------- */

function toRel(root: string, full: string): string {
  return full.slice(resolve(root).length + 1).split(sep).join('/')
}

function opError(e: unknown): FileOpResult {
  return { ok: false, error: e instanceof Error ? e.message : String(e) }
}

async function exists(full: string): Promise<boolean> {
  try {
    await fs.access(full)
    return true
  } catch {
    return false
  }
}

export async function createProjectPath(
  root: string,
  relPath: string,
  kind: 'file' | 'dir'
): Promise<FileOpResult> {
  try {
    const full = safeJoin(root, relPath)
    if (await exists(full)) return { ok: false, error: `"${relPath}" already exists.` }
    if (kind === 'dir') {
      await fs.mkdir(full, { recursive: true })
    } else {
      await fs.mkdir(dirname(full), { recursive: true })
      await fs.writeFile(full, '', { flag: 'wx' })
    }
    return { ok: true, path: toRel(root, full) }
  } catch (e) {
    return opError(e)
  }
}

export async function renameProjectPath(
  root: string,
  from: string,
  to: string
): Promise<FileOpResult> {
  try {
    const fullFrom = safeJoin(root, from)
    const fullTo = safeJoin(root, to)
    if (fullFrom === fullTo) return { ok: true, path: to }
    if (await exists(fullTo)) return { ok: false, error: `"${to}" already exists.` }
    await fs.rename(fullFrom, fullTo)
    return { ok: true, path: toRel(root, fullTo) }
  } catch (e) {
    return opError(e)
  }
}

export async function deleteProjectPath(root: string, relPath: string): Promise<FileOpResult> {
  try {
    const full = safeJoin(root, relPath)
    if (full === resolve(root)) return { ok: false, error: 'Cannot delete the project root.' }
    // Lazy import keeps this module testable outside an Electron runtime.
    const { shell } = await import('electron')
    await shell.trashItem(full)
    return { ok: true }
  } catch (e) {
    return opError(e)
  }
}

/** Finds "name copy", "name copy 2", … the way VS Code resolves paste collisions. */
async function availableName(targetDir: string, name: string, isDir: boolean): Promise<string> {
  if (!(await exists(join(targetDir, name)))) return name
  const ext = isDir ? '' : extname(name)
  const stem = name.slice(0, name.length - ext.length)
  for (let i = 1; ; i++) {
    const candidate = i === 1 ? `${stem} copy${ext}` : `${stem} copy ${i}${ext}`
    if (!(await exists(join(targetDir, candidate)))) return candidate
  }
}

export async function pasteProjectPath(
  root: string,
  source: string,
  targetDir: string,
  move: boolean
): Promise<FileOpResult> {
  try {
    const fullSource = safeJoin(root, source)
    const fullTargetDir = targetDir ? safeJoin(root, targetDir) : resolve(root)
    if (
      fullTargetDir === fullSource ||
      fullTargetDir.startsWith(fullSource + sep)
    ) {
      return { ok: false, error: 'Cannot paste a folder into itself.' }
    }
    // Moving into the folder it already lives in is a no-op, not a duplicate.
    if (move && dirname(fullSource) === fullTargetDir) return { ok: true, path: source }
    const stat = await fs.stat(fullSource)
    const name = await availableName(fullTargetDir, basename(fullSource), stat.isDirectory())
    const fullDest = join(fullTargetDir, name)
    if (move) {
      if (fullDest === fullSource) return { ok: true, path: source }
      await fs.rename(fullSource, fullDest)
    } else {
      await fs.cp(fullSource, fullDest, { recursive: true })
    }
    return { ok: true, path: toRel(root, fullDest) }
  } catch (e) {
    return opError(e)
  }
}

export async function revealProjectPath(root: string, relPath: string): Promise<void> {
  const full = relPath ? safeJoin(root, relPath) : resolve(root)
  const { shell } = await import('electron')
  shell.showItemInFolder(full)
}
