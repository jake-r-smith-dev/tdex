// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { renderTodos } from './test-helpers'
import { completeTodo, createTodo } from './todo'

function applyStylesheet(): void {
  const css = readFileSync(new URL('./style.css', import.meta.url), 'utf8')
  const style = document.createElement('style')
  style.textContent = css
  document.head.appendChild(style)
}

describe('style', () => {
  beforeEach(() => applyStylesheet())

  it('applying style.css gives the body a system-ui font stack', () => {
    const fontFamily = getComputedStyle(document.body).fontFamily
    expect(fontFamily).toContain('system-ui')
  })

  it('applying style.css gives the body a gradient background-image', () => {
    const backgroundImage = getComputedStyle(document.body).backgroundImage
    expect(backgroundImage).toContain('gradient')
  })

  it('applying style.css gives the body a background-color that is set and not white', () => {
    const background = getComputedStyle(document.body).backgroundColor.toLowerCase()
    expect(background).not.toBe('')
    expect(background).not.toBe('transparent')
    expect(background).not.toBe('rgba(0, 0, 0, 0)')
    expect(['white', '#fff', '#ffffff', 'rgb(255, 255, 255)']).not.toContain(background)
  })

  it('applying style.css gives .todo-card a max-width and auto horizontal margins', () => {
    const container = renderTodos([createTodo('centre the card')])
    const card = container.querySelector('.todo-card') as HTMLElement
    const computed = getComputedStyle(card)
    expect(computed.maxWidth).toMatch(/^\d+(\.\d+)?(px|rem|em|ch)$/)
    expect(computed.marginLeft).toBe('auto')
    expect(computed.marginRight).toBe('auto')
  })

  it('applying style.css gives .todo-card a box-shadow', () => {
    const container = renderTodos([createTodo('elevate the card')])
    const card = container.querySelector('.todo-card') as HTMLElement
    const boxShadow = getComputedStyle(card).boxShadow
    expect(boxShadow).not.toBe('')
    expect(boxShadow).not.toBe('none')
  })

  it('applying style.css gives .todo-card non-zero padding and border-radius', () => {
    const container = renderTodos([createTodo('dress the card')])
    const card = container.querySelector('.todo-card') as HTMLElement
    const computed = getComputedStyle(card)
    const nonZeroLength = /^(?!0(px|rem|em|ch)?$)\d+(\.\d+)?(px|rem|em|ch)$/
    expect(computed.paddingTop).toMatch(nonZeroLength)
    expect(computed.borderTopLeftRadius).toMatch(nonZeroLength)
  })

  it('applying style.css centers the h1 and gives it non-zero letter-spacing', () => {
    const container = renderTodos([createTodo('style the title')])
    const heading = container.querySelector('h1') as HTMLElement
    const computed = getComputedStyle(heading)
    expect(computed.textAlign).toBe('center')
    expect(computed.letterSpacing).toMatch(/^-?(?!0(px|rem|em|ch)?$)\d*\.?\d+(px|rem|em|ch)$/)
  })

  it('applying style.css gives the todo list list-style-type none and zero padding-left', () => {
    const container = renderTodos([createTodo('drop the bullets')])
    const list = container.querySelector('.todo-card ul') as HTMLElement
    const computed = getComputedStyle(list)
    expect(computed.listStyleType).toBe('none')
    expect(computed.paddingLeft).toMatch(/^0(px)?$/)
  })

  it('applying style.css gives li.done a line-through text-decoration', () => {
    const container = renderTodos([completeTodo(createTodo('cross me out'))])
    const item = container.querySelector('li.done') as HTMLElement
    const computed = getComputedStyle(item)
    const decoration = `${computed.textDecoration} ${computed.textDecorationLine}`
    expect(decoration).toContain('line-through')
  })

  it('applying style.css gives li.done an opacity less than 1', () => {
    const container = renderTodos([completeTodo(createTodo('fade me out'))])
    const item = container.querySelector('li.done') as HTMLElement
    const opacity = Number.parseFloat(getComputedStyle(item).opacity)
    expect(opacity).toBeGreaterThan(0)
    expect(opacity).toBeLessThan(1)
  })

  it('applying style.css gives li.priority-high a visible left border accent that li.priority-normal lacks', () => {
    const container = renderTodos([createTodo('urgent thing', 'high'), createTodo('ordinary thing')])
    const high = container.querySelector('li.priority-high') as HTMLElement
    const normal = container.querySelector('li.priority-normal') as HTMLElement
    const highBorder = getComputedStyle(high).borderLeftWidth
    const normalBorder = getComputedStyle(normal).borderLeftWidth
    expect(highBorder).toMatch(/^(?!0(px|rem|em|ch)?$)\d+(\.\d+)?(px|rem|em|ch)$/)
    expect(normalBorder).not.toBe(highBorder)
  })

  it('applying style.css gives [role=progressbar] a non-zero height and non-transparent background-color', () => {
    const container = renderTodos([createTodo('show some progress')])
    const bar = container.querySelector('[role=progressbar]') as HTMLElement
    const computed = getComputedStyle(bar)
    expect(computed.height).toMatch(/^(?!0(px|rem|em|ch)?$)\d+(\.\d+)?(px|rem|em|ch)$/)
    expect(computed.backgroundColor).not.toBe('')
    expect(computed.backgroundColor).not.toBe('transparent')
    expect(computed.backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
  })

  it('applying style.css gives .progress-fill a non-transparent background different from the track', () => {
    const container = renderTodos([completeTodo(createTodo('done thing')), createTodo('open thing')])
    const bar = container.querySelector('[role=progressbar]') as HTMLElement
    const fill = container.querySelector('.progress-fill') as HTMLElement
    const fillBackground = getComputedStyle(fill).backgroundColor
    expect(fillBackground).not.toBe('')
    expect(fillBackground).not.toBe('transparent')
    expect(fillBackground).not.toBe('rgba(0, 0, 0, 0)')
    expect(fillBackground).not.toBe(getComputedStyle(bar).backgroundColor)
  })

  it('applying style.css gives .priority-badge a background-color and non-zero border-radius', () => {
    const container = renderTodos([createTodo('badge me', 'high')])
    const badge = container.querySelector('.priority-badge') as HTMLElement
    const computed = getComputedStyle(badge)
    expect(computed.backgroundColor).not.toBe('')
    expect(computed.backgroundColor).not.toBe('transparent')
    expect(computed.backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
    expect(computed.borderTopLeftRadius).toMatch(/^(?!0(px|rem|em|ch)?$)\d+(\.\d+)?(px|rem|em|ch|%)$/)
  })

  it('applying style.css gives .todo-card a non-transparent background-color', () => {
    const container = renderTodos([createTodo('style the card')])
    const card = container.querySelector('.todo-card') as HTMLElement
    const background = getComputedStyle(card).backgroundColor
    expect(background).not.toBe('')
    expect(background).not.toBe('transparent')
    expect(background).not.toBe('rgba(0, 0, 0, 0)')
  })
})
