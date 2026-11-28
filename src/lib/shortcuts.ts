import { createLocalStore } from './localStore'

export type ShortcutGroup = 'Navegación' | 'Ventana' | 'Llamada'

export interface ShortcutDef {
  id: ShortcutId
  label: string
  group: ShortcutGroup
  /** Combo as `comboOf` writes it: modifiers in the order Ctrl, Alt, Shift, then the key. */
  default: string
}

export const SHORTCUT_IDS = [
  'nav.call',
  'nav.capture',
  'nav.discord',
  'nav.sessions',
  'nav.journals',
  'nav.preferences',
  'sidebar.toggle',
  'call.toggle',
  'call.pause',
] as const
export type ShortcutId = (typeof SHORTCUT_IDS)[number]

export const SHORTCUTS: ReadonlyArray<ShortcutDef> = [
  {
    id: 'nav.call',
    label: 'Ir a Llamada',
    group: 'Navegación',
    default: 'Ctrl+1',
  },
  {
    id: 'nav.capture',
    label: 'Ir a Capturar',
    group: 'Navegación',
    default: 'Ctrl+2',
  },
  {
    id: 'nav.discord',
    label: 'Ir a Discord',
    group: 'Navegación',
    default: 'Ctrl+3',
  },
  {
    id: 'nav.sessions',
    label: 'Ir a Sesiones',
    group: 'Navegación',
    default: 'Ctrl+4',
  },
  {
    id: 'nav.journals',
    label: 'Ir a Diarios',
    group: 'Navegación',
    default: 'Ctrl+5',
  },
  {
    id: 'nav.preferences',
    label: 'Abrir Preferencias',
    group: 'Navegación',
    default: 'Ctrl+,',
  },
  {
    id: 'sidebar.toggle',
    label: 'Mostrar u ocultar la barra lateral',
    group: 'Ventana',
    default: 'Ctrl+B',
  },
  {
    id: 'call.toggle',
    label: 'Iniciar o terminar la sesión',
    group: 'Llamada',
    default: 'Ctrl+Shift+M',
  },
  {
    id: 'call.pause',
    label: 'Pausar o reanudar el diario',
    group: 'Llamada',
    default: 'Ctrl+Shift+P',
  },
]

/** Combos nobody may take: they belong to editing and the webview. */
const RESERVED = new Set([
  'Ctrl+C',
  'Ctrl+V',
  'Ctrl+X',
  'Ctrl+A',
  'Ctrl+Z',
  'Ctrl+Y',
  'Ctrl+W',
  'Ctrl+R',
  'Ctrl+F',
  'Alt+F4',
])

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta'])

const KEY_NAMES: Record<string, string> = {
  ' ': 'Space',
  Escape: 'Esc',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
}

export interface KeyLike {
  key: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
}

/** The combo a key event represents, or null while only modifiers are held. Cmd counts as Ctrl. */
export function comboOf(e: KeyLike): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null
  const key =
    KEY_NAMES[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key)
  const parts: string[] = []
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  parts.push(key)
  return parts.join('+')
}

/** Why a combo cannot be a shortcut, or null when it can. A plain key would fire while typing. */
export function comboProblem(combo: string): string | null {
  const parts = combo.split('+')
  const hasModifier = parts.some((p) => p === 'Ctrl' || p === 'Alt')
  const key = parts.at(-1) ?? ''
  const isFunctionKey = /^F([1-9]|1[0-2])$/.test(key)
  if (!hasModifier && !isFunctionKey)
    return 'Usa Ctrl o Alt con otra tecla (una letra sola se escribiría en el texto).'
  if (RESERVED.has(combo)) return 'Esa combinación ya la usa el sistema.'
  return null
}

export type Bindings = Record<ShortcutId, string>

export function defaultBindings(): Bindings {
  return Object.fromEntries(SHORTCUTS.map((s) => [s.id, s.default])) as Bindings
}

/** Another shortcut that already has `combo`, if any. */
export function conflictOf(
  bindings: Bindings,
  id: ShortcutId,
  combo: string,
): ShortcutId | null {
  for (const other of SHORTCUT_IDS)
    if (other !== id && bindings[other] === combo) return other
  return null
}

/** The shortcut whose combo matches an event, or null. */
export function shortcutFor(bindings: Bindings, e: KeyLike): ShortcutId | null {
  const combo = comboOf(e)
  if (!combo) return null
  return SHORTCUT_IDS.find((id) => bindings[id] === combo) ?? null
}

/** Pieces to draw as keycaps: `Ctrl+Shift+M` becomes `['Ctrl', 'Shift', 'M']`. */
export function comboKeys(combo: string): string[] {
  // A trailing "+" key is written "Ctrl++": split on "+" would lose it.
  return combo.endsWith('++')
    ? [...combo.slice(0, -2).split('+'), '+']
    : combo.split('+')
}

export function comboLabel(combo: string): string {
  return comboKeys(combo).join(' + ')
}

function parseBindings(raw: unknown): Bindings | null {
  if (typeof raw !== 'object' || raw === null) return null
  const next = defaultBindings()
  for (const id of SHORTCUT_IDS) {
    const value = (raw as Record<string, unknown>)[id]
    if (typeof value === 'string' && value && comboProblem(value) === null)
      next[id] = value
  }
  // A saved file with two shortcuts on one combo falls back to defaults rather than firing both.
  const seen = new Set<string>()
  for (const id of SHORTCUT_IDS) {
    if (seen.has(next[id])) return null
    seen.add(next[id])
  }
  return next
}

export const bindingsStore = createLocalStore<Bindings>(
  'voicetalk.shortcuts',
  defaultBindings(),
  parseBindings,
)

/** Events from the shortcut layer to the screens that own the action (the call screen owns start and pause). */
export const shortcutBus = new EventTarget()
export const SHORTCUT_EVENT = 'shortcut'

export function emitShortcut(id: ShortcutId): void {
  shortcutBus.dispatchEvent(
    new CustomEvent<ShortcutId>(SHORTCUT_EVENT, { detail: id }),
  )
}
