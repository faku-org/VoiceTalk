import type { VocabularyTerm } from '@/app/prefsTypes'

export const VOCABULARY_MAX = 100

/** A row as typed: the mis-hearings are one comma-separated string. */
export interface VocabularyDraft {
  term: string
  misheard: string
}

export function toDraft(terms: VocabularyTerm[]): VocabularyDraft[] {
  return terms.map((t) => ({ term: t.term, misheard: t.misheard.join(', ') }))
}

/** Drops blank rows and trims; the rest is what gets saved. */
export function fromDraft(rows: VocabularyDraft[]): VocabularyTerm[] {
  return rows.flatMap((row) => {
    const term = row.term.trim()
    if (!term) return []
    const misheard = row.misheard
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean)
    return [{ term, misheard }]
  })
}

export function validateVocabulary(rows: VocabularyDraft[]): string | null {
  const terms = fromDraft(rows)
  if (terms.length > VOCABULARY_MAX)
    return `El vocabulario admite hasta ${VOCABULARY_MAX} palabras.`
  if (
    terms.some(
      (t) => t.term.length > 60 || t.misheard.some((m) => m.length > 60),
    )
  )
    return 'Cada palabra admite hasta 60 caracteres.'
  if (terms.some((t) => t.misheard.length > 10))
    return 'Cada palabra admite hasta 10 formas mal oídas.'
  return null
}
