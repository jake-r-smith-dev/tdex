export type Priority = 'high' | 'normal' | 'low'

export interface Todo {
  id: number
  title: string
  done: boolean
  priority: Priority
}

let nextId = 1

export function createTodo(title: string, priority: Priority = 'normal'): Todo {
  if (title.trim() === '') throw new Error('title must not be blank')
  return { id: nextId++, title, done: false, priority }
}

export function completeTodo(todo: Todo): Todo {
  return { ...todo, done: true }
}

export function toggleTodo(todo: Todo): Todo {
  return { ...todo, done: !todo.done }
}

export function toggleTodoById(todos: Todo[], id: number): Todo[] {
  return todos.map((todo) => (todo.id === id ? toggleTodo(todo) : todo))
}

const PRIORITY_RANK: Record<Priority, number> = { high: 0, normal: 1, low: 2 }

export function sortByPriority(todos: Todo[]): Todo[] {
  return [...todos].sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority])
}

export function filterActive(todos: Todo[]): Todo[] {
  return todos.filter((todo) => !todo.done)
}

export interface TodoSummary {
  total: number
  active: number
  completed: number
}

export function summarize(todos: Todo[]): TodoSummary {
  const active = filterActive(todos).length
  return { total: todos.length, active, completed: todos.length - active }
}

export function resetIds(): void {
  nextId = 1
}
