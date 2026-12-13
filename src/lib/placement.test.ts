import { describe, expect, test } from 'bun:test'
import { place } from './placement'

const viewport = { width: 1000, height: 800 }
const rect = (top: number, left = 100) => ({
  left,
  right: left + 200,
  top,
  bottom: top + 40,
})

describe('place', () => {
  test('opens below when it fits', () => {
    const p = place(rect(100), viewport, 200)
    expect(p.top).toBe(144)
    expect(p.bottom).toBeUndefined()
    expect(p.width).toBe(200)
  })
  test('flips above when there is no room below', () => {
    const p = place(rect(700), viewport, 200)
    expect(p.top).toBeUndefined()
    expect(p.bottom).toBe(800 - 700 + 4)
  })
  test('never taller than the room it has', () => {
    const p = place(rect(500), viewport, 1000)
    expect(p.maxHeight).toBeLessThanOrEqual(288)
  })
  test('stays inside the window horizontally', () => {
    expect(place(rect(100, 900), viewport, 100).left).toBe(792)
    expect(place(rect(100, -50), viewport, 100).left).toBe(8)
  })
})
