import { describe, expect, it } from 'vitest'
import { normalizeJestJson, resultFromRawOutput } from './parse'

const cmd = 'npx vitest run'

describe('normalizeJestJson', () => {
  it('normalizes a failing vitest run (the RED proof)', () => {
    const raw = {
      success: false,
      numTotalTests: 1,
      numPassedTests: 0,
      numFailedTests: 1,
      numPendingTests: 0,
      testResults: [
        {
          name: 'C:/proj/src/calc.test.ts',
          status: 'failed',
          message: '',
          assertionResults: [
            {
              title: 'adds two numbers',
              fullName: 'calc > adds two numbers',
              status: 'failed',
              failureMessages: ['AssertionError: expected undefined to be 3']
            }
          ]
        }
      ]
    }
    const r = normalizeJestJson(raw, 'raw output', 1200, cmd)
    expect(r.passed).toBe(false)
    expect(r.noTests).toBe(false)
    expect(r.failed).toBe(1)
    expect(r.failures).toHaveLength(1)
    expect(r.failures[0].name).toBe('calc > adds two numbers')
    expect(r.failures[0].message).toContain('expected undefined to be 3')
  })

  it('normalizes a passing run (the GREEN proof)', () => {
    const raw = {
      success: true,
      numTotalTests: 3,
      numPassedTests: 3,
      numFailedTests: 0,
      testResults: [
        {
          name: 'C:/proj/src/calc.test.ts',
          status: 'passed',
          assertionResults: [
            { title: 'adds', fullName: 'calc adds', status: 'passed' },
            { title: 'subs', fullName: 'calc subs', status: 'passed' },
            { title: 'muls', fullName: 'calc muls', status: 'passed' }
          ]
        }
      ]
    }
    const r = normalizeJestJson(raw, '', 800, cmd)
    expect(r.passed).toBe(true)
    expect(r.passedCount).toBe(3)
    expect(r.failures).toHaveLength(0)
  })

  it('flags zero matched tests as noTests — never a valid RED', () => {
    const raw = { success: true, numTotalTests: 0, numPassedTests: 0, numFailedTests: 0, testResults: [] }
    const r = normalizeJestJson(raw, '', 100, cmd)
    expect(r.noTests).toBe(true)
    expect(r.passed).toBe(false)
  })

  it('never mistakes an all-skipped run for a pass (name filter matched nothing)', () => {
    // vitest reports filtered-out tests as present-but-skipped: 4 total, 0 run.
    const raw = {
      success: true,
      numTotalTests: 4,
      numPassedTests: 0,
      numFailedTests: 0,
      numPendingTests: 4,
      testResults: [
        {
          name: 'C:/proj/src/todo.test.ts',
          status: 'passed',
          assertionResults: [
            { title: 'a', fullName: 'todo a', status: 'pending' },
            { title: 'b', fullName: 'todo b', status: 'pending' },
            { title: 'c', fullName: 'todo c', status: 'pending' },
            { title: 'd', fullName: 'todo d', status: 'pending' }
          ]
        }
      ]
    }
    const r = normalizeJestJson(raw, '', 648, cmd)
    expect(r.passed).toBe(false)
    expect(r.noTests).toBe(true)
  })

  it('treats a file-level collection error as a failure, not a pass', () => {
    const raw = {
      success: false,
      numTotalTests: 0,
      numPassedTests: 0,
      numFailedTests: 0,
      testResults: [
        {
          name: 'C:/proj/src/broken.test.ts',
          status: 'failed',
          message: "Cannot find module './missing'",
          assertionResults: []
        }
      ]
    }
    const r = normalizeJestJson(raw, '', 100, cmd)
    expect(r.passed).toBe(false)
    expect(r.noTests).toBe(false)
    expect(r.failures[0].message).toContain('Cannot find module')
  })

  it('handles jest-shaped output (testFilePath instead of name)', () => {
    const raw = {
      success: false,
      numTotalTests: 2,
      numPassedTests: 1,
      numFailedTests: 1,
      testResults: [
        {
          testFilePath: '/proj/sum.test.js',
          assertionResults: [
            { title: 'works', fullName: 'sum works', status: 'passed' },
            { title: 'overflows', fullName: 'sum overflows', status: 'failed', failureMessages: ['expect(received).toBe(expected)'] }
          ]
        }
      ]
    }
    const r = normalizeJestJson(raw, '', 100, 'npx jest')
    expect(r.passed).toBe(false)
    expect(r.passedCount).toBe(1)
    expect(r.failures[0].name).toBe('sum overflows')
  })
})

describe('resultFromRawOutput', () => {
  it('detects "no test files found"', () => {
    const r = resultFromRawOutput('Error: No test files found, exiting with code 1', 1, 50, cmd)
    expect(r.noTests).toBe(true)
    expect(r.passed).toBe(false)
  })

  it('treats a non-zero exit without JSON as a failure with a message', () => {
    const r = resultFromRawOutput('something exploded', 2, 50, cmd)
    expect(r.passed).toBe(false)
    expect(r.failures[0].message).toContain('code 2')
  })
})
