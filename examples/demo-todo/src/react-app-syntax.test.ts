import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

function readReactAppSource(): string {
  return readFileSync(new URL('./react-app.tsx', import.meta.url), 'utf8')
}

describe('react-app syntax', () => {
  it('react-app.tsx renders the heading as a JSX <h1> element', () => {
    const source = readReactAppSource()
    expect(source).toMatch(/<h1>\s*Todos\s*<\/h1>/)
    expect(source).not.toMatch(/createElement\(\s*'h1'/)
  })

  it('react-app.tsx renders the empty state as a JSX <p> element', () => {
    const source = readReactAppSource()
    expect(source).toMatch(/<p className="empty-state">/)
    expect(source).not.toMatch(/createElement\(\s*'p',\s*\{\s*className: 'empty-state'/)
  })

  it('react-app.tsx renders the todo list and items as JSX elements', () => {
    const source = readReactAppSource()
    expect(source).toMatch(/<ul>/)
    expect(source).toMatch(/<li\b/)
    expect(source).toMatch(/<input\b/)
    expect(source).toMatch(/<span\b/)
    expect(source).not.toMatch(/createElement\(\s*'(ul|li|input|span)'/)
  })
})
