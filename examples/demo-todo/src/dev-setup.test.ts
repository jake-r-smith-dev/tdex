import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

function readRootFile(name: string): string {
  const path = new URL(`../${name}`, import.meta.url)
  return existsSync(path) ? readFileSync(path, 'utf8') : ''
}

describe('dev setup', () => {
  it('defines a dev script that runs vite', () => {
    const pkg = JSON.parse(readRootFile('package.json'))
    expect(pkg.scripts?.dev).toContain('vite')
    expect(pkg.devDependencies?.vite).toBeDefined()
  })

  it('declares react and react-dom as dependencies', () => {
    const pkg = JSON.parse(readRootFile('package.json'))
    expect(pkg.dependencies?.react).toBeDefined()
    expect(pkg.dependencies?.['react-dom']).toBeDefined()
  })

  it('index.html references /src/main.ts as a module script', () => {
    expect(readRootFile('index.html')).toContain('<script type="module" src="/src/main.ts">')
  })

  it('index.html contains an element with id "app"', () => {
    expect(readRootFile('index.html')).toContain('id="app"')
  })

  it('main.ts imports ./style.css and the stylesheet file exists', () => {
    expect(readRootFile('src/main.ts')).toContain("import './style.css'")
    expect(existsSync(new URL('../src/style.css', import.meta.url))).toBe(true)
  })
})
