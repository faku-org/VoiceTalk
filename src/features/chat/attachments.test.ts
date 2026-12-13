import { describe, expect, test } from 'bun:test'
import {
  addAttachments,
  appendDictation,
  baseName,
  filterPickable,
  mentionAt,
  pathAttachment,
  removeMention,
  toWire,
  MAX_ATTACHMENTS,
} from './attachments'

describe('mentionAt', () => {
  test('an @ at the start or after a space opens a mention', () => {
    expect(mentionAt('@vi', 3)).toEqual({ start: 0, query: 'vi' })
    expect(mentionAt('mirá @', 6)).toEqual({ start: 5, query: '' })
    expect(mentionAt('mirá @via', 9)).toEqual({ start: 5, query: 'via' })
  })
  test('an email or a finished word is not a mention', () => {
    expect(mentionAt('hola a@b', 8)).toBeNull()
    expect(mentionAt('@viaje y más', 12)).toBeNull()
    expect(mentionAt('sin arroba', 10)).toBeNull()
  })
  test('only what is before the caret counts', () => {
    expect(mentionAt('@vi después', 3)).toEqual({ start: 0, query: 'vi' })
  })
})

describe('removeMention', () => {
  test('drops the @word and keeps the rest readable', () => {
    const text = 'mirá @via por favor'
    const m = mentionAt(text, 9)!
    expect(removeMention(text, 9, m)).toEqual({
      text: 'mirá  por favor',
      caret: 5,
    })
    const tight = 'a@via'
    expect(removeMention('hola @via', 9, mentionAt('hola @via', 9)!).text).toBe(
      'hola ',
    )
    expect(tight).toBe('a@via')
  })
})

describe('attachments', () => {
  test('names a path by its last segment', () => {
    expect(baseName('C:\\Proyectos\\app\\')).toBe('app')
    expect(baseName('/home/x/notas.md')).toBe('notas.md')
    expect(baseName('solo')).toBe('solo')
  })
  test('no repeats, no more than the limit', () => {
    const one = pathAttachment('C:\\a')
    expect(addAttachments([one], [one])).toHaveLength(1)
    const many = Array.from({ length: 12 }, (_, i) => pathAttachment(`/p${i}`))
    expect(addAttachments([], many)).toHaveLength(MAX_ATTACHMENTS)
  })
  test('wire shape drops the labels', () => {
    expect(
      toWire([
        { kind: 'session', id: 's1', label: 'Viaje' },
        pathAttachment('/x/y'),
      ]),
    ).toEqual([
      { kind: 'session', id: 's1' },
      { kind: 'path', path: '/x/y' },
    ])
  })
})

describe('filterPickable', () => {
  const list = [
    { id: 'a', title: 'Viaje a la montaña', startedAt: 1 },
    { id: 'b', title: 'Reunión de trabajo', startedAt: 3 },
    { id: 'c', title: null, startedAt: 2 },
  ]
  test('newest first with an empty query', () => {
    expect(filterPickable(list, '').map((s) => s.id)).toEqual(['b', 'c', 'a'])
  })
  test('ignores accents and case', () => {
    expect(filterPickable(list, 'MONTANA').map((s) => s.id)).toEqual(['a'])
    expect(filterPickable(list, 'reunion').map((s) => s.id)).toEqual(['b'])
  })
})

describe('appendDictation', () => {
  test('joins with one space', () => {
    expect(appendDictation('hola', ' mundo ')).toBe('hola mundo')
    expect(appendDictation('hola ', 'mundo')).toBe('hola mundo')
    expect(appendDictation('', 'mundo')).toBe('mundo')
    expect(appendDictation('hola', '  ')).toBe('hola')
  })
})
