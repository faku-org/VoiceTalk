import {
  Fragment,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { Bookmark, BookmarkPlus, Highlighter } from 'lucide-react'
import { highlightedWords, rangeText, replaceRange, tokenize } from './text'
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
  /** Marks the whole line. */
  onMark: (line: ReviewLine) => void
  /** Marks (or unmarks) a stretch of words inside the line. */
  onHighlight: (line: ReviewLine, snippet: string, on: boolean) => void
}

interface Editing {
  from: number
  to: number
  value: string
}

/**
 * One line of the journal. Click a word, or select several, and fix what they say (Enter) or mark them. A corrected
 * line says what was heard in its tooltip. The bookmark marks the whole line.
 */
export function EditableLine({
  line,
  editable,
  fresh = false,
  onCorrect,
  onMark,
  onHighlight,
}: Props) {
  const words = tokenize(line.text)
  const lit = highlightedWords(line.text, line.highlights)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [remember, setRemember] = useState(true)
  const box = useRef<HTMLSpanElement>(null)
  const text = useRef<HTMLParagraphElement>(null)

  const open = (from: number, to: number) =>
    setEditing({ from, to, value: rangeText(line.text, from, to) })

  // A click opens that word; a selection opens every word it touches. Either way the editor takes their place.
  const pointer = (event: MouseEvent) => {
    if (!editable || editing) return
    const selection = window.getSelection()
    const host = text.current
    if (!host) return
    if (selection && !selection.isCollapsed) {
      const touched = Array.from(host.querySelectorAll<HTMLElement>('[data-i]'))
        .filter((el) => selection.containsNode(el, true))
        .map((el) => Number(el.dataset.i))
      if (touched.length > 0) {
        selection.removeAllRanges()
        open(Math.min(...touched), Math.max(...touched))
      }
      return
    }
    const word = (event.target as HTMLElement).closest<HTMLElement>('[data-i]')
    if (word) open(Number(word.dataset.i), Number(word.dataset.i))
  }

  const commit = () => {
    if (!editing) return
    const { from, to } = editing
    const value = editing.value.trim()
    setEditing(null)
    if (value === rangeText(line.text, from, to)) return
    const single = from === to && value !== '' && !/\s/.test(value)
    const target = words[from]
    onCorrect(
      line,
      replaceRange(line.text, from, to, value),
      remember && single && target ? { term: value, heard: target.core } : null,
    )
  }

  // The field and its toggles are one editor: leaving to one of them does not close it.
  const leave = (event: FocusEvent) => {
    if (box.current?.contains(event.relatedTarget as Node | null)) return
    commit()
  }

  const rangeLit = (from: number, to: number) => {
    for (let i = from; i <= to; i++) if (!lit.has(i)) return false
    return true
  }

  const renderWord = (index: number) => {
    const word = words[index]!
    const style = { '--i': index } as CSSProperties
    const mark = lit.has(index) ? 'bg-accent/25 ' : ''
    const cls = `${fresh ? 'word-rise ' : ''}${mark}inline-block rounded-sm`
    return editable ? (
      <span
        role="button"
        tabIndex={0}
        data-word=""
        data-i={index}
        style={style}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            open(index, index)
          }
        }}
        className={`${cls} cursor-text hover:underline hover:decoration-dotted hover:underline-offset-4 ${focusRing}`}
      >
        {word.raw}
      </span>
    ) : (
      <span data-word="" data-i={index} style={style} className={cls}>
        {word.raw}
      </span>
    )
  }

  const renderEditor = (state: Editing) => {
    const first = words[state.from]!
    const last = words[state.to]!
    const on = rangeLit(state.from, state.to)
    const single = state.from === state.to
    const heard = rangeText(line.text, state.from, state.to)
    return (
      <span
        key={`edit-${state.from}`}
        ref={box}
        onBlur={leave}
        className="mr-1 inline-flex flex-wrap items-center gap-1 align-baseline"
      >
        {first.lead}
        <input
          autoFocus
          aria-label={`Corregir «${heard}»`}
          value={state.value}
          size={Math.max(4, state.value.length + 1)}
          onChange={(e) => setEditing({ ...state, value: e.target.value })}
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
        {last.trail}
        <button
          type="button"
          aria-pressed={on}
          aria-label={
            on ? 'Quitar la marca de la selección' : 'Marcar la selección'
          }
          title={on ? 'Quitar la marca' : 'Marcar'}
          onClick={() => {
            onHighlight(line, heard, !on)
            setEditing(null)
          }}
          className={`grid size-6 place-items-center rounded-md ${
            on ? 'text-accent' : 'text-muted'
          } ${focusRing}`}
        >
          <Highlighter className="size-3.5" aria-hidden="true" />
        </button>
        {single && (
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
        )}
      </span>
    )
  }

  const nodes: ReactNode[] = []
  for (let i = 0; i < words.length; i++) {
    if (editing && i === editing.from) {
      nodes.push(renderEditor(editing))
      i = editing.to
      continue
    }
    nodes.push(
      <Fragment key={i}>
        {renderWord(i)}
        {i < words.length - 1 && (
          <span className={lit.has(i) && lit.has(i + 1) ? 'bg-accent/25' : ''}>
            {' '}
          </span>
        )}
      </Fragment>,
    )
  }

  return (
    <li
      className="group flex items-start gap-2"
      data-fresh={fresh ? '' : undefined}
    >
      <p
        ref={text}
        onMouseUp={pointer}
        className="min-w-0 flex-1 select-text"
        title={line.original ? `Se oyó: ${line.original}` : undefined}
      >
        {nodes}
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
