import { describe, expect, it } from 'vitest'
import { JestRunner, VitestRunner } from './runner'

const sink = (): void => undefined
const NO_CONFIG_DIR = 'C:/tdex-definitely-not-a-real-dir'

function buildArgs(runner: VitestRunner | JestRunner, opts: object): string[] {
  return (runner as unknown as { buildArgs(o: object, outFile: string): string[] }).buildArgs(
    opts,
    'OUT.json'
  )
}

describe('test name filtering (-t)', () => {
  it('converts display-form names ("suite > test") into a regex that matches any join style', () => {
    const r = new VitestRunner(NO_CONFIG_DIR, sink)
    const args = buildArgs(r, {
      file: 'src/todo.test.ts',
      testName: 'todo > creates a todo (with priority)'
    })
    const pattern = args[args.indexOf('-t') + 1]
    expect(pattern).toBe('todo.*creates a todo \\(with priority\\)')
    // Must match however the runner joins nested names:
    expect(new RegExp(pattern).test('todo creates a todo (with priority)')).toBe(true)
    expect(new RegExp(pattern).test('todo > creates a todo (with priority)')).toBe(true)
  })

  it('escapes regex metacharacters in plain test names', () => {
    const r = new JestRunner(NO_CONFIG_DIR, sink)
    const args = buildArgs(r, { testName: 'sums 1 + 1 (edge case?)' })
    const pattern = args[args.indexOf('-t') + 1]
    expect(new RegExp(pattern).test('sums 1 + 1 (edge case?)')).toBe(true)
  })

  it('escapes the file path regex for jest and normalizes slashes', () => {
    const r = new JestRunner(NO_CONFIG_DIR, sink)
    const args = buildArgs(r, { file: 'src\\todo.test.ts' })
    expect(args).toContain('src/todo\\.test\\.ts')
  })
})
