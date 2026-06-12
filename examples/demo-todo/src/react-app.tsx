import { useState, type ReactElement } from 'react'
import { summarize, toggleTodoById, type Todo } from './todo'

export interface AppProps {
  todos: Todo[]
}

interface TodoItemProps {
  todo: Todo
  onToggle: () => void
}

function TodoItem({ todo, onToggle }: TodoItemProps): ReactElement {
  return (
    <li className={`priority-${todo.priority}${todo.done ? ' done' : ''}`}>
      <input type="checkbox" checked={todo.done} onChange={onToggle} />
      {todo.title}
      <span className="priority-badge" data-priority={todo.priority} />
    </li>
  )
}

export function App({ todos: initialTodos }: AppProps): ReactElement {
  const [todos, setTodos] = useState(initialTodos)
  const { total, active, completed } = summarize(todos)
  const percent = Math.round((completed / total) * 100)
  return (
    <>
      <h1>Todos</h1>
      <section className="todo-card">
        {todos.length === 0 ? (
          <p className="empty-state">Nothing to do 🎉</p>
        ) : (
          <ul>
            {todos.map((todo) => (
              <TodoItem
                key={todo.id}
                todo={todo}
                onToggle={() => setTodos((current) => toggleTodoById(current, todo.id))}
              />
            ))}
          </ul>
        )}
        <div role="progressbar" aria-valuenow={percent}>
          <div className="progress-fill" style={{ width: `${percent}%` }} />
        </div>
        <p role="status">{`${total} total · ${active} active · ${completed} done`}</p>
      </section>
    </>
  )
}
