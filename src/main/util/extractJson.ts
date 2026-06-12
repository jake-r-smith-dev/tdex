/**
 * Harnesses are asked to reply with "ONLY JSON", but LLMs love prose and
 * code fences. This extracts the first parseable JSON object from a reply.
 */
export function extractJson<T>(text: string): T | null {
  if (!text) return null
  const trimmed = text.trim()

  const direct = tryParse<T>(trimmed)
  if (direct !== null) return direct

  // Fenced block: ```json ... ```
  const fence = /```(?:json)?\s*([\s\S]*?)```/g
  let m: RegExpExecArray | null
  while ((m = fence.exec(trimmed)) !== null) {
    const parsed = tryParse<T>(m[1].trim())
    if (parsed !== null) return parsed
  }

  // Balanced-brace scan from each '{' until a valid object parses.
  for (let start = trimmed.indexOf('{'); start !== -1; start = trimmed.indexOf('{', start + 1)) {
    const candidate = scanBalanced(trimmed, start)
    if (candidate !== null) {
      const parsed = tryParse<T>(candidate)
      if (parsed !== null) return parsed
    }
  }
  return null
}

function tryParse<T>(s: string): T | null {
  try {
    const v = JSON.parse(s)
    return typeof v === 'object' && v !== null ? (v as T) : null
  } catch {
    return null
  }
}

/** Returns the substring from `start` to the brace that balances it, or null. */
function scanBalanced(s: string, start: number): string | null {
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < s.length; i++) {
    const c = s[i]
    if (inString) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') inString = true
    else if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) return s.slice(start, i + 1)
    }
  }
  return null
}
