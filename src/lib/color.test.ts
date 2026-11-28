import { describe, expect, test } from 'bun:test'
import { hsvToRgb, parseColor, rgbToHsv, toHex } from './color'

const hex = (s: string) => {
  const c = parseColor(s)
  return c ? toHex(c) : null
}

describe('parseColor', () => {
  test('hex 3, 4, 6 and 8 digits, with or without #', () => {
    expect(hex('#1976d2')).toBe('#1976d2')
    expect(hex('1976D2')).toBe('#1976d2')
    expect(hex('#fa0')).toBe('#ffaa00')
    expect(hex('#fa08')).toBe('#ffaa00')
    expect(parseColor('#ff000080')?.a).toBeCloseTo(0.5, 2)
    expect(parseColor('#ff0000')?.a).toBe(1)
  })
  test('rgb and rgba, comma and space syntax, percentages', () => {
    expect(hex('rgb(25, 118, 210)')).toBe('#1976d2')
    expect(hex('rgb(25 118 210)')).toBe('#1976d2')
    expect(hex('rgb(100%, 0%, 0%)')).toBe('#ff0000')
    expect(parseColor('rgba(0, 0, 0, 0.25)')?.a).toBe(0.25)
    expect(parseColor('rgb(0 0 0 / 50%)')?.a).toBe(0.5)
  })
  test('hsl', () => {
    expect(hex('hsl(0, 100%, 50%)')).toBe('#ff0000')
    expect(hex('hsl(120deg 100% 25%)')).toBe('#008000')
    expect(hex('hsla(240, 100%, 50%, 0.5)')).toBe('#0000ff')
  })
  test('oklch', () => {
    expect(hex('oklch(1 0 0)')).toBe('#ffffff')
    expect(hex('oklch(0 0 0)')).toBe('#000000')
    expect(hex('oklch(62.8% 0.2577 29.23)')).toBe('#ff0000')
    expect(hex('oklch(0.452 0.313 264.05)')).toBe('#0000ff')
  })
  test('rejects what is not a colour', () => {
    for (const bad of [
      '',
      'azul',
      '#12',
      '#12345',
      'rgb(1,2)',
      'hsl(a b c)',
      'lab(1 2 3)',
      'rgb(1 2 3 4 5)',
    ])
      expect(parseColor(bad)).toBeNull()
  })
  test('out of range channels are clamped', () => {
    expect(hex('rgb(300, -5, 10)')).toBe('#ff000a')
  })
})

describe('hsv', () => {
  test('round trips', () => {
    for (const h of ['#1976d2', '#c62828', '#ffffff', '#000000', '#4c9ffe']) {
      expect(toHex(hsvToRgb(rgbToHsv(parseColor(h)!)))).toBe(h)
    }
  })
  test('grey has no saturation', () => {
    expect(rgbToHsv(parseColor('#808080')!).s).toBe(0)
  })
})
