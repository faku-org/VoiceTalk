import { useState } from 'react'
import { correctUtterance, markUtterance, type ReviewLine } from './api'

interface Edit {
  text?: string
  marked?: boolean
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
        original: line.original ?? e.original ?? null,
      }
    })

  const correct = async (line: ReviewLine, text: string) => {
    const next = text.trim()
    if (!sessionId || !next || next === line.text) return
    setError(null)
    patch(line.id, { text: next, original: line.original ?? line.text })
    try {
      await correctUtterance(sessionId, line.id, next)
    } catch {
      patch(line.id, { text: line.text })
      setError('No se pudo guardar la corrección.')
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

  return { merge, correct, toggleMark, error, canEdit: sessionId !== null }
}
