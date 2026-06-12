import { afterEach, describe, expect, it } from 'vitest'
import http from 'http'
import os from 'os'
import path from 'path'
import { promises as fs } from 'fs'
import { DevServerManager, extractPreviewUrl } from './devserver'

describe('extractPreviewUrl', () => {
  it('finds local URLs in typical dev-server output', () => {
    expect(extractPreviewUrl('  ➜  Local:   http://localhost:5173/')).toBe('http://localhost:5173/')
    expect(extractPreviewUrl('Server running at http://127.0.0.1:3000')).toBe('http://127.0.0.1:3000')
    expect(extractPreviewUrl('listening on http://0.0.0.0:8080/app')).toBe('http://localhost:8080/app')
  })

  it('ignores lines without a local URL', () => {
    expect(extractPreviewUrl('compiled successfully in 320ms')).toBeNull()
    expect(extractPreviewUrl('see https://vitejs.dev/guide for docs')).toBeNull()
  })
})

describe('DevServerManager', () => {
  const managers: DevServerManager[] = []
  const servers: http.Server[] = []
  const tmpFiles: string[] = []

  afterEach(async () => {
    for (const m of managers.splice(0)) m.dispose()
    for (const s of servers.splice(0)) await new Promise((r) => s.close(r))
    for (const f of tmpFiles.splice(0)) await fs.rm(f, { force: true })
  })

  function manager(notes: string[] = []): DevServerManager {
    const m = new DevServerManager(process.cwd(), (t) => notes.push(t))
    managers.push(m)
    return m
  }

  it('uses an already-running server without spawning anything', async () => {
    const server = http.createServer((_req, res) => res.end('ok'))
    servers.push(server)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`

    const notes: string[] = []
    const m = manager(notes)
    await expect(m.ensure({ url })).resolves.toBe(url)
    expect(notes.some((n) => n.includes('already-running'))).toBe(true)
    // Second ensure is a no-op returning the same URL.
    await expect(m.ensure({ url })).resolves.toBe(url)
  })

  it('spawns the command and discovers the URL from its output', async () => {
    const script = path.join(os.tmpdir(), `tdex-devserver-fixture-${process.pid}.cjs`)
    tmpFiles.push(script)
    await fs.writeFile(
      script,
      `const http = require('http')
const s = http.createServer((req, res) => res.end('hello from fixture'))
s.listen(0, '127.0.0.1', () => {
  console.log('Local: http://127.0.0.1:' + s.address().port + '/')
})
`
    )
    const m = manager()
    const url = await m.ensure({ command: `node "${script}"` })
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/)
    const res = await fetch(url)
    expect(await res.text()).toBe('hello from fixture')
  }, 30_000)

  it('starts its own server even when the planned URL is already serving another app', async () => {
    // Another app (e.g. tdex's own renderer in dev) already answers on the planned port.
    const wrongApp = http.createServer((_req, res) => res.end('WRONG APP'))
    servers.push(wrongApp)
    await new Promise<void>((r) => wrongApp.listen(0, '127.0.0.1', () => r()))
    const wrongUrl = `http://127.0.0.1:${(wrongApp.address() as { port: number }).port}/`

    const script = path.join(os.tmpdir(), `tdex-devserver-fixture2-${process.pid}.cjs`)
    tmpFiles.push(script)
    await fs.writeFile(
      script,
      `const http = require('http')
const s = http.createServer((req, res) => res.end('the real project app'))
s.listen(0, '127.0.0.1', () => {
  console.log('Local: http://127.0.0.1:' + s.address().port + '/')
})
`
    )
    const m = manager()
    const url = await m.ensure({ command: `node "${script}"`, url: wrongUrl })
    expect(url).not.toBe(wrongUrl)
    const res = await fetch(url)
    expect(await res.text()).toBe('the real project app')
  }, 30_000)

  it('falls back to the already-running URL when the command cannot start', async () => {
    // strictPort-style failure: the command dies because the server already runs.
    const running = http.createServer((_req, res) => res.end('already running'))
    servers.push(running)
    await new Promise<void>((r) => running.listen(0, '127.0.0.1', () => r()))
    const url = `http://127.0.0.1:${(running.address() as { port: number }).port}/`

    const notes: string[] = []
    const m = manager(notes)
    await expect(m.ensure({ command: 'node -e "process.exit(3)"', url })).resolves.toBe(url)
    expect(notes.some((n) => n.includes('already serving'))).toBe(true)
  }, 30_000)

  it("refuses tdex's own renderer dev-server URL", async () => {
    const own = http.createServer((_req, res) => res.end('tdex renderer'))
    servers.push(own)
    await new Promise<void>((r) => own.listen(0, '127.0.0.1', () => r()))
    const ownUrl = `http://127.0.0.1:${(own.address() as { port: number }).port}/`

    const prev = process.env['ELECTRON_RENDERER_URL']
    process.env['ELECTRON_RENDERER_URL'] = ownUrl.replace('127.0.0.1', 'localhost')
    try {
      const m = manager()
      await expect(m.ensure({ url: ownUrl })).rejects.toThrow(/tdex's own dev server/)
    } finally {
      if (prev === undefined) delete process.env['ELECTRON_RENDERER_URL']
      else process.env['ELECTRON_RENDERER_URL'] = prev
    }
  })

  it('fails clearly when there is neither a command nor a reachable URL', async () => {
    const m = manager()
    await expect(m.ensure({})).rejects.toThrow(/no dev-server command or URL/)
  })

  it('fails clearly when the command exits without serving', async () => {
    const m = manager()
    await expect(m.ensure({ command: 'node -e "process.exit(7)"' })).rejects.toThrow(
      /exited \(code 7\)/
    )
  }, 30_000)
})
