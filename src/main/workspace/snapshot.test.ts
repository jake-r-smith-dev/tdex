import { mkdtempSync, rmSync } from 'fs'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WorkspaceSnapshotter } from './snapshot'

describe('WorkspaceSnapshotter', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'tdex-snap-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('detects created, modified and deleted files with before/after content', async () => {
    await fs.writeFile(join(dir, 'keep.ts'), 'unchanged')
    await fs.writeFile(join(dir, 'edit.ts'), 'old content')
    await fs.writeFile(join(dir, 'gone.ts'), 'doomed')

    const ws = new WorkspaceSnapshotter(dir)
    await ws.snapshot()

    await fs.writeFile(join(dir, 'edit.ts'), 'new content')
    await fs.writeFile(join(dir, 'fresh.test.ts'), 'brand new test')
    await fs.unlink(join(dir, 'gone.ts'))

    const changes = await ws.diff()
    expect(changes).toHaveLength(3)

    const byPath = Object.fromEntries(changes.map((c) => [c.path, c]))
    expect(byPath['edit.ts']).toMatchObject({ kind: 'modified', before: 'old content', after: 'new content' })
    expect(byPath['fresh.test.ts']).toMatchObject({ kind: 'created', after: 'brand new test' })
    expect(byPath['gone.ts']).toMatchObject({ kind: 'deleted', before: 'doomed' })
  })

  it('ignores node_modules and reports nested paths with forward slashes', async () => {
    await fs.mkdir(join(dir, 'node_modules', 'pkg'), { recursive: true })
    await fs.writeFile(join(dir, 'node_modules', 'pkg', 'index.js'), 'ignore me')
    await fs.mkdir(join(dir, 'src'), { recursive: true })

    const ws = new WorkspaceSnapshotter(dir)
    await ws.snapshot()

    await fs.writeFile(join(dir, 'node_modules', 'pkg', 'other.js'), 'still ignored')
    await fs.writeFile(join(dir, 'src', 'a.ts'), 'hello')

    const changes = await ws.diff()
    expect(changes).toHaveLength(1)
    expect(changes[0].path).toBe('src/a.ts')
  })
})
