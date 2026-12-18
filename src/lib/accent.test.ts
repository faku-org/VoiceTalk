import { describe, expect, test } from 'bun:test'
import {
  ACCENT_PRESETS,
  MIN_TEXT_CONTRAST,
  accentContrast,
  accentCss,
  contrast,
  isHex,
  onColor,
  resolveAccent,
} from './accent'

describe('accent', () => {
  test('contrast matches the known extremes', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0)
    expect(contrast('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
  })

  test('every preset reads as text on its theme surface', () => {
    for (const preset of ACCENT_PRESETS) {
      const resolved = {
        light: preset.light,
        dark: preset.dark,
        onLight: onColor(preset.light),
        onDark: onColor(preset.dark),
      }
      const ratios = accentContrast(resolved)
      expect(ratios.light).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST)
      expect(ratios.dark).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST)
    }
  })

  test('on-accent is the ink that reads better on the fill', () => {
    expect(onColor('#1976d2')).toBe('#ffffff')
    expect(onColor('#ffb454')).toBe('#0a1220')
  })

  test('the default preset and invalid hex produce no override', () => {
    expect(resolveAccent({ kind: 'preset', id: 'azul' })).toBeNull()
    expect(resolveAccent({ kind: 'preset', id: 'nope' })).toBeNull()
    expect(resolveAccent({ kind: 'custom', hex: 'red' })).toBeNull()
  })

  test('a custom hex is used in both themes', () => {
    const resolved = resolveAccent({ kind: 'custom', hex: '#AA3300' })
    expect(resolved?.light).toBe('#aa3300')
    expect(resolved?.dark).toBe('#aa3300')
    expect(isHex('#aa3300')).toBe(true)
    expect(isHex('#aa33')).toBe(false)
  })

  test('the css outranks the kit in both themes', () => {
    const resolved = resolveAccent({ kind: 'preset', id: 'verde' })!
    const css = accentCss(resolved)
    expect(css).toContain('html:root{--accent:#1b7f4a')
    expect(css).toContain('html:root.dark')
    expect(css).toContain('--accent:#5fd394')
    expect(css).toContain('--bg:color-mix')
  })
})
