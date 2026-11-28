import type { JournalRow } from './api'

export interface Group {
  key: string
  label: string
  rows: JournalRow[]
}

export const fold = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .trim()

/** Local calendar day of a timestamp, "2026-11-27": the key that groups a day's journals. */
export function dayKey(ms: number): string {
  const d = new Date(ms)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

const DAY = { weekday: 'long', day: 'numeric', month: 'long' } as const
const DAY_THIS_YEAR = new Intl.DateTimeFormat('es', DAY)
const DAY_OTHER_YEAR = new Intl.DateTimeFormat('es', {
  ...DAY,
  year: 'numeric',
})

/** "Viernes, 27 de noviembre", with the year only when it is not this one. */
export function dayLabel(ms: number, now: number = Date.now()): string {
  const sameYear = new Date(ms).getFullYear() === new Date(now).getFullYear()
  const label = (sameYear ? DAY_THIS_YEAR : DAY_OTHER_YEAR).format(new Date(ms))
  return label.charAt(0).toUpperCase() + label.slice(1)
}

/** Journals grouped by the day they started, newest day first (rows keep their order within a day). */
export function groupByDay(rows: ReadonlyArray<JournalRow>): Group[] {
  const groups = new Map<string, Group>()
  for (const row of [...rows].sort((a, b) => b.startedAt - a.startedAt)) {
    const key = dayKey(row.startedAt)
    const group = groups.get(key) ?? {
      key,
      label: dayLabel(row.startedAt),
      rows: [],
    }
    group.rows.push(row)
    groups.set(key, group)
  }
  return [...groups.values()]
}

export const NO_TOPIC = 'Sin tema'

/**
 * Journals grouped by the topics their summary raised. A journal appears under each of its topics (same topic
 * written differently, "Hermana Ana" and "hermana ana", is one group); the ones without topics go last. Biggest
 * topic first, then alphabetical.
 */
export function groupByTopic(rows: ReadonlyArray<JournalRow>): Group[] {
  const groups = new Map<string, Group>()
  const none: JournalRow[] = []
  for (const row of rows) {
    const topics = row.summary?.raised ?? []
    const seen = new Set<string>()
    for (const topic of topics) {
      const key = fold(topic)
      if (!key || seen.has(key)) continue
      seen.add(key)
      const group = groups.get(key) ?? { key, label: topic.trim(), rows: [] }
      group.rows.push(row)
      groups.set(key, group)
    }
    if (seen.size === 0) none.push(row)
  }
  const sorted = [...groups.values()].sort(
    (a, b) =>
      b.rows.length - a.rows.length || a.label.localeCompare(b.label, 'es'),
  )
  return none.length > 0
    ? [...sorted, { key: '', label: NO_TOPIC, rows: none }]
    : sorted
}
