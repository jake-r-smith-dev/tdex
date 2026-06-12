// @vitest-environment happy-dom
import { queryAllByRole } from '@testing-library/dom'
import { describe, expect, it } from 'vitest'

describe('main', () => {
  it('importing main.ts renders a non-empty todo list into #app', async () => {
    document.body.innerHTML = '<div id="app"></div>'
    await import('./main')
    const app = document.querySelector('#app') as HTMLElement
    expect(queryAllByRole(app, 'listitem').length).toBeGreaterThan(0)
  })
})
