import { describe, expect, it } from 'vitest'
import { createHarness, supportedEfforts } from './registry'

const sink = (): void => undefined

describe('harness effort capability', () => {
  it('claude: discovers the full effort list from the installed CLI, including xhigh and max', () => {
    // Probes the real CLI; arrayContaining keeps this green if Anthropic adds levels.
    expect(supportedEfforts('claude')).toEqual(
      expect.arrayContaining(['low', 'medium', 'high', 'xhigh', 'max'])
    )
  })

  it('codex: reports effort levels including xhigh', () => {
    expect(supportedEfforts('codex')).toEqual(['low', 'medium', 'high', 'xhigh'])
  })

  // Tier-2 harnesses: effort support deliberately deferred for now.
  it.skip('cursor: reports no effort levels', () => {
    expect(supportedEfforts('cursor')).toEqual([])
  })

  it.skip('copilot: reports no effort levels', () => {
    expect(supportedEfforts('copilot')).toEqual([])
  })
})

describe('harness creation', () => {
  it('createHarness forwards model and effort into the adapter config', async () => {
    const harness = await createHarness('claude', 'C:/p', sink, 'fable', 'high')
    expect(harness.modelConfig).toEqual({ model: 'fable', effort: 'high' })
  })
})
