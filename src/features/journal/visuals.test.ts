import { describe, expect, test } from 'bun:test'
import { Briefcase, Coins, Tag } from 'lucide-react'
import { formatValue, parseVisuals, pieShares } from './visuals'
import { topicIcon } from './topicIcons'

const chart = {
  type: 'chart',
  kind: 'bar',
  title: 'Gastos',
  unit: '€',
  points: [
    { label: 'Alquiler', value: 600 },
    { label: 'Comida', value: 250 },
  ],
}

describe('parseVisuals', () => {
  test('reads the three blocks of the catalog', () => {
    const json = JSON.stringify([
      chart,
      { type: 'stats', items: [{ label: 'Total', value: '850 €' }] },
      { type: 'flow', steps: ['A', 'B'] },
    ])
    expect(parseVisuals(json).map((v) => v.type)).toEqual([
      'chart',
      'stats',
      'flow',
    ])
  })

  test('drops bad blocks and survives bad JSON', () => {
    expect(parseVisuals('no json')).toEqual([])
    expect(parseVisuals(null)).toEqual([])
    expect(parseVisuals('{"a":1}')).toEqual([])
    const json = JSON.stringify([
      { type: 'script' },
      { ...chart, kind: 'radar' },
      { ...chart, points: [chart.points[0]] },
      {
        ...chart,
        kind: 'pie',
        points: [
          { label: 'a', value: -1 },
          { label: 'b', value: 2 },
        ],
      },
      chart,
    ])
    expect(parseVisuals(json)).toHaveLength(1)
  })

  test('at most three', () => {
    expect(parseVisuals(JSON.stringify(Array(8).fill(chart)))).toHaveLength(3)
  })
})

describe('chart helpers', () => {
  test('pie shares add up to one', () => {
    expect(
      pieShares([
        { label: 'a', value: 1 },
        { label: 'b', value: 3 },
      ]),
    ).toEqual([0.25, 0.75])
    expect(
      pieShares([
        { label: 'a', value: 0 },
        { label: 'b', value: 0 },
      ]),
    ).toEqual([0.5, 0.5])
  })
  test('values keep their unit', () => {
    expect(formatValue(0.5, '')).toBe('0,5')
    expect(formatValue(12, '€')).toBe('12 €')
  })
})

describe('topicIcon', () => {
  test('matches by meaning, ignoring accents and case', () => {
    expect(topicIcon('Presupuesto')).toBe(Coins)
    expect(topicIcon('ENTREVISTA de trabajo')).toBe(Briefcase)
    expect(topicIcon('Marta')).toBe(Tag)
  })
})
