import type { VocabularyTerm } from '@/app/prefsTypes'

export interface Token {
  /** The word as written, with its punctuation: "Heater,". */
  raw: string
  /** Punctuation before and after, kept when the word is corrected. */
  lead: string
  core: string
  trail: string
}

const AFFIX = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/su

/** Splits a line into words by whitespace; each keeps its punctuation apart, so fixing a word keeps the comma. */
export function tokenize(text: string): Token[] {
  return (text.match(/\S+/g) ?? []).map((raw) => {
    const [, lead = '', core = raw, trail = ''] = AFFIX.exec(raw) ?? []
    return { raw, lead, core, trail }
  })
}

/**
 * Replaces the word at `index` with `replacement` (its punctuation stays). An empty replacement removes the
 * word. Whitespace between the other words is normalized to one space.
 */
export function replaceToken(
  text: string,
  index: number,
  replacement: string,
): string {
  const words = tokenize(text)
  const target = words[index]
  if (!target) return text
  const next = replacement.trim()
  const parts = words.map((w, i) =>
    i === index ? (next ? `${w.lead}${next}${w.trail}` : '') : w.raw,
  )
  return parts.filter(Boolean).join(' ')
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * Adds a correction to the user's vocabulary: `term` is what it should say, `heard` what the STT wrote.
 * An existing term gets the new mis-hearing; the list keeps its order and its size limit.
 */
export function addVocabulary(
  list: VocabularyTerm[],
  term: string,
  heard: string,
  max = 100,
): VocabularyTerm[] {
  const t = term.trim()
  const h = heard.trim()
  if (!t) return list
  const i = list.findIndex((v) => same(v.term, t))
  if (i >= 0) {
    const existing = list[i]!
    if (!h || same(h, t) || existing.misheard.some((m) => same(m, h)))
      return list
    const misheard = [...existing.misheard, h].slice(-10)
    return list.map((v, k) => (k === i ? { ...v, misheard } : v))
  }
  if (list.length >= max) return list
  return [...list, { term: t, misheard: h && !same(h, t) ? [h] : [] }]
}
