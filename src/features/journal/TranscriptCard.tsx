import { useEffect, useLayoutEffect, useRef } from 'react'
import { useReducedMotion } from 'motion/react'
import type { CallLevels } from '@/features/call/use-call'
import type { ReviewLine } from './api'
import { EditableLine, type Remember } from './EditableLine'
import { VoiceMound, type MoundHandle } from './VoiceMound'

/**
 * The journal's page: what was said, line by line, over the voice mound. Click a word to fix it, bookmark a line
 * to mark it. A new line's words rise into place while pieces fly up to them from the mound.
 */
export function TranscriptCard({
  lines,
  levels,
  listening,
  editable,
  empty,
  onCorrect,
  onMark,
}: {
  lines: ReadonlyArray<ReviewLine>
  levels: CallLevels
  /** The mic is open and not paused: the mound glows and moves. */
  listening: boolean
  editable: boolean
  empty: string
  onCorrect: (line: ReviewLine, text: string, remember: Remember | null) => void
  onMark: (line: ReviewLine) => void
}) {
  const card = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLLIElement>(null)
  const mound = useRef<MoundHandle>(null)
  const reduced = useReducedMotion()
  const lastId = lines.at(-1)?.id

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' })
  }, [lines.length])

  // Pieces fly to the words of the line that just arrived.
  useLayoutEffect(() => {
    if (reduced || !listening || !lastId) return
    const host = card.current
    if (!host) return
    const origin = host.getBoundingClientRect()
    const words = host.querySelectorAll('[data-fresh] [data-word]')
    const points = Array.from(words, (w) => {
      const r = w.getBoundingClientRect()
      return {
        x: r.left - origin.left + r.width / 2,
        y: r.top - origin.top + r.height / 2,
      }
    })
    mound.current?.burst(points)
  }, [lastId, reduced, listening])

  return (
    <div
      ref={card}
      className="relative flex min-h-64 w-full flex-col overflow-hidden rounded-3xl border border-border bg-surface-2"
    >
      <VoiceMound ref={mound} levels={levels} listening={listening} />
      <ol
        aria-label="Transcripción del diario"
        aria-live="polite"
        className="relative z-10 max-h-[40dvh] flex-1 space-y-2 overflow-y-auto px-5 pt-5 pb-16 text-body-lg leading-relaxed"
      >
        {lines.length === 0 && <li className="text-muted">{empty}</li>}
        {lines.map((line) => (
          <EditableLine
            key={line.id}
            line={line}
            editable={editable}
            fresh={line.id === lastId && listening}
            onCorrect={onCorrect}
            onMark={onMark}
          />
        ))}
        <li ref={end} aria-hidden="true" />
      </ol>
    </div>
  )
}
