import './style.css'
import { renderApp } from './app'
import { completeTodo, createTodo, type Todo } from './todo'

const demoTodos: Todo[] = [
  completeTodo(createTodo('install vite')),
  createTodo('write a failing test', 'high'),
  createTodo('run npm run dev'),
]

const app = document.querySelector<HTMLElement>('#app')
if (app) {
  renderApp(app, demoTodos)
}
