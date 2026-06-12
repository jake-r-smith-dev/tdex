import { beforeEach, describe, expect, it } from 'vitest'
import { completeTodo, createTodo, filterActive, resetIds, sortByPriority, summarize, toggleTodo, toggleTodoById } from './todo'

describe('todo', () => {
  beforeEach(() => resetIds())

  it('creates a todo with a title and incrementing id', () => {
    const a = createTodo('write tests first')
    const b = createTodo('watch them fail')
    expect(a).toMatchObject({ id: 1, title: 'write tests first', done: false })
    expect(b.id).toBe(2)
  })

  it('completes a todo immutably', () => {
    const todo = createTodo('go green')
    const done = completeTodo(todo)
    expect(done.done).toBe(true)
    expect(todo.done).toBe(false)
  })

  it('createTodo rejects blank titles', () => {
    expect(() => createTodo('')).toThrow()
    expect(() => createTodo('   ')).toThrow()
  })

  it('gives new todos a default priority of \'normal\'', () => {
    const todo = createTodo('pick a priority')
    expect(todo.priority).toBe('normal')
  })

  it('uses the priority argument when provided', () => {
    const todo = createTodo('ship it', 'high')
    expect(todo.priority).toBe('high')
  })

  it('returns a new todo with done inverted, leaving the original unchanged', () => {
    const todo = createTodo('flip me')
    const toggled = toggleTodo(todo)
    expect(toggled.done).toBe(true)
    expect(todo.done).toBe(false)
  })

  it('returns todos ordered high, then normal, then low', () => {
    const todos = [
      createTodo('a', 'low'),
      createTodo('b', 'high'),
      createTodo('c', 'normal'),
    ]
    const sorted = sortByPriority(todos)
    expect(sorted.map((t) => t.priority)).toEqual(['high', 'normal', 'low'])
  })

  it('preserves original order among todos of equal priority', () => {
    const first = createTodo('first high', 'high')
    const low = createTodo('only low', 'low')
    const second = createTodo('second high', 'high')
    const sorted = sortByPriority([first, low, second])
    expect(sorted.map((t) => t.id)).toEqual([first.id, second.id, low.id])
  })

  it('drops completed todos and keeps the rest in order', () => {
    const a = createTodo('still going')
    const b = completeTodo(createTodo('all done'))
    const c = createTodo('also going')
    const active = filterActive([a, b, c])
    expect(active.map((t) => t.id)).toEqual([a.id, c.id])
  })

  it('toggleTodoById toggles the todo with the given id and leaves others unchanged', () => {
    const a = createTodo('leave me alone')
    const b = createTodo('flip me')
    const result = toggleTodoById([a, b], b.id)
    expect(result.map((t) => ({ id: t.id, done: t.done }))).toEqual([
      { id: a.id, done: false },
      { id: b.id, done: true },
    ])
    expect(b.done).toBe(false)
  })

  it('returns counts of total, active, and completed todos', () => {
    const todos = [
      createTodo('open one'),
      completeTodo(createTodo('closed one')),
      createTodo('open two'),
    ]
    expect(summarize(todos)).toEqual({ total: 3, active: 2, completed: 1 })
  })
})
