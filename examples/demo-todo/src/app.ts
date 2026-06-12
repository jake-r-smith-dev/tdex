import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { App } from './react-app'
import type { Todo } from './todo'

// createRoot may only be called once per container, but renderApp's contract
// allows repeated calls on the same container — reuse the root
const roots = new WeakMap<HTMLElement, Root>()

function getRoot(container: HTMLElement): Root {
  const existing = roots.get(container)
  if (existing) return existing
  const root = createRoot(container)
  roots.set(container, root)
  return root
}

export function renderApp(container: HTMLElement, todos: Todo[]): void {
  const root = getRoot(container)
  // flushSync keeps renderApp synchronous: callers query the DOM immediately
  flushSync(() => root.render(createElement(App, { todos })))
}
