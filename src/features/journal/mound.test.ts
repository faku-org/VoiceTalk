import { describe, expect, test } from 'bun:test'
import { MURMUR, columnHeights } from './mound'

describe('columnHeights', () => {
  test('rests low and never reaches zero', () => {
    const h = columnHeights(40, 0, 0)
    expect(Math.max(...h)).toBeLessThanOrEqual(MURMUR.rest)
    expect(Math.min(...h)).toBeGreaterThan(2)
  })
  test('the crest is in the middle and rises with the voice', () => {
    const quiet = columnHeights(41, 0.1, 1)
    const loud = columnHeights(41, 1, 1)
    expect(Math.max(...loud)).toBeGreaterThan(Math.max(...quiet))
    expect(loud[20]!).toBeGreaterThan(loud[0]!)
    expect(loud[20]!).toBeGreaterThan(loud[40]!)
  })
  test('stays inside the shape height and tolerates bad levels', () => {
    expect(Math.max(...columnHeights(30, 5, 3))).toBeLessThanOrEqual(
      MURMUR.height,
    )
    expect(columnHeights(30, -2, 3)).toEqual(columnHeights(30, 0, 3))
    expect(columnHeights(1, 1, 0)).toHaveLength(1)
  })
})
