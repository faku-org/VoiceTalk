import { describe, expect, test } from 'bun:test'
import { valueAt } from './sliderValue'

describe('valueAt', () => {
  test('maps the pointer ratio to the range and snaps to the step', () => {
    expect(valueAt(0, 0, 1, 0.05)).toBe(0)
    expect(valueAt(1, 0, 1, 0.05)).toBe(1)
    expect(valueAt(0.5, 0, 1, 0.05)).toBe(0.5)
    expect(valueAt(0.52, 0, 1, 0.05)).toBe(0.5)
    expect(valueAt(0.53, 0, 1, 0.05)).toBe(0.55)
  })
  test('no float noise (0.15, not 0.15000000000000002)', () => {
    expect(valueAt(0.15, 0, 1, 0.05)).toBe(0.15)
    expect(valueAt(0.3, 0, 1, 0.1)).toBe(0.3)
  })
  test('clamps outside the track and honours min / max', () => {
    expect(valueAt(-1, 0, 1, 0.05)).toBe(0)
    expect(valueAt(2, 0, 1, 0.05)).toBe(1)
    expect(valueAt(0.5, 0, 360, 1)).toBe(180)
    expect(valueAt(0.5, 10, 20, 1)).toBe(15)
  })
})
