// What is attached to the message being written: other sessions (`@`), files and folders (clip, or `<path>`).
// Pure helpers; the composer owns the state and core reads the contents (core/src/chat/attachments.ts).

export type Attachment =
  | { kind: 'session'; id: string; label: string }
  | { kind: 'path'; path: string; label: string }

export const MAX_ATTACHMENTS = 8

/** The last segment of a path, for the chip. */
export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '')
  const i = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return i >= 0 ? trimmed.slice(i + 1) || trimmed : trimmed
}

export const pathAttachment = (path: string): Attachment => ({
  kind: 'path',
  path,
  label: baseName(path),
})

const keyOf = (a: Attachment): string =>
  a.kind === 'session' ? `s:${a.id}` : `p:${a.path}`

/** Adds without repeating and without passing the limit. */
export function addAttachments(
  list: readonly Attachment[],
  more: readonly Attachment[],
): Attachment[] {
  const out = [...list]
  const seen = new Set(out.map(keyOf))
  for (const a of more) {
    if (out.length >= MAX_ATTACHMENTS) break
    if (seen.has(keyOf(a))) continue
    seen.add(keyOf(a))
    out.push(a)
  }
  return out
}

/** The wire shape core takes. */
export function toWire(
  list: readonly Attachment[],
): Array<{ kind: 'session'; id: string } | { kind: 'path'; path: string }> {
  return list.map((a) =>
    a.kind === 'session'
      ? { kind: 'session', id: a.id }
      : { kind: 'path', path: a.path },
  )
}

export interface Mention {
  /** Index of the `@`. */
  start: number
  /** What was typed after it. */
  query: string
}

/** The `@word` the caret is at the end of, when it starts a word. */
export function mentionAt(text: string, caret: number): Mention | null {
  const before = text.slice(0, caret)
  const m = /(^|\s)@([^\s@]*)$/.exec(before)
  if (!m) return null
  return { start: before.length - m[2]!.length - 1, query: m[2]! }
}

/** The text without the `@word` that was just picked (a space is kept between what stays). */
export function removeMention(
  text: string,
  caret: number,
  mention: Mention,
): { text: string; caret: number } {
  const head = text.slice(0, mention.start)
  const tail = text.slice(caret)
  const glue = head && tail && !/\s$/.test(head) && !/^\s/.test(tail) ? ' ' : ''
  return { text: head + glue + tail, caret: head.length + glue.length }
}

export interface Pickable {
  id: string
  title: string | null
  startedAt: number
}

const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()

/** Newest first; the query matches any word of the title, accents and case aside. */
export function filterPickable<T extends Pickable>(
  list: readonly T[],
  query: string,
  limit = 6,
): T[] {
  const q = fold(query.trim())
  return list
    .filter((s) => q === '' || fold(s.title ?? '').includes(q))
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, limit)
}

/** Dictated words go after what is written, with one space between. */
export function appendDictation(value: string, dictated: string): string {
  const add = dictated.trim()
  if (!add) return value
  if (!value || /\s$/.test(value)) return value + add
  return `${value} ${add}`
}
