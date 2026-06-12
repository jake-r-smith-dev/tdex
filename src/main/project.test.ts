import { mkdtempSync, rmSync } from 'fs'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createProjectPath,
  pasteProjectPath,
  renameProjectPath,
  safeJoin
} from './project'

describe('explorer file operations', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'tdex-fileops-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  describe('createProjectPath', () => {
    it('creates an empty file, making parent dirs as needed', async () => {
      const result = await createProjectPath(dir, 'src/deep/new.ts', 'file')
      expect(result).toMatchObject({ ok: true, path: 'src/deep/new.ts' })
      expect(await fs.readFile(join(dir, 'src', 'deep', 'new.ts'), 'utf8')).toBe('')
    })

    it('creates a folder', async () => {
      const result = await createProjectPath(dir, 'src/utils', 'dir')
      expect(result).toMatchObject({ ok: true, path: 'src/utils' })
      expect((await fs.stat(join(dir, 'src', 'utils'))).isDirectory()).toBe(true)
    })

    it('refuses to overwrite an existing entry', async () => {
      await fs.writeFile(join(dir, 'taken.ts'), 'content')
      const result = await createProjectPath(dir, 'taken.ts', 'file')
      expect(result.ok).toBe(false)
      expect(await fs.readFile(join(dir, 'taken.ts'), 'utf8')).toBe('content')
    })

    it('refuses paths escaping the project root', async () => {
      const result = await createProjectPath(dir, '../escape.ts', 'file')
      expect(result.ok).toBe(false)
    })
  })

  describe('renameProjectPath', () => {
    it('renames a file', async () => {
      await fs.writeFile(join(dir, 'old.ts'), 'body')
      const result = await renameProjectPath(dir, 'old.ts', 'new.ts')
      expect(result).toMatchObject({ ok: true, path: 'new.ts' })
      expect(await fs.readFile(join(dir, 'new.ts'), 'utf8')).toBe('body')
    })

    it('refuses to clobber an existing target', async () => {
      await fs.writeFile(join(dir, 'a.ts'), 'a')
      await fs.writeFile(join(dir, 'b.ts'), 'b')
      const result = await renameProjectPath(dir, 'a.ts', 'b.ts')
      expect(result.ok).toBe(false)
      expect(await fs.readFile(join(dir, 'b.ts'), 'utf8')).toBe('b')
    })

    it('renames a folder and reports the new relative path', async () => {
      await fs.mkdir(join(dir, 'lib'))
      await fs.writeFile(join(dir, 'lib', 'x.ts'), 'x')
      const result = await renameProjectPath(dir, 'lib', 'core')
      expect(result).toMatchObject({ ok: true, path: 'core' })
      expect(await fs.readFile(join(dir, 'core', 'x.ts'), 'utf8')).toBe('x')
    })
  })

  describe('pasteProjectPath', () => {
    it('copies a file into a target dir', async () => {
      await fs.writeFile(join(dir, 'a.ts'), 'a')
      await fs.mkdir(join(dir, 'src'))
      const result = await pasteProjectPath(dir, 'a.ts', 'src', false)
      expect(result).toMatchObject({ ok: true, path: 'src/a.ts' })
      expect(await fs.readFile(join(dir, 'a.ts'), 'utf8')).toBe('a')
      expect(await fs.readFile(join(dir, 'src', 'a.ts'), 'utf8')).toBe('a')
    })

    it('auto-renames "name copy.ext" on collision, like VS Code', async () => {
      await fs.writeFile(join(dir, 'a.ts'), 'one')
      const first = await pasteProjectPath(dir, 'a.ts', '', false)
      expect(first).toMatchObject({ ok: true, path: 'a copy.ts' })
      const second = await pasteProjectPath(dir, 'a.ts', '', false)
      expect(second).toMatchObject({ ok: true, path: 'a copy 2.ts' })
    })

    it('moves on cut-paste, copying nothing', async () => {
      await fs.writeFile(join(dir, 'a.ts'), 'a')
      await fs.mkdir(join(dir, 'src'))
      const result = await pasteProjectPath(dir, 'a.ts', 'src', true)
      expect(result).toMatchObject({ ok: true, path: 'src/a.ts' })
      await expect(fs.access(join(dir, 'a.ts'))).rejects.toThrow()
    })

    it('treats a move into the source folder as a no-op', async () => {
      await fs.mkdir(join(dir, 'src'))
      await fs.writeFile(join(dir, 'src', 'a.ts'), 'a')
      const result = await pasteProjectPath(dir, 'src/a.ts', 'src', true)
      expect(result).toMatchObject({ ok: true, path: 'src/a.ts' })
      expect(await fs.readFile(join(dir, 'src', 'a.ts'), 'utf8')).toBe('a')
    })

    it('copies folders recursively', async () => {
      await fs.mkdir(join(dir, 'lib', 'inner'), { recursive: true })
      await fs.writeFile(join(dir, 'lib', 'inner', 'x.ts'), 'x')
      await fs.mkdir(join(dir, 'dest'))
      const result = await pasteProjectPath(dir, 'lib', 'dest', false)
      expect(result).toMatchObject({ ok: true, path: 'dest/lib' })
      expect(await fs.readFile(join(dir, 'dest', 'lib', 'inner', 'x.ts'), 'utf8')).toBe('x')
    })

    it('refuses to paste a folder into itself', async () => {
      await fs.mkdir(join(dir, 'lib', 'inner'), { recursive: true })
      const result = await pasteProjectPath(dir, 'lib', 'lib/inner', false)
      expect(result.ok).toBe(false)
    })
  })

  describe('safeJoin', () => {
    it('rejects traversal outside the root', () => {
      expect(() => safeJoin(dir, '../outside.ts')).toThrow()
      expect(() => safeJoin(dir, 'ok/../../outside.ts')).toThrow()
    })

    it('allows paths inside the root', () => {
      expect(() => safeJoin(dir, 'src/inside.ts')).not.toThrow()
    })
  })
})
