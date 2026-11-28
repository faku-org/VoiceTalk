import { describe, expect, test } from 'bun:test'
import { parseSummary, SUMMARY_PROMPT } from '../src/notes/summary.ts'
import { MAX_VISUALS, parseVisuals } from '../src/notes/visuals.ts'
import { SqliteSummaryRepo } from '../src/notes/repo.ts'
import { openDb } from '../src/db/index.ts'

const chart = {
  type: 'chart',
  kind: 'pie',
  title: 'Gastos del mes',
  unit: '€',
  points: [
    { label: 'Alquiler', value: 600 },
    { label: 'Comida', value: 250 },
  ],
}

describe('parseVisuals', () => {
  test('keeps valid blocks of the catalog', () => {
    const flow = { type: 'flow', steps: ['Idea', 'Prueba'] }
    const stats = { type: 'stats', items: [{ label: 'Total', value: '850 €' }] }
    expect<unknown>(parseVisuals([chart, flow, stats])).toEqual([
      chart,
      flow,
      stats,
    ])
  })

  test('drops what is outside the catalog or malformed, one block at a time', () => {
    const bad = [
      { type: 'script', src: 'x' },
      { ...chart, kind: 'radar' },
      { ...chart, points: [{ label: 'solo uno', value: 1 }] },
      { ...chart, points: [{ label: 'a', value: 'mucho' }, chart.points[1]] },
      { type: 'flow', steps: ['uno'] },
      'texto',
      null,
    ]
    expect<unknown>(parseVisuals([...bad, chart])).toEqual([chart])
    expect(parseVisuals('no es lista')).toEqual([])
  })

  test('caps the number of blocks', () => {
    expect(parseVisuals(Array.from({ length: 9 }, () => chart))).toHaveLength(
      MAX_VISUALS,
    )
  })
})

describe('summary with visuals', () => {
  test('a good block rides along and a bad one never sinks the summary', () => {
    const ok = parseSummary(
      JSON.stringify({ summary: 'Gastó 850 €.', visuals: [chart] }),
    )
    expect<unknown>(ok?.visuals).toEqual([chart])
    const mixed = parseSummary(
      JSON.stringify({ summary: 'Algo.', visuals: [{ type: 'x' }, chart] }),
    )
    expect(mixed?.summary).toBe('Algo.')
    expect<unknown>(mixed?.visuals).toEqual([chart])
    const wrong = parseSummary('{"summary":"Algo.","visuals":"nada"}')
    expect(wrong?.summary).toBe('Algo.')
    expect(wrong?.visuals).toEqual([])
  })

  test('the prompt teaches the catalog', () => {
    expect(SUMMARY_PROMPT).toContain('"visuals"')
    expect(SUMMARY_PROMPT).toContain('"type":"chart"')
  })

  test('the repo stores and reads them back', () => {
    const db = openDb(':memory:')
    db.run(
      "INSERT INTO sessions (id, started_at, status, location, source) VALUES ('s1', 1, 'ended', '', 'journal')",
    )
    const repo = new SqliteSummaryRepo(db)
    repo.save({
      sessionId: 's1',
      summary: 'Resumen.',
      openQuestions: [],
      raised: [],
      visuals: parseVisuals([chart]),
    })
    expect<unknown>(repo.get('s1')?.visuals).toEqual([chart])
  })
})
