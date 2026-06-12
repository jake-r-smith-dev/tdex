// @vitest-environment happy-dom
import { fireEvent, queryAllByRole, queryByRole } from '@testing-library/dom'
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it } from 'vitest'
import { renderApp } from './app'
import { App } from './react-app'
import { completeTodo, createTodo, resetIds, type Todo } from './todo'

function renderReact(todos: Todo[]): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  flushSync(() => root.render(createElement(App, { todos })))
  return container
}

describe('react app', () => {
  beforeEach(() => resetIds())

  it('App renders a level-1 heading with the app title', () => {
    const container = renderReact([])
    const heading = queryByRole(container, 'heading', { level: 1 })
    expect(heading?.textContent).toBe('Todos')
  })

  it('App renders one list item per todo with its title', () => {
    const container = renderReact([createTodo('write tests'), createTodo('go green')])
    const items = queryAllByRole(container, 'listitem')
    expect(items.map((li) => li.textContent?.trim())).toEqual(['write tests', 'go green'])
  })

  it('App marks completed todos with done indicators', () => {
    const container = renderReact([createTodo('still going'), completeTodo(createTodo('all done'))])
    const checkboxes = queryAllByRole(container, 'checkbox') as HTMLInputElement[]
    expect(checkboxes.map((box) => box.checked)).toEqual([false, true])
    const items = queryAllByRole(container, 'listitem')
    expect(items.map((li) => li.classList.contains('done'))).toEqual([false, true])
  })

  it('App renders priority class and badge per todo', () => {
    const container = renderReact([
      createTodo('urgent thing', 'high'),
      createTodo('regular thing'),
      createTodo('someday thing', 'low'),
    ])
    const items = queryAllByRole(container, 'listitem')
    const expected = ['priority-high', 'priority-normal', 'priority-low']
    expect(items.map((li, i) => li.classList.contains(expected[i]))).toEqual([true, true, true])
    const badges = items.map((li) => li.querySelector('span.priority-badge'))
    expect(badges.map((badge) => badge?.getAttribute('data-priority'))).toEqual([
      'high',
      'normal',
      'low',
    ])
  })

  it('App renders a progressbar reflecting completion percent', () => {
    const container = renderReact([
      completeTodo(createTodo('shipped')),
      createTodo('todo one'),
      createTodo('todo two'),
      createTodo('todo three'),
    ])
    const bar = queryByRole(container, 'progressbar')
    expect(bar?.getAttribute('aria-valuenow')).toBe('25')
  })

  it('App renders the status summary counts', () => {
    const container = renderReact([
      createTodo('open one'),
      completeTodo(createTodo('closed one')),
      createTodo('open two'),
    ])
    const summaryText = queryByRole(container, 'status')?.textContent ?? ''
    expect(summaryText).toContain('3 total')
    expect(summaryText).toContain('2 active')
    expect(summaryText).toContain('1 done')
  })

  it('App toggles a todo through React state without rebuilding the list', () => {
    const container = renderReact([createTodo('open one'), completeTodo(createTodo('closed one'))])
    const listBefore = queryByRole(container, 'list')
    const checkbox = queryAllByRole(container, 'checkbox')[0] as HTMLInputElement
    fireEvent.click(checkbox)
    const summaryText = queryByRole(container, 'status')?.textContent ?? ''
    expect(summaryText).toContain('0 active')
    expect(summaryText).toContain('2 done')
    expect(queryByRole(container, 'list')).toBe(listBefore)
  })

  it('renderApp renders via React (container becomes a React root)', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    renderApp(container, [createTodo('write tests')])
    const isReactRoot = Object.keys(container).some((key) => key.startsWith('__reactContainer$'))
    expect(isReactRoot).toBe(true)
  })
})
