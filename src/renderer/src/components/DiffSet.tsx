import { useState } from 'react'
import type { FileChange } from '@shared/types'
import { MonacoDiff } from './Monaco'

const KIND_LABEL = { created: 'A', modified: 'M', deleted: 'D' } as const

/** A reviewable set of file changes: file list on top, unified diff below. */
export function DiffSet({ changes, height = '320px' }: { changes: FileChange[]; height?: string }): React.JSX.Element {
  const [selected, setSelected] = useState(0)

  if (changes.length === 0) {
    return <div className="diff-empty">No file changes were detected by tdex.</div>
  }
  const current = changes[Math.min(selected, changes.length - 1)]

  return (
    <div className="diffset">
      <div className="diffset-files">
        {changes.map((c, i) => (
          <button
            key={c.path}
            className={`diffset-file ${i === selected ? 'active' : ''}`}
            onClick={() => setSelected(i)}
          >
            <span className={`change-kind change-${c.kind}`}>{KIND_LABEL[c.kind]}</span>
            <span className="diffset-path">{c.path}</span>
          </button>
        ))}
      </div>
      <MonacoDiff path={current.path} before={current.before} after={current.after} height={height} />
    </div>
  )
}
