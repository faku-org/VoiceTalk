import { useState } from 'react'
import { highlightedWords, tokenize } from './text'
import {
  correctUtterance,
  highlightUtterance,
  markUtterance,
  type ReviewLine,
} from './api'

const sameWords = (s: string) =>
  tokenize(s)
    .map((w) => w.core.toLowerCase())
    .join(' ')

interface Edit {
  text?: string
  marked?: boolean
  highlights?: string[]
  original?: string
}

/**
 * Corrections and marks of the lines of one session, applied at once on screen and then sent to core. If core
 * refuses, the line goes back to how it was and `error` says so. `sessionId` is null until core reports it.
 */
export function useLineEdits(sessionId: string | null) {
  const [edits, setEdits] = useState<Record<string, Edit>>({})
  const [error, setError] = useState<string | null>(null)

  const patch = (id: string, next: Edit | null) =>
    setEdits((prev) => {
      const { [id]: _drop, ...rest } = prev
      return next ? { ...rest, [id]: { ...prev[id], ...next } } : rest
    })

  /** The lines with the user's edits on top of what core sent. */
  const merge = (lines: ReadonlyArray<ReviewLine>): ReviewLine[] =>
    lines.map((line) => {
      const e = edits[line.id]
      if (!e) return line
      return {
        ...line,
        text: e.text ?? line.text,
        marked: e.marked ?? line.marked,
        highlights: e.highlights ?? line.highlights,
        original: line.original ?? e.original ?? null,
      }
    })

  const correct = async (line: ReviewLine, text: string) => {
    const next = text.trim()
    if (!sessionId || !next || next === line.text) return
    setError(null)
    // A marked stretch that the correction rewrote goes with it (core does the same).
    const kept = line.highlights.filter(
      (h) => highlightedWords(next, [h]).size > 0,
    )
    patch(line.id, {
      text: next,
      highlights: kept,
      original: line.original ?? line.text,
    })
    try {
      await correctUtterance(sessionId, line.id, next)
    } catch {
      patch(line.id, { text: line.text, highlights: line.highlights })
      setError('No se pudo guardar la corrección.')
    }
  }

  /** Marks or unmarks a stretch of words inside a line. */
  const highlight = async (line: ReviewLine, snippet: string, on: boolean) => {
    const text = snippet.trim()
    if (!sessionId || !text) return
    const key = sameWords(text)
    const rest = line.highlights.filter((h) => sameWords(h) !== key)
    setError(null)
    patch(line.id, { highlights: on ? [...rest, text] : rest })
    try {
      await highlightUtterance(sessionId, line.id, text, on)
    } catch {
      patch(line.id, { highlights: line.highlights })
      setError('No se pudo guardar la marca.')
    }
  }

  const toggleMark = async (line: ReviewLine) => {
    if (!sessionId) return
    const marked = !line.marked
    setError(null)
    patch(line.id, { marked })
    try {
      await markUtterance(sessionId, line.id, marked)
    } catch {
      patch(line.id, { marked: line.marked })
      setError('No se pudo guardar la marca.')
    }
  }

  return {
    merge,
    correct,
    toggleMark,
    highlight,
    error,
    canEdit: sessionId !== null,
  }
}
