import { useRef, useState, type CSSProperties, type FocusEvent } from 'react'
import { Bookmark, BookmarkPlus } from 'lucide-react'
import { replaceToken, tokenize } from './text'
import type { ReviewLine } from './api'

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

export interface Remember {
  /** What it should say. */
  term: string
  /** What the STT wrote. */
  heard: string
}

interface Props {
  line: ReviewLine
  /** Words and marks can be changed. False while core has not told the session id yet. */
  editable: boolean
  /** The newest line: its words rise in one after another. */
  fresh?: boolean
  onCorrect: (line: ReviewLine, text: string, remember: Remember | null) => void
  onMark: (line: ReviewLine) => void
}

/**
 * One line of the journal. Every word is a button: click it, type what it should say, Enter. A corrected line
 * says what was heard in its tooltip. The bookmark marks the line for later.
 */
export function EditableLine({
  line,
  editable,
  fresh = false,
  onCorrect,
  onMark,
}: Props) {
  const words = tokenize(line.text)
  const [editing, setEditing] = useState<{
    index: number
    value: string
  } | null>(null)
  const [remember, setRemember] = useState(true)
  const box = useRef<HTMLSpanElement>(null)

  const commit = () => {
    if (!editing) return
    const target = words[editing.index]
    const value = editing.value.trim()
    setEditing(null)
    if (!target || value === target.core) return
    const single = value !== '' && !/\s/.test(value)
    onCorrect(
      line,
      replaceToken(line.text, editing.index, value),
      remember && single ? { term: value, heard: target.core } : null,
    )
  }

  // The field and its "recordar" toggle are one editor: leaving to the toggle does not close it.
  const leave = (event: FocusEvent) => {
    if (box.current?.contains(event.relatedTarget as Node | null)) return
    commit()
  }

  return (
    <li
      className="group flex items-start gap-2"
      data-fresh={fresh ? '' : undefined}
    >
      <p
        className="min-w-0 flex-1"
        title={line.original ? `Se oyó: ${line.original}` : undefined}
      >
        {words.map((word, index) => {
          const style = { '--i': index } as CSSProperties
          if (editing?.index === index) {
            return (
              <span
                key={index}
                ref={box}
                onBlur={leave}
                className="mr-1 inline-flex items-center gap-1 align-baseline"
              >
                {word.lead}
                <input
                  autoFocus
                  aria-label={`Corregir «${word.core}»`}
                  value={editing.value}
                  size={Math.max(4, editing.value.length + 1)}
                  onChange={(e) => setEditing({ index, value: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      commit()
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      setEditing(null)
                    }
                  }}
                  className={`rounded-md border border-accent bg-surface px-1.5 text-text ${focusRing}`}
                />
                {word.trail}
                <button
                  type="button"
                  aria-pressed={remember}
                  aria-label="Recordar esta corrección para el dictado"
                  title="Recordar esta corrección para el dictado"
                  onClick={() => setRemember((v) => !v)}
                  className={`grid size-6 place-items-center rounded-md ${
                    remember ? 'text-accent' : 'text-muted'
                  } ${focusRing}`}
                >
                  <BookmarkPlus className="size-3.5" aria-hidden="true" />
                </button>
              </span>
            )
          }
          const cls = `${fresh ? 'word-rise ' : ''}mr-1 inline-block`
          return editable ? (
            <button
              key={index}
              type="button"
              data-word=""
              style={style}
              onClick={() => setEditing({ index, value: word.core })}
              className={`${cls} cursor-text rounded-sm text-left hover:underline hover:decoration-dotted hover:underline-offset-4 ${focusRing}`}
            >
              {word.raw}
            </button>
          ) : (
            <span key={index} data-word="" style={style} className={cls}>
              {word.raw}
            </span>
          )
        })}
      </p>
      <button
        type="button"
        disabled={!editable}
        aria-pressed={line.marked}
        aria-label={
          line.marked ? 'Quitar la marca de la línea' : 'Marcar la línea'
        }
        onClick={() => onMark(line)}
        className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-md transition-opacity duration-(--dur-fast) disabled:opacity-30 ${
          line.marked
            ? 'text-accent'
            : 'text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
        } ${focusRing}`}
      >
        <Bookmark
          className="size-4"
          fill={line.marked ? 'currentColor' : 'none'}
          aria-hidden="true"
        />
      </button>
    </li>
  )
}
