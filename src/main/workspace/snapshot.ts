import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import { dirname, join, relative } from 'path'
import type { FileChange } from '../../shared/types'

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
  '.vscode',
  'target',
  'vendor',
  'release',
  '.tdex'
])

const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.icns', '.bmp',
  '.exe', '.dll', '.so', '.dylib', '.node', '.wasm',
  '.zip', '.gz', '.tar', '.7z', '.rar',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.pdf', '.mp3', '.mp4', '.mov', '.lock'
])

const MAX_FILE_BYTES = 512 * 1024
const MAX_FILES = 20_000
const MAX_DEPTH = 14

interface Entry {
  hash: string
  content: string
}

/**
 * Harness-agnostic change detection: snapshot the workspace before letting an
 * agent loose, rescan after, and diff. This is the source of truth tdex shows
 * the user — never the agent's own claims about what it edited.
 */
export class WorkspaceSnapshotter {
  private entries = new Map<string, Entry>()

  constructor(private readonly root: string) {}

  async snapshot(): Promise<void> {
    this.entries = await this.scan()
  }

  async diff(): Promise<FileChange[]> {
    const before = this.entries
    const after = await this.scan()
    const changes: FileChange[] = []

    for (const [path, entry] of after) {
      const prev = before.get(path)
      if (!prev) {
        changes.push({ path, kind: 'created', before: '', after: entry.content })
      } else if (prev.hash !== entry.hash) {
        changes.push({ path, kind: 'modified', before: prev.content, after: entry.content })
      }
    }
    for (const [path, entry] of before) {
      if (!after.has(path)) {
        changes.push({ path, kind: 'deleted', before: entry.content, after: '' })
      }
    }
    changes.sort((a, b) => a.path.localeCompare(b.path))
    return changes
  }

  /**
   * Undo a set of detected changes: delete created files, restore the
   * "before" content of modified/deleted ones. Used to set aside look-ahead
   * work when the user's action invalidates it. Best effort per file.
   */
  async revert(changes: FileChange[]): Promise<void> {
    for (const c of changes) {
      const full = join(this.root, c.path)
      try {
        if (c.kind === 'created') {
          await fs.rm(full, { force: true })
        } else {
          await fs.mkdir(dirname(full), { recursive: true })
          await fs.writeFile(full, c.before, 'utf8')
        }
      } catch {
        /* file locked or vanished — leave it; the next diff will show reality */
      }
    }
  }

  async readFile(relPath: string): Promise<string | null> {
    try {
      const buf = await fs.readFile(join(this.root, relPath))
      if (buf.length > MAX_FILE_BYTES || buf.includes(0)) return null
      return buf.toString('utf8')
    } catch {
      return null
    }
  }

  private async scan(): Promise<Map<string, Entry>> {
    const result = new Map<string, Entry>()
    await this.walk(this.root, 0, result)
    return result
  }

  private async walk(dir: string, depth: number, result: Map<string, Entry>): Promise<void> {
    if (depth > MAX_DEPTH || result.size >= MAX_FILES) return
    let dirents
    try {
      dirents = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const d of dirents) {
      if (result.size >= MAX_FILES) return
      const full = join(dir, d.name)
      if (d.isDirectory()) {
        if (!IGNORE_DIRS.has(d.name) && !d.name.startsWith('.git')) {
          await this.walk(full, depth + 1, result)
        }
      } else if (d.isFile()) {
        const dot = d.name.lastIndexOf('.')
        const ext = dot >= 0 ? d.name.slice(dot).toLowerCase() : ''
        if (BINARY_EXT.has(ext)) continue
        try {
          const stat = await fs.stat(full)
          if (stat.size > MAX_FILE_BYTES) continue
          const buf = await fs.readFile(full)
          if (buf.includes(0)) continue
          const content = buf.toString('utf8')
          const rel = relative(this.root, full).split('\\').join('/')
          result.set(rel, {
            hash: createHash('sha1').update(buf).digest('hex'),
            content
          })
        } catch {
          /* file vanished mid-scan or unreadable — skip */
        }
      }
    }
  }
}
