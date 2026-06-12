import { useEffect, useRef } from 'react'
import type { ActivityEntry } from '@shared/types'

const SOURCE_ICON: Record<ActivityEntry['source'], string> = {
  harness: '🤖',
  runner: '🧪',
  tdex: '◆'
}

export function ActivityFeed({
  entries,
  open
}: {
  entries: ActivityEntry[]
  open: boolean
}): React.JSX.Element {
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' })
  }, [entries.length])

  return (
    <details className="activity" open={open}>
      <summary>
        Agent activity <span className="activity-count">{entries.length}</span>
      </summary>
      <div className="activity-log">
        {entries.slice(-200).map((e, i) => (
          <div key={i} className={`activity-line activity-${e.kind}`}>
            <span className="activity-icon">{SOURCE_ICON[e.source]}</span>
            <span className="activity-text">{e.text}</span>
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </details>
  )
}
