import type { TestFailure, TestRunResult } from '../../shared/types'

/**
 * Both vitest's `--reporter=json` and jest's `--json` emit a jest-shaped
 * results object. One normalizer handles both.
 */
export interface JestShapedJson {
  success?: boolean
  numTotalTests?: number
  numPassedTests?: number
  numFailedTests?: number
  numPendingTests?: number
  testResults?: Array<{
    name?: string
    testFilePath?: string
    status?: string
    message?: string
    assertionResults?: Array<{
      title?: string
      fullName?: string
      status?: string
      failureMessages?: string[]
    }>
  }>
}

export function normalizeJestJson(
  raw: JestShapedJson,
  output: string,
  durationMs: number,
  command: string
): TestRunResult {
  const failures: TestFailure[] = []
  let fileLevelError = false

  for (const file of raw.testResults ?? []) {
    const asserts = file.assertionResults ?? []
    for (const a of asserts) {
      if (a.status === 'failed') {
        failures.push({
          name: a.fullName || a.title || 'unnamed test',
          message: (a.failureMessages ?? []).join('\n')
        })
      }
    }
    // A file that errored before running any test (syntax error, bad import)
    // shows up with a message and no assertion results.
    if (asserts.length === 0 && file.message && file.message.trim().length > 0) {
      fileLevelError = true
      failures.push({
        name: file.name || file.testFilePath || 'test file',
        message: file.message
      })
    }
  }

  const total = raw.numTotalTests ?? 0
  const failed = raw.numFailedTests ?? failures.length
  const passedCount = raw.numPassedTests ?? 0
  // "No tests" means nothing EXECUTED — a name filter that matches nothing
  // leaves every test skipped (total > 0, passed 0, failed 0), and that must
  // never count as a pass or a valid red.
  const executed = passedCount + failed
  const noTests = executed === 0 && !fileLevelError

  const passed = !noTests && !fileLevelError && (raw.success === true || failed === 0)

  return {
    passed,
    noTests,
    total,
    failed,
    passedCount,
    skipped: raw.numPendingTests ?? 0,
    failures,
    output,
    durationMs,
    command
  }
}

/** Fallback when the JSON output file never appeared (e.g. no tests found). */
export function resultFromRawOutput(
  output: string,
  exitCode: number | null,
  durationMs: number,
  command: string
): TestRunResult {
  const noTests = /no test files found|no tests found|0 matches/i.test(output)
  return {
    passed: exitCode === 0 && !noTests,
    noTests,
    total: 0,
    failed: 0,
    passedCount: 0,
    skipped: 0,
    failures:
      exitCode === 0 || noTests
        ? []
        : [{ name: 'test run', message: `Runner exited with code ${exitCode}` }],
    output,
    durationMs,
    command
  }
}
