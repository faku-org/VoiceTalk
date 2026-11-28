import { describe, expect, test } from 'bun:test'
import type { JournalRow } from './api'
import { NO_TOPIC, dayKey, groupByDay, groupByTopic } from './group'

const row = (id: string, startedAt: number, raised?: string[]): JournalRow => ({
  id,
  title: null,
  startedAt,
  endedAt: null,
  source: 'journal',
  utteranceCount: 1,
  summary: raised ? { summary: 's', raised } : null,
})

const at = (y: number, m: number, d: number, h = 12) =>
  new Date(y, m - 1, d, h).getTime()

describe('groupByDay', () => {
  test('groups by local day, newest first', () => {
    const groups = groupByDay([
      row('a', at(2026, 11, 26, 9)),
      row('b', at(2026, 11, 27, 8)),
      row('c', at(2026, 11, 27, 20)),
    ])
    expect(groups.map((g) => g.key)).toEqual(['2026-11-27', '2026-11-26'])
    expect(groups[0]!.rows.map((r) => r.id)).toEqual(['c', 'b'])
  })
  test('dayKey pads month and day', () => {
    expect(dayKey(at(2026, 3, 4))).toBe('2026-03-04')
  })
})

describe('groupByTopic', () => {
  test('a journal appears under each topic; spelling variants are one group', () => {
    const groups = groupByTopic([
      row('a', 1, ['Hermana Ana', 'Viaje']),
      row('b', 2, ['hermana ana']),
      row('c', 3, ['Oficina']),
    ])
    expect(groups.map((g) => [g.label, g.rows.map((r) => r.id)])).toEqual([
      ['Hermana Ana', ['a', 'b']],
      ['Oficina', ['c']],
      ['Viaje', ['a']],
    ])
  })
  test('journals without topics go last under "Sin tema"', () => {
    const groups = groupByTopic([
      row('a', 1),
      row('b', 2, ['Viaje']),
      row('c', 3, []),
    ])
    expect(groups.at(-1)).toMatchObject({ label: NO_TOPIC })
    expect(groups.at(-1)!.rows.map((r) => r.id)).toEqual(['a', 'c'])
  })
})
