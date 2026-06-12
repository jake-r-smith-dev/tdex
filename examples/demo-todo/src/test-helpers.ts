import { renderApp } from './app'
import type { Todo } from './todo'

export function renderTodos(todos: Todo[]): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  renderApp(container, todos)
  return container
}
