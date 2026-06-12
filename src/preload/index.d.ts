import type { TdexApi } from '../shared/ipc'

declare global {
  interface Window {
    tdex: TdexApi
  }
}

export {}
