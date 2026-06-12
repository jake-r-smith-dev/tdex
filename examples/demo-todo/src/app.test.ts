// @vitest-environment happy-dom
import { fireEvent, queryAllByRole, queryByRole } from '@testing-library/dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { renderApp } from './app'
import { completeTodo, createTodo, resetIds, type Todo } from './todo'

function render(todos: Todo[]): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  renderApp(container, todos)
  return container
}

describe('app', () => {
  beforeEach(() => resetIds())

  it('renderApp renders a level-1 heading with the app title', () => {
    const container = render([createTodo('write tests')])
    const heading = queryByRole(container, 'heading', { level: 1 })
    expect(heading?.textContent).toBe('Todos')
  })

  it('renderApp wraps content in an element with class todo-card', () => {
    const container = render([createTodo('write tests')])
    const card = container.querySelector('.todo-card')
    expect(card?.querySelector('ul')).toBeTruthy()
    expect(card?.querySelector('[role="status"]')).toBeTruthy()
  })

  it('renderApp renders one list item per todo showing its title', () => {
    const container = render([createTodo('write tests'), createTodo('go green')])
    const items = queryAllByRole(container, 'listitem')
    expect(items.map((li) => li.textContent?.trim())).toEqual(['write tests', 'go green'])
  })

  it('renderApp marks completed todos with a done indicator', () => {
    const container = render([createTodo('still going'), completeTodo(createTodo('all done'))])
    const checkboxes = queryAllByRole(container, 'checkbox') as HTMLInputElement[]
    expect(checkboxes.map((box) => box.checked)).toEqual([false, true])
  })

  it('renderApp adds the done class to list items of completed todos', () => {
    const container = render([createTodo('still going'), completeTodo(createTodo('all done'))])
    const items = queryAllByRole(container, 'listitem')
    expect(items.map((li) => li.classList.contains('done'))).toEqual([false, true])
  })

  it('renderApp tags each list item with a priority class matching its todo', () => {
    const container = render([
      createTodo('urgent thing', 'high'),
      createTodo('regular thing'),
      createTodo('someday thing', 'low'),
    ])
    const items = queryAllByRole(container, 'listitem')
    const expected = ['priority-high', 'priority-normal', 'priority-low']
    expect(items.map((li, i) => li.classList.contains(expected[i]))).toEqual([true, true, true])
  })

  it('renderApp renders a .priority-badge span in each list item showing the todo\'s priority', () => {
    const container = render([
      createTodo('urgent thing', 'high'),
      createTodo('regular thing'),
      createTodo('someday thing', 'low'),
    ])
    const items = queryAllByRole(container, 'listitem')
    const badges = items.map((li) => li.querySelector('span.priority-badge'))
    expect(badges.map((badge) => badge?.getAttribute('data-priority'))).toEqual([
      'high',
      'normal',
      'low',
    ])
  })

  it('renderApp called twice on the same container renders exactly one heading and one todo-card', () => {
    const container = render([createTodo('render me once')])
    renderApp(container, [createTodo('render me once')])
    expect(container.querySelectorAll('h1').length).toBe(1)
    expect(container.querySelectorAll('.todo-card').length).toBe(1)
  })

  it('renderApp renders a progressbar with aria-valuenow equal to completion percent', () => {
    const container = render([
      completeTodo(createTodo('shipped')),
      createTodo('todo one'),
      createTodo('todo two'),
      createTodo('todo three'),
    ])
    const bar = queryByRole(container, 'progressbar')
    expect(bar?.getAttribute('aria-valuenow')).toBe('25')
  })

  it('renderApp renders a .progress-fill inside the progressbar with width equal to completion percent', () => {
    const container = render([
      completeTodo(createTodo('shipped')),
      createTodo('todo one'),
      createTodo('todo two'),
      createTodo('todo three'),
    ])
    const bar = queryByRole(container, 'progressbar')
    const fill = bar?.querySelector('.progress-fill') as HTMLElement | null
    expect(fill?.style.width).toBe('25%')
  })

  it('clicking a checkbox updates the progressbar aria-valuenow to the recomputed percent', () => {
    const container = render([
      completeTodo(createTodo('shipped')),
      createTodo('todo one'),
      createTodo('todo two'),
      createTodo('todo three'),
    ])
    const checkbox = queryAllByRole(container, 'checkbox')[1] as HTMLInputElement
    fireEvent.click(checkbox)
    expect(queryByRole(container, 'progressbar')?.getAttribute('aria-valuenow')).toBe('50')
  })

  it('clicking a checkbox adds the done class to that todo\'s list item', () => {
    const container = render([createTodo('leave me'), createTodo('check me')])
    const checkbox = queryAllByRole(container, 'checkbox')[1] as HTMLInputElement
    fireEvent.click(checkbox)
    const items = queryAllByRole(container, 'listitem')
    expect(items.map((li) => li.classList.contains('done'))).toEqual([false, true])
  })

  it('clicking a completed todo\'s checkbox removes the done class and restores the counts', () => {
    const container = render([createTodo('still going'), completeTodo(createTodo('all done'))])
    const checkbox = queryAllByRole(container, 'checkbox')[1] as HTMLInputElement
    fireEvent.click(checkbox)
    const items = queryAllByRole(container, 'listitem')
    expect(items.map((li) => li.classList.contains('done'))).toEqual([false, false])
    expect(queryByRole(container, 'status')?.textContent).toContain('2 active')
  })

  it('renderApp shows an empty-state message instead of a list when given no todos', () => {
    const container = render([])
    expect(container.querySelector('.empty-state')?.textContent).toContain('Nothing to do')
    expect(queryByRole(container, 'list')).toBeNull()
  })

  it('clicking a checkbox updates the status summary\'s active and done counts', () => {
    const container = render([
      createTodo('open one'),
      createTodo('open two'),
      completeTodo(createTodo('closed one')),
    ])
    const checkbox = queryAllByRole(container, 'checkbox')[0] as HTMLInputElement
    fireEvent.click(checkbox)
    const summaryText = queryByRole(container, 'status')?.textContent ?? ''
    expect(summaryText).toContain('3 total')
    expect(summaryText).toContain('1 active')
    expect(summaryText).toContain('2 done')
  })

  it('renderApp shows summary counts from summarize()', () => {
    const container = render([
      createTodo('open one'),
      completeTodo(createTodo('closed one')),
      createTodo('open two'),
    ])
    const summaryText = queryByRole(container, 'status')?.textContent ?? ''
    expect(summaryText).toContain('3 total')
    expect(summaryText).toContain('2 active')
    expect(summaryText).toContain('1 done')
  })
})
