import React from 'react'
import { createRoot } from 'react-dom/client'
import './monacoSetup'
import './styles.css'
import { App } from './App'
import { useStore } from './store'

document.body.classList.add(`platform-${window.tdex.platform}`)

window.tdex.onSnapshot((snap) => {
  useStore.getState().setSnapshot(snap)
})

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
