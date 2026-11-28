import { describe, expect, test } from 'bun:test'
import {
  SHORTCUTS,
  SHORTCUT_IDS,
  comboKeys,
  comboOf,
  comboProblem,
  conflictOf,
  defaultBindings,
  shortcutFor,
} from './shortcuts'

const key = (
  k: string,
  mods: Partial<{
    ctrl: boolean
    alt: boolean
    shift: boolean
    meta: boolean
  }> = {},
) => ({
  key: k,
  ctrlKey: mods.ctrl ?? false,
  altKey: mods.alt ?? false,
  shiftKey: mods.shift ?? false,
  metaKey: mods.meta ?? false,
})

describe('shortcuts', () => {
  test('defaults cover every id and never collide', () => {
    expect(SHORTCUTS.map((s) => s.id).sort()).toEqual([...SHORTCUT_IDS].sort())
    const combos = SHORTCUTS.map((s) => s.default)
    expect(new Set(combos).size).toBe(combos.length)
    for (const s of SHORTCUTS) expect(comboProblem(s.default)).toBeNull()
  })

  test('comboOf writes modifiers in a fixed order and ignores bare modifiers', () => {
    expect(comboOf(key('m', { shift: true, ctrl: true }))).toBe('Ctrl+Shift+M')
    expect(comboOf(key('1', { ctrl: true }))).toBe('Ctrl+1')
    expect(comboOf(key(',', { ctrl: true }))).toBe('Ctrl+,')
    expect(comboOf(key(' ', { ctrl: true }))).toBe('Ctrl+Space')
    expect(comboOf(key('Control', { ctrl: true }))).toBeNull()
    // Cmd on a Mac is the same shortcut as Ctrl.
    expect(comboOf(key('b', { meta: true }))).toBe('Ctrl+B')
  })

  test('a plain letter or an editing combo is refused', () => {
    expect(comboProblem('M')).not.toBeNull()
    expect(comboProblem('Shift+M')).not.toBeNull()
    expect(comboProblem('Ctrl+C')).not.toBeNull()
    expect(comboProblem('F5')).toBeNull()
    expect(comboProblem('Alt+Left')).toBeNull()
  })

  test('shortcutFor resolves by the current bindings', () => {
    const bindings = { ...defaultBindings(), 'nav.sessions': 'Ctrl+K' }
    expect(shortcutFor(bindings, key('k', { ctrl: true }))).toBe('nav.sessions')
    expect(shortcutFor(bindings, key('4', { ctrl: true }))).toBeNull()
  })

  test('conflictOf names the shortcut that holds the combo', () => {
    const bindings = defaultBindings()
    expect(conflictOf(bindings, 'nav.discord', 'Ctrl+1')).toBe('nav.call')
    expect(conflictOf(bindings, 'nav.call', 'Ctrl+1')).toBeNull()
  })

  test('comboKeys keeps a trailing plus key', () => {
    expect(comboKeys('Ctrl+Shift+M')).toEqual(['Ctrl', 'Shift', 'M'])
    expect(comboKeys('Ctrl++')).toEqual(['Ctrl', '+'])
  })
})
