/** Buffers chunks and emits complete lines (handles \r\n and partial chunks). */
export function createLineSplitter(onLine: (line: string) => void): {
  push: (chunk: Buffer | string) => void
  flush: () => void
} {
  let buffer = ''
  return {
    push(chunk: Buffer | string): void {
      buffer += chunk.toString()
      let idx: number
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).replace(/\r$/, '')
        buffer = buffer.slice(idx + 1)
        if (line.length > 0) onLine(line)
      }
    },
    flush(): void {
      const line = buffer.replace(/\r$/, '')
      buffer = ''
      if (line.length > 0) onLine(line)
    }
  }
}

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;?]*[0-9A-Za-z]|\x1b\][^\x07]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g

export function stripAnsi(s: string): string {
  return s.replace(ANSI_RE, '')
}

/** Keeps the head and tail of oversized output so failures stay visible. */
export function capOutput(s: string, max = 60_000): string {
  if (s.length <= max) return s
  const half = Math.floor(max / 2)
  return `${s.slice(0, half)}\n\n… [${s.length - max} characters omitted by tdex] …\n\n${s.slice(-half)}`
}
