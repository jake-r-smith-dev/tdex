import { describe, expect, it } from 'vitest'
import { extractJson } from './extractJson'

describe('extractJson', () => {
  it('parses a bare JSON object', () => {
    expect(extractJson<{ a: number }>('{"a": 1}')).toEqual({ a: 1 })
  })

  it('parses JSON inside a fenced code block', () => {
    const text = 'Here you go:\n```json\n{"testFile": "src/a.test.ts", "testName": "adds"}\n```\nDone!'
    expect(extractJson(text)).toEqual({ testFile: 'src/a.test.ts', testName: 'adds' })
  })

  it('parses JSON embedded in prose', () => {
    const text = 'I wrote the test. {"testFile": "x.test.ts", "notes": "asserts {sum} is 3"} Let me know.'
    expect(extractJson(text)).toEqual({ testFile: 'x.test.ts', notes: 'asserts {sum} is 3' })
  })

  it('handles braces and escaped quotes inside string values', () => {
    const text = 'Result: {"summary": "uses {braces} and \\"quotes\\"", "steps": []}'
    expect(extractJson(text)).toEqual({ summary: 'uses {braces} and "quotes"', steps: [] })
  })

  it('parses nested objects', () => {
    const text = 'blah {"plan": {"steps": [{"id": "s1"}]}} blah'
    expect(extractJson(text)).toEqual({ plan: { steps: [{ id: 's1' }] } })
  })

  it('returns null when there is no JSON', () => {
    expect(extractJson('no json here at all')).toBeNull()
  })

  it('returns null for empty input', () => {
    expect(extractJson('')).toBeNull()
  })

  it('skips an invalid candidate and finds a later valid object', () => {
    const text = 'set {a: not json} but then {"valid": true}'
    expect(extractJson(text)).toEqual({ valid: true })
  })
})
