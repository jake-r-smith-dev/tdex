import { promises as fs } from 'fs'
import { join } from 'path'
import type { RunnerDetection, RunnerId } from '../../shared/types'

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

export async function detectRunners(projectDir: string): Promise<RunnerDetection> {
  const available: RunnerId[] = []
  let pkg: Record<string, unknown> = {}
  try {
    pkg = JSON.parse(await fs.readFile(join(projectDir, 'package.json'), 'utf8'))
  } catch {
    /* no package.json — fall through to config file checks */
  }

  const deps = {
    ...((pkg.dependencies as Record<string, string>) ?? {}),
    ...((pkg.devDependencies as Record<string, string>) ?? {})
  }

  const vitestConfigs = ['vitest.config.ts', 'vitest.config.js', 'vitest.config.mts', 'vitest.config.mjs']
  const jestConfigs = ['jest.config.js', 'jest.config.ts', 'jest.config.cjs', 'jest.config.mjs', 'jest.config.json']

  const hasVitest =
    'vitest' in deps || (await Promise.all(vitestConfigs.map((c) => exists(join(projectDir, c))))).some(Boolean)
  const hasJest =
    'jest' in deps ||
    'jest' in pkg ||
    (await Promise.all(jestConfigs.map((c) => exists(join(projectDir, c))))).some(Boolean)

  if (hasVitest) available.push('vitest')
  if (hasJest) available.push('jest')

  return { available, detected: available[0] ?? null }
}
