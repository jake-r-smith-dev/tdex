# demo-todo

A tiny vitest project for trying out tdex.

```sh
npm install
```

To view the demo todo app in the browser:

```sh
npm run dev
```

Then open this folder in tdex and ask for a feature, e.g.:

> Add a priority field to todos: 'high' | 'normal' | 'low', defaulting to 'normal',
> plus a sortByPriority(todos) function that orders high → normal → low and is stable
> for equal priorities.

Watch tdex plan it, prove each failing test to you, implement minimally, and offer a
refactor after every green.
