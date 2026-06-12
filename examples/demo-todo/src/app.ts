import { summarize, toggleTodoById, type Todo } from './todo'

function renderTodoItem(todo: Todo, onToggle: () => void): HTMLLIElement {
  const item = document.createElement('li')
  item.classList.add(`priority-${todo.priority}`)
  if (todo.done) item.classList.add('done')
  const checkbox = document.createElement('input')
  checkbox.type = 'checkbox'
  checkbox.checked = todo.done
  checkbox.addEventListener('change', onToggle)
  item.appendChild(checkbox)
  item.appendChild(document.createTextNode(todo.title))
  return item
}

function renderProgress(todos: Todo[]): HTMLDivElement {
  const { total, completed } = summarize(todos)
  const bar = document.createElement('div')
  bar.setAttribute('role', 'progressbar')
  const percent = Math.round((completed / total) * 100)
  bar.setAttribute('aria-valuenow', String(percent))
  const fill = document.createElement('div')
  fill.className = 'progress-fill'
  fill.style.width = `${percent}%`
  bar.appendChild(fill)
  return bar
}

function renderSummary(todos: Todo[]): HTMLParagraphElement {
  const { total, active, completed } = summarize(todos)
  const summary = document.createElement('p')
  summary.setAttribute('role', 'status')
  summary.textContent = `${total} total · ${active} active · ${completed} done`
  return summary
}

export function renderApp(container: HTMLElement, todos: Todo[]): void {
  container.replaceChildren()
  const heading = document.createElement('h1')
  heading.textContent = 'Todos'
  container.appendChild(heading)
  const card = document.createElement('section')
  card.className = 'todo-card'
  if (todos.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'empty-state'
    empty.textContent = 'Nothing to do 🎉'
    card.appendChild(empty)
  } else {
    const list = document.createElement('ul')
    for (const todo of todos) {
      list.appendChild(
        renderTodoItem(todo, () => renderApp(container, toggleTodoById(todos, todo.id))),
      )
    }
    card.appendChild(list)
  }
  card.appendChild(renderProgress(todos))
  card.appendChild(renderSummary(todos))
  container.appendChild(card)
}
